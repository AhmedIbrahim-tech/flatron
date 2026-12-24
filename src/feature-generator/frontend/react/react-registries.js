import { ensureImport, ensureObjectEntry } from '../../../utils/ts-source.js';

export function reactReducerUpdate(options) {
  const { reducerKey, importName, importPath } = options;
  const importLine = `import ${importName} from "${importPath}";`;
  const entryLine = `  ${reducerKey}: ${importName},`;

  return (existing) => {
    let content =
      existing && existing.trim().length > 0
        ? existing
        : `export const generatedReducers = {};\n`;

    if (content.includes(entryLine)) {
      return content;
    }

    content = ensureImport(content, importLine);
    content = ensureObjectEntry(content, 'generatedReducers', entryLine);
    return content;
  };
}

export function reactDashboardNavUpdate(options) {
  const { navKey, label, href, icon = 'Boxes' } = options;

  return (existing) => {
    let content =
      existing && existing.trim().length > 0
        ? existing
        : defaultReactNav();

    const hrefMarker = `href: "${href}"`;
    if (content.includes(hrefMarker)) {
      return content;
    }

    content = ensureImport(content, `import { ${icon} } from "lucide-react";`);

    const entry = `  {
    labelKey: "nav.${navKey}",
    label: ${JSON.stringify(label)},
    href: "${href}",
    icon: ${icon},
  },`;

    content = ensureArrayEntry(content, 'generatedDashboardNav', entry, hrefMarker);
    return content;
  };
}

function defaultReactNav() {
  return `import type { LucideIcon } from "lucide-react";
import { Boxes } from "lucide-react";

export type DashboardNavItem = {
  labelKey: string;
  label: string;
  href: string;
  icon: LucideIcon;
};

export const generatedDashboardNav: DashboardNavItem[] = [];
`;
}

function ensureArrayEntry(content, arrayName, entry, marker) {
  if (content.includes(marker)) {
    return content;
  }

  const emptyPattern = new RegExp(
    `(const ${arrayName}(?:: DashboardNavItem\\[\\])? = )\\[\\];`,
  );
  if (emptyPattern.test(content)) {
    return content.replace(
      emptyPattern,
      (match, declaration) => `${declaration}[\n${entry}\n];`,
    );
  }

  const filledPattern = new RegExp(
    `(const ${arrayName}(?:: DashboardNavItem\\[\\])? = \\[)([\\s\\S]*?)(\\n\\];)`,
  );
  return content.replace(filledPattern, (match, open, inner, close) => {
    const body = inner.replace(/\s+$/, '');
    return `${open}${body}\n${entry}${close}`;
  });
}
