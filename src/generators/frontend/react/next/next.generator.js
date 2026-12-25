import { ensureImport } from '../../../../utils/ts-source.js';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { runCommand } from '../../../../utils/command.js';
import { add, getCreateNextAppPackageManagerFlag, packageManagerUserAgent } from '../../../../utils/package-manager.js';
import { copyTemplate, pathExists, templatesRoot, writeFile, writeFileIfMissing } from '../../../../utils/filesystem.js';
import { logger } from '../../../../utils/logger.js';
import { STAGING_DIR_NAME, promoteStagingClient } from '../../client-setup.js';
import { installReactCommonPackages, overlayReactCommon, writeReactProviders, finalizeReactLanguage } from '../react-common.generator.js';
import { BOOTSTRAP_STYLESHEET } from '../../bootstrap-classes.js';
import { setupShadcn } from '../shadcn.js';

export async function generateNextFrontend(options) {
  const packageManagerFlag = getCreateNextAppPackageManagerFlag(options.packageManager);
  const frontend = options.frontend ?? {};
  const isTs = frontend.language !== 'javascript';
  const isTailwind = frontend.styling !== 'bootstrap';
  const frontendDir = options.frontendDirectory ?? (options.paths?.frontend
    ? (options.paths.frontend === '.' ? options.targetDirectory : path.join(options.targetDirectory, options.paths.frontend))
    : options.targetDirectory);

  const createNextAppArgs = [
    '--yes',
    'create-next-app@latest',
    STAGING_DIR_NAME,
    isTs ? '--ts' : '--js',
    isTailwind ? '--tailwind' : '--no-tailwind',
    '--eslint',
    '--app',
    '--src-dir',
    '--import-alias',
    '@/*',
    '--empty',
    '--yes',
    '--disable-git',
    packageManagerFlag,
  ];

  runCommand('npx', createNextAppArgs, {
    cwd: options.targetDirectory,
    step: 'Create Next.js client',
    env: {
      ...process.env,
      CI: '1',
      npm_config_user_agent: packageManagerUserAgent(options.packageManager),
    },
  });

  const clientDir = await promoteStagingClient(options.targetDirectory, frontendDir, options.folderName);
  logger.success('Frontend created');

  installReactCommonPackages({ clientDir, packageManager: options.packageManager, frontend });

  if (frontend.localization ?? options.localization) {
    add(options.packageManager, ['next-intl'], {
      cwd: clientDir,
      step: 'Install next-intl',
    });
  }

  logger.success('Frontend dependencies installed');

  await removeScaffoldedRoutes(clientDir);

  await overlayReactCommon({
    clientDir,
    packageManager: options.packageManager,
    replacements: options.replacements,
    frontend,
  });

  await copyTemplate(
    path.join(templatesRoot(), 'frontend', 'react', 'next'),
    clientDir,
    options.replacements,
  );

  await writeReactProviders(clientDir, frontend);

  if (isTailwind) {
    await writeFileIfMissing(path.join(clientDir, 'src', 'app', 'globals.css'), '@import "tailwindcss";\n');
  } else {
    await writeFile(path.join(clientDir, 'src', 'app', 'globals.css'), BOOTSTRAP_STYLESHEET);
  }

  if (frontend.componentSystem === 'shadcn') {
    await setupShadcn(clientDir, { framework: 'next', isTs });
  }

  const localized = Boolean(frontend.localization ?? options.localization);
  await updateNextConfig(clientDir, frontend, localized);
  if (!localized) {
    await fs.rm(path.join(clientDir, 'src', 'i18n'), { recursive: true, force: true });
    await writePlainLayout(clientDir, options.replacements);
    await writePlainHomePage(clientDir, options.replacements);
  }

  await finalizeReactLanguage(clientDir, frontend);
}

async function removeScaffoldedRoutes(clientDir) {
  for (const name of ['page', 'layout']) {
    for (const extension of ['tsx', 'jsx', 'js']) {
      await fs.rm(path.join(clientDir, 'src', 'app', `${name}.${extension}`), { force: true });
    }
  }
}

async function updateNextConfig(clientDir, frontend, localized) {
  const names = ['next.config.ts', 'next.config.mjs', 'next.config.js'];
  const present = await Promise.all(names.map((name) => pathExists(path.join(clientDir, name))));
  const existing = names.filter((name, index) => present[index]);
  if (existing.length !== 1) {
    throw new Error(`Expected one next.config file in ${clientDir}, found ${existing.length}.`);
  }
  const file = path.join(clientDir, existing[0]);
  const config = removeCacheComponents(await fs.readFile(file, 'utf8'));
  const extension = frontend.language === 'javascript' ? 'js' : 'ts';
  await writeFile(file, localized ? addNextIntlPlugin(config, `./src/i18n/request.${extension}`) : config);
}

export function removeCacheComponents(source) {
  return source.replace(/^ *(?:(?:cacheComponents|partialPrefetching): true,|\/\* config options here \*\/)\r?\n/gm, '');
}

export function addNextIntlPlugin(source, requestPath) {
  const exported = /^export default (\w+);[ \t]*$/m;
  if (!exported.test(source)) {
    throw new Error('next.config has no "export default nextConfig;" line to add next-intl to.');
  }
  return ensureImport(
    source.replace(
      exported,
      `const withNextIntl = createNextIntlPlugin("${requestPath}");\n\nexport default withNextIntl($1);`,
    ),
    'import createNextIntlPlugin from "next-intl/plugin";',
  );
}

async function writePlainLayout(clientDir, replacements) {
  await writeFile(
    path.join(clientDir, 'src', 'app', 'layout.tsx'),
    `import type { Metadata } from "next";
import "@/styles/app-shell.css";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "${replacements.__DISPLAY_NAME__}",
  description: "${replacements.__DISPLAY_NAME__} web application",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
`,
  );
}

async function writePlainHomePage(clientDir, replacements) {
  await writeFile(
    path.join(clientDir, 'src', 'app', '(website)', 'page.tsx'),
    `import { HomeLanding } from "@/shared/components/marketing/HomeLanding";
import { AppLink } from "@/app/navigation/app-link";

export default function HomePage() {
  return <HomeLanding productName="${replacements.__DISPLAY_NAME__}" Link={AppLink} />;
}
`,
  );
}
