import test from 'node:test';
import assert from 'node:assert/strict';

import { validateModuleCompatibility } from '../src/module-generator/module.registry.js';
import { setModuleManifestContext } from '../src/module-generator/modules-orchestrator-helpers.js';
import { planPermissionsModule } from '../src/module-generator/permissions/permissions.generator.js';
import { planUsersModule } from '../src/module-generator/users/users.generator.js';
import { planNotificationsModule } from '../src/module-generator/notifications/notifications.generator.js';
import { planAuditModule } from '../src/module-generator/audit/audit.generator.js';
import { planLocalizationModule } from '../src/module-generator/localization/localization.generator.js';
import { planRichTextModule } from '../src/module-generator/rich-text/rich-text.generator.js';

function makeConfig({
  mode = 'fullstack',
  architecture = 'cqrs-mediatr',
  presentation = 'controllers',
  orm = 'efcore',
  authentication = 'identity-jwt',
  frontendLibrary = 'react',
  frontendFramework = 'next',
  frontendState = 'redux',
  modules = {},
} = {}) {
  const backendEnabled = mode !== 'frontend-only';
  const frontendEnabled = mode !== 'backend-only';
  const manifest = {
    projectName: 'AcmeApp',
    mode,
    paths: {
      backend: backendEnabled ? (frontendEnabled ? 'Backend' : '.') : null,
      frontend: frontendEnabled ? (backendEnabled ? 'Frontend' : '.') : null,
    },
    backend: backendEnabled
      ? {
          enabled: true,
          architecture,
          presentation,
          orm,
          database: 'sqlserver',
          mapping: 'manual',
          authentication,
        }
      : { enabled: false },
    frontend: frontendEnabled
      ? {
          enabled: true,
          library: frontendLibrary,
          framework: frontendLibrary === 'react' ? frontendFramework : null,
          state: frontendState,
        }
      : { enabled: false },
    modules,
  };
  setModuleManifestContext(manifest);
  return {
    projectName: 'AcmeApp',
    manifest,
    frontendStrategy: frontendEnabled
      ? {
          library: frontendLibrary,
          framework: frontendLibrary === 'react' ? frontendFramework : null,
        }
      : { library: null, framework: null },
  };
}

function normalizedPaths(plan) {
  return (plan.files ?? []).map((f) => f.relativePath.replace(/\\/g, '/'));
}

function allContent(plan) {
  return (plan.files ?? []).map((f) => f.contents).join('\n');
}

test('validateModuleCompatibility rejects unsupported combinations clearly before writing files', () => {
  // Backend-only rejects rich-text and dashboard
  const backendOnly = makeConfig({ mode: 'backend-only' }).manifest;
  assert.equal(validateModuleCompatibility('rich-text', backendOnly).compatible, false);
  assert.match(validateModuleCompatibility('rich-text', backendOnly).reason, /requires a frontend project/i);
  assert.equal(validateModuleCompatibility('permissions', backendOnly).compatible, true);
  assert.equal(validateModuleCompatibility('users', backendOnly).compatible, true);
  assert.equal(validateModuleCompatibility('notifications', backendOnly).compatible, true);
  assert.equal(validateModuleCompatibility('audit', backendOnly).compatible, true);
  assert.equal(validateModuleCompatibility('localization', backendOnly).compatible, true);

  // Frontend-only rejects backend modules, allows rich-text
  const frontendOnly = makeConfig({ mode: 'frontend-only' }).manifest;
  for (const id of ['permissions', 'users', 'notifications', 'audit', 'localization']) {
    const res = validateModuleCompatibility(id, frontendOnly);
    assert.equal(res.compatible, false, `${id} should be rejected on frontend-only`);
    assert.match(res.reason, /requires a backend project/i);
  }
  assert.equal(validateModuleCompatibility('rich-text', frontendOnly).compatible, true);

  // MVC and Razor Pages reject API-only modules (users, notifications, audit, localization), allow permissions
  for (const pres of ['mvc', 'razor-pages']) {
    const webManifest = makeConfig({ mode: 'backend-only', presentation: pres, authentication: 'identity' }).manifest;
    for (const id of ['users', 'notifications', 'audit', 'localization']) {
      const res = validateModuleCompatibility(id, webManifest);
      assert.equal(res.compatible, false, `${id} should be rejected on ${pres}`);
      assert.match(res.reason, /Web API backend presentation/i);
    }
    assert.equal(validateModuleCompatibility('permissions', webManifest).compatible, true);
  }

  // Angular with state === 'none' rejects NgRx-backed modules (auth, users, notifications, audit), allows permissions, localization, rich-text
  const angularNone = makeConfig({
    mode: 'fullstack',
    frontendLibrary: 'angular',
    frontendState: 'none',
  }).manifest;
  for (const id of ['auth', 'users', 'notifications', 'audit']) {
    const res = validateModuleCompatibility(id, angularNone);
    assert.equal(res.compatible, false, `${id} should be rejected on Angular state=none`);
    assert.match(res.reason, /NgRx state management/i);
  }
  assert.equal(validateModuleCompatibility('localization', angularNone).compatible, true);
  assert.equal(validateModuleCompatibility('rich-text', angularNone).compatible, true);

  // Dapper-only rejects EF Core modules
  const dapperOnly = makeConfig({ mode: 'backend-only', orm: 'dapper', authentication: 'none' }).manifest;
  for (const id of ['permissions', 'users', 'notifications', 'audit', 'localization']) {
    const res = validateModuleCompatibility(id, dapperOnly);
    assert.equal(res.compatible, false, `${id} should be rejected on Dapper-only`);
    assert.match(res.reason, /EF Core/i);
  }
});

