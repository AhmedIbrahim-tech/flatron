import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  MODULES,
  MODULE_GENERATOR_VERSION,
  listModuleIds,
  moduleManifestKey,
  isModuleEnabled,
  getMissingDependencies,
  resolveModuleInstallOrder,
  normalizeModuleId,
  validateModuleCompatibility,
} from './module.registry.js';
import { confirm } from '@inquirer/prompts';
import {
  findProjectRoot,
  readManifest,
  writeManifest,
  resolveFrontendStrategy,
} from '../feature-generator/utils/manifest.js';
import { pathExists, writeFile, ensureDir } from '../utils/filesystem.js';
import { runCommand } from '../utils/command.js';
import { requireAuthorizationOnGeneratedEndpoints } from '../feature-generator/backend/authorization.js';
import { preserveBom } from '../feature-generator/backend/source-text.js';
import { createEfMigration, describeMigrationCommand, presentationProject } from '../utils/ef-migrations.js';
import { detectTargetFramework } from '../utils/dotnet.js';
import { buildDotnetAddPackageArgs } from '../utils/nuget-packages.js';
import { add as installNpmPackages } from '../utils/package-manager.js';
import { logger } from '../utils/logger.js';
import {
  planAuthBackend,
  planAuthRegistryUpdates,
  getAuthAppsettingsPatch,
  AUTH_BACKEND_ORCHESTRATION_NOTES,
  authBackendConflictPaths,
  resolveEffectiveAuthMode,
  isCookieAuthMode,
} from './auth/auth-backend.generator.js';
import { assertBackendCompatibility } from '../models/backend.js';
import { planAuthFrontend } from './auth/auth-frontend.generator.js';
import { patchProgramForAuth } from './auth/auth-program-patch.js';
import { planUsersModule } from './users/users.generator.js';
import { planPermissionsModule } from './permissions/permissions.generator.js';
import { planAuditModule, planProtectedAuditEndpoints } from './audit/audit.generator.js';
import { planNotificationsModule } from './notifications/notifications.generator.js';
import { planLocalizationModule } from './localization/localization.generator.js';
import { planRichTextModule } from './rich-text/rich-text.generator.js';
import { planDashboardModule } from './dashboard/dashboard.generator.js';
import { finalizePlan, setModuleManifestContext } from './modules-orchestrator-helpers.js';
import { getBackendDirectory, getFrontendDirectory } from '../utils/project-paths.js';
import { findUserFileConflicts, withProjectRollback } from '../utils/project-transaction.js';
import { applyFrontendLanguage } from './frontend-language.js';
import { upsertUsing } from '../utils/csharp-source.js';
import { upsertInfrastructureRegistration } from '../feature-generator/backend/clean-architecture.js';

const MIGRATION_NAMES = {
  auth: 'AddAuthentication',
  permissions: 'AddPermissions',
  audit: 'AddAuditTrail',
  notifications: 'AddNotifications',
  localization: 'AddLocalization',
  users: 'AddUsersModule',
  'rich-text': 'AddRichText',
  dashboard: 'AddDashboard',
};

export async function listModulesCli() {
  process.stdout.write('\nAvailable Modules:\n\n');
  for (const id of listModuleIds()) {
    const mod = MODULES[id];
    process.stdout.write(`  ${id.padEnd(16)} ${mod.description}\n`);
  }
  process.stdout.write('\n');
}

/**
 * @param {string} cwd
 */
export async function printModuleStatus(cwd) {
  const projectRoot = await findProjectRoot(cwd);
  if (!projectRoot) {
    throw new Error('This directory is not a Flatron project.');
  }
  const manifest = await readManifest(projectRoot);

  process.stdout.write('\nInstalled Modules:\n\n');
  for (const id of listModuleIds()) {
    const mod = MODULES[id];
    const key = moduleManifestKey(id);
    const entry = manifest.modules?.[key] ?? manifest.modules?.[id];
    const isInstalled = Boolean(entry?.enabled);
    const statusText = isInstalled
      ? entry?.version || MODULE_GENERATOR_VERSION
      : 'Not installed';
    process.stdout.write(`  ${mod.name.padEnd(18)} ${statusText}\n`);
  }
  process.stdout.write('\n');
}

/**
 * @param {object} options
 */
