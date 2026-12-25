import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runCommandCapture } from './command.js';
import { GenerationError } from './errors.js';
import { pathExists, writeFile } from './filesystem.js';

export const CURRENT_DOTNET_VERSION = '10';
export const CURRENT_TARGET_FRAMEWORK = 'net10.0';

export function detectTargetFramework(requested) {
  if (requested) {
    const raw = String(requested).trim().toLowerCase();
    const match = raw.match(/^net?(\d+)(\.0)?$/) || raw.match(/^(\d+)$/);
    if (match) {
      const major = match[1];
      return `net${major}.0`;
    }
    return raw.startsWith('net') ? raw : `net${raw}.0`;
  }

  return CURRENT_TARGET_FRAMEWORK;
}

export function assertDotnetAvailable() {
  try {
    runCommandCapture('dotnet', ['--version'], { step: 'Check .NET SDK' });
  } catch {
    throw new GenerationError(
      'The dotnet CLI was not found. Install the .NET SDK and ensure it is on PATH.',
      {
        step: 'Check .NET SDK',
        command: 'dotnet --version',
        targetDirectory: process.cwd(),
      },
    );
  }
}

export async function ensureInfrastructureFrameworkReference(backendDir) {
  const csproj = path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj');
  if (!(await pathExists(csproj))) {
    return;
  }
  const contents = await fs.readFile(csproj, 'utf8');
  if (/<FrameworkReference\s+[^>]*Include="Microsoft\.AspNetCore\.App"/i.test(contents)) {
    return;
  }
  await writeFile(
    csproj,
    contents
      .replace(
        /^[ \t]*<PackageReference\s+[^>]*Include="Microsoft\.Extensions\.(?:Configuration|DependencyInjection|Logging)\.Abstractions"[^>]*\/>\r?\n/gm,
        '',
      )
      .replace(
        /<\/Project>/,
        '  <ItemGroup>\n    <FrameworkReference Include="Microsoft.AspNetCore.App" />\n  </ItemGroup>\n</Project>',
      ),
  );
}
