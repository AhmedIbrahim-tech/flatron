import { ensureImport, ensureObjectEntry } from '../../../utils/ts-source.js';

export function buildGeneratedReducers(config, existingContents) {
  const { camelPluralName: camelPlural, kebabPluralName: kebabPlural } =
    config.feature;

  const importLine = `import ${camelPlural}Reducer from "@/modules/${kebabPlural}/slices/${camelPlural}.slice";`;
  const entryLine = `  ${camelPlural}: ${camelPlural}Reducer,`;

  let content =
    existingContents && existingContents.trim().length > 0
      ? existingContents
      : defaultReducers();

  if (content.includes(entryLine)) {
    return content;
  }

  content = ensureImport(content, importLine);
  content = ensureObjectEntry(content, 'generatedReducers', entryLine);
  return content;
}

export function buildGeneratedDashboardNav(config, existingContents) {
  const { camelPluralName: camelPlural, kebabPluralName: kebabPlural } =
    config.feature;
  const enPlural = config.labels?.enPlural ?? config.feature.pluralName;

  let content =
    existingContents && existingContents.trim().length > 0
      ? existingContents
      : defaultDashboardNav();

  const hrefMarker = `href: "/dashboard/${kebabPlural}"`;
  if (content.includes(hrefMarker)) {
    return content;
  }

  content = ensureImport(content, 'import { Boxes } from "lucide-react";');

  const entry = `  {
    labelKey: "nav.${camelPlural}",
    label: ${JSON.stringify(enPlural)},
    href: "/dashboard/${kebabPlural}",
    icon: Boxes,
  },`;

  content = ensureArrayEntry(content, 'generatedDashboardNav', entry, hrefMarker);
  return content;
}

function defaultReducers() {
  return `export const generatedReducers = {};
`;
}

function defaultDashboardNav() {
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
    `export const ${arrayName}(: DashboardNavItem\\[\\])? = \\[\\];`,
  );
  if (emptyPattern.test(content)) {
    return content.replace(
      emptyPattern,
      (match, annotation = '') =>
        `export const ${arrayName}${annotation} = [\n${entry}\n];`,
    );
  }

  const filledPattern = new RegExp(
    `(export const ${arrayName}(?:: DashboardNavItem\\[\\])? = \\[)([\\s\\S]*?)(\\n\\];)`,
  );
  return content.replace(filledPattern, (match, open, inner, close) => {
    const body = inner.replace(/\s+$/, '');
    return `${open}${body}\n${entry}${close}`;
  });
}
