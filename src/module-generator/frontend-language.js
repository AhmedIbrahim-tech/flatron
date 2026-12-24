import { applyBootstrapClasses } from '../generators/frontend/bootstrap-classes.js';
import {
  convertTypeScriptToJavaScript,
  toJavaScriptFileName,
} from '../generators/frontend/react/javascript.js';
import { getFrontendRelativePath } from '../utils/project-paths.js';
import { toPortablePath } from '../utils/project-transaction.js';

/**
 * Module planners render TypeScript with utility classes. Their frontend output
 * is adapted here, in one place, to the styling and language of the project.
 * Registry merges are language-converted too; they never contain class lists of
 * their own, only the user's code, so styling leaves them alone.
 *
 * @param {object} modulePlan
 * @param {object} manifest
 */
export function applyFrontendLanguage(modulePlan, manifest) {
  const files = applyBootstrapClasses(modulePlan.files ?? [], manifest?.frontend?.styling);
  const plan = files === modulePlan.files ? modulePlan : { ...modulePlan, files };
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
    files: plan.files.map((file) =>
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
