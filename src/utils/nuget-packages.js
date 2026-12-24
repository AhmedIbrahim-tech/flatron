import { CURRENT_TARGET_FRAMEWORK, detectTargetFramework } from './dotnet.js';

/**
 * Explicitly pinned, mutually compatible NuGet package versions for .NET 10 (`net10.0`).
 *
 * Avoids `dotnet add package --no-restore` wildcard (`Version="*"`) resolution, which
 * pulls incompatible .NET 11 packages (NU1202) once newer major releases ship on NuGet.
 */
export const NET10_NUGET_PACKAGE_VERSIONS = Object.freeze({
  // EF Core 10.0.x servicing line (net10.0)
  'Microsoft.EntityFrameworkCore': '10.0.16',
  'Microsoft.EntityFrameworkCore.Design': '10.0.16',
  'Microsoft.EntityFrameworkCore.Tools': '10.0.16',
  'Microsoft.EntityFrameworkCore.SqlServer': '10.0.16',
  'Microsoft.EntityFrameworkCore.Sqlite': '10.0.16',
  // Npgsql EF Core 10 provider (requires EF Core [10.0.15, 11.0.0) and Npgsql 10.0.4)
  'Npgsql.EntityFrameworkCore.PostgreSQL': '10.0.4',

  // ASP.NET Core Identity & JWT authentication (net10.0)
  'Microsoft.AspNetCore.Identity.EntityFrameworkCore': '10.0.16',
  'Microsoft.AspNetCore.Authentication.JwtBearer': '10.0.16',
  // 8.26.0 is the first release that pulls the patched Microsoft.Bcl.Cryptography 10.0.16
  // (GHSA-jhxf-6qff-p2jg).
  'System.IdentityModel.Tokens.Jwt': '8.26.0',

  // Microsoft.Extensions abstractions aligned with .NET 10
  'Microsoft.Extensions.Logging.Abstractions': '10.0.16',
  'Microsoft.Extensions.DependencyInjection.Abstractions': '10.0.16',
  'Microsoft.Extensions.Configuration.Abstractions': '10.0.16',

  // Data providers & Dapper
  'Dapper': '2.1.100',
  // Must not be lower than the version EF Core SqlServer depends on (NU1605).
  'Microsoft.Data.SqlClient': '6.1.8',
  'Microsoft.Data.Sqlite': '10.0.16',
  'Npgsql': '10.0.4',

  // Application layer libraries
  'FluentValidation': '12.2.0',
  'FluentValidation.DependencyInjectionExtensions': '12.2.0',
  'MediatR': '12.5.0',
  'AutoMapper': '16.3.0',

  // API docs & logging (.NET 10 line)
  'Swashbuckle.AspNetCore': '10.3.1',
  'Serilog.AspNetCore': '10.0.0',

  // Background jobs
  'Hangfire.Core': '1.8.25',
  'Hangfire.AspNetCore': '1.8.25',
  'Hangfire.SqlServer': '1.8.25',
  'Hangfire.PostgreSql': '1.21.1',
  'Hangfire.MemoryStorage': '1.8.1.2',
  // Hangfire.Core depends on 11.0.1, which has a known vulnerability (GHSA-5crp-9r3c-p9vr).
  'Newtonsoft.Json': '13.0.4',
});

/**
 * NuGet version map indexed by normalized Target Framework Moniker (TFM).
 */
export const NUGET_PACKAGE_VERSIONS = Object.freeze({
  'net10.0': NET10_NUGET_PACKAGE_VERSIONS,
});

/**
 * Resolve an explicitly pinned NuGet package version for the given target framework.
 *
 * @param {string} packageName
 * @param {string} [targetFramework]
 * @returns {string | null}
 */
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

/**
 * Build arguments for `dotnet add <csproj> package <packageName>` with an explicit
 * compatible version pin whenever configured for the target framework.
 *
 * @param {string} csprojPath
 * @param {string} packageName
 * @param {{ targetFramework?: string, noRestore?: boolean }} [options]
 * @returns {string[]}
 */
export function buildDotnetAddPackageArgs(csprojPath, packageName, options = {}) {
  const targetFramework = options.targetFramework ?? CURRENT_TARGET_FRAMEWORK;
  const version = getNuGetPackageVersion(packageName, targetFramework);
  const args = ['add', csprojPath, 'package', packageName];

  if (version) {
    args.push('--version', version);
  }

  if (options.noRestore) {
    args.push('--no-restore');
  }

  return args;
}
