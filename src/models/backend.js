export const BACKEND_PRESENTATIONS = /** @type {const} */ (['controllers', 'minimal-api', 'mvc', 'razor-pages']);
export const BACKEND_ARCHITECTURES = /** @type {const} */ (['cqrs-mediatr', 'services']);
export const BACKEND_MAPPINGS = /** @type {const} */ (['manual', 'automapper']);
export const BACKEND_ORMS = /** @type {const} */ (['efcore', 'dapper', 'efcore-dapper']);
export const BACKEND_DATABASES = /** @type {const} */ (['sqlserver', 'postgresql', 'sqlite']);
export const BACKEND_LOGGINGS = /** @type {const} */ (['serilog', 'ilogger']);
export const BACKEND_BACKGROUND_JOBS = /** @type {const} */ (['none', 'hangfire']);
export const BACKEND_REALTIMES = /** @type {const} */ (['none', 'signalr']);
export const BACKEND_AUTHENTICATIONS = /** @type {const} */ (['identity-jwt', 'identity', 'identity-cookie', 'identity-cookies', 'none']);

/**
 * @typedef {object} BackendSelection
 * @property {boolean} enabled
 * @property {'controllers' | 'minimal-api' | 'mvc' | 'razor-pages'} [presentation]
 * @property {'cqrs-mediatr' | 'services'} [architecture]
 * @property {'manual' | 'automapper'} [mapping]
 * @property {'efcore' | 'dapper' | 'efcore-dapper'} [orm]
 * @property {'sqlserver' | 'postgresql' | 'sqlite'} [database]
 * @property {'serilog' | 'ilogger'} [logging]
 * @property {'none' | 'hangfire'} [backgroundJobs]
 * @property {'none' | 'signalr'} [realtime]
 * @property {'identity-jwt' | 'identity' | 'identity-cookie' | 'identity-cookies' | 'none'} [authentication]
 */

/**
 * Recommended ASP.NET Core Clean Architecture defaults.
 * @returns {BackendSelection}
 */
export function defaultBackendSelection() {
  return {
    enabled: true,
    presentation: 'controllers',
    architecture: 'cqrs-mediatr',
    mapping: 'manual',
    orm: 'efcore',
    database: 'sqlserver',
    logging: 'serilog',
    backgroundJobs: 'none',
    realtime: 'none',
    authentication: 'identity-jwt',
  };
}

const JWT_AUTHENTICATIONS = new Set(['identity-jwt', 'jwt']);
const COOKIE_AUTHENTICATIONS = new Set(['identity', 'identity-cookie', 'identity-cookies', 'cookies']);

/**
 * Normalize an authentication value (canonical or alias) to Flatron's canonical
 * internal representation: `'identity-jwt' | 'identity' | 'none'`.
 *
 * @param {unknown} authentication
 * @param {'identity-jwt' | 'identity' | 'none'} [fallback='none']
 * @returns {'identity-jwt' | 'identity' | 'none'}
 */
export function normalizeAuthenticationMode(authentication, fallback = 'none') {
  if (authentication == null || authentication === '') {
    return fallback;
  }

  const normalized = String(authentication).trim().toLowerCase();
  if (JWT_AUTHENTICATIONS.has(normalized)) {
    return 'identity-jwt';
  }
  if (COOKIE_AUTHENTICATIONS.has(normalized)) {
    return 'identity';
  }
  if (normalized === 'none') {
    return 'none';
  }
  return fallback;
}

/**
 * Returns true when the authentication mode represents Identity + JWT.
 * @param {unknown} authentication
 * @returns {boolean}
 */
export function isJwtAuthMode(authentication) {
  return normalizeAuthenticationMode(authentication) === 'identity-jwt';
}

/**
 * Returns true when the authentication mode represents Identity + Cookies.
 * @param {unknown} authentication
 * @returns {boolean}
 */
export function isCookieAuthMode(authentication) {
  return normalizeAuthenticationMode(authentication) === 'identity';
}

/**
 * ASP.NET Identity stores (users, roles, claims) require EF Core.
 * Dapper-only projects cannot host Identity without generating a broken app.
 * @param {string} [authentication]
 */
export function identityRequiresEfCore(authentication) {
  return normalizeAuthenticationMode(authentication) !== 'none';
}

/**
 * Identity seeders, JWT placeholders, and Identity EF packages are only
 * produced when authentication is enabled.
 * @param {string} [authentication]
 */
export function shouldGenerateIdentityArtifacts(authentication) {
  return normalizeAuthenticationMode(authentication) !== 'none';
}

/**
 * Rejects backend option combinations that cannot generate a valid app.
 * @param {{ presentation?: string, orm?: string, authentication?: string }} [backend]
 */
export function assertBackendCompatibility(backend = {}) {
  const presentation = backend.presentation ?? 'controllers';
  const orm = backend.orm ?? 'efcore';
  const authentication = normalizeAuthenticationMode(backend.authentication, 'none');

  if (orm === 'dapper' && identityRequiresEfCore(authentication)) {
    throw new Error(
      'Dapper-only cannot be combined with ASP.NET Identity. Identity requires EF Core. Use --orm efcore or --orm efcore-dapper, or set --auth-mode none.',
    );
  }

  if ((presentation === 'mvc' || presentation === 'razor-pages') && isJwtAuthMode(authentication)) {
    throw new Error(
      'MVC and Razor Pages support cookie authentication (Identity + Cookies), not JWT-only.',
    );
  }
}

/**
 * @param {BackendSelection | null | undefined} backend
 */
export function describeBackend(backend) {
  if (!backend || !backend.enabled) {
    return 'None';
  }

  const presentation = backend.presentation ?? 'controllers';
  let presentationName = 'ASP.NET Core Web API';
  if (presentation === 'minimal-api') {
    presentationName = 'ASP.NET Core Minimal API';
  } else if (presentation === 'mvc') {
    presentationName = 'ASP.NET Core MVC';
  } else if (presentation === 'razor-pages') {
    presentationName = 'ASP.NET Core Razor Pages';
  }

  const parts = [presentationName, 'Clean Architecture'];

  if (backend.architecture === 'cqrs-mediatr') {
    parts.push('CQRS + MediatR');
  } else if (backend.architecture === 'services') {
    parts.push('Application Services');
  }

  if (backend.orm === 'efcore') {
    parts.push('EF Core');
  } else if (backend.orm === 'dapper') {
    parts.push('Dapper');
  } else if (backend.orm === 'efcore-dapper') {
    parts.push('EF Core + Dapper');
  }

  if (backend.database === 'sqlserver') {
    parts.push('SQL Server');
  } else if (backend.database === 'postgresql') {
    parts.push('PostgreSQL');
  } else if (backend.database === 'sqlite') {
    parts.push('SQLite');
  }

  if (isJwtAuthMode(backend.authentication)) {
    parts.push('Identity + JWT');
  } else if (isCookieAuthMode(backend.authentication)) {
    parts.push('Identity + Cookies');
  }

  if (backend.logging === 'serilog') {
    parts.push('Serilog');
  } else if (backend.logging === 'ilogger') {
    parts.push('Built-in ILogger');
  }

  if (backend.realtime === 'signalr') {
    parts.push('SignalR');
  }

  if (backend.backgroundJobs === 'hangfire') {
    parts.push('Hangfire');
  }

  return parts.join(' | ');
}

