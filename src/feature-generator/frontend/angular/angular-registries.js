import { getFrontendFilePath } from '../../../utils/project-paths.js';

const BASE_GENERATED_ROUTES = `import type { Routes } from "@angular/router";

export const generatedWebsiteRoutes: Routes = [
];

export const generatedDashboardRoutes: Routes = [
];
`;

const BASE_DASHBOARD_NAV = `export interface DashboardNavItem {
  labelKey: string;
  label: string;
  path: string;
}

export const generatedDashboardNav: DashboardNavItem[] = [
];
`;

const SAMPLE_NAV_ENTRY = /^ {2}\{\n(?: {4}.*\n)*? {4}path: "\/dashboard\/category",\n(?: {4}.*\n)*? {2}\},\n/m;

export function buildAngularPublicNav(config, existingContents) {
  const { kebabPluralName, pluralName } = config.feature;
  const navPath = `/${kebabPluralName}`;
  return insertBeforeArrayClose(
    existingContents,
    'export const generatedPublicNav: PublicNavItem[] = [',
    `  {
    label: ${JSON.stringify(config.labels?.enPlural ?? pluralName)},
    path: "${navPath}",
  },
`,
    `path: "${navPath}"`,
  );
}

export function buildAngularGeneratedRoutes(config, existingContents) {
  const { kebabName, kebabPluralName, camelName } = config.feature;
  const surface = config.surface ?? { dashboard: true, public: false };

  let contents =
    existingContents && existingContents.trim().length > 0
      ? existingContents
      : BASE_GENERATED_ROUTES;

  const publicImportPath = `../features/${kebabPluralName}/${kebabName}.public.routes`;
  const publicEntry = `  {
    path: "${kebabPluralName}",
    loadChildren: () =>
      import("${publicImportPath}").then((m) => m.${camelName}PublicRoutes),
  },
`;

  const importPath = `../features/${kebabPluralName}/${kebabName}.routes`;
  const entry = `  {
    path: "${kebabPluralName}",
    loadChildren: () =>
      import("${importPath}").then((m) => m.${camelName}Routes),
  },
`;

  if (surface.public) {
    contents = insertBeforeArrayClose(
      contents,
      'export const generatedWebsiteRoutes: Routes = [',
      publicEntry,
      publicImportPath,
    );
  }

  if (surface.dashboard) {
    contents = insertBeforeArrayClose(
      contents,
      'export const generatedDashboardRoutes: Routes = [',
      entry,
      importPath,
    );
  }

  return {
    relativePath: getFrontendFilePath(
      config,
      'src',
      'app',
      'router',
      'generated-routes.ts',
    ),
    contents,
  };
}

export function buildAngularDashboardNav(config, existingContents) {
  const { kebabPluralName, camelPluralName } = config.feature;
  const surface = config.surface ?? { dashboard: true, public: false };
  const label = config.labels?.enPlural ?? config.feature.pluralName;

  let contents =
    existingContents && existingContents.trim().length > 0
      ? existingContents
      : BASE_DASHBOARD_NAV;

  if (surface.dashboard) {
    const navPath = `/dashboard/${kebabPluralName}`;
    const entry = `  {
    labelKey: "nav.${camelPluralName}",
    label: "${label}",
    path: "${navPath}",
  },
`;
    if (navPath === '/dashboard/categories') {
      contents = contents.replace(SAMPLE_NAV_ENTRY, '');
    }
    contents = insertBeforeArrayClose(
      contents,
      'export const generatedDashboardNav: DashboardNavItem[] = [',
      entry,
      `path: "${navPath}"`,
    );
  }

  return {
    relativePath: getFrontendFilePath(
      config,
      'src',
      'app',
      'navigation',
      'generated-dashboard-nav.ts',
    ),
    contents,
  };
}

function insertBeforeArrayClose(contents, declaration, entry, token) {
  const start = contents.indexOf(declaration);
  if (start === -1) {
    return contents;
  }

  const closeIndex = contents.indexOf('];', start);
  if (closeIndex === -1) {
    return contents;
  }

  const body = contents.slice(start, closeIndex);
  if (body.includes(token)) {
    return contents;
  }

  const routePath = entry.match(/^ {4}path: "[^"]+",$/m)?.[0];
  const current = routePath
    ? (body.match(/^ {2}\{\n[\s\S]*?^ {2}\},\n/gm) ?? []).find((block) => block.includes(`\n${routePath}\n`))
    : undefined;
  if (current) {
    return contents.slice(0, start) + body.replace(current, () => entry) + contents.slice(closeIndex);
  }

  const before = contents.slice(0, closeIndex);
  const after = contents.slice(closeIndex);
  const separator = before.endsWith('\n') ? '' : '\n';
  return `${before}${separator}${entry}${after}`;
}
