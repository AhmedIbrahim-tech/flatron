import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { paths } from '../modules-orchestrator-helpers.js';

/**
 * Whether the scaffolded React dashboard shell accepts a control in its top bar.
 * The shell belongs to the user, so projects created before a slot existed keep
 * their layout untouched.
 *
 * @param {{ projectRoot?: string }} config
 * @param {'notifications' | 'account'} slot
 */
export function hasDashboardShellSlot(config, slot) {
  if (!config.projectRoot) {
    return false;
  }
  const shell = paths.client('shared', 'components', 'navigation', 'DashboardShell');
  return ['.tsx', '.jsx'].some((extension) => {
    const file = path.join(config.projectRoot, `${shell}${extension}`);
    return existsSync(file) && new RegExp(`^ {2}${slot},$`, 'm').test(readFileSync(file, 'utf8'));
  });
}
