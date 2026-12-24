import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathExists } from './filesystem.js';
import { logger } from './logger.js';

const IGNORED_DIRECTORIES = new Set([
  '.angular',
  '.git',
  '.idea',
  '.next',
  '.vs',
  '.vscode',
  'bin',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'obj',
  'out',
]);

const MAX_TRACKED_FILE_BYTES = 10 * 1024 * 1024;

const GENERATED_FILES_INDEX = path.join('.flatron', 'generated-files.json');
const BACKUP_DIRECTORY = path.join('.flatron', 'backup');

export function toPortablePath(relativePath) {
  return relativePath.replaceAll('\\', '/');
}

export function hashContents(contents) {
  const text = Buffer.isBuffer(contents) ? contents.toString('utf8') : contents;
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
}

async function snapshotProject(root) {
  const files = new Map();

  async function visit(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) {
          await visit(fullPath);
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const stats = await fs.stat(fullPath);
      if (stats.size <= MAX_TRACKED_FILE_BYTES) {
        files.set(toPortablePath(path.relative(root, fullPath)), await fs.readFile(fullPath));
      }
    }
  }

  await visit(root);
  return files;
}

function diffSnapshots(before, after) {
  const added = [];
  const modified = [];
  const deleted = [];

  for (const [file, contents] of after) {
    const previous = before.get(file);
    if (!previous) {
      added.push(file);
    } else if (!previous.equals(contents)) {
      modified.push(file);
    }
  }
  for (const file of before.keys()) {
    if (!after.has(file)) {
      deleted.push(file);
    }
  }

  return { added, modified, deleted };
}

async function removeEmptyParents(root, relativeDirectory) {
  let current = relativeDirectory;
  while (current && current !== '.') {
    const absolute = path.join(root, current);
    try {
      await fs.rmdir(absolute);
    } catch {
      return;
    }
    current = path.dirname(current);
  }
}

async function restoreSnapshot(root, before) {
  const changes = diffSnapshots(before, await snapshotProject(root));

  for (const file of [...changes.modified, ...changes.deleted]) {
    const absolute = path.join(root, file);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, (before.get(file)));
  }
  for (const file of changes.added) {
    await fs.rm(path.join(root, file), { force: true });
    await removeEmptyParents(root, path.dirname(file));
  }

  return changes;
}

export async function tracksGeneratedFiles(root) {
  return pathExists(path.join(root, GENERATED_FILES_INDEX));
}

export async function readGeneratedFilesIndex(root) {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(root, GENERATED_FILES_INDEX), 'utf8'));
    return parsed?.files && typeof parsed.files === 'object' ? parsed.files : {};
  } catch {
    return {};
  }
}

export async function recordGeneratedFiles(root, before) {
  const index = await readGeneratedFilesIndex(root);
  const after = await snapshotProject(root);
  const { added, modified, deleted } = diffSnapshots(before, after);

  for (const file of added) {
    index[file] = hashContents((after.get(file)));
  }
  for (const file of modified) {
    const previous = (before.get(file));
    if (index[file] === hashContents(previous)) {
      index[file] = hashContents((after.get(file)));
    }
  }
  for (const file of deleted) {
    delete index[file];
  }
  const files = Object.fromEntries(
    Object.entries(index).filter(([file]) => !file.startsWith('.flatron/')).sort(([left], [right]) => (left < right ? -1 : 1)),
  );
  const target = path.join(root, GENERATED_FILES_INDEX);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(
    target,
    `${JSON.stringify(
      {
        note: 'Hashes of files written by Flatron. Used to detect your edits before a generator overwrites a file. Commit this file.',
        files,
      },
      null,
      2,
    )}\n`,
  );
}

export async function findUserFileConflicts(root, files, { includeIfMissing = false } = {}) {
  const index = await readGeneratedFilesIndex(root);
  const conflicts = new Set();

  for (const file of files) {
    if (file.writeMode === 'ifMissing' && !includeIfMissing) {
      continue;
    }
    let existing;
    try {
      existing = await fs.readFile(path.join(root, file.relativePath));
    } catch {
      continue;
    }
    const key = toPortablePath(file.relativePath);
    const existingHash = hashContents(existing);
    if (existingHash !== index[key] && existingHash !== hashContents(file.contents)) {
      conflicts.add(key);
    }
  }

  return [...conflicts];
}

export async function backUpFiles(root, files) {
  const directory = path.join(BACKUP_DIRECTORY, new Date().toISOString().replace(/[:.]/g, '-'));
  for (const file of files) {
    const target = path.join(root, directory, `${file}.bak`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(root, file), target);
  }
  return toPortablePath(directory);
}

const activeRoots = new Set();

export async function withProjectRollback(root, operation) {
  const key = path.resolve(root);
  if (activeRoots.has(key)) {
    return operation();
  }

  activeRoots.add(key);
  try {
    const before = await snapshotProject(key);
    try {
      const result = await operation();
      await recordGeneratedFiles(key, before);
      return result;
    } catch (error) {
      const changes = await restoreSnapshot(key, before);
      const count = changes.added.length + changes.modified.length + changes.deleted.length;
      if (count > 0) {
        logger.error(`Operation failed. Rolled back ${count} file change(s); your project is unchanged.`);
        if ([...changes.modified].some((file) => /(^|\/)package\.json$/.test(file))) {
          logger.info('node_modules may contain packages that were just added. Reinstall dependencies to clean it.');
        }
      }
      throw error;
    }
  } finally {
    activeRoots.delete(key);
  }
}
