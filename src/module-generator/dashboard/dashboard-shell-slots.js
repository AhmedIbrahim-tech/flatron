import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { modulePaths } from '../modules-orchestrator-helpers.js';

const ACCOUNT_STYLES = `
.ui-account {
  display: grid;
  gap: 0.35rem;
  overflow-wrap: anywhere;
}

.ui-account .ui-btn {
  margin-top: 0.4rem;
}
`;

const SIGN_IN_LINK =
  /^([ \t]*)<Link href="\/login" className="ui-btn ui-btn-ghost">\r?\n[ \t]*Account\r?\n[ \t]*<\/Link>/m;

function findDashboardShell(config) {
  if (!config.projectRoot) {
    return null;
  }
  const shell = modulePaths(config.manifest).client('shared', 'components', 'navigation', 'DashboardShell');
  const relativePath = ['.tsx', '.jsx']
    .map((extension) => `${shell}${extension}`)
    .find((file) => existsSync(path.join(config.projectRoot, file)));
  return relativePath
    ? { relativePath, contents: readFileSync(path.join(config.projectRoot, relativePath), 'utf8') }
    : null;
}

function hasSlot(contents, slot) {
  return new RegExp(`^ {2}${slot},\\r?$`, 'm').test(contents);
}

export function hasDashboardShellSlot(config, slot) {
  return hasSlot(findDashboardShell(config)?.contents ?? '', slot);
}

export function addAccountSlot(contents) {
  if (hasSlot(contents, 'account') || !SIGN_IN_LINK.test(contents)) {
    return contents;
  }
  return contents
    .replace(/^ {2}children: ReactNode;(\r?\n)/m, '  account?: ReactNode;$1$&')
    .replace(/^ {2}children,(\r?\n)/m, '  account,$1$&')
    .replace(SIGN_IN_LINK, (link, indent) => {
      const lines = link.replace('Account', 'Sign in').split(/\r?\n/).map((line) => `  ${line}`);
      return [`${indent}{account ?? (`, ...lines, `${indent})}`].join(link.includes('\r\n') ? '\r\n' : '\n');
    });
}

export function addAccountStyles(contents) {
  if (!contents.includes('.ui-topbar {')) {
    return contents;
  }
  const eol = contents.includes('\r\n') ? '\r\n' : '\n';
  const topbar = /^\.ui-topbar \{\r?\n(?!\s*position:)/m;
  const raised = contents.replace(topbar, (rule) => `${rule}  position: relative;${eol}  z-index: 10;${eol}`);
  return raised.includes('.ui-account {')
    ? raised
    : `${raised.trimEnd()}${eol}${ACCOUNT_STYLES.replaceAll('\n', eol)}`;
}

export function planAccountStyles(config) {
  const relativePath = modulePaths(config.manifest).client('styles', 'app-shell.css');
  return config.projectRoot && existsSync(path.join(config.projectRoot, relativePath))
    ? [{ relativePath, update: addAccountStyles }]
    : [];
}

export function planAccountSlot(config) {
  const shell = findDashboardShell(config);
  const hasAccountSlot = hasSlot(addAccountSlot(shell?.contents ?? ''), 'account');
  return {
    hasAccountSlot,
    registryUpdates: hasAccountSlot
      ? [{ relativePath: shell.relativePath, update: addAccountSlot }, ...planAccountStyles(config)]
      : [],
  };
}
