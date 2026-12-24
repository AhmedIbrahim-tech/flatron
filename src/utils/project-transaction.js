import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { logger } from './logger.js';

/**
 * Directories that are restorable build output. They are never snapshotted.
 */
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

/** Generators only write text sources, so larger files are never touched by them. */
const MAX_TRACKED_FILE_BYTES = 10 * 1024 * 1024;

export const GENERATED_FILES_INDEX = path.join('.flatron', 'generated-files.json');

/**
 * @param {string} relativePath
 */
export function toPortablePath(relativePath) {
  return relativePath.replaceAll('\\', '/');
}

/**
 * Line endings are normalized so a Git checkout with autocrlf is not mistaken
 * for a user edit.
 *
 * @param {string | Buffer} contents
 */
export function hashContents(contents) {
  const text = Buffer.isBuffer(contents) ? contents.toString('utf8') : contents;
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
}

/**
 * @param {string} root
 * @returns {Promise<Map<string, Buffer>>}
 */
export async function snapshotProject(root) {
  /** @type {Map<string, Buffer>} */
  const files = new Map();

  /**
   * @param {string} directory
   */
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

/**
 * @param {Map<string, Buffer>} before
 * @param {Map<string, Buffer>} after
 */
export function diffSnapshots(before, after) {
  /** @type {string[]} */
  const added = [];
  /** @type {string[]} */
  const modified = [];
  /** @type {string[]} */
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

/**
 * @param {string} root
 * @param {string} relativeDirectory
 */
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

/**
 * Restore a project to a snapshot: rewrite changed and deleted files, and remove
 * files created since.
 *
 * @param {string} root
 * @param {Map<string, Buffer>} before
 */
export async function restoreSnapshot(root, before) {
  const changes = diffSnapshots(before, await snapshotProject(root));

  for (const file of [...changes.modified, ...changes.deleted]) {
    const absolute = path.join(root, file);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, /** @type {Buffer} */ (before.get(file)));
  }
  for (const file of changes.added) {
    await fs.rm(path.join(root, file), { force: true });
    await removeEmptyParents(root, path.dirname(file));
  }

  return changes;
}

/**
 * @param {string} root
 * @returns {Promise<Record<string, string>>}
 */
export async function readGeneratedFilesIndex(root) {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(root, GENERATED_FILES_INDEX), 'utf8'));
    return parsed?.files && typeof parsed.files === 'object' ? parsed.files : {};
  } catch {
    return {};
  }
}

/**
 * Record the hash of every file the generator wrote. A file the user had already
 * edited keeps its old hash, so it stays protected from later overwrites.
 *
 * @param {string} root
 * @param {Map<string, Buffer>} before
 */
export async function recordGeneratedFiles(root, before) {
  const index = await readGeneratedFilesIndex(root);
  const after = await snapshotProject(root);
  const { added, modified, deleted } = diffSnapshots(before, after);
  const indexKey = toPortablePath(GENERATED_FILES_INDEX);

  for (const file of added) {
    index[file] = hashContents(/** @type {Buffer} */ (after.get(file)));
  }
  for (const file of modified) {
    const previous = /** @type {Buffer} */ (before.get(file));
    if (index[file] === hashContents(previous)) {
      index[file] = hashContents(/** @type {Buffer} */ (after.get(file)));
    }
  }
  for (const file of deleted) {
    delete index[file];
  }
  delete index[indexKey];

  const files = Object.fromEntries(
    Object.entries(index).sort(([left], [right]) => (left < right ? -1 : 1)),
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

/**
 * Planned files that would overwrite something other than untouched generator output.
 *
 * @param {string} root
 * @param {{ relativePath: string, contents: string, writeMode?: string }[]} files
 * @returns {Promise<string[]>}
 */
export async function findUserFileConflicts(root, files) {
  const index = await readGeneratedFilesIndex(root);
  /** @type {Set<string>} */
  const conflicts = new Set();

  for (const file of files) {
    if (file.writeMode === 'ifMissing') {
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

/** @type {Set<string>} */
const activeRoots = new Set();

/**
 * Run a generator operation atomically: on failure every source file in the
 * project returns to its previous state. Nested calls join the outer operation.
 *
 * @template T
 * @param {string} root
 * @param {() => Promise<T>} operation
 * @returns {Promise<T>}
 */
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
