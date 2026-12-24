import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  isCookieAuthMode,
  isJwtAuthMode,
  normalizeAuthenticationMode,
  describeBackend,
} from '../src/models/backend.js';
import {
  planAuthBackend,
  resolveEffectiveAuthMode,
} from '../src/module-generator/auth/auth-backend.generator.js';
import {
  csprojHasPackageReference,
  getRequiredAuthPackages,
} from '../src/module-generator/module.generator.js';
import { setModuleManifestContext } from '../src/module-generator/modules-orchestrator-helpers.js';
import { generateBackend } from '../src/generators/backend.generator.js';

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('normalizeAuthenticationMode canonicalizes JWT, cookie, and none auth values', () => {
  assert.equal(normalizeAuthenticationMode('identity-jwt'), 'identity-jwt');
  assert.equal(normalizeAuthenticationMode('jwt'), 'identity-jwt');
  assert.equal(normalizeAuthenticationMode('identity'), 'identity');
  assert.equal(normalizeAuthenticationMode('identity-cookie'), 'identity');
  assert.equal(normalizeAuthenticationMode('identity-cookies'), 'identity');
  assert.equal(normalizeAuthenticationMode('cookies'), 'identity');
  assert.equal(normalizeAuthenticationMode('none'), 'none');
  assert.equal(normalizeAuthenticationMode(undefined), 'none');

  assert.equal(isJwtAuthMode('identity-jwt'), true);
  assert.equal(isJwtAuthMode('jwt'), true);
  assert.equal(isJwtAuthMode('identity'), false);
  assert.equal(isJwtAuthMode('none'), false);

  assert.equal(isCookieAuthMode('identity'), true);
  assert.equal(isCookieAuthMode('identity-cookies'), true);
  assert.equal(isCookieAuthMode('cookies'), true);
  assert.equal(isCookieAuthMode('identity-jwt'), false);

  assert.match(
    describeBackend({ enabled: true, authentication: 'identity-cookies' }),
    /Identity \+ Cookies/,
  );
});

test('resolveEffectiveAuthMode resolves none to identity-jwt for API and identity for Web while preserving existing modes', () => {
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'controllers', authentication: 'none' } }),
    'identity-jwt',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'minimal-api', authentication: 'none' } }),
    'identity-jwt',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'mvc', authentication: 'none' } }),
    'identity',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'razor-pages', authentication: 'none' } }),
    'identity',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'controllers', authentication: 'identity-jwt' } }),
    'identity-jwt',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'controllers', authentication: 'identity-cookies' } }),
    'identity-cookies',
  );
  assert.equal(
    resolveEffectiveAuthMode({ backend: { presentation: 'mvc', authentication: 'identity' } }),
    'identity',
  );
});

