import path from 'node:path';
import { promises as fs } from 'node:fs';
import { pathExists, writeFile } from '../../../utils/filesystem.js';

/** Runtime packages every shadcn/ui component relies on. */
export const SHADCN_PACKAGES = [
  'class-variance-authority',
  'clsx',
  'tailwind-merge',
  'tw-animate-css',
];

const CN_HELPER = `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`;

const THEME_TOKENS = [
  ['background', 'oklch(1 0 0)', 'oklch(0.141 0.005 285.823)'],
  ['foreground', 'oklch(0.141 0.005 285.823)', 'oklch(0.985 0 0)'],
  ['card', 'oklch(1 0 0)', 'oklch(0.21 0.006 285.885)'],
  ['card-foreground', 'oklch(0.141 0.005 285.823)', 'oklch(0.985 0 0)'],
  ['popover', 'oklch(1 0 0)', 'oklch(0.21 0.006 285.885)'],
  ['popover-foreground', 'oklch(0.141 0.005 285.823)', 'oklch(0.985 0 0)'],
  ['primary', 'oklch(0.21 0.006 285.885)', 'oklch(0.92 0.004 286.32)'],
  ['primary-foreground', 'oklch(0.985 0 0)', 'oklch(0.21 0.006 285.885)'],
  ['secondary', 'oklch(0.967 0.001 286.375)', 'oklch(0.274 0.006 286.033)'],
  ['secondary-foreground', 'oklch(0.21 0.006 285.885)', 'oklch(0.985 0 0)'],
  ['muted', 'oklch(0.967 0.001 286.375)', 'oklch(0.274 0.006 286.033)'],
  ['muted-foreground', 'oklch(0.552 0.016 285.938)', 'oklch(0.705 0.015 286.067)'],
  ['accent', 'oklch(0.967 0.001 286.375)', 'oklch(0.274 0.006 286.033)'],
  ['accent-foreground', 'oklch(0.21 0.006 285.885)', 'oklch(0.985 0 0)'],
  ['destructive', 'oklch(0.577 0.245 27.325)', 'oklch(0.704 0.191 22.216)'],
  ['border', 'oklch(0.92 0.004 286.32)', 'oklch(1 0 0 / 10%)'],
  ['input', 'oklch(0.92 0.004 286.32)', 'oklch(1 0 0 / 15%)'],
  ['ring', 'oklch(0.705 0.015 286.067)', 'oklch(0.552 0.016 285.938)'],
  ['chart-1', 'oklch(0.646 0.222 41.116)', 'oklch(0.488 0.243 264.376)'],
  ['chart-2', 'oklch(0.6 0.118 184.704)', 'oklch(0.696 0.17 162.48)'],
  ['chart-3', 'oklch(0.398 0.07 227.392)', 'oklch(0.769 0.188 70.08)'],
  ['chart-4', 'oklch(0.828 0.189 84.429)', 'oklch(0.627 0.265 303.9)'],
  ['chart-5', 'oklch(0.769 0.188 70.08)', 'oklch(0.645 0.246 16.439)'],
  ['sidebar', 'oklch(0.985 0 0)', 'oklch(0.21 0.006 285.885)'],
  ['sidebar-foreground', 'oklch(0.141 0.005 285.823)', 'oklch(0.985 0 0)'],
  ['sidebar-primary', 'oklch(0.21 0.006 285.885)', 'oklch(0.488 0.243 264.376)'],
  ['sidebar-primary-foreground', 'oklch(0.985 0 0)', 'oklch(0.985 0 0)'],
  ['sidebar-accent', 'oklch(0.967 0.001 286.375)', 'oklch(0.274 0.006 286.033)'],
  ['sidebar-accent-foreground', 'oklch(0.21 0.006 285.885)', 'oklch(0.985 0 0)'],
  ['sidebar-border', 'oklch(0.92 0.004 286.32)', 'oklch(1 0 0 / 10%)'],
  ['sidebar-ring', 'oklch(0.705 0.015 286.067)', 'oklch(0.552 0.016 285.938)'],
];

/**
 * Tailwind entry stylesheet with the tokens shadcn/ui components expect. The
 * application shell keeps its own `--ui-*` variables, so the two never clash.
 */
export function renderShadcnStylesheet() {
  const lines = (format) => THEME_TOKENS.map(format).join('\n');
  return `@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *));

:root {
  --radius: 0.625rem;
${lines(([name, light]) => `  --${name}: ${light};`)}
}

.dark {
${lines(([name, , dark]) => `  --${name}: ${dark};`)}
}

@theme inline {
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
${lines(([name]) => `  --color-${name}: var(--${name});`)}
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }

  body {
    @apply bg-background text-foreground;
  }
}
`;
}

/**
 * @param {{ framework: 'next' | 'vite', isTs: boolean }} options
 */
export function renderComponentsJson({ framework, isTs }) {
  return `${JSON.stringify(
    {
      $schema: 'https://ui.shadcn.com/schema.json',
      style: 'new-york',
      rsc: framework === 'next',
      tsx: isTs,
      tailwind: {
        config: '',
        css: shadcnStylesheetPath(framework),
        baseColor: 'zinc',
        cssVariables: true,
        prefix: '',
      },
      iconLibrary: 'lucide',
      aliases: {
        components: '@/components',
        utils: '@/lib/utils',
        ui: '@/components/ui',
        lib: '@/lib',
        hooks: '@/hooks',
      },
    },
    null,
    2,
  )}\n`;
}

/**
 * @param {'next' | 'vite'} framework
 */
function shadcnStylesheetPath(framework) {
  return framework === 'next' ? 'src/app/globals.css' : 'src/index.css';
}

/**
 * Prepare a React client so `npx shadcn@latest add <component>` works.
 * Sources are TypeScript; JavaScript projects are converted afterwards.
 *
 * @param {string} clientDir
 * @param {{ framework: 'next' | 'vite', isTs: boolean }} options
 */
export async function setupShadcn(clientDir, options) {
  await writeFile(path.join(clientDir, 'components.json'), renderComponentsJson(options));
  await writeFile(path.join(clientDir, 'src', 'lib', 'utils.ts'), CN_HELPER);
  await writeFile(
    path.join(clientDir, ...shadcnStylesheetPath(options.framework).split('/')),
    renderShadcnStylesheet(),
  );

  if (options.framework === 'vite') {
    await scopeVendoredUiRules(clientDir, options.isTs);
  }
}

/**
 * `src/components/ui` holds upstream shadcn/ui code that its CLI re-downloads.
 * Two upstream habits cannot be fixed there, so they are scoped out for that
 * folder only: components exported together with their variants, and (in the
 * JavaScript output) a namespace React import that only served the types.
 *
 * @param {string} clientDir
 * @param {boolean} isTs
 */
async function scopeVendoredUiRules(clientDir, isTs) {
  const configPath = path.join(clientDir, 'eslint.config.js');
  if (!(await pathExists(configPath))) {
    return;
  }

  const source = await fs.readFile(configPath, 'utf8');
  const end = source.lastIndexOf('])');
  if (end === -1 || source.includes('src/components/ui')) {
    return;
  }
  const unusedReact = isTs
    ? ''
    : "\n      'no-unused-vars': ['error', { varsIgnorePattern: '^React$' }],";
  const entry = `  {
    // Vendored shadcn/ui code: variants are exported next to the component.
    files: ['src/components/ui/**'],
    rules: {
      'react-refresh/only-export-components': 'off',${unusedReact}
    },
  },
`;
  await writeFile(configPath, `${source.slice(0, end)}${entry}${source.slice(end)}`);
}
