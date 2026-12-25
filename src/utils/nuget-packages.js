import { CURRENT_TARGET_FRAMEWORK, detectTargetFramework } from './dotnet.js';

export const NET10_NUGET_PACKAGE_VERSIONS = Object.freeze({
  'Microsoft.EntityFrameworkCore': '10.0.16',
  'Microsoft.EntityFrameworkCore.Design': '10.0.16',
  'Microsoft.EntityFrameworkCore.Tools': '10.0.16',
  'Microsoft.EntityFrameworkCore.SqlServer': '10.0.16',
  'Microsoft.EntityFrameworkCore.Sqlite': '10.0.16',
  'Npgsql.EntityFrameworkCore.PostgreSQL': '10.0.4',

  'Microsoft.AspNetCore.Identity.EntityFrameworkCore': '10.0.16',
  'Microsoft.AspNetCore.Authentication.JwtBearer': '10.0.16',
  'System.IdentityModel.Tokens.Jwt': '8.26.0',

  'Microsoft.Extensions.Logging.Abstractions': '10.0.16',
  'Microsoft.Extensions.DependencyInjection.Abstractions': '10.0.16',
  'Microsoft.Extensions.Configuration.Abstractions': '10.0.16',

  'Dapper': '2.1.100',
  'Microsoft.Data.SqlClient': '6.1.8',
  'Microsoft.Data.Sqlite': '10.0.16',
  'Npgsql': '10.0.4',

  'FluentValidation': '12.2.0',
  'FluentValidation.DependencyInjectionExtensions': '12.2.0',
  'MediatR': '12.5.0',
  'AutoMapper': '16.3.0',

  'Swashbuckle.AspNetCore': '10.3.1',
  'Serilog.AspNetCore': '10.0.0',

  'Hangfire.Core': '1.8.25',
  'Hangfire.AspNetCore': '1.8.25',
  'Hangfire.SqlServer': '1.8.25',
  'Hangfire.PostgreSql': '1.21.1',
  'Hangfire.MemoryStorage': '1.8.1.2',
  'Newtonsoft.Json': '13.0.4',
});

const NUGET_PACKAGE_VERSIONS = Object.freeze({
  'net10.0': NET10_NUGET_PACKAGE_VERSIONS,
});

export function getNuGetPackageVersion(packageName, targetFramework = CURRENT_TARGET_FRAMEWORK) {
  const tfm = detectTargetFramework(targetFramework);
  const versions = NUGET_PACKAGE_VERSIONS[tfm];

  if (versions) {
    const version = versions[packageName];
    if (!version) {
      throw new Error(
        `No pinned NuGet package version configured for "${packageName}" on target framework "${tfm}".`,
      );
    }
    return version;
  }

  return null;
}

function comparePatchVersions(left, right) {
  const [leftParts, rightParts] = [left, right].map((version) => version.split('.').map(Number));
  const index = leftParts.findIndex((part, position) => part !== rightParts[position]);
  return index === -1 ? 0 : leftParts[index] - rightParts[index];
}

export function matchInstalledEfCoreVersion(packageName, csproj, pinnedVersion) {
  const installed = csproj.match(
    /<PackageReference\s+[^>]*Include="Microsoft\.EntityFrameworkCore"[^>]*Version="(\d+\.\d+\.\d+)"/i,
  )?.[1];
  const isOlder = installed && pinnedVersion && comparePatchVersions(installed, pinnedVersion) < 0;
  return /\.EntityFrameworkCore(\.Design)?$/.test(packageName) && isOlder ? installed : pinnedVersion;
}

export function buildDotnetAddPackageArgs(csprojPath, packageName, options = {}) {
  const targetFramework = options.targetFramework ?? CURRENT_TARGET_FRAMEWORK;
  const version = matchInstalledEfCoreVersion(
    packageName,
    options.csproj ?? '',
    getNuGetPackageVersion(packageName, targetFramework),
  );
  const args = ['add', csprojPath, 'package', packageName];

  if (version) {
    args.push('--version', version);
  }

  if (options.noRestore) {
    args.push('--no-restore');
  }

  return args;
}