test('getRequiredAuthPackages includes Identity, JwtBearer, and System.IdentityModel.Tokens.Jwt when original manifest auth is none (API)', () => {
  const backendDir = '/tmp/demo/Backend';
  const manifest = {
    backend: {
      enabled: true,
      presentation: 'controllers',
      orm: 'efcore',
      authentication: 'none',
    },
  };

  const entries = getRequiredAuthPackages(backendDir, manifest);
  const infraEntry = entries.find((e) => e.project === path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj'));
  const apiEntry = entries.find((e) => e.project === path.join(backendDir, 'API', 'API.csproj'));

  assert.ok(infraEntry, 'Expected Infrastructure.csproj package entry');
  assert.deepEqual(infraEntry.packages, [
    'Microsoft.AspNetCore.Identity.EntityFrameworkCore',
    'Microsoft.AspNetCore.Authentication.JwtBearer',
    'System.IdentityModel.Tokens.Jwt',
  ]);

  assert.ok(apiEntry, 'Expected API.csproj package entry');
  assert.deepEqual(apiEntry.packages, [
    'Microsoft.AspNetCore.Authentication.JwtBearer',
    'System.IdentityModel.Tokens.Jwt',
  ]);
});

test('getRequiredAuthPackages preserves cookie-only packages for MVC/Razor or existing identity-cookies projects', () => {
  const backendDir = '/tmp/demo/Backend';

  const mvcFromNone = getRequiredAuthPackages(backendDir, {
    backend: { presentation: 'mvc', authentication: 'none' },
  });
  assert.equal(mvcFromNone.length, 1);
  assert.deepEqual(mvcFromNone[0].packages, ['Microsoft.AspNetCore.Identity.EntityFrameworkCore']);

  const apiCookie = getRequiredAuthPackages(backendDir, {
    backend: { presentation: 'controllers', authentication: 'identity-cookies' },
  });
  assert.equal(apiCookie.length, 1);
  assert.deepEqual(apiCookie[0].packages, ['Microsoft.AspNetCore.Identity.EntityFrameworkCore']);
});

test('csprojHasPackageReference matches PackageReference Include attributes accurately', () => {
  const xml = `
  <ItemGroup>
    <PackageReference Include="Microsoft.AspNetCore.Identity.EntityFrameworkCore" Version="10.0.15" />
    <!-- Microsoft.AspNetCore.Authentication.JwtBearer -->
  </ItemGroup>`;

  assert.equal(
    csprojHasPackageReference(xml, 'Microsoft.AspNetCore.Identity.EntityFrameworkCore'),
    true,
  );
  assert.equal(
    csprojHasPackageReference(xml, 'Microsoft.AspNetCore.Authentication.JwtBearer'),
    false,
  );
});

test('planAuthBackend uses cookie auth on MVC projects originally created with --auth none', () => {
  const manifest = {
    paths: { backend: '.' },
    backend: {
      enabled: true,
      presentation: 'mvc',
      architecture: 'cqrs-mediatr',
      orm: 'efcore',
      authentication: 'none',
    },
  };
  setModuleManifestContext(manifest);
  try {
    const files = planAuthBackend({ projectName: 'MvcNoAuthApp', manifest });
    const pathsList = files.map((f) => f.relativePath.replaceAll('\\', '/'));
    assert.ok(pathsList.some((p) => p.endsWith('Web/Controllers/AccountController.cs')));
    assert.ok(!pathsList.some((p) => p.includes('JwtTokenService.cs')));
    assert.ok(!pathsList.some((p) => p.includes('RefreshToken.cs')));
  } finally {
    setModuleManifestContext(null);
  }
});

test('initial generateBackend scaffolding emits complete JWT DI and GlobalUsings without relying on module patching', async () => {
  const jwtDir = createTempDir('jwt-di-init-');
  const cookieDir = createTempDir('cookie-di-init-');
  const noneDir = createTempDir('none-di-init-');

  try {
    // 1. Controllers + canonical identity-jwt
    await generateBackend({
      pascalName: 'JwtInitApp',
      targetDirectory: jwtDir,
      backend: {
        enabled: true,
        presentation: 'controllers',
        orm: 'efcore',
        database: 'sqlite',
        authentication: 'identity-jwt',
      },
    });

    const jwtApiDi = fs.readFileSync(
      path.join(jwtDir, 'API', 'DependencyInjection', 'ApiServiceExtensions.cs'),
      'utf8',
    );
    assert.match(jwtApiDi, /AddScoped<ICurrentUser, CurrentUserService>\(\)/);
    assert.match(jwtApiDi, /Configure<RefreshTokenCookieOptions>/);
    assert.match(jwtApiDi, /AddScoped<IRefreshTokenCookieManager, RefreshTokenCookieManager>\(\)/);
    assert.match(jwtApiDi, /AddScoped<IAuthCookieService, AuthCookieService>\(\)/);
    assert.match(jwtApiDi, /AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>\(\)/);
    assert.match(jwtApiDi, /AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>\(\)/);

    const jwtGlobals = fs.readFileSync(path.join(jwtDir, 'API', 'GlobalUsings.cs'), 'utf8');
    assert.match(jwtGlobals, /global using JwtInitApp\.API\.Authentication\.Services;/);

    // 2. MVC + canonical identity (cookie auth)
    await generateBackend({
      pascalName: 'CookieInitApp',
      targetDirectory: cookieDir,
      backend: {
        enabled: true,
        presentation: 'mvc',
        orm: 'efcore',
        database: 'sqlite',
        authentication: 'identity',
      },
    });

    const webDi = fs.readFileSync(
      path.join(cookieDir, 'Web', 'DependencyInjection', 'WebServiceExtensions.cs'),
      'utf8',
    );
    assert.match(webDi, /AddScoped<ICurrentUser, CurrentUserService>\(\)/);
    assert.match(webDi, /AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>\(\)/);
    assert.match(webDi, /AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>\(\)/);
    assert.doesNotMatch(webDi, /RefreshTokenCookieOptions|IAuthCookieService|IRefreshTokenCookieManager/);

    const cookieGlobals = fs.readFileSync(path.join(cookieDir, 'Web', 'GlobalUsings.cs'), 'utf8');
    assert.doesNotMatch(cookieGlobals, /Authentication\.Services/);

    // 3. Controllers + none
    await generateBackend({
      pascalName: 'NoneInitApp',
      targetDirectory: noneDir,
      backend: {
        enabled: true,
        presentation: 'controllers',
        orm: 'efcore',
        database: 'sqlite',
        authentication: 'none',
      },
    });

    const noneApiDi = fs.readFileSync(
      path.join(noneDir, 'API', 'DependencyInjection', 'ApiServiceExtensions.cs'),
      'utf8',
    );
    assert.doesNotMatch(noneApiDi, /ICurrentUser|IAuthCookieService|PermissionPolicyProvider/);
  } finally {
    fs.rmSync(jwtDir, { recursive: true, force: true });
    fs.rmSync(cookieDir, { recursive: true, force: true });
    fs.rmSync(noneDir, { recursive: true, force: true });
  }
});