export async function generateModule(options) {
  const projectRoot =
    options.projectRoot ?? (await findProjectRoot(process.cwd()));
  if (!projectRoot) {
    throw new Error('This directory is not a Flatron project.');
  }

  const moduleId = normalizeModuleId(options.moduleName);
  if (!moduleId) {
    throw new Error(`Unknown module "${options.moduleName}".`);
  }

  const manifest = await readManifest(projectRoot);
  setModuleManifestContext(manifest);
  const frontendStrategy = resolveFrontendStrategy(manifest);
  const projectName = inferProjectName(projectRoot, manifest);

  // Validate module compatibility before installing
  const compat = validateModuleCompatibility(moduleId, manifest);
  if (!compat.compatible) {
    throw new Error(compat.reason);
  }

  if (isModuleEnabled(manifest, moduleId) && !options.force) {
    logger.info(`${MODULES[moduleId].name} is already enabled.`);
    logger.info('Pass --force to reinstall generator-owned module files.');
    return { skipped: true, reason: 'already-enabled', moduleId };
  }

  // Dependencies are installed too, so they must be compatible before anything is written.
  const missing = getMissingDependencies(manifest, moduleId);
  if (missing.length > 0) {
    const depNames = missing.map((id) => MODULES[id].name).join(', ');
    if (options.yes) {
      logger.info(
        `Auto-resolving dependencies for ${MODULES[moduleId].name}: installing ${depNames} first.`,
      );
    } else {
      const proceed = await confirm({
        message: `${MODULES[moduleId].name} requires ${depNames}. Enable required modules first?`,
        default: true,
      });
      if (!proceed) {
        logger.info('Module installation cancelled.');
        return { skipped: true, reason: 'missing-dependencies', moduleId, missing };
      }
    }
  }

  const installOrder = resolveModuleInstallOrder(moduleId).filter(
    (id) => !isModuleEnabled(manifest, id) || (id === moduleId && options.force),
  );

  /** @type {object[]} */
  const plans = [];
  for (const id of installOrder) {
    const plan = await planModule(id, {
      projectName,
      projectRoot,
      manifest,
      frontendStrategy,
      defaultRole: options.defaultRole ?? 'User',
      roles: options.roles ?? ['Admin', 'Editor', 'User'],
      dryRun: options.dryRun,
      force: options.force,
      packageManager: manifest.packageManager ?? 'npm',
    });
    if (id === 'auth' && isModuleEnabled(manifest, 'audit')) {
      plan.files.push(planProtectedAuditEndpoints({ projectName, manifest }));
    }
    plans.push(applyFrontendLanguage(plan, manifest));
  }

  const conflicts = options.force
    ? []
    : await findUserFileConflicts(projectRoot, plans.flatMap((plan) => plan.files ?? []));

  if (options.dryRun) {
    printDryRun(moduleId, plans, manifest, conflicts);
    return { dryRun: true, moduleId, plans, conflicts };
  }

  if (conflicts.length > 0) {
    throw new Error(
      `Installing ${MODULES[moduleId].name} would overwrite files you have changed:\n${conflicts
        .map((file) => `  - ${file}`)
        .join('\n')}\nNothing was changed. Move your edits elsewhere, or use --force to overwrite these files.`,
    );
  }

  await withProjectRollback(projectRoot, () =>
    applyModulePlans({ projectRoot, projectName, manifest, frontendStrategy, moduleId, plans, options }),
  );

  for (const plan of plans) {
    logger.success(`${MODULES[plan.id]?.name ?? plan.id} installed`);
    for (const warning of plan.warnings ?? []) {
      logger.warn(warning);
    }
  }

  if (!options.migration && MODULES[moduleId]?.changesDatabase) {
    const migrationName = MIGRATION_NAMES[moduleId] ?? `Add${pascal(moduleId)}`;
    logger.info(
      `Create the EF migration when ready: ${describeMigrationCommand(migrationName, manifest)} (run in the backend directory). Database update is never run automatically.`,
    );
  }

  logger.success(`${MODULES[moduleId].name} module is ready.`);

  return { moduleId, plans, manifest };
}

/**
 * @param {object} context
 */
