export function resolveBackendArchitecture(input = {}) {
  const value =
    input.architecture
    ?? input.manifest?.backend?.architecture
    ?? 'cqrs-mediatr';
  return value === 'services' ? 'services' : 'cqrs-mediatr';
}

export function isServicesArchitecture(architecture) {
  return architecture === 'services';
}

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

export function resolveBackendOrm(input = {}) {
  const value = input.orm ?? input.manifest?.backend?.orm ?? 'efcore';
  if (value === 'dapper' || value === 'efcore-dapper') {
    return value;
  }
  return 'efcore';
}

export function resolveBackendDatabase(input = {}) {
  const value = input.database ?? input.manifest?.backend?.database ?? 'sqlserver';
  if (value === 'postgresql' || value === 'sqlite') {
    return value;
  }
  return 'sqlserver';
}

export function isDapperOnly(orm) {
  return orm === 'dapper';
}

export function usesEfCore(orm) {
  return orm === 'efcore' || orm === 'efcore-dapper';
}

export function usesDapper(orm) {
  return orm === 'dapper' || orm === 'efcore-dapper';
}

export function dapperReadRepositoryName(config) {
  const plural = config.feature.pluralName;
  return isDapperOnly(config.orm) ? `I${plural}Repository` : `I${plural}QueryRepository`;
}

export function dapperReadRepositoryClassName(config) {
  const plural = config.feature.pluralName;
  return isDapperOnly(config.orm) ? `${plural}Repository` : `${plural}QueryRepository`;
}
