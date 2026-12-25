import {
  convertTypeScriptToJavaScript,
  toJavaScriptFile,
  toJavaScriptFileName,
} from '../generators/frontend/react/javascript.js';
import { getFrontendRelativePath } from '../utils/project-paths.js';
import { toPortablePath } from '../utils/project-transaction.js';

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

  const isTypeScriptSource = (relativePath) => {
    const portable = toPortablePath(relativePath);
    return portable.startsWith(prefix) && toJavaScriptFileName(portable) !== portable;
  };

  return {
    ...plan,
    files: (plan.files ?? []).map((file) =>
      isTypeScriptSource(file.relativePath)
        ? toJavaScriptFile(file)
        : file,
    ),
    registryUpdates: (plan.registryUpdates ?? []).map((update) =>
      isTypeScriptSource(update.relativePath)
        ? {
            ...update,
            relativePath: toJavaScriptFileName(update.relativePath),
            update: (existing) =>
              convertTypeScriptToJavaScript(update.update(existing)),
          }
        : update,
    ),
  };
}