async function applyModulePlans(context) {
  const { projectRoot, projectName, manifest, frontendStrategy, moduleId, plans, options } = context;

  /** @type {{ method: string, namespace: string }[]} */
  const allRegistrations = [];
  /** @type {string[]} */
  const allNotes = [];

  for (const plan of plans) {
    await writePlanFiles(projectRoot, plan, Boolean(options.force));
    await applyRegistryUpdates(projectRoot, plan);
    allRegistrations.push(...(plan.registrations ?? []));
    allNotes.push(...(plan.notes ?? []));

    if (plan.id === 'auth') {
      await applyAuthOrchestration(projectRoot, projectName, frontendStrategy, manifest);
    }

    if (plan.id === 'localization' && manifest?.backend?.enabled !== false) {
      await ensureInfraAspNetCoreFrameworkRef(projectRoot, manifest);
    }

    await installPlanPackages(projectRoot, plan, manifest.packageManager ?? 'npm', frontendStrategy, manifest);
    markModuleEnabled(manifest, plan.id);
  }

  if (manifest?.backend?.enabled !== false && manifest?.mode !== 'frontend-only' && allRegistrations.length > 0) {
    await syncInfrastructureRegistrations(projectRoot, projectName, allRegistrations, manifest);
  }
  // Each module records its own version. This one belongs to the CLI that created the project.
  manifest.generatorVersion = manifest.generatorVersion ?? MODULE_GENERATOR_VERSION;
  await writeManifest(projectRoot, manifest);

  if (options.migration) {
    if (manifest?.backend?.enabled === false || !plans.some((plan) => MODULES[plan.id]?.changesDatabase)) {
      logger.info(`No EF migration was created because ${MODULES[moduleId].name} does not change the database.`);
    } else {
      await createEfMigration(
        projectRoot,
        manifest,
        MIGRATION_NAMES[moduleId] ?? `Add${pascal(moduleId)}`,
      );
    }
  }

  if (options.verbose) {
    for (const note of allNotes) {
      logger.info(note);
    }
  }
}

/**
 * Install multiple modules (used by project creation).
 * @param {object} options
 */
export async function installEnabledModules(options) {
  const { projectRoot, moduleIds, yes = true } = options;
  for (const id of moduleIds) {
    if (!id) continue;
    await generateModule({
      projectRoot,
      moduleName: id,
      yes,
      defaultRole: options.defaultRole,
      roles: options.roles,
      migration: false,
      force: false,
    });
  }
}

/**
 * @param {import('./module.registry.js').ModuleId} moduleId
 * @param {object} config
 */
async function planModule(moduleId, config) {
  if (config.manifest) {
    setModuleManifestContext(config.manifest);
  }
  switch (moduleId) {
    case 'auth':
      return planAuthCombined(config);
    case 'users':
      return planUsersModule(config);
    case 'permissions':
      return planPermissionsModule(config);
    case 'audit':
      return planAuditModule(config);
    case 'notifications':
      return planNotificationsModule(config);
    case 'localization':
      return planLocalizationModule(config);
    case 'rich-text':
      return planRichTextModule(config);
    case 'dashboard':
      return planDashboardModule(config);
    default:
      throw new Error(`No planner for module "${moduleId}".`);
  }
}

/**
 * @param {object} config
 */
function planAuthCombined(config) {
  const orm = config.manifest?.backend?.orm ?? 'efcore';
  const effectiveAuthMode = resolveEffectiveAuthMode(config.manifest);
  assertBackendCompatibility({
    orm,
    presentation: config.manifest?.backend?.presentation,
    authentication: effectiveAuthMode,
  });
  if (orm === 'dapper') {
    throw new Error(
      'Cannot install Authentication on a Dapper-only project. Identity requires EF Core. Use --orm efcore or --orm efcore-dapper.',
    );
  }

  // The Permissions module owns the database-backed handler once it is installed.
  const backendFiles = planAuthBackend(config).filter(
    (file) =>
      !isModuleEnabled(config.manifest, 'permissions') ||
      path.basename(file.relativePath) !== 'PermissionAuthorizationHandler.cs',
  );
  const frontend = config.frontendStrategy?.library
    ? planAuthFrontend(config)
    : { files: [], registryUpdates: [] };

  return finalizePlan({
    id: 'auth',
    requires: [],
    files: [...backendFiles, ...(frontend.files ?? [])],
    registryUpdates: [
      ...planAuthRegistryUpdates(config),
      ...(frontend.registryUpdates ?? []),
    ],
    registrations: [],
    packages: {
      backend: MODULES.auth.packages?.backend ?? [],
      react: [],
      angular: [],
    },
    notes: AUTH_BACKEND_ORCHESTRATION_NOTES,
    warnings: frontend.notes ?? [],
  });
}

/**
 * @param {string} projectRoot
 * @param {object} plan
 * @param {boolean} force
 */
async function writePlanFiles(projectRoot, plan, force) {
  for (const file of plan.files ?? []) {
    const absolute = path.join(projectRoot, file.relativePath);
    const mode = file.writeMode ?? 'create';

    if (mode === 'ifMissing' && (await pathExists(absolute)) && !force) {
      continue;
    }

    await writeFile(absolute, file.contents);
  }
}

/**
 * @param {string} projectRoot
 * @param {object} plan
 */
