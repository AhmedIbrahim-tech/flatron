import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  NET10_NUGET_PACKAGE_VERSIONS,
  buildDotnetAddPackageArgs,
  getNuGetPackageVersion,
} from '../src/utils/nuget-packages.js';
import { generateBackend } from '../src/generators/backend.generator.js';

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('NET10_NUGET_PACKAGE_VERSIONS pins all EF Core, Identity, and provider packages without wildcards', () => {
  for (const [pkg, version] of Object.entries(NET10_NUGET_PACKAGE_VERSIONS)) {
    assert.ok(version && !version.includes('*'), `Package ${pkg} must have an explicit non-wildcard version`);
    assert.match(version, /^\d+\.\d+\.\d+(\.\d+)?$/, `Package ${pkg} version "${version}" must be explicit semver`);
  }

  const efVersion = getNuGetPackageVersion('Microsoft.EntityFrameworkCore', 'net10.0');
  assert.match(efVersion, /^10\.0\./, 'EF Core must stay on the .NET 10 (10.0.x) line');
  assert.equal(getNuGetPackageVersion('Microsoft.EntityFrameworkCore.Design', 'net10.0'), efVersion);
  assert.equal(getNuGetPackageVersion('Microsoft.EntityFrameworkCore.Tools', 'net10.0'), efVersion);
  assert.equal(getNuGetPackageVersion('Microsoft.EntityFrameworkCore.SqlServer', 'net10.0'), efVersion);
  assert.equal(getNuGetPackageVersion('Microsoft.EntityFrameworkCore.Sqlite', 'net10.0'), efVersion);
  assert.equal(getNuGetPackageVersion('Microsoft.AspNetCore.Identity.EntityFrameworkCore', 'net10.0'), efVersion);
  assert.equal(getNuGetPackageVersion('Microsoft.AspNetCore.Authentication.JwtBearer', 'net10.0'), efVersion);

  const npgsqlEfVersion = getNuGetPackageVersion('Npgsql.EntityFrameworkCore.PostgreSQL', 'net10.0');
  const npgsqlVersion = getNuGetPackageVersion('Npgsql', 'net10.0');
  assert.match(npgsqlEfVersion, /^10\.0\./, 'Npgsql EF Core provider must target .NET 10 (10.0.x)');
  assert.equal(npgsqlEfVersion, npgsqlVersion, 'Npgsql and Npgsql.EntityFrameworkCore.PostgreSQL must align');
});

test('buildDotnetAddPackageArgs emits explicit --version flag and rejects unmapped net10.0 packages', () => {
  const args = buildDotnetAddPackageArgs(
    'Infrastructure/Infrastructure.csproj',
    'Microsoft.EntityFrameworkCore',
    { targetFramework: 'net10.0', noRestore: true },
  );
  assert.deepEqual(args, [
    'add',
    'Infrastructure/Infrastructure.csproj',
    'package',
    'Microsoft.EntityFrameworkCore',
    '--version',
    NET10_NUGET_PACKAGE_VERSIONS['Microsoft.EntityFrameworkCore'],
    '--no-restore',
  ]);

  assert.throws(
    () => buildDotnetAddPackageArgs('API/API.csproj', 'Some.Unpinned.Package', { targetFramework: 'net10.0' }),
    /No pinned NuGet package version configured/,
  );
});

test('generateBackend emits pinned net10.0 PackageReferences with no wildcard versions (SQL Server + Identity & PostgreSQL)', async () => {
  const sqlDir = createTempDir('nuget-sqlserver-');
  const pgDir = createTempDir('nuget-postgres-');
  try {
    await generateBackend({
      pascalName: 'SqlIdentityApp',
      targetDirectory: sqlDir,
      orm: 'efcore',
      database: 'sqlserver',
      authMode: 'identity-jwt',
    });

    await generateBackend({
      pascalName: 'PgApp',
      targetDirectory: pgDir,
      orm: 'efcore',
      database: 'postgresql',
      authMode: 'none',
    });

    for (const [root, projFiles] of [
      [sqlDir, ['Application/Application.csproj', 'Infrastructure/Infrastructure.csproj', 'API/API.csproj']],
      [pgDir, ['Application/Application.csproj', 'Infrastructure/Infrastructure.csproj', 'API/API.csproj']],
    ]) {
      for (const rel of projFiles) {
        const xml = fs.readFileSync(path.join(root, rel), 'utf8');
        assert.match(xml, /<TargetFramework>net10\.0<\/TargetFramework>/, `${rel} must target net10.0`);
        assert.doesNotMatch(xml, /Version="\*"/, `${rel} must not contain wildcard package versions`);
      }
    }

    const sqlInfra = fs.readFileSync(path.join(sqlDir, 'Infrastructure', 'Infrastructure.csproj'), 'utf8');
    assert.match(
      sqlInfra,
      new RegExp(`Include="Microsoft\\.EntityFrameworkCore\\.SqlServer"\\s+Version="${NET10_NUGET_PACKAGE_VERSIONS['Microsoft.EntityFrameworkCore.SqlServer'].replaceAll('.', '\\.')}"`),
    );
    assert.match(
      sqlInfra,
      new RegExp(`Include="Microsoft\\.AspNetCore\\.Identity\\.EntityFrameworkCore"\\s+Version="${NET10_NUGET_PACKAGE_VERSIONS['Microsoft.AspNetCore.Identity.EntityFrameworkCore'].replaceAll('.', '\\.')}"`),
    );

    const pgInfra = fs.readFileSync(path.join(pgDir, 'Infrastructure', 'Infrastructure.csproj'), 'utf8');
    assert.match(
      pgInfra,
      new RegExp(`Include="Npgsql\\.EntityFrameworkCore\\.PostgreSQL"\\s+Version="${NET10_NUGET_PACKAGE_VERSIONS['Npgsql.EntityFrameworkCore.PostgreSQL'].replaceAll('.', '\\.')}"`),
    );
  } finally {
    fs.rmSync(sqlDir, { recursive: true, force: true });
    fs.rmSync(pgDir, { recursive: true, force: true });
  }
});