test('permissions module fixes DI namespace and adapts presentation folder for API vs Web', () => {
  const apiPlan = planPermissionsModule(makeConfig({ mode: 'backend-only', presentation: 'minimal-api' }));
  const diFile = apiPlan.files.find((f) => f.relativePath.includes('PermissionsServiceExtensions.cs'));
  assert.ok(diFile);
  assert.match(diFile.contents, /using AcmeApp\.Infrastructure\.Authorization\.Services;/);
  assert.doesNotMatch(diFile.contents, /using AcmeApp\.Infrastructure\.Permissions;/);
  assert.ok(normalizedPaths(apiPlan).some((p) => p.endsWith('API/Authorization/PermissionPolicyProvider.cs')));
  assert.ok(normalizedPaths(apiPlan).some((p) => p.endsWith('Infrastructure/Seeders/Identity/RolePermissionSeeder.cs')));
  assert.ok(!normalizedPaths(apiPlan).some((p) => p.endsWith('Infrastructure/Seeders/Identity/PermissionSeeder.cs')));

  const mvcPlan = planPermissionsModule(
    makeConfig({ mode: 'backend-only', presentation: 'mvc', authentication: 'identity' }),
  );
  const mvcPaths = normalizedPaths(mvcPlan);
  assert.ok(mvcPaths.some((p) => p.endsWith('Web/Authorization/PermissionPolicyProvider.cs')));
  assert.ok(mvcPaths.some((p) => p.endsWith('Web/Attributes/HasPermissionAttribute.cs')));
  assert.ok(!mvcPaths.some((p) => p.startsWith('API/') || p.includes('/API/')));
});

