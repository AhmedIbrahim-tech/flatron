import {
  convertTypeScriptToJavaScript,
  toJavaScriptFileName,
} from '../generators/frontend/react/javascript.js';
import { getFrontendRelativePath } from '../utils/project-paths.js';
import { toPortablePath } from '../utils/project-transaction.js';

/**
 * Module planners render TypeScript. For JavaScript projects their frontend
 * output, including registry merges, is converted here in one place.
 *
 * @param {object} plan
 * @param {object} manifest
 */
export function applyFrontendLanguage(plan, manifest) {
  const isJavaScript =
    manifest?.frontend?.enabled === true &&
    manifest.frontend.library === 'react' &&
    manifest.frontend.language === 'javascript';
  if (!isJavaScript) {
    return plan;
  }

  const frontendRoot = getFrontendRelativePath(manifest);
  const prefix = !frontendRoot || frontendRoot === '.' ? 'src/' : `${toPortablePath(frontendRoot)}/src/`;

  /**
   * @param {string} relativePath
   */
  const isTypeScriptSource = (relativePath) => {
    const portable = toPortablePath(relativePath);
    return portable.startsWith(prefix) && toJavaScriptFileName(portable) !== portable;
  };

  return {
    ...plan,
    files: (plan.files ?? []).map((file) =>
      isTypeScriptSource(file.relativePath)
        ? {
            ...file,
            relativePath: toJavaScriptFileName(file.relativePath),
            contents: convertTypeScriptToJavaScript(file.contents),
          }
        : file,
    ),
    registryUpdates: (plan.registryUpdates ?? []).map((update) =>
      isTypeScriptSource(update.relativePath)
        ? {
            ...update,
            relativePath: toJavaScriptFileName(update.relativePath),
            update: (/** @type {string} */ existing) =>
              convertTypeScriptToJavaScript(update.update(existing)),
          }
        : update,
    ),
  };
}
