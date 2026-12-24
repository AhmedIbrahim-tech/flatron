import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathExists, writeFile } from '../../utils/filesystem.js';

/**
 * Labels for a feature in every language the scaffold ships. Arabic falls back
 * to the English name until an Arabic label is supplied, so both catalogs
 * always expose the same keys.
 *
 * @param {object} config
 * @returns {{ en: Record<string, string>, ar: Record<string, string> }}
 */
export function featureMessages(config) {
  const { enSingular, enPlural, arSingular, arPlural } = config.labels;
  const arabicName = arSingular ?? enSingular;
  return {
    en: {
      title: enPlural,
      create: `Create ${enSingular}`,
      edit: `Edit ${enSingular}`,
    },
    ar: {
      title: arPlural ?? enPlural,
      create: `إنشاء ${arabicName}`,
      edit: `تعديل ${arabicName}`,
    },
  };
}

/**
 * Merge a feature's labels into the message catalogs of the project. Projects
 * generated without localization have no catalogs and are left untouched.
 *
 * @param {string} frontendDir
 * @param {object} config
 */
export async function writeFeatureMessages(frontendDir, config) {
  const library = config.frontendStrategy?.library;
  const isAngular = library === 'angular';
  if (!isAngular && library !== 'react') {
    return;
  }

  const directory = isAngular
    ? path.join(frontendDir, 'src', 'app', 'core', 'i18n', 'messages')
    : path.join(frontendDir, 'src', 'i18n', 'messages');

  for (const [language, messages] of Object.entries(featureMessages(config))) {
    const filePath = path.join(directory, `${language}.${isAngular ? 'ts' : 'json'}`);
    if (!(await pathExists(filePath))) {
      continue;
    }
    const existing = await fs.readFile(filePath, 'utf8');
    const { camelPluralName } = config.feature;
    await writeFile(
      filePath,
      isAngular
        ? mergeAngularMessages(existing, camelPluralName, messages)
        : mergeJsonMessages(existing, camelPluralName, messages),
    );
  }
}

/**
 * @param {string} source
 * @param {string} featureKey
 * @param {Record<string, string>} messages
 */
export function mergeJsonMessages(source, featureKey, messages) {
  const data = JSON.parse(source);
  data.features = {
    ...data.features,
    [featureKey]: { ...data.features?.[featureKey], ...messages },
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/**
 * Angular catalogs are flat objects keyed by the dotted message id.
 *
 * @param {string} source
 * @param {string} featureKey
 * @param {Record<string, string>} messages
 */
export function mergeAngularMessages(source, featureKey, messages) {
  const lines = source.trimEnd().split(/\r?\n/);
  let end = lines.lastIndexOf('};');
  if (end === -1) {
    return source;
  }
  if (end > 0 && /["'`]$/.test(lines[end - 1])) {
    lines[end - 1] += ',';
  }

  for (const [name, value] of Object.entries(messages)) {
    const key = JSON.stringify(`features.${featureKey}.${name}`);
    const entry = `  ${key}: ${JSON.stringify(value)},`;
    const current = lines.findIndex((line) => line.trimStart().startsWith(`${key}:`));
    if (current === -1) {
      lines.splice(end, 0, entry);
      end += 1;
    } else {
      lines[current] = entry;
    }
  }
  return `${lines.join('\n')}\n`;
}
