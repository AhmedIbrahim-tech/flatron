/**
 * Resolves the backend application architecture from feature input or the
 * project manifest. Defaults to CQRS + MediatR.
 *
 * @param {{ architecture?: string, manifest?: { backend?: { architecture?: string } } }} [input]
 * @returns {'cqrs-mediatr' | 'services'}
 */
export function resolveBackendArchitecture(input = {}) {
  const value =
    input.architecture
    ?? input.manifest?.backend?.architecture
    ?? 'cqrs-mediatr';
  return value === 'services' ? 'services' : 'cqrs-mediatr';
}

/**
 * @param {string} [architecture]
 */
export function isServicesArchitecture(architecture) {
  return architecture === 'services';
}

/**
 * @param {{ presentation?: string, manifest?: { backend?: { presentation?: string } } }} [input]
 * @returns {'controllers' | 'minimal-api' | 'mvc' | 'razor-pages'}
 */
export function resolveBackendPresentation(input = {}) {
  const value =
    input.presentation
    ?? input.manifest?.backend?.presentation
    ?? 'controllers';
  if (['controllers', 'minimal-api', 'mvc', 'razor-pages'].includes(value)) {
    return value;
  }
  return 'controllers';
}

export function isControllers(presentation) {
  return presentation === 'controllers' || !presentation;
}

export function isMinimalApi(presentation) {
  return presentation === 'minimal-api';
}

export function isMvc(presentation) {
  return presentation === 'mvc';
}

export function isRazorPages(presentation) {
  return presentation === 'razor-pages';
}

/**
 * @param {{ orm?: string, manifest?: { backend?: { orm?: string } } }} [input]
 * @returns {'efcore' | 'dapper' | 'efcore-dapper'}
 */
export function resolveBackendOrm(input = {}) {
  const value = input.orm ?? input.manifest?.backend?.orm ?? 'efcore';
  if (value === 'dapper' || value === 'efcore-dapper') {
    return value;
  }
  return 'efcore';
}

/**
 * @param {{ database?: string, manifest?: { backend?: { database?: string } } }} [input]
 * @returns {'sqlserver' | 'postgresql' | 'sqlite'}
 */
export function resolveBackendDatabase(input = {}) {
  const value = input.database ?? input.manifest?.backend?.database ?? 'sqlserver';
  if (value === 'postgresql' || value === 'sqlite') {
    return value;
  }
  return 'sqlserver';
}

/**
 * @param {string} [orm]
 */
export function isDapperOnly(orm) {
  return orm === 'dapper';
}

/**
 * @param {string} [orm]
 */
export function usesEfCore(orm) {
  return orm === 'efcore' || orm === 'efcore-dapper';
}

/**
 * @param {string} [orm]
 */
export function usesDapper(orm) {
  return orm === 'dapper' || orm === 'efcore-dapper';
}

/**
 * Repository abstraction used by Dapper read handlers.
 * Dapper-only features use the full CRUD repository; hybrid features use a
 * query-only repository alongside EF Core writes.
 * @param {object} config
 */
export function dapperReadRepositoryName(config) {
  const plural = config.feature.pluralName;
  return isDapperOnly(config.orm) ? `I${plural}Repository` : `I${plural}QueryRepository`;
}

/**
 * @param {object} config
 */
export function dapperReadRepositoryClassName(config) {
  const plural = config.feature.pluralName;
  return isDapperOnly(config.orm) ? `${plural}Repository` : `${plural}QueryRepository`;
}
