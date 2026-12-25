import { upsertContextDbSet } from '../../feature-generator/backend/clean-architecture.js';
import { assertBackendCompatibility, isCookieAuthMode } from '../../models/backend.js';
import {
  currentUserServiceSource,
  currentUserSource,
  modulePaths,
  routerUpdate,
} from '../modules-orchestrator-helpers.js';
import {
  renderAppPermissions,
  renderAppRoles,
  renderAuthResponseDto,
  renderAuthService,
  renderAuthTokens,
  renderGetMeHandler,
  renderGetMeQuery,
  renderIAuthCookieService,
  renderIAuthService,
  renderIEmailSender,
  renderIIdentityService,
  renderLoginCommand,
  renderLoginHandler,
  renderLoginRequestDto,
  renderLoginRequestValidator,
  renderLoginValidator,
  renderLogoutCommand,
  renderLogoutHandler,
  renderRefreshCommand,
  renderRefreshHandler,
  renderRegisterCommand,
  renderRegisterHandler,
  renderRegisterRequestDto,
  renderRegisterRequestValidator,
  renderRegisterValidator,
  renderUserInfoDto,
  toRoleConst,
} from './auth-application.generator.js';
import { mergeAppPermissions } from './auth-existing-files.js';
import {
  renderAdminUserSeeder,
  renderApplicationRole,
  renderApplicationUser,
  renderAuthApplicationBuilderExtensions,
  renderAuthCookieService,
  renderAuthDependencyInjection,
  renderDevelopmentEmailSender,
  renderIJwtTokenService,
  renderIRefreshTokenService,
  renderIdentityService,
  renderJwtOptions,
  renderJwtTokenService,
  renderPermissionSeeder,
  renderRefreshTokenConfiguration,
  renderRefreshTokenCookieManager,
  renderRefreshTokenCookieOptions,
  renderRefreshTokenEntity,
  renderRefreshTokenService,
  renderRoleSeeder,
  renderTrustedOriginMiddleware,
} from './auth-infrastructure.generator.js';
import {
  renderAuthController,
  renderHasPermissionAttribute,
  renderLoginViewModel,
  renderMinimalApiAuthEndpoints,
  renderMvcAccountController,
  renderPermissionAuthorizationHandler,
  renderPermissionPolicyProvider,
  renderPermissionRequirement,
  renderRazorLoginPageModel,
  renderRazorLogoutPageModel,
  renderRazorRegisterPageModel,
  renderRegisterViewModel,
} from './auth-presentation.generator.js';
import {
  renderAccessDenied,
  renderAccountLinks,
  renderLoginView,
  renderRazorLoginPage,
  renderRazorLogoutPage,
  renderRazorRegisterPage,
  renderRegisterView,
} from './auth-web-views.js';

const DEFAULT_ROLES = ['Admin', 'Editor', 'User'];

const DEFAULT_ROLE = 'User';

export const AUTH_BACKEND_ORCHESTRATION_NOTES = [
  'Change ApplicationDbContext base type from "DbContext" to "IdentityDbContext<ApplicationUser, ApplicationRole, Guid>" (keep the IApplicationDbContext interface and the existing OnModelCreating body — base.OnModelCreating configures Identity).',
  'Add "using <ProjectName>.Infrastructure.Identity;" to ApplicationDbContext.cs for the ApplicationUser/ApplicationRole types.',
  'Patch Program.cs via patchProgramForAuth() to register AddAuthModule and insert UseAuthentication/UseAuthorization before MapControllers.',
  'Merge getAuthAppsettingsPatch() into appsettings.json (and provide a Development override with Secure=false / SameSite=Lax if serving over http).',
  'Provide the JWT signing key out-of-band via the environment variable "Jwt__SigningKey" (never commit a production key).',
  'Ensure packages: Infrastructure references Microsoft.AspNetCore.Identity.EntityFrameworkCore, Microsoft.AspNetCore.Authentication.JwtBearer, System.IdentityModel.Tokens.Jwt and <FrameworkReference Include="Microsoft.AspNetCore.App" />; Application references Microsoft.AspNetCore.Authorization.',
  'Run an EF migration (e.g. AddAuthModule) to create the Identity + RefreshTokens tables.',
];