async function applyRegistryUpdates(projectRoot, plan) {
  for (const update of plan.registryUpdates ?? []) {
    const absolute = path.join(projectRoot, update.relativePath);
    let existing = '';
    if (await pathExists(absolute)) {
      existing = await fs.readFile(absolute, 'utf8');
    } else {
      await ensureDir(path.dirname(absolute));
    }
    const next = preserveBom(update.update)(existing);
    await writeFile(absolute, next);
  }
}

/**
 * @param {string} projectRoot
 * @param {string} projectName
 * @param {{ library?: string|null, framework?: string|null }} frontendStrategy
 * @param {object} [manifest]
 */
async function applyAuthOrchestration(projectRoot, projectName, frontendStrategy, manifest) {
  await patchIdentityDbContext(projectRoot, projectName, manifest);
  await patchPresentationAuthDi(projectRoot, projectName, manifest);
  await patchProgramCs(projectRoot, projectName, manifest);
  await protectAppHub(projectRoot, manifest);
  const protectedFiles = await requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest);
  if (protectedFiles.length > 0) {
    logger.info(`Existing endpoints now require sign-in:\n${protectedFiles.map((file) => `  - ${file}`).join('\n')}`);
  }
  const publicFeatures = Object.values(manifest?.features ?? {}).filter((feature) => feature.publicRead);
  if (publicFeatures.length > 0) {
    logger.info(
      `Visitors can still read these public features: ${publicFeatures.map((feature) => feature.plural).join(', ')}. Changing their data requires sign-in.`,
    );
  }
  await mergeAuthAppsettings(projectRoot, frontendStrategy, manifest);
  await ensureAuthPackages(projectRoot, manifest);
  await ensureCorsAllowCredentials(projectRoot, frontendStrategy, manifest);
}

/**
 * The starter hub lets a caller broadcast to every connection, so it must not stay
 * anonymous once the project has authentication.
 *
 * @param {string} projectRoot
 * @param {object} [manifest]
 */
