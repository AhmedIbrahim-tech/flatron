import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runCommand } from './command.js';
import { GenerationError } from './errors.js';
import { pathExists } from './filesystem.js';
import { logger } from './logger.js';
import { buildDotnetAddPackageArgs } from './nuget-packages.js';
import { getBackendDirectory } from './project-paths.js';

const DESIGN_PACKAGE = 'Microsoft.EntityFrameworkCore.Design';

export function presentationProject(manifest) {
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  return presentation === 'mvc' || presentation === 'razor-pages' ? 'Web' : 'API';
}

export function describeMigrationCommand(name, manifest) {
  return `dotnet ef migrations add ${name} --project Infrastructure --startup-project ${presentationProject(manifest)} --output-dir Persistence/Migrations`;
}

export async function ensureStartupDesignPackage(backendDir, manifest) {
  const startupProject = presentationProject(manifest);
  const startupCsproj = path.join(backendDir, startupProject, `${startupProject}.csproj`);
  if (!(await pathExists(startupCsproj))) {
    return;
  }
  const contents = await fs.readFile(startupCsproj, 'utf8');
  if (contents.includes(`Include="${DESIGN_PACKAGE}"`)) {
    return;
  }
  runCommand(
    'dotnet',
    buildDotnetAddPackageArgs(startupCsproj, DESIGN_PACKAGE, {
      targetFramework: manifest?.backend?.targetFramework,
      csproj: await fs.readFile(path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj'), 'utf8'),
    }),
    { cwd: backendDir, step: `Add ${DESIGN_PACKAGE} to ${startupProject}` },
  );
}

export async function createEfMigration(projectRoot, manifest, name) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const startupProject = presentationProject(manifest);
  await ensureStartupDesignPackage(backendDir, manifest);

  logger.step(`Generating EF migration ${name}...`);
  try {
    runCommand(
      'dotnet',
      [
        'ef',
        'migrations',
        'add',
        name,
        '--project',
        'Infrastructure',
        '--startup-project',
        startupProject,
        '--output-dir',
        'Persistence/Migrations',
      ],
      { cwd: backendDir, step: `EF migration ${name}` },
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const missingTool =
      /dotnet-ef does not exist|No executable found matching command "dotnet-ef"/i.test(detail);
    throw new GenerationError(
      missingTool
        ? 'The EF Core tools are not installed. Run "dotnet tool install --global dotnet-ef" and try again.'
        : `The EF Core migration "${name}" could not be created.\n${detail}`,
      {
        step: `EF migration ${name}`,
        command: describeMigrationCommand(name, manifest),
        targetDirectory: backendDir,
      },
    );
  }
  logger.success(`Migration ${name} created (database was not updated).`);
}
