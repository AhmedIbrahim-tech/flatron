import {
  MODULES,
  resolveModuleInstallOrder,
  validateModuleCompatibility,
} from './module.registry.js';
import { normalizeAuthenticationMode } from '../models/backend.js';

const PROJECT_MODULES = [
  ['auth', 'auth'],
  ['permissions', 'permissions'],
  ['users', 'users'],
  ['audit', 'audit'],
  ['notifications', 'notifications'],
  ['localization', 'localization'],
  ['rich-text', 'richText'],
  ['dashboard', 'dashboard'],
];

function toManifestView(options) {
  return {
    mode: options.mode,
    backend: options.backend?.enabled ? options.backend : { enabled: false },
    frontend: options.frontend?.enabled ? options.frontend : { enabled: false },
    modules: {},
  };
}

export function resolveProjectModules({ parsed, mode, backend, frontend }) {
  const hasBackend = Boolean(backend?.enabled);
  const hasFrontend = Boolean(frontend?.enabled);
  const skipped = [];

  let localization = false;
  if (parsed.domainLocalization !== undefined) {
    localization = Boolean(parsed.domainLocalization);
  } else if (hasBackend && hasFrontend && (parsed.localization ?? frontend.localization)) {
    const result = validateModuleCompatibility(
      'localization',
      toManifestView({ mode, backend, frontend }),
    );
    localization = result.compatible;
    if (!result.compatible) {
      skipped.push({ id: 'localization', reason: result.reason ?? '' });
    }
  } else if (hasBackend && !hasFrontend) {
    localization = Boolean(parsed.localization);
  }

  return {
    skipped,
    modules: {
      auth: hasBackend && normalizeAuthenticationMode(backend.authentication) !== 'none',
      users: Boolean(parsed.users),
      permissions: Boolean(parsed.permissions),
      audit: Boolean(parsed.audit),
      notifications: Boolean(parsed.notifications),
      localization,
      richText: Boolean(parsed.richText),
      dashboard: Boolean(parsed.dashboard ?? (hasBackend && hasFrontend)),
      defaultRole: 'User',
      roles: ['Admin', 'Editor', 'User'],
    },
  };
}

export function listProjectModules(options) {
  const modules = options.modules ?? {};
  return PROJECT_MODULES.filter(([, key]) => Boolean(modules[key])).map(([id]) => id);
}

export function assertModulesCompatible(options) {
  const manifest = toManifestView(options);
  const authentication = options.backend?.enabled
    ? normalizeAuthenticationMode(options.backend.authentication)
    : 'none';

  for (const id of listProjectModules(options)) {
    const result = validateModuleCompatibility(id, manifest);
    if (!result.compatible) {
      throw new Error(result.reason);
    }
    if (
      id !== 'auth' &&
      authentication === 'none' &&
      resolveModuleInstallOrder(id).includes('auth')
    ) {
      throw new Error(
        `The '${MODULES[id].name}' module requires authentication. Use --auth jwt or --auth cookies.`,
      );
    }
  }
}

