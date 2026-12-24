import {
  convertTypeScriptToJavaScript,
  toJavaScriptFileName,
} from '../../generators/frontend/react/javascript.js';
import { isTypeScript } from '../feature-profile.js';

export function emitSource(source, config) {
  if (isTypeScript(config)) {
    return source;
  }
  return convertTypeScriptToJavaScript(source);
}

export function emitFrontendLanguage(files, config) {
  if (isTypeScript(config)) {
    return files;
  }

  return files.map((file) => ({
    ...file,
    relativePath: toJavaScriptFileName(file.relativePath),
    contents: convertTypeScriptToJavaScript(file.contents),
  }));
}

export function frontendSourceName(config, tsName) {
  if (isTypeScript(config)) {
    return tsName;
  }
  return toJavaScriptFileName(tsName);
}
