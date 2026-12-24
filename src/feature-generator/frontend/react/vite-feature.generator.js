export function planViteFeatureFiles(_config) {
  return [];
}

export function buildViteRouteRegistryUpdate(config, existingContents) {
  const {
    singularName: Singular,
    pluralName: Plural,
    kebabPluralName: kebabPlural,
  } = config.feature;
  const ops = config.operations;
  const surface = config.surface ?? { dashboard: true, public: false };

  let content =
    existingContents && existingContents.trim().length > 0
      ? existingContents
      : defaultRegistry();

  const pages = `@/modules/${kebabPlural}/pages`;
  const addPage = (array, routePath, component) => {
    content = registerPage(content, array, { component, from: `${pages}/${component}`, path: routePath });
  };

  if (surface.dashboard) {
    const base = `/dashboard/${kebabPlural}`;
    addPage('generatedDashboardRoutes', base, `${Plural}Page`);
    if (ops.create) {
      addPage('generatedDashboardRoutes', `${base}/create`, `Create${Singular}Page`);
    }
    if (ops.update) {
      addPage('generatedDashboardRoutes', `${base}/:id/edit`, `Edit${Singular}Page`);
    }
  }

  if (surface.public) {
    addPage('generatedWebsiteRoutes', `/${kebabPlural}`, `${Plural}PublicPage`);
  }

  return content;
}

export function viteDashboardRouteUpdate(page) {
  return (existing) =>
    registerPage(existing?.trim() ? existing : defaultRegistry(), 'generatedDashboardRoutes', page);
}

function registerPage(content, arrayName, { component, from, path }) {
  const imported = content.match(new RegExp(`^import (\\w+) from "${from}";`, 'm'));
  let name = imported?.[1] ?? component;
  if (!imported) {
    while (new RegExp(`^import ${name} from `, 'm').test(content)) {
      name = `Feature${name}`;
    }
  }
  return ensureRouteInArray(
    ensureImport(content, `import ${name} from "${from}";`),
    arrayName,
    path,
    `  { path: "${path}", element: <${name} /> },`,
  );
}

function defaultRegistry() {
  return `import type { RouteObject } from "react-router-dom";

export const generatedWebsiteRoutes: RouteObject[] = [];

export const generatedDashboardRoutes: RouteObject[] = [];
`;
}

function ensureImport(content, importLine) {
  if (content.includes(importLine)) {
    return content;
  }

  const lines = content.split('\n');
  let lastImport = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^import\s/.test(lines[index])) {
      lastImport = index;
    }
  }

  if (lastImport === -1) {
    return `${importLine}\n${content}`;
  }

  lines.splice(lastImport + 1, 0, importLine);
  return lines.join('\n');
}

function ensureRouteInArray(content, arrayName, routePath, entryLine) {
  if (content.includes(entryLine.trim())) {
    return content;
  }

  const emptyPattern = new RegExp(
    `export const ${arrayName}(: RouteObject\\[\\])? = \\[\\];`,
  );
  if (emptyPattern.test(content)) {
    return content.replace(
      emptyPattern,
      (match, annotation = '') =>
        `export const ${arrayName}${annotation} = [\n${entryLine}\n];`,
    );
  }

  const filledPattern = new RegExp(
    `(export const ${arrayName}(?:: RouteObject\\[\\])? = \\[)([\\s\\S]*?)(\\n\\];)`,
  );
  return content.replace(filledPattern, (match, open, inner, close) => {
    const lines = inner.replace(/\s+$/, '').split('\n');
    const current = lines.findIndex((line) => line.trim().startsWith(`{ path: "${routePath}", `));
    if (current === -1) {
      lines.push(entryLine);
    } else {
      lines[current] = entryLine;
    }
    return `${open}${lines.join('\n')}${close}`;
  });
}