test('users module supports Services + Minimal API and fixes DI & attribute namespaces', () => {
  const cfg = makeConfig({
    mode: 'backend-only',
    architecture: 'services',
    presentation: 'minimal-api',
  });
  const plan = planUsersModule(cfg);
  const paths = normalizedPaths(plan);
  const joined = allContent(plan);

  // No Controllers, no MediatR, no frontend files
  assert.ok(!paths.some((p) => p.includes('API/Controllers')));
  assert.ok(paths.some((p) => p.endsWith('API/Endpoints/Users/UserEndpoints.cs')));
  assert.ok(paths.some((p) => p.endsWith('Application/Modules/Users/Services/UsersService.cs')));
  assert.doesNotMatch(joined, /using MediatR;/);
  assert.doesNotMatch(joined, /ISender/);
  assert.ok(!paths.some((p) => p.includes('src/modules/users')));

  // Fixed DI namespace
  const diFile = plan.files.find((f) => f.relativePath.includes('UsersServiceExtensions.cs'));
  assert.match(diFile.contents, /using AcmeApp\.Infrastructure\.Identity\.Services;/);
  assert.doesNotMatch(diFile.contents, /using AcmeApp\.Infrastructure\.Identity;/);

  // Program.cs + ApplicationServiceExtensions.cs updates present and idempotent
  const progUpdate = plan.registryUpdates.find((u) => u.relativePath.replace(/\\/g, '/').endsWith('API/Program.cs'));
  assert.ok(progUpdate);
  const patchedOnce = progUpdate.update('app.Run();\n');
  assert.match(patchedOnce, /app\.MapUserEndpoints\(\);/);
  assert.equal(progUpdate.update(patchedOnce), patchedOnce);

  const appDiUpdate = plan.registryUpdates.find((u) =>
    u.relativePath.replace(/\\/g, '/').endsWith('ApplicationServiceExtensions.cs'),
  );
  assert.ok(appDiUpdate);

  // Controllers variant includes API.Attributes using
  const ctrlPlan = planUsersModule(
    makeConfig({ mode: 'backend-only', architecture: 'cqrs-mediatr', presentation: 'controllers' }),
  );
  const ctrlFile = ctrlPlan.files.find((f) => f.relativePath.includes('UsersController.cs'));
  assert.ok(ctrlFile);
  assert.match(ctrlFile.contents, /using AcmeApp\.API\.Attributes;/);
});

test('notifications module fixes DI & ICurrentUser namespaces and supports Services + Minimal API', () => {
  const cqrsPlan = planNotificationsModule(
    makeConfig({ mode: 'backend-only', architecture: 'cqrs-mediatr', presentation: 'controllers' }),
  );
  const cqrsContent = allContent(cqrsPlan);
  assert.doesNotMatch(cqrsContent, /using AcmeApp\.Application\.Abstractions;/);
  assert.match(cqrsContent, /using AcmeApp\.Application\.Abstractions\.Identity;/);

  const diFile = cqrsPlan.files.find((f) => f.relativePath.includes('NotificationsServiceExtensions.cs'));
  assert.match(diFile.contents, /using AcmeApp\.Infrastructure\.Notifications\.Services;/);
  assert.doesNotMatch(diFile.contents, /using AcmeApp\.Infrastructure\.Notifications;/);

  const svcMinPlan = planNotificationsModule(
    makeConfig({ mode: 'backend-only', architecture: 'services', presentation: 'minimal-api' }),
  );
  const paths = normalizedPaths(svcMinPlan);
  const content = allContent(svcMinPlan);
  assert.ok(!paths.some((p) => p.includes('API/Controllers')));
  assert.ok(paths.some((p) => p.endsWith('API/Endpoints/Notifications/NotificationEndpoints.cs')));
  assert.ok(paths.some((p) => p.endsWith('Application/Modules/Notifications/Services/NotificationsService.cs')));
  assert.doesNotMatch(content, /using MediatR;/);
  assert.doesNotMatch(content, /ISender/);
});

test('audit module fixes ICurrentUser namespace, supports Services + Minimal API, and works without auth', async () => {
  const svcMinNoAuth = await planAuditModule(
    makeConfig({
      mode: 'backend-only',
      architecture: 'services',
      presentation: 'minimal-api',
      authentication: 'none',
    }),
  );
  const paths = normalizedPaths(svcMinNoAuth);
  const content = allContent(svcMinNoAuth);

  assert.ok(!paths.some((p) => p.includes('API/Controllers')));
  assert.ok(paths.some((p) => p.endsWith('API/Endpoints/AuditLogs/AuditLogEndpoints.cs')));
  assert.ok(paths.some((p) => p.endsWith('Application/Modules/AuditLogs/Services/AuditLogsService.cs')));
  assert.doesNotMatch(content, /using MediatR;/);
  assert.doesNotMatch(content, /using AcmeApp\.Application\.Abstractions;/);
  assert.doesNotMatch(content, /System\.IdentityModel\.Tokens\.Jwt/);
  assert.match(content, /using AcmeApp\.Application\.Abstractions\.Identity;/);
  assert.match(content, /ICurrentUser\? currentUser = null/);
  assert.doesNotMatch(content, /RequireAuthorization/);

  const authCtrl = await planAuditModule(
    makeConfig({
      mode: 'backend-only',
      architecture: 'cqrs-mediatr',
      presentation: 'controllers',
      authentication: 'identity-jwt',
    }),
  );
  const ctrlFile = authCtrl.files.find((f) => f.relativePath.includes('AuditLogsController.cs'));
  assert.match(ctrlFile.contents, /using AcmeApp\.API\.Attributes;/);
  assert.match(ctrlFile.contents, /\[HasPermission\(PermissionConstants\.AuditView\)\]/);
});

