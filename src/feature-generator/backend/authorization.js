import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathExists, writeFile } from '../../utils/filesystem.js';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { upsertUsing } from '../../utils/csharp-source.js';
import { allowsPublicRead, usesIdentityAuth } from '../feature-profile.js';
import { isMvc, isRazorPages } from './architecture.js';
import { planPublicFileAccess } from './public-access.js';
import { preserveBom } from './source-text.js';

/**
 * @param {object} config
 */
export function usesPermissionAttributes(config) {
  return usesIdentityAuth(config) && config.permissions === true;
}

/**
 * @param {object} config
 * @param {'View' | 'Create' | 'Update' | 'Delete' | 'Restore'} action
 */
export function methodPermissionAttribute(config, action) {
  if (!usesPermissionAttributes(config)) {
    return '';
  }
  const constant = `${config.feature.pluralName}${action}`;
  return `    [HasPermission(PermissionConstants.${constant})]\n`;
}

/**
 * Authorization of the list and details actions, which visitors may use when the feature
 * has a public surface.
 * @param {object} config
 */
export function publicReadAttribute(config) {
  return allowsPublicRead(config) ? '    [AllowAnonymous]\n' : methodPermissionAttribute(config, 'View');
}

/**
 * Class-level authorization for a Razor Page, where a page maps to one action.
 * @param {object} config
 * @param {'View' | 'Create' | 'Update' | 'Delete'} action
 */
export function pageAuthorizationAttribute(config, action) {
  if (!usesIdentityAuth(config)) {
    return '';
  }
  // The View pages are the list and the details page.
  if (action === 'View' && allowsPublicRead(config)) {
    return '[AllowAnonymous]\n';
  }
  return usesPermissionAttributes(config)
    ? `[HasPermission(PermissionConstants.${config.feature.pluralName}${action})]\n`
    : '[Authorize]\n';
}

/**
 * Endpoint convention call for Minimal APIs, indented for a mapped route.
 * @param {object} config
 * @param {'View' | 'Create' | 'Update' | 'Delete' | 'Restore'} action
 * @param {string} route
 */
export function endpointAuthorization(config, action, route) {
  if (!usesIdentityAuth(config)) {
    return '';
  }
  if (isPublicRoute(config, route)) {
    return '\n        .AllowAnonymous()';
  }
  return usesPermissionAttributes(config)
    ? `\n        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.${config.feature.pluralName}${action})`
    : '\n        .RequireAuthorization()';
}

/**
 * @param {object} config
 * @param {string} route
 */
function isPublicRoute(config, route) {
  return allowsPublicRead(config) && ['Search', 'ById'].includes(route);
}

/**
 * @param {object} config
 * @param {string} route
 */
export function endpointAuthorizationUsings(config, route) {
  if (!usesPermissionAttributes(config) || isPublicRoute(config, route)) {
    return [];
  }
  return [
    `using ${config.projectName}.API.Authorization;`,
    `using ${config.projectName}.Application.Common.Authorization;`,
  ];
}

/**
 * @param {object} config
 */
export function authorizationUsings(config) {
  if (!usesIdentityAuth(config)) {
    return [];
  }

  const ns = config.projectName;
  const isWeb = isMvc(config.presentation) || isRazorPages(config.presentation);
  const attrNs = isWeb ? `${ns}.Web.Attributes` : `${ns}.API.Attributes`;
  const usings = ['using Microsoft.AspNetCore.Authorization;'];
  if (usesPermissionAttributes(config)) {
    usings.push(`using ${attrNs};`);
    usings.push(`using ${ns}.Application.Common.Authorization;`);
  }
  return usings;
}

/**
 * @param {object} config
 */
export function controllerAuthorizationAttribute(config) {
  if (!usesIdentityAuth(config)) {
    return '';
  }
  return '[Authorize]\n';
}

/**
 * Idempotently require an authenticated user in a generated controller, page model, or
 * Minimal API endpoint file. Files generated while the project had no authentication
 * stay anonymous otherwise.
 *
 * @param {string} source
 * @returns {string}
 */