async function protectAppHub(projectRoot, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const hubPath = path.join(backendDir, presentationProject(manifest), 'Hubs', 'AppHub.cs');
  if (!(await pathExists(hubPath))) {
    return;
  }
  const contents = await fs.readFile(hubPath, 'utf8');
  if (/\[(Authorize|AllowAnonymous)/.test(contents)) {
    return;
  }
  const updated = contents.replace(/^public (?:sealed )?class AppHub\b/m, '[Authorize]\n$&');
  if (updated !== contents) {
    await writeFile(hubPath, upsertUsing(updated, 'using Microsoft.AspNetCore.Authorization;'));
  }
}

/**
 * Idempotently ensure presentation-layer auth/authorization services are registered
 * in ApiServiceExtensions.cs or WebServiceExtensions.cs (needed when installing the
 * Auth module onto a project originally scaffolded with `--auth none`).
 *
 * @param {string} projectRoot
 * @param {string} projectName
 * @param {object} [manifest]
 */
async function patchPresentationAuthDi(projectRoot, projectName, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWeb ? 'Web' : 'API';
  const diFileName = isWeb ? 'WebServiceExtensions.cs' : 'ApiServiceExtensions.cs';
  const diPath = path.join(backendDir, presentationFolder, 'DependencyInjection', diFileName);
  if (!(await pathExists(diPath))) {
    return;
  }

  const effectiveAuthMode = resolveEffectiveAuthMode(manifest);
  const isJwt = !isCookieAuthMode(effectiveAuthMode);

  const requiredUsings = [
    'using Microsoft.AspNetCore.Authorization;',
    `using ${projectName}.Application.Abstractions.Identity;`,
    `using ${projectName}.${presentationFolder}.Authorization;`,
    `using ${projectName}.${presentationFolder}.Services;`,
    ...(isJwt
      ? [
          `using ${projectName}.Application.Abstractions.Authentication;`,
          `using ${projectName}.${presentationFolder}.Authentication.Services;`,
          `using ${projectName}.${presentationFolder}.Authentication.Options;`,
        ]
      : []),
  ];

  const requiredStatements = [
    'services.AddHttpContextAccessor();',
    'services.AddScoped<ICurrentUser, CurrentUserService>();',
    ...(isJwt
      ? [
          'services.Configure<RefreshTokenCookieOptions>(configuration.GetSection(RefreshTokenCookieOptions.SectionName));',
          'services.AddScoped<IRefreshTokenCookieManager, RefreshTokenCookieManager>();',
          'services.AddScoped<IAuthCookieService, AuthCookieService>();',
        ]
      : []),
    'services.AddAuthorization();',
    'services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();',
    'services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();',
  ];

  let contents = await fs.readFile(diPath, 'utf8');
  const original = contents;

  for (const usingLine of requiredUsings) {
    contents = upsertUsing(contents, usingLine);
  }

  const missingStatements = requiredStatements.filter((stmt) => !contents.includes(stmt));
  if (missingStatements.length > 0 && /return\s+services\s*;/.test(contents)) {
    const block = missingStatements.map((stmt) => `        ${stmt}`).join('\n');
    contents = contents.replace(
      /^([ \t]*)return\s+services\s*;/m,
      `${block}\n\n$1return services;`,
    );
  }

  if (contents !== original) {
    await writeFile(diPath, contents);
    logger.success(`${diFileName} updated with authentication services`);
  }
}

/**
 * @param {string} projectRoot
 * @param {string} projectName
 * @param {object} [manifest]
 */
async function patchIdentityDbContext(projectRoot, projectName, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const dbContextPath = path.join(
    backendDir,
    'Infrastructure',
    'Persistence',
    'ApplicationDbContext.cs',
  );
  if (!(await pathExists(dbContextPath))) {
    logger.info('ApplicationDbContext.cs not found — skip Identity base class patch.');
    return;
  }

  let contents = await fs.readFile(dbContextPath, 'utf8');
  if (contents.includes('IdentityDbContext<')) {
    return;
  }

  if (!contents.includes(`using ${projectName}.Infrastructure.Identity.Entities;`)) {
    contents = contents.replace(
      /(using .+;\r?\n)(?!using)/,
      `$1using ${projectName}.Infrastructure.Identity.Entities;\nusing Microsoft.AspNetCore.Identity.EntityFrameworkCore;\n`,
    );
  } else if (!contents.includes('Microsoft.AspNetCore.Identity.EntityFrameworkCore')) {
    contents = `using Microsoft.AspNetCore.Identity.EntityFrameworkCore;\n${contents}`;
  }

  contents = contents.replace(
    /public (?:partial )?class ApplicationDbContext\s*:\s*DbContext\s*,\s*IApplicationDbContext/,
    'public class ApplicationDbContext : IdentityDbContext<ApplicationUser, ApplicationRole, Guid>, IApplicationDbContext',
  );

  await writeFile(dbContextPath, contents);
  logger.success('ApplicationDbContext upgraded to IdentityDbContext');
}

/**
 * @param {string} projectRoot
 * @param {object} [manifest]
 */
async function patchProgramCs(projectRoot, projectName, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWeb ? 'Web' : 'API';
  const programPath = path.join(backendDir, presentationFolder, 'Program.cs');
  if (!(await pathExists(programPath))) {
    return;
  }
  const existing = await fs.readFile(programPath, 'utf8');
  const result = patchProgramForAuth(existing);
  if (presentation === 'minimal-api') {
    const resolvedProjectName = projectName ?? manifest?.projectName ?? manifest?.displayName ?? manifest?.name ?? 'App';
    const authEndpointsUsing = `using ${resolvedProjectName}.API.Endpoints.Authentication;`;
    if (!result.contents.includes(authEndpointsUsing)) {
      result.contents = `${authEndpointsUsing}\n${result.contents}`;
      result.changed = true;
    }
    if (!result.contents.includes('MapAuthenticationEndpoints()')) {
      result.contents = result.contents.replace(/app\.Run\(\);/, 'app.MapAuthenticationEndpoints();\napp.Run();');
      result.changed = true;
    }
  }
  if (!isWeb && !result.contents.includes('TrustedOriginMiddleware')) {
    result.contents = result.contents.replace(
      /^([ \t]*)app\.UseAuthentication\(\);/m,
      `$1app.UseMiddleware<${projectName}.API.Middleware.TrustedOriginMiddleware>();\n$&`,
    );
    result.changed = true;
  }
  if (result.changed) {
    await writeFile(programPath, result.contents);
    logger.success(`Program.cs patched (${result.applied.join(', ')})`);
  }
}

/**
 * @param {string} projectRoot
 * @param {{ library?: string|null, framework?: string|null }} frontendStrategy
 * @param {object} [manifest]
 */
async function mergeAuthAppsettings(projectRoot, frontendStrategy, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWeb ? 'Web' : 'API';
  const appsettingsPath = path.join(backendDir, presentationFolder, 'appsettings.json');
  const devPath = path.join(backendDir, presentationFolder, 'appsettings.Development.json');

  if (await pathExists(appsettingsPath)) {
    const current = JSON.parse(await fs.readFile(appsettingsPath, 'utf8'));
    const patched = deepMerge(current, getAuthAppsettingsPatch());
    const origin = defaultOrigin(frontendStrategy);
    patched.Cors = patched.Cors ?? {};
    patched.Cors.AllowedOrigins = patched.Cors.AllowedOrigins ?? [origin];
    patched.Cors.AllowCredentials = true;
    await writeFile(appsettingsPath, `${JSON.stringify(patched, null, 2)}\n`);
  }

  if (await pathExists(devPath)) {
    const current = JSON.parse(await fs.readFile(devPath, 'utf8'));
    const origin = defaultOrigin(frontendStrategy);
    const patch = {
      RefreshToken: {
        Secure: false,
        SameSite: 'Lax',
      },
      Cors: {
        AllowedOrigins: [origin],
        AllowCredentials: true,
      },
    };
    await writeFile(devPath, `${JSON.stringify(deepMerge(current, patch), null, 2)}\n`);
  } else {
    const origin = defaultOrigin(frontendStrategy);
    await writeFile(
      devPath,
      `${JSON.stringify(
        {
          RefreshToken: { Secure: false, SameSite: 'Lax' },
          Cors: { AllowedOrigins: [origin], AllowCredentials: true },
        },
        null,
        2,
      )}\n`,
    );
  }
}

/**
 * @param {{ library?: string|null, framework?: string|null }} frontendStrategy
 */
function defaultOrigin(frontendStrategy) {
  if (frontendStrategy?.library === 'angular') return 'http://localhost:4200';
  if (frontendStrategy?.framework === 'vite') return 'http://localhost:5173';
  return 'http://localhost:3000';
}

/**
 * Determine whether a `.csproj` XML string already declares a `<PackageReference>`
 * for the given package name.
 *
 * @param {string} xml
 * @param {string} packageName
 * @returns {boolean}
 */
export function csprojHasPackageReference(xml, packageName) {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<PackageReference\\s+[^>]*Include="${escaped}"`, 'i').test(xml);
}

/**
 * Resolve the NuGet packages required by the Auth module for each backend `.csproj`
 * based on the effective authentication mode and presentation layer.
 *
 * @param {string} backendDir
 * @param {object} [manifest]
 * @returns {{ project: string, packages: string[] }[]}
 */
export function getRequiredAuthPackages(backendDir, manifest) {
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWeb ? 'Web' : 'API';
  const effectiveAuthMode = resolveEffectiveAuthMode(manifest);
  const isJwt = !isCookieAuthMode(effectiveAuthMode);
  const infraCsproj = path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj');
  const presentationCsproj = path.join(backendDir, presentationFolder, `${presentationFolder}.csproj`);

  return [
    {
      project: infraCsproj,
      packages: [
        'Microsoft.AspNetCore.Identity.EntityFrameworkCore',
        ...(isJwt
          ? ['Microsoft.AspNetCore.Authentication.JwtBearer', 'System.IdentityModel.Tokens.Jwt']
          : []),
      ],
    },
    ...(isJwt && presentationFolder === 'API'
      ? [
          {
            project: presentationCsproj,
            packages: [
              'Microsoft.AspNetCore.Authentication.JwtBearer',
              'System.IdentityModel.Tokens.Jwt',
            ],
          },
        ]
      : []),
  ];
}

/**
 * @param {string} projectRoot
 * @param {object} [manifest]
 */
async function ensureAuthPackages(projectRoot, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const packages = getRequiredAuthPackages(backendDir, manifest);

  const targetFramework = detectTargetFramework(
    manifest?.backend?.targetFramework ?? manifest?.backend?.dotnet,
  );
  for (const entry of packages) {
    if (!(await pathExists(entry.project))) continue;
    for (const pkg of entry.packages) {
      const contents = await fs.readFile(entry.project, 'utf8');
      if (csprojHasPackageReference(contents, pkg)) continue;
      runCommand('dotnet', buildDotnetAddPackageArgs(entry.project, pkg, { targetFramework }), {
        cwd: backendDir,
        step: `Add ${pkg}`,
      });
    }
  }

  await ensureInfraAspNetCoreFrameworkRef(projectRoot, manifest);
}

/**
 * Idempotently add `<FrameworkReference Include="Microsoft.AspNetCore.App" />`
 * to Infrastructure.csproj for modules that reference ASP.NET Core types in
 * Infrastructure (e.g., Auth Identity/HttpContext, Localization CurrentLanguageContext).
 *
 * @param {string} projectRoot
 * @param {object} [manifest]
 */
async function ensureInfraAspNetCoreFrameworkRef(projectRoot, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const infraCsproj = path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj');
  if (await pathExists(infraCsproj)) {
    let contents = await fs.readFile(infraCsproj, 'utf8');
    if (!/<FrameworkReference\s+[^>]*Include="Microsoft\.AspNetCore\.App"/i.test(contents)) {
      // The shared framework already contains these, so explicit references raise NU1510.
      contents = contents.replace(
        /^[ \t]*<PackageReference\s+[^>]*Include="Microsoft\.Extensions\.(?:Configuration|DependencyInjection|Logging)\.Abstractions"[^>]*\/>\r?\n/gm,
        '',
      );
      contents = contents.replace(
        /<\/Project>/,
        `  <ItemGroup>\n    <FrameworkReference Include="Microsoft.AspNetCore.App" />\n  </ItemGroup>\n</Project>`,
      );
      await writeFile(infraCsproj, contents);
    }
  }
}

/**
 * @param {string} projectRoot
 * @param {{ library?: string|null, framework?: string|null }} frontendStrategy
 * @param {object} [manifest]
 */
async function ensureCorsAllowCredentials(projectRoot, frontendStrategy, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWeb ? 'Web' : 'API';
  const programPath = path.join(backendDir, presentationFolder, 'Program.cs');
  if (!(await pathExists(programPath))) return;
  let contents = await fs.readFile(programPath, 'utf8');
  if (contents.includes('AllowCredentials()')) return;

  if (contents.includes('AllowAnyOrigin()')) {
    contents = contents.replace(
      /policy\s*=>\s*policy[\s\S]*?AllowAnyOrigin\(\)[\s\S]*?;/,
      `policy =>
            {
                var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
                    ?? new[] { "${defaultOrigin(frontendStrategy)}" };
                policy.WithOrigins(origins)
                    .AllowAnyHeader()
                    .AllowAnyMethod()
                    .WithExposedHeaders("Content-Disposition")
                    .AllowCredentials();
            });`,
    );
    await writeFile(programPath, contents);
    logger.success('CORS updated for credentialed refresh cookies');
  }
}

/**
 * @param {string} projectRoot
 * @param {object} plan
 * @param {string} packageManager
 * @param {{ library?: string|null }} frontendStrategy
 * @param {object} [manifest]
 */
async function installPlanPackages(projectRoot, plan, packageManager, frontendStrategy, manifest) {
  const clientDir = getFrontendDirectory(projectRoot, manifest);
  if (!clientDir || !(await pathExists(clientDir))) return;

  const packages = [];
  if (frontendStrategy?.library === 'react') {
    packages.push(...(plan.packages?.react ?? []));
  }
  if (frontendStrategy?.library === 'angular') {
    packages.push(...(plan.packages?.angular ?? []));
  }

  if (packages.length === 0) return;
  installNpmPackages(packageManager, packages, {
    cwd: clientDir,
    step: `Install frontend packages for ${plan.id}`,
  });
}

/**
 * @param {string} projectRoot
 * @param {string} projectName
 * @param {{ method: string, namespace: string }[]} registrations
 * @param {object} [manifest]
 */
async function syncInfrastructureRegistrations(projectRoot, projectName, registrations, manifest) {
  const backendDir = getBackendDirectory(projectRoot, manifest) ?? projectRoot;
  const target = path.join(
    backendDir,
    'Infrastructure',
    'DependencyInjection',
    'InfrastructureServiceExtensions.cs',
  );

  const legacyFiles = [
    path.join(backendDir, 'Infrastructure', 'DependencyInjection.Generated.g.cs'),
    path.join(backendDir, 'Infrastructure', 'DependencyInjection.Modules.g.cs'),
  ];

  /** @type {{ method: string, namespace: string }[]} */
  const unique = [];
  const seen = new Set();

  let existing = '';
  if (await pathExists(target)) {
    existing = await fs.readFile(target, 'utf8');
    const methodMatches = [...existing.matchAll(/services\.(Add\w+Module)\s*\(/g)].map(
      (m) => m[1],
    );
    for (const method of methodMatches) {
      if (seen.has(method)) continue;
      seen.add(method);
      const fromPlan = registrations.find((r) => r.method === method);
      unique.push({
        method,
        namespace: fromPlan?.namespace ?? `${projectName}.Infrastructure.DependencyInjection`,
      });
    }
  }

  for (const legacy of legacyFiles) {
    if (!(await pathExists(legacy))) {
      continue;
    }
    const legacyContents = await fs.readFile(legacy, 'utf8');
    const methodMatches = [...legacyContents.matchAll(/services\.(Add\w+Module)\s*\(/g)].map(
      (m) => m[1],
    );
    for (const method of methodMatches) {
      if (seen.has(method)) continue;
      seen.add(method);
      const fromPlan = registrations.find((r) => r.method === method);
      unique.push({
        method,
        namespace: fromPlan?.namespace ?? `${projectName}.Infrastructure.DependencyInjection`,
      });
    }
    await fs.unlink(legacy);
  }

  for (const reg of registrations) {
    if (seen.has(reg.method)) continue;
    seen.add(reg.method);
    unique.push(reg);
  }

  if (!unique.length) {
    return;
  }

  let contents = existing;
  for (const reg of unique) {
    contents = upsertUsing(contents, `using ${reg.namespace};`);
    contents = upsertInfrastructureRegistration(
      contents,
      projectName,
      [],
      `        services.${reg.method}();`,
    );
  }

  await writeFile(target, contents);
}

/**
 * @param {object} manifest
 * @param {string} moduleId
 */
function markModuleEnabled(manifest, moduleId) {
  manifest.modules = manifest.modules ?? {};
  const key = moduleManifestKey(moduleId);
  manifest.modules[key] = {
    enabled: true,
    version: MODULE_GENERATOR_VERSION,
  };

  if (moduleId === 'auth' && manifest.backend?.enabled !== false) {
    manifest.backend = manifest.backend ?? { enabled: true };
    if (!manifest.backend.authentication || manifest.backend.authentication === 'none') {
      manifest.backend.authentication = resolveEffectiveAuthMode(manifest);
    }
  }
}

/**
 * @param {string} moduleId
 * @param {object[]} plans
 * @param {object} manifest
 * @param {string[]} [conflicts]
 */
function printDryRun(moduleId, plans, manifest, conflicts = []) {
  process.stdout.write(`\nDry run for module: ${moduleId}\n`);
  process.stdout.write(`Generator version: ${MODULE_GENERATOR_VERSION}\n\n`);

  for (const plan of plans) {
    process.stdout.write(`## ${plan.id}\n`);
    process.stdout.write(`Files: ${plan.files?.length ?? 0}\n`);
    for (const file of plan.files ?? []) {
      process.stdout.write(`  + ${file.relativePath}${file.writeMode ? ` (${file.writeMode})` : ''}\n`);
    }
    if (plan.registryUpdates?.length) {
      process.stdout.write('Registry updates:\n');
      for (const update of plan.registryUpdates) {
        process.stdout.write(`  ~ ${update.relativePath}\n`);
      }
    }
    if (plan.registrations?.length) {
      process.stdout.write('DI registrations:\n');
      for (const reg of plan.registrations) {
        process.stdout.write(`  * ${reg.method}()\n`);
      }
    }
    if (plan.packages?.backend?.length) {
      process.stdout.write(`Backend packages: ${plan.packages.backend.join(', ')}\n`);
    }
    if (plan.packages?.react?.length) {
      process.stdout.write(`React packages: ${plan.packages.react.join(', ')}\n`);
    }
    if (plan.notes?.length) {
      process.stdout.write('Notes:\n');
      for (const note of plan.notes) {
        process.stdout.write(`  - ${note}\n`);
      }
    }
    process.stdout.write('\n');
  }

  process.stdout.write('Manifest changes:\n');
  for (const plan of plans) {
    process.stdout.write(
      `  modules.${moduleManifestKey(plan.id)} = { enabled: true, version: "${MODULE_GENERATOR_VERSION}" }\n`,
    );
  }
  if (manifest?.backend?.enabled !== false && plans.some((plan) => MODULES[plan.id]?.changesDatabase)) {
    process.stdout.write(
      `\nRecommended migration: ${MIGRATION_NAMES[moduleId] ?? `Add${pascal(moduleId)}`}\n`,
    );
  }
  if (conflicts.length > 0) {
    process.stdout.write('\nFiles you have changed that this would overwrite (requires --force):\n');
    for (const file of conflicts) {
      process.stdout.write(`  ! ${file}\n`);
    }
  }
  process.stdout.write('(No filesystem changes were made.)\n');
}

/**
 * @param {string} projectRoot
 * @param {object} manifest
 */
function inferProjectName(projectRoot, manifest) {
  if (manifest.projectName) return manifest.projectName;
  const folder = path.basename(projectRoot);
  return folder.replace(/(^|[-_])(\w)/g, (_, __, c) => c.toUpperCase());
}

/**
 * @param {Record<string, unknown>} target
 * @param {Record<string, unknown>} source
 */
function deepMerge(target, source) {
  const result = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      result[key] = deepMerge(
        /** @type {Record<string, unknown>} */ (target[key]),
        /** @type {Record<string, unknown>} */ (value),
      );
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * @param {string} value
 */
function pascal(value) {
  return String(value)
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

export { findProjectRoot, authBackendConflictPaths };