test('users, notifications, and audit respect React Zustand and state=none without emitting Redux code', async () => {
  for (const stateMode of ['zustand', 'none']) {
    const cfg = makeConfig({
      mode: 'fullstack',
      frontendLibrary: 'react',
      frontendFramework: 'vite',
      frontendState: stateMode,
    });

    const plans = [
      planUsersModule(cfg),
      planNotificationsModule(cfg),
      await planAuditModule(cfg),
    ];

    for (const plan of plans) {
      const paths = normalizedPaths(plan);
      const content = allContent(plan);
      assert.doesNotMatch(content, /@reduxjs\/toolkit/, `${plan.id} (${stateMode}) must not import @reduxjs/toolkit`);
      assert.doesNotMatch(content, /@\/store\/hooks/, `${plan.id} (${stateMode}) must not import @/store/hooks`);
      assert.ok(
        !plan.registryUpdates.some((u) => u.relativePath.includes('generated-reducers.ts')),
        `${plan.id} (${stateMode}) must not update generated-reducers.ts`,
      );
      if (stateMode === 'zustand') {
        assert.ok(paths.some((p) => p.includes('/store/use')), `${plan.id} (zustand) should emit a Zustand store`);
      } else {
        assert.ok(!paths.some((p) => p.includes('/store/')), `${plan.id} (none) should not emit a store file`);
      }
    }
  }
});

test('rich-text emits zero C# files or DI registrations on frontend-only projects and includes backend on fullstack', () => {
  const feOnlyPlan = planRichTextModule(
    makeConfig({ mode: 'frontend-only', frontendLibrary: 'react', frontendFramework: 'vite', frontendState: 'none' }),
  );
  const fePaths = normalizedPaths(feOnlyPlan);
  assert.ok(!fePaths.some((p) => p.endsWith('.cs')), 'frontend-only rich-text must never emit .cs files');
  assert.equal(feOnlyPlan.registrations.length, 0);
  assert.ok(fePaths.some((p) => p.endsWith('RichTextEditor.tsx')));
  assert.ok(fePaths.some((p) => p.endsWith('RichTextRenderer.tsx')));

  const fsPlan = planRichTextModule(
    makeConfig({ mode: 'fullstack', frontendLibrary: 'react', frontendFramework: 'next' }),
  );
  const fsPaths = normalizedPaths(fsPlan);
  assert.ok(fsPaths.some((p) => p.endsWith('IContentDocumentProcessor.cs')));
  assert.ok(fsPaths.some((p) => p.endsWith('RichTextServiceExtensions.cs')));
  assert.equal(fsPlan.registrations.length, 1);
});

test('localization works identically on CQRS and Services with Controllers or Minimal API', () => {
  for (const arch of ['cqrs-mediatr', 'services']) {
    const minPlan = planLocalizationModule(
      makeConfig({ mode: 'backend-only', architecture: arch, presentation: 'minimal-api' }),
    );
    const minPaths = normalizedPaths(minPlan);
    assert.ok(minPaths.some((p) => p.endsWith('API/Endpoints/Languages/LanguageEndpoints.cs')));
    assert.ok(!minPaths.some((p) => p.includes('API/Controllers')));
    assert.doesNotMatch(allContent(minPlan), /using MediatR;/);
  }
});