export function resolveEffectiveAuthMode(manifest, explicitAuthMode) {
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const configured = manifest?.backend?.authentication;

  if (configured && configured !== 'none') {
    return configured;
  }

  if (explicitAuthMode && explicitAuthMode !== 'none') {
    return explicitAuthMode;
  }

  return isWeb ? 'identity' : 'identity-jwt';
}

export function planAuthBackend(config) {
  const paths = modulePaths(config.manifest);
  const orm = config?.manifest?.backend?.orm ?? config?.orm ?? 'efcore';
  if (orm === 'dapper') {
    throw new Error(
      'Cannot generate Authentication for a Dapper-only project. Identity requires EF Core. Use --orm efcore or --orm efcore-dapper.',
    );
  }
  const architecture = config?.manifest?.backend?.architecture ?? config?.architecture ?? 'cqrs-mediatr';
  const presentation = config?.manifest?.backend?.presentation ?? config?.presentation ?? 'controllers';
  const authMode = resolveEffectiveAuthMode(
    config?.manifest ?? { backend: { presentation } },
    config?.authMode,
  );
  const isCookieAuth = isCookieAuthMode(authMode);
  const isJwt = !isCookieAuth;

  assertBackendCompatibility({
    orm,
    authentication: authMode,
    presentation,
  });

  const ns = requireProjectName(config);
  const defaultRole = normalizeRole(config?.defaultRole) || DEFAULT_ROLE;
  const roles = normalizeRoles(config?.roles, defaultRole);
  const ctx = {
    ns,
    roles,
    defaultRole,
    architecture,
    presentation,
    authMode,
    isCookieAuth,
    isJwt,
  };

  const files = [];

  const infraIdentity = (...segments) =>
    paths.infrastructure('Identity', ...segments);
  const infraAuth = (...segments) =>
    paths.infrastructure('Authentication', ...segments);
  const infraPersistence = (...segments) =>
    paths.infrastructure('Persistence', ...segments);
  const appAbstractions = (...segments) =>
    paths.application('Abstractions', ...segments);
  const appAuthz = (...segments) =>
    paths.application('Common', 'Authorization', ...segments);
  const appFeature = (...segments) =>
    paths.application('Features', 'Authentication', ...segments);
  const appModule = (...segments) =>
    paths.application('Modules', 'Authentication', ...segments);
  const api = (...segments) => paths.api(...segments);
  const web = (...segments) => paths.web(...segments);

  const isWebProject = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationTarget = isWebProject ? web : api;

  files.push(
    { relativePath: infraIdentity('Entities', 'ApplicationUser.cs'), contents: renderApplicationUser(ctx) },
    { relativePath: infraIdentity('Entities', 'ApplicationRole.cs'), contents: renderApplicationRole(ctx) },
    { relativePath: infraIdentity('Services', 'IdentityService.cs'), contents: renderIdentityService(ctx) },
  );

  if (isJwt) {
    files.push(
      { relativePath: infraAuth('Options', 'JwtOptions.cs'), contents: renderJwtOptions(ctx), writeMode: 'replace' },
      { relativePath: infraAuth('Services', 'IJwtTokenService.cs'), contents: renderIJwtTokenService(ctx) },
      { relativePath: infraAuth('Services', 'JwtTokenService.cs'), contents: renderJwtTokenService(ctx) },
      { relativePath: infraAuth('Services', 'IRefreshTokenService.cs'), contents: renderIRefreshTokenService(ctx) },
      { relativePath: infraAuth('Services', 'RefreshTokenService.cs'), contents: renderRefreshTokenService(ctx) },
    );
  }

  files.push(
    { relativePath: presentationTarget('Services', 'CurrentUserService.cs'), contents: currentUserServiceSource(ns, isWebProject ? 'Web' : 'API', true) },
    { relativePath: presentationTarget('Authorization', 'PermissionRequirement.cs'), contents: renderPermissionRequirement(ns, isWebProject ? 'Web' : 'API') },
    { relativePath: presentationTarget('Authorization', 'PermissionAuthorizationHandler.cs'), contents: renderPermissionAuthorizationHandler(ns, isWebProject ? 'Web' : 'API') },
    { relativePath: presentationTarget('Authorization', 'PermissionPolicyProvider.cs'), contents: renderPermissionPolicyProvider(ns, isWebProject ? 'Web' : 'API') },
    { relativePath: presentationTarget('Attributes', 'HasPermissionAttribute.cs'), contents: renderHasPermissionAttribute(ns, isWebProject ? 'Web' : 'API') },
  );

  if (isJwt) {
    files.push(
      { relativePath: presentationTarget('Authentication', 'Options', 'RefreshTokenCookieOptions.cs'), contents: renderRefreshTokenCookieOptions(ctx) },
      { relativePath: presentationTarget('Authentication', 'Services', 'RefreshTokenCookieManager.cs'), contents: renderRefreshTokenCookieManager(ctx) },
      { relativePath: presentationTarget('Authentication', 'Services', 'AuthCookieService.cs'), contents: renderAuthCookieService(ctx) },
    );
  }

  files.push(
    {
      relativePath: paths.infrastructure('Email', 'Services', 'DevelopmentEmailSender.cs'),
      contents: renderDevelopmentEmailSender(ctx),
    },
    {
      relativePath: paths.infrastructure('Seeders', 'Identity', 'RoleSeeder.cs'),
      contents: renderRoleSeeder(ctx),
    },
    {
      relativePath: paths.infrastructure('Seeders', 'Identity', 'PermissionSeeder.cs'),
      contents: renderPermissionSeeder(ctx),
    },
    {
      relativePath: paths.infrastructure('Seeders', 'Identity', 'AdminUserSeeder.cs'),
      contents: renderAdminUserSeeder(ctx),
    },
    {
      relativePath: paths.infrastructure('DependencyInjection', 'AuthenticationServiceExtensions.cs'),
      contents: renderAuthDependencyInjection(ctx),
    },
    {
      relativePath: paths.infrastructure('DependencyInjection', 'AuthApplicationBuilderExtensions.cs'),
      contents: renderAuthApplicationBuilderExtensions(ctx),
    },
  );

  if (!isWebProject) {
    files.push({
      relativePath: api('Middleware', 'TrustedOriginMiddleware.cs'),
      contents: renderTrustedOriginMiddleware(ctx),
    });
  }

  if (isJwt) {
    files.push(
      { relativePath: infraPersistence('Entities', 'RefreshToken.cs'), contents: renderRefreshTokenEntity(ctx) },
      { relativePath: infraPersistence('Configurations', 'RefreshTokenConfiguration.cs'), contents: renderRefreshTokenConfiguration(ctx) },
    );
  }

  files.push(
    { relativePath: appAbstractions('Identity', 'ICurrentUser.cs'), contents: currentUserSource(ns), writeMode: 'ifMissing' },
    { relativePath: appAbstractions('Email', 'IEmailSender.cs'), contents: renderIEmailSender(ctx), writeMode: 'ifMissing' },
    { relativePath: appAbstractions('Identity', 'IIdentityService.cs'), contents: renderIIdentityService(ctx) },
  );

  if (isJwt) {
    files.push(
      { relativePath: appAbstractions('Authentication', 'AuthTokens.cs'), contents: renderAuthTokens(ctx) },
      { relativePath: appAbstractions('Authentication', 'IAuthCookieService.cs'), contents: renderIAuthCookieService(ctx) },
    );
  }

  files.push(
    { relativePath: appAuthz('AppRoles.cs'), contents: renderAppRoles(ctx) },
    {
      relativePath: appAuthz('AppPermissions.cs'),
      contents: renderAppPermissions(ctx),
      merge: mergeAppPermissions({ projectName: ns, manifest: config.manifest }),
      manualStep: 'add a public static class PermissionConstants with an "All" list',
    },
  );

  if (architecture === 'services') {
    files.push(
      { relativePath: appModule('DTOs', 'UserInfoDto.cs'), contents: renderUserInfoDto(ctx) },
      ...(isJwt ? [{ relativePath: appModule('DTOs', 'AuthResponseDto.cs'), contents: renderAuthResponseDto(ctx) }] : []),
      { relativePath: appModule('DTOs', 'RegisterRequestDto.cs'), contents: renderRegisterRequestDto(ctx) },
      { relativePath: appModule('DTOs', 'LoginRequestDto.cs'), contents: renderLoginRequestDto(ctx) },
      { relativePath: appModule('Interfaces', 'IAuthService.cs'), contents: renderIAuthService(ctx) },
      { relativePath: appModule('Services', 'AuthService.cs'), contents: renderAuthService(ctx) },
      { relativePath: appModule('Validators', 'RegisterRequestValidator.cs'), contents: renderRegisterRequestValidator(ctx) },
      { relativePath: appModule('Validators', 'LoginRequestValidator.cs'), contents: renderLoginRequestValidator(ctx) },
    );
  } else {
    files.push(
      { relativePath: appFeature('DTOs', 'UserInfoDto.cs'), contents: renderUserInfoDto(ctx) },
      ...(isJwt ? [{ relativePath: appFeature('DTOs', 'AuthResponseDto.cs'), contents: renderAuthResponseDto(ctx) }] : []),
      { relativePath: appFeature('Commands', 'Register', 'RegisterCommand.cs'), contents: renderRegisterCommand(ctx) },
      { relativePath: appFeature('Commands', 'Register', 'RegisterCommandHandler.cs'), contents: renderRegisterHandler(ctx) },
      { relativePath: appFeature('Commands', 'Register', 'RegisterCommandValidator.cs'), contents: renderRegisterValidator(ctx) },
      { relativePath: appFeature('Commands', 'Login', 'LoginCommand.cs'), contents: renderLoginCommand(ctx) },
      { relativePath: appFeature('Commands', 'Login', 'LoginCommandHandler.cs'), contents: renderLoginHandler(ctx) },
      { relativePath: appFeature('Commands', 'Login', 'LoginCommandValidator.cs'), contents: renderLoginValidator(ctx) },
      ...(isJwt
        ? [
            { relativePath: appFeature('Commands', 'RefreshToken', 'RefreshTokenCommand.cs'), contents: renderRefreshCommand(ctx) },
            { relativePath: appFeature('Commands', 'RefreshToken', 'RefreshTokenCommandHandler.cs'), contents: renderRefreshHandler(ctx) },
          ]
        : []),
      { relativePath: appFeature('Commands', 'Logout', 'LogoutCommand.cs'), contents: renderLogoutCommand(ctx) },
      { relativePath: appFeature('Commands', 'Logout', 'LogoutCommandHandler.cs'), contents: renderLogoutHandler(ctx) },
      { relativePath: appFeature('Queries', 'GetMe', 'GetMeQuery.cs'), contents: renderGetMeQuery(ctx) },
      { relativePath: appFeature('Queries', 'GetMe', 'GetMeQueryHandler.cs'), contents: renderGetMeHandler(ctx) },
    );
  }

  if (presentation === 'controllers') {
    files.push({ relativePath: api('Controllers', 'AuthController.cs'), contents: renderAuthController(ctx) });
  } else if (presentation === 'minimal-api') {
    files.push({ relativePath: api('Endpoints', 'Authentication', 'AuthEndpoints.cs'), contents: renderMinimalApiAuthEndpoints(ctx) });
  } else if (presentation === 'mvc') {
    files.push(
      { relativePath: web('Controllers', 'AccountController.cs'), contents: renderMvcAccountController(ctx) },
      { relativePath: web('ViewModels', 'Account', 'LoginViewModel.cs'), contents: renderLoginViewModel(ctx) },
      { relativePath: web('ViewModels', 'Account', 'RegisterViewModel.cs'), contents: renderRegisterViewModel(ctx) },
      { relativePath: web('Views', 'Account', 'Login.cshtml'), contents: renderLoginView(ctx) },
      { relativePath: web('Views', 'Account', 'Register.cshtml'), contents: renderRegisterView(ctx) },
      { relativePath: web('Views', 'Account', 'AccessDenied.cshtml'), contents: renderAccessDenied({ isRazor: false }) },
      { relativePath: web('Views', 'Shared', '_AccountLinks.cshtml'), contents: renderAccountLinks() },
    );
  } else if (presentation === 'razor-pages') {
    files.push(
      { relativePath: web('Pages', 'Account', 'Login.cshtml'), contents: renderRazorLoginPage(ctx) },
      { relativePath: web('Pages', 'Account', 'Login.cshtml.cs'), contents: renderRazorLoginPageModel(ctx) },
      { relativePath: web('Pages', 'Account', 'Register.cshtml'), contents: renderRazorRegisterPage(ctx) },
      { relativePath: web('Pages', 'Account', 'Register.cshtml.cs'), contents: renderRazorRegisterPageModel(ctx) },
      { relativePath: web('Pages', 'Account', 'Logout.cshtml'), contents: renderRazorLogoutPage(ctx) },
      { relativePath: web('Pages', 'Account', 'AccessDenied.cshtml'), contents: renderAccessDenied({ isRazor: true }) },
      { relativePath: web('Pages', 'Shared', '_AccountLinks.cshtml'), contents: renderAccountLinks() },
      { relativePath: web('Pages', 'Account', 'Logout.cshtml.cs'), contents: renderRazorLogoutPageModel(ctx) },
    );
  }

  return files;
}