export function requireAuthorizationInSource(source) {
  if (!source?.trim() || /\[(?:Authorize|HasPermission|AllowAnonymous)\b|\.RequireAuthorization\(|\.AllowAnonymous\(/.test(source)) {
    return source;
  }

  if (/\.WithTags\(/.test(source)) {
    return source.replace(
      /^([ \t]*)(\.WithTags\()/gm,
      '$1.RequireAuthorization()\n$1$2',
    );
  }

  const declaration = /^((?:\[[^\]\n]*\]\r?\n)*)(public\s+(?:sealed\s+|partial\s+)*class\s+\w+\s*:\s*(?:ApiControllerBase|ControllerBase|Controller|\w*PageModel)\b)/m;
  if (!declaration.test(source)) {
    return source;
  }
  return upsertUsing(
    source.replace(declaration, '$1[Authorize]\n$2'),
    'using Microsoft.AspNetCore.Authorization;',
  );
}

/**
 * Keep the list and details of a public feature open after its endpoints were closed.
 * @param {string} source Output of `requireAuthorizationInSource`
 * @returns {string}
 */
export function allowPublicReadInSource(source) {
  if (/\.WithTags\(/.test(source)) {
    return /Router\.\w+\.(?:Search|ById)\b/.test(source)
      ? source.replaceAll('.RequireAuthorization()', '.AllowAnonymous()')
      : source;
  }
  if (/class (?:Index|Details)Model\b/.test(source)) {
    return source.replace(/^\[Authorize\](?=\r?\n)/m, '[AllowAnonymous]');
  }
  return source.replace(
    /^([ \t]*)(?=\[Http(?:Post|Get)\(Router\.\w+\.(?:Search|ById)\)\]|public async Task<IActionResult> (?:Index|Details)\()/gm,
    '$1[AllowAnonymous]\n$1',
  );
}

/**
 * Require authentication on every generated feature and file endpoint of a project.
 * The auth module installer calls this when authentication is added to a project that
 * already has features. Visitors keep read access to features with a public surface,
 * which are marked with `publicRead` in the manifest.
 *
 * @param {string} projectRoot
 * @param {object} manifest
 * @returns {Promise<string[]>} Relative paths that were changed.
 */
export async function requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest) {
  const presentation = manifest?.backend?.presentation ?? 'controllers';
  const features = Object.values(manifest?.features ?? {}).filter((feature) => feature?.backend !== false);
  const plurals = features.map((feature) => feature.plural);
  const at = (...segments) => getBackendFilePath(manifest, ...segments);

  /** @type {string[]} */
  const candidates = [];
  const publicFiles = new Set();
  if (presentation === 'minimal-api') {
    for (const plural of [...plurals, 'Files']) {
      candidates.push(...(await csharpFilesIn(projectRoot, at('API', 'Endpoints', plural))));
    }
  } else if (presentation === 'razor-pages') {
    for (const plural of [...plurals, 'Files']) {
      candidates.push(...(await csharpFilesIn(projectRoot, at('Web', 'Pages', plural))));
    }
  } else {
    const folder = presentation === 'mvc' ? 'Web' : 'API';
    for (const plural of [...plurals, 'Files']) {
      candidates.push(at(folder, 'Controllers', `${plural}Controller.cs`));
    }
  }

  for (const feature of features) {
    if (!feature.surface?.includes?.('public')) {
      continue;
    }
    feature.publicRead = true;
    const folders = [at('API', 'Endpoints', feature.plural), at('Web', 'Pages', feature.plural)];
    for (const relative of candidates) {
      if (
        folders.includes(path.dirname(relative))
        || path.basename(relative) === `${feature.plural}Controller.cs`
      ) {
        publicFiles.add(relative);
      }
    }
  }

  /** @type {string[]} */
  const changed = [];
  for (const relative of candidates) {
    const absolute = path.join(projectRoot, relative);
    if (!(await pathExists(absolute))) {
      continue;
    }
    const source = await fs.readFile(absolute, 'utf8');
    const next = preserveBom(requireAuthorizationInSource)(source);
    if (next !== source) {
      await writeFile(absolute, publicFiles.has(relative) ? preserveBom(allowPublicReadInSource)(next) : next);
      changed.push(relative);
    }
  }

  const fileAccess = planPublicFileAccess({
    manifest,
    paths: manifest.paths,
    projectRoot,
    projectName: manifest.projectName,
    projectFeatures: manifest.features ?? {},
    presentation,
    // The manifest records the new mode only after the module is installed.
    authentication: 'identity',
  });
  for (const { relativePath, update } of fileAccess) {
    const absolute = path.join(projectRoot, relativePath);
    const source = (await pathExists(absolute)) ? await fs.readFile(absolute, 'utf8') : '';
    const next = preserveBom(update)(source);
    if (next !== source) {
      await writeFile(absolute, next);
    }
  }
  return changed;
}

/**
 * @param {string} projectRoot
 * @param {string} relativeDir
 */
async function csharpFilesIn(projectRoot, relativeDir) {
  const absolute = path.join(projectRoot, relativeDir);
  if (!(await pathExists(absolute))) {
    return [];
  }
  const entries = await fs.readdir(absolute);
  return entries.filter((name) => name.endsWith('.cs')).map((name) => path.join(relativeDir, name));
}
