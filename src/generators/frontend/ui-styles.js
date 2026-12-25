import { readFileSync } from 'node:fs';
import path from 'node:path';
import { templatesRoot } from '../../utils/filesystem.js';

export const BOOTSTRAP_STYLESHEET = `@import "bootstrap/dist/css/bootstrap.min.css" layer(bootstrap);

:root {
  --bs-primary: var(--ui-accent);
  --bs-primary-rgb: 11, 97, 88;
  --bs-link-color-rgb: 11, 97, 88;
  --bs-link-hover-color-rgb: 8, 74, 67;
  --bs-body-color: var(--ui-ink);
  --bs-body-bg: var(--ui-bg);
  --bs-body-font-family: var(--ui-font);
  --bs-border-color: var(--ui-line);
  --bs-border-radius: var(--ui-radius);
}

.btn-primary {
  --bs-btn-bg: var(--ui-accent);
  --bs-btn-border-color: var(--ui-accent);
  --bs-btn-hover-bg: var(--ui-accent-hover);
  --bs-btn-hover-border-color: var(--ui-accent-hover);
  --bs-btn-active-bg: var(--ui-accent-hover);
}
`;

export function readUiStylesheet() {
  return readFileSync(
    path.join(templatesRoot(), 'frontend', 'shared', 'src', 'styles', 'app-shell.css'),
    'utf8',
  ).replaceAll('\r\n', '\n');
}

function splitRules(source) {
  const rules = [];
  let position = 0;
  while (position < source.length) {
    const open = source.indexOf('{', position);
    if (open === -1) {
      break;
    }
    let depth = 1;
    let index = open + 1;
    while (depth > 0 && index < source.length) {
      depth += source[index] === '{' ? 1 : source[index] === '}' ? -1 : 0;
      index += 1;
    }
    rules.push({ selector: source.slice(position, open).trim(), body: source.slice(open + 1, index - 1) });
    position = index;
  }
  return rules;
}

const classNames = (source) => new Set(source.match(/\.ui-[\w-]+/g) ?? []);

function missingRules(source, defined, indent = '') {
  return splitRules(source).flatMap(({ selector, body }) => {
    if (selector.startsWith('@media')) {
      const inner = missingRules(body, defined, '  ');
      return inner.length > 0 ? [`${selector} {\n${inner.join('\n\n')}\n}`] : [];
    }
    const isMissing = [...classNames(selector)].some((name) => !defined.has(name));
    return isMissing ? [`${indent}${selector} {${body}}`] : [];
  });
}

export function addMissingUiStyles(existing) {
  const template = readUiStylesheet();
  const rules = missingRules(template, classNames(existing));
  if (rules.length === 0) {
    return existing;
  }

  const tokens = new Map(
    [...template.matchAll(/^ {2}(--ui-[\w-]+): ([^;]+);$/gm)].map(([, name, value]) => [name, value]),
  );
  const added = rules
    .join('\n\n')
    .replace(/var\((--ui-[\w-]+)\)/g, (reference, name) =>
      existing.includes(`${name}:`) ? reference : (tokens.get(name) ?? reference),
    );
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  return `${existing.trimEnd()}${eol}${eol}${added.replaceAll('\n', eol)}${eol}`;
}
