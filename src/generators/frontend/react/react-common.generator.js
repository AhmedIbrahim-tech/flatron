import path from 'node:path';
import { promises as fs } from 'node:fs';
import { add } from '../../../utils/package-manager.js';
import { copyTemplate, pathExists, templatesRoot, writeFile } from '../../../utils/filesystem.js';
import { convertTypeScriptToJavaScript, toJavaScriptFileName } from './javascript.js';
import { SHADCN_PACKAGES } from './shadcn.js';
import {
  ACCESS_TOKEN_MODULE,
  CATEGORY_INDEX,
  LOCAL_CATEGORY_CONTROLLER,
  PLAIN_CATEGORY_FORM,
  PLAIN_CREATE_CATEGORY_PAGE,
  PLAIN_EDIT_CATEGORY_PAGE,
  SIGNALR_HOOK,
  ZUSTAND_APP_STORE,
  ZUSTAND_CATEGORY_CONTROLLER,
  renderApiClient,
  renderGetErrorMessage,
  renderProviders,
} from './react-variants.js';

/**
 * @param {object} frontend
 * @returns {string[]}
 */
export function resolveReactPackages(frontend = {}) {
  const packages = ['lucide-react', 'sonner', 'framer-motion'];

  if (frontend.state === 'redux' || !frontend.state) {
    packages.push('@reduxjs/toolkit', 'react-redux');
  } else if (frontend.state === 'zustand') {
    packages.push('zustand');
  }

  if (frontend.httpClient === 'axios' || !frontend.httpClient) {
    packages.push('axios');
  }

  if (frontend.forms === 'react-hook-form-zod' || !frontend.forms) {
    packages.push('react-hook-form', '@hookform/resolvers', 'zod');
  }

  if (frontend.styling === 'bootstrap') {
    packages.push('bootstrap', 'react-bootstrap');
  }

  if (frontend.componentSystem === 'mui') {
    packages.push('@mui/material', '@emotion/react', '@emotion/styled');
  } else if (frontend.componentSystem === 'antd') {
    packages.push('antd');
  } else if (frontend.componentSystem === 'shadcn') {
    packages.push(...SHADCN_PACKAGES);
  }

  if (frontend.realtime === 'signalr') {
    packages.push('@microsoft/signalr');
  }

  return [...new Set(packages)];
}

/**
 * Resolves which overlay files to skip/write for the selected React profile.
 * @param {object} [frontend]
 */
export function resolveReactOverlayProfile(frontend = {}) {
  const language = frontend.language === 'javascript' ? 'javascript' : 'typescript';
  const httpClient = frontend.httpClient === 'fetch' ? 'fetch' : 'axios';
  const state =
    frontend.state === 'zustand' ? 'zustand' : frontend.state === 'none' ? 'none' : 'redux';
  const forms =
    frontend.forms === 'none' ? 'none' : 'react-hook-form-zod';
  const ext = language === 'javascript' ? 'js' : 'ts';
  const jsxExt = language === 'javascript' ? 'jsx' : 'tsx';

  /** @type {string[]} */
  const skipPaths = [];

  if (state === 'zustand' || state === 'none') {
    skipPaths.push(
      path.join('src', 'store', 'store.ts'),
      path.join('src', 'store', 'hooks.ts'),
      path.join('src', 'store', 'provider.tsx'),
      path.join('src', 'store', 'generated-reducers.ts'),
      path.join('src', 'modules', 'category', 'slices'),
    );
  }

  if (state === 'none') {
    skipPaths.push(path.join('src', 'store'));
  }

  if (forms === 'none') {
    skipPaths.push(
      path.join('src', 'modules', 'category', 'schemas'),
    );
  }

  if (httpClient === 'fetch') {
    skipPaths.push(
      path.join('src', 'lib', 'api', 'api-client.ts'),
      path.join('src', 'shared', 'utils', 'get-error-message.ts'),
    );
  }

  return {
    language,
    httpClient,
    state,
    forms,
    ext,
    jsxExt,
    skipPaths,
  };
}

/**
 * Source text for the selected HTTP client. Used by overlay and regression tests.
 * @param {object} frontend
 */
export function renderApiClientSource(frontend = {}) {
  const profile = resolveReactOverlayProfile(frontend);
  const source = renderApiClient(profile.httpClient);
  return profile.language === 'javascript' ? convertTypeScriptToJavaScript(source) : source;
}

/**
 * @param {{ clientDir: string, packageManager: 'npm' | 'yarn' | 'pnpm', replacements: Record<string, string>, frontend?: object }} options
 */
