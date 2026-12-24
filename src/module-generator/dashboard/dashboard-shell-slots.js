import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { modulePaths } from '../modules-orchestrator-helpers.js';

export function hasDashboardShellSlot(config, slot) {
  const paths = modulePaths(config.manifest);
  if (!config.projectRoot) {
    return false;
  }
  const shell = paths.client('shared', 'components', 'navigation', 'DashboardShell');
  return ['.tsx', '.jsx'].some((extension) => {
    const file = path.join(config.projectRoot, `${shell}${extension}`);
    return existsSync(file) && new RegExp(`^ {2}${slot},$`, 'm').test(readFileSync(file, 'utf8'));
  });
}
