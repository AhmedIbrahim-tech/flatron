import path from 'node:path';
import { promises as fs } from 'node:fs';
import { ensureDir, pathExists } from '../../utils/filesystem.js';

export const STAGING_DIR_NAME = 'temp-frontend-scaffold';

/**
 * @param {string} targetDirectory
 * @param {string} frontendDirectory
 * @param {string} folderName
 */
export async function promoteStagingClient(targetDirectory, frontendDirectory, folderName) {
  const stagingDir = path.join(targetDirectory, STAGING_DIR_NAME);
  await ensureDir(frontendDirectory);

  if (path.resolve(stagingDir) !== path.resolve(frontendDirectory)) {
    if (path.resolve(frontendDirectory) === path.resolve(targetDirectory)) {
      // Frontend-only: move all files from staging into targetDirectory
      const entries = await fs.readdir(stagingDir);
      for (const entry of entries) {
        const src = path.join(stagingDir, entry);
        const dest = path.join(targetDirectory, entry);
        await fs.rename(src, dest);
      }
      await fs.rm(stagingDir, { recursive: true, force: true });
    } else {
      // Full stack: rename staging dir to frontendDirectory (e.g. Frontend/)
      if (await pathExists(frontendDirectory)) {
        await fs.rm(frontendDirectory, { recursive: true, force: true });
      }
      await fs.rename(stagingDir, frontendDirectory);
    }
  }

  // Set npm package name cleanly based on project name without "client" or "web-client"
  const cleanPackageName = folderName.toLowerCase().replace(/[^a-z0-9-_]/g, '-');
  await setClientPackageName(frontendDirectory, cleanPackageName);
  await replaceStagingName(frontendDirectory, cleanPackageName);

  return frontendDirectory;
}

/**
 * Framework CLIs repeat the scaffold folder name in the page title and in the
 * Angular workspace (project key, build targets, output path).
 *
 * @param {string} clientDir
 * @param {string} name
 */
async function replaceStagingName(clientDir, name) {
  for (const segments of [['index.html'], ['angular.json'], ['src', 'index.html']]) {
    const filePath = path.join(clientDir, ...segments);
    if (!(await pathExists(filePath))) {
      continue;
    }

    const source = await fs.readFile(filePath, 'utf8');
    const renamed = source
      .replaceAll(STAGING_DIR_NAME, name)
      .replace('<title>TempFrontendScaffold</title>', `<title>${name}</title>`);
    if (renamed !== source) {
      await fs.writeFile(filePath, renamed, 'utf8');
    }
  }
}

/**
 * @param {string} clientDir
 * @param {string} packageName
 */
export async function setClientPackageName(clientDir, packageName) {
  const packageJsonPath = path.join(clientDir, 'package.json');
  if (!(await pathExists(packageJsonPath))) {
    return;
  }

  const pkg = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
  pkg.name = packageName;
  await fs.writeFile(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}