export function planAuthRegistryUpdates(config) {
  const paths = modulePaths(config.manifest);
  const ns = requireProjectName(config);
  const presentation = config?.manifest?.backend?.presentation ?? config?.presentation ?? 'controllers';
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const authMode = resolveEffectiveAuthMode(
    config?.manifest ?? { backend: { presentation } },
    config?.authMode,
  );
  const isJwt = !isCookieAuthMode(authMode);
  const updates = [];

  if (!isWeb) {
    updates.push(
      routerUpdate(config, 'Authentication', 'Auth', [
        { name: 'Root' },
        { name: 'Register', suffix: '/Register' },
        { name: 'Login', suffix: '/Login' },
        ...(isJwt ? [{ name: 'Refresh', suffix: '/Refresh' }] : []),
        { name: 'Logout', suffix: '/Logout' },
        { name: 'Me', suffix: '/Me' },
      ]),
    );
  }

  if (isJwt) {
    updates.push({
      relativePath: paths.infrastructure('Persistence', 'ApplicationDbContext.cs'),
      update: (existing) =>
        upsertContextDbSet(
          existing,
          ns,
          'RefreshToken',
          'RefreshTokens',
          `${ns}.Infrastructure.Persistence.Entities`,
        ),
    });
  }

  return updates;
}

