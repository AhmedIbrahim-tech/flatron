import path from 'node:path';
import { promises as fs } from 'node:fs';
import { runCommand } from '../../../utils/command.js';
import { add, addDev } from '../../../utils/package-manager.js';
import { copyTemplate, pathExists, templatesRoot, writeFile } from '../../../utils/filesystem.js';
import { logger } from '../../../utils/logger.js';
import { ANGULAR_ACCESS_TOKEN_PROVIDER, ANGULAR_SIGNALR_SERVICE } from './signalr.js';
import { BOOTSTRAP_STYLESHEET } from '../ui-styles.js';
import { STAGING_DIR_NAME, promoteStagingClient } from '../client-setup.js';

export const ANGULAR_STATE_PACKAGES = ['@ngrx/store@20', '@ngrx/effects@20', '@ngrx/store-devtools@20'];

export async function generateAngularFrontend(options) {
  const frontendDir = options.frontendDirectory ?? (options.paths?.frontend
    ? (options.paths.frontend === '.' ? options.targetDirectory : path.join(options.targetDirectory, options.paths.frontend))
    : options.targetDirectory);

  runCommand(
    'npx',
    [
      '--yes',
      '-p',
      '@angular/cli@20',
      'ng',
      'new',
      STAGING_DIR_NAME,
      '--routing',
      '--style',
      'css',
      '--ssr=false',
      '--skip-git',
      '--skip-tests',
      '--strict',
      '--defaults',
      '--package-manager',
      options.packageManager,
    ],
    {
      cwd: options.targetDirectory,
      step: 'Create Angular client',
      env: {
        ...process.env,
        CI: '1',
        NG_CLI_ANALYTICS: 'false',
      },
    },
  );

  const clientDir = await promoteStagingClient(options.targetDirectory, frontendDir, options.folderName);
  logger.success('Frontend created');

  const isTailwind = options.frontend?.styling !== 'bootstrap';
  const isNgRx = options.frontend?.state !== 'none';

  if (isNgRx) {
    add(options.packageManager, ANGULAR_STATE_PACKAGES, {
      cwd: clientDir,
      step: 'Install NgRx',
    });
  }

  if (isTailwind) {
    addDev(options.packageManager, ['tailwindcss', '@tailwindcss/postcss', 'postcss'], {
      cwd: clientDir,
      step: 'Install Tailwind for Angular',
    });
  } else {
    add(options.packageManager, ['bootstrap'], {
      cwd: clientDir,
      step: 'Install Bootstrap for Angular',
    });
  }

  if (options.frontend?.realtime === 'signalr' || options.realtime === 'signalr') {
    add(options.packageManager, ['@microsoft/signalr'], {
      cwd: clientDir,
      step: 'Install SignalR client for Angular',
    });
    await writeAngularSignalRService(clientDir);
  }

  logger.success('Frontend dependencies installed');

  for (const source of ['shared', 'angular']) {
    await copyTemplate(path.join(templatesRoot(), 'frontend', source), clientDir, options.replacements);
  }

  const postcssRc = path.join(clientDir, '.postcssrc.json');
  const postcssConfig = path.join(clientDir, 'postcss.config.json');
  if (isTailwind) {
    if (await pathExists(postcssConfig) && !(await pathExists(postcssRc))) {
      await fs.copyFile(postcssConfig, postcssRc);
    }
  } else {
    if (await pathExists(postcssRc)) await fs.unlink(postcssRc);
    if (await pathExists(postcssConfig)) await fs.unlink(postcssConfig);
  }

  await writeAngularAppConfig(clientDir, isNgRx);
  await ensureAngularStyles(clientDir, isTailwind);
  if (!isNgRx) {
    await fs.rm(path.join(clientDir, 'src', 'app', 'features', 'category', 'store'), { recursive: true, force: true });
    await copyTemplate(path.join(templatesRoot(), 'frontend', 'angular-signals'), clientDir, options.replacements);
  }
  await removeAngularCliBoilerplate(clientDir);

  logger.success('Angular starter architecture generated');
}