export async function overlayReactCommon(options) {
  const frontend = options.frontend ?? {};
  const profile = resolveReactOverlayProfile(frontend);

  await copyTemplate(
    path.join(templatesRoot(), 'frontend', 'react', 'common'),
    options.clientDir,
    options.replacements,
  );

  await removeSkipPaths(options.clientDir, profile.skipPaths);

  // Variants are always written as TypeScript; finalizeReactLanguage converts
  // the complete source tree once every overlay is in place.
  const writeSource = (contents, ...segments) =>
    writeFile(path.join(options.clientDir, 'src', ...segments), contents);

  await writeSource(renderApiClient(profile.httpClient), 'lib', 'api', 'api-client.ts');
  await writeSource(
    renderGetErrorMessage(profile.httpClient),
    'shared',
    'utils',
    'get-error-message.ts',
  );

  if (profile.state !== 'redux') {
    await writeSource(CATEGORY_INDEX, 'modules', 'category', 'index.ts');
    await writeSource(
      profile.state === 'zustand' ? ZUSTAND_CATEGORY_CONTROLLER : LOCAL_CATEGORY_CONTROLLER,
      'modules',
      'category',
      'hooks',
      'useCategoriesController.ts',
    );
  }
  if (profile.state === 'zustand') {
    await writeSource(ZUSTAND_APP_STORE, 'store', 'use-app-store.ts');
  }

  if (profile.forms === 'none') {
    const page = (name) => ['modules', 'category', 'pages', name];
    await writeSource(PLAIN_CATEGORY_FORM, 'modules', 'category', 'components', 'CategoryForm.tsx');
    await writeSource(PLAIN_CREATE_CATEGORY_PAGE, ...page('CreateCategoryPage.tsx'));
    await writeSource(PLAIN_EDIT_CATEGORY_PAGE, ...page('EditCategoryPage.tsx'));
  }

  if (frontend.realtime === 'signalr') {
    await writeSource(ACCESS_TOKEN_MODULE, 'lib', 'api', 'access-token.ts');
    await writeSource(SIGNALR_HOOK, 'shared', 'services', 'useSignalR.ts');
  }
}

/**
 * Convert remaining overlay TypeScript files after framework templates are copied.
 * @param {string} clientDir
 * @param {object} [frontend]
 */
export async function finalizeReactLanguage(clientDir, frontend = {}) {
  const profile = resolveReactOverlayProfile(frontend);
  if (profile.language === 'javascript') {
    await convertOverlayToJavaScript(clientDir);
  }
}

/**
 * Overwrite Next/Vite Providers after framework templates are copied.
 * @param {string} clientDir
 * @param {object} frontend
 */
export async function writeReactProviders(clientDir, frontend = {}) {
  await writeFile(
    path.join(clientDir, 'src', 'app', 'providers.tsx'),
    renderProviders(resolveReactOverlayProfile(frontend)),
  );
}

/**
 * @param {{ clientDir: string, packageManager: 'npm' | 'yarn' | 'pnpm', frontend?: object }} options
 */
export function installReactCommonPackages(options) {
  const packages = resolveReactPackages(options.frontend);
  add(options.packageManager, packages, {
    cwd: options.clientDir,
    step: 'Install React architecture packages',
  });
}

/**
 * @param {string} clientDir
 * @param {string[]} skipPaths
 */
async function removeSkipPaths(clientDir, skipPaths) {
  for (const relative of skipPaths) {
    const absolute = path.join(clientDir, relative);
    if (!(await pathExists(absolute))) continue;
    const stat = await fs.stat(absolute);
    if (stat.isDirectory()) {
      await fs.rm(absolute, { recursive: true, force: true });
    } else {
      await fs.unlink(absolute);
    }
  }
}

async function convertOverlayToJavaScript(clientDir) {
  const srcDir = path.join(clientDir, 'src');
  if (!(await pathExists(srcDir))) {
    return;
  }
  await convertDirectory(srcDir);
}

async function convertDirectory(dirPath) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      await convertDirectory(full);
      continue;
    }
    if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) continue;
    if (entry.name.endsWith('.d.ts')) {
      // Ambient declarations have no JavaScript counterpart.
      await fs.unlink(full);
      continue;
    }
    const source = await fs.readFile(full, 'utf8');
    const converted = convertTypeScriptToJavaScript(source);
    const dest = toJavaScriptFileName(full);
    await writeFile(dest, converted);
    await fs.unlink(full);
  }
}