export function getAuthAppsettingsPatch() {
  return {
    Jwt: {
      Issuer: 'fullstack-app',
      Audience: 'fullstack-app-client',
      SigningKey: '',
      AccessTokenMinutes: 15,
    },
    RefreshToken: {
      CookieName: 'refreshToken',
      Path: '/',
      HttpOnly: true,
      Secure: true,
      SameSite: 'None',
      Days: 7,
    },
    Auth: {
      SeedAdmin: {
        Enabled: false,
        Email: '',
        Password: '',
      },
    },
  };
}

function requireProjectName(config) {
  const name = config?.projectName;
  if (!name || typeof name !== 'string') {
    throw new Error('planAuthBackend requires config.projectName.');
  }
  return name;
}

function normalizeRole(role) {
  return typeof role === 'string' ? role.trim() : '';
}

function normalizeRoles(roles, defaultRole) {
  const source = Array.isArray(roles) && roles.length > 0 ? roles : DEFAULT_ROLES;
  const result = [];
  const seen = new Set();
  for (const candidate of [...source, defaultRole]) {
    const value = normalizeRole(candidate);
    if (!value) {
      continue;
    }
    const key = value.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(value);
  }
  return result;
}

export function adminRoleConst(ctx) {
  const admin = ctx.roles.find((role) => role.toLowerCase() === 'admin');
  return toRoleConst(admin ?? ctx.defaultRole);
}