async function writeAngularAppConfig(clientDir, isNgRx = true) {
  const packageJsonPath = path.join(clientDir, 'package.json');
  const pkg = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));
  const hasZone = Boolean(pkg.dependencies?.['zone.js'] || pkg.devDependencies?.['zone.js']);
  const changeDetectionImport = hasZone
    ? 'provideZoneChangeDetection'
    : 'provideZonelessChangeDetection';
  const changeDetectionProvider = hasZone
    ? 'provideZoneChangeDetection({ eventCoalescing: true })'
    : 'provideZonelessChangeDetection()';

  if (isNgRx) {
    await writeFile(
      path.join(clientDir, 'src', 'app', 'app.config.ts'),
      `import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { ApplicationConfig, ${changeDetectionImport} } from "@angular/core";
import { provideRouter } from "@angular/router";
import { provideEffects } from "@ngrx/effects";
import { provideStore } from "@ngrx/store";
import { provideStoreDevtools } from "@ngrx/store-devtools";
import { routes } from "./app.routes";
import { apiInterceptor } from "./core/interceptors/api.interceptor";
import { CategoryEffects } from "./features/category/store/category.effects";
import { categoryReducer } from "./features/category/store/category.reducer";

export const appConfig: ApplicationConfig = {
  providers: [
    ${changeDetectionProvider},
    provideRouter(routes),
    provideHttpClient(withInterceptors([apiInterceptor])),
    provideStore({ category: categoryReducer }),
    provideEffects([CategoryEffects]),
    provideStoreDevtools({ maxAge: 25 }),
  ],
};
`,
    );
  } else {
    await writeFile(
      path.join(clientDir, 'src', 'app', 'app.config.ts'),
      `import { provideHttpClient, withInterceptors } from "@angular/common/http";
import { ApplicationConfig, ${changeDetectionImport} } from "@angular/core";
import { provideRouter } from "@angular/router";
import { routes } from "./app.routes";
import { apiInterceptor } from "./core/interceptors/api.interceptor";

export const appConfig: ApplicationConfig = {
  providers: [
    ${changeDetectionProvider},
    provideRouter(routes),
    provideHttpClient(withInterceptors([apiInterceptor])),
  ],
};
`,
    );
  }
}

async function ensureAngularStyles(clientDir, isTailwind = true) {
  const cssPath = path.join(clientDir, 'src', 'styles.css');
  const importStatement = isTailwind
    ? '@import "tailwindcss";\n@import "./styles/app-shell.css";\n'
    : `@import "./styles/app-shell.css";\n${BOOTSTRAP_STYLESHEET}`;
  await writeFile(cssPath, importStatement);

  const angularJsonPath = path.join(clientDir, 'angular.json');
  if (!(await pathExists(angularJsonPath))) {
    return;
  }

  const angularJson = JSON.parse(await fs.readFile(angularJsonPath, 'utf8'));
  const projectName = Object.keys(angularJson.projects ?? {})[0];
  if (!projectName) {
    return;
  }

  const build = angularJson.projects[projectName]?.architect?.build;
  if (!build?.options) {
    return;
  }

  const styles = Array.isArray(build.options.styles) ? build.options.styles : [];
  if (!styles.includes('src/styles.css')) {
    build.options.styles = ['src/styles.css', ...styles];
  }

  const budget = build.configurations?.production?.budgets?.find(({ type }) => type === 'initial');
  if (!isTailwind && budget) {
    budget.maximumWarning = '750kB';
  }

  await fs.writeFile(angularJsonPath, `${JSON.stringify(angularJson, null, 2)}\n`, 'utf8');
}

async function removeAngularCliBoilerplate(clientDir) {
  const appDir = path.join(clientDir, 'src', 'app');
  const leftovers = [
    'app.ts',
    'app.html',
    'app.css',
    'app.spec.ts',
    'app.component.spec.ts',
    'ng-welcome-component.ts',
  ];
  for (const name of leftovers) {
    const fullPath = path.join(appDir, name);
    if (await pathExists(fullPath)) {
      await fs.unlink(fullPath);
    }
  }
}

async function writeAngularSignalRService(clientDir) {
  const servicesDir = path.join(clientDir, 'src', 'app', 'core', 'services');
  await writeFile(path.join(servicesDir, 'access-token.provider.ts'), ANGULAR_ACCESS_TOKEN_PROVIDER);
  await writeFile(path.join(servicesDir, 'signalr.service.ts'), ANGULAR_SIGNALR_SERVICE);
}
