import fs from 'node:fs';
import path from 'node:path';
import { groupFields, hasMediaField } from '../fields/field-types.js';
import { SYSTEM_FIELD_NAMES } from '../utils/safe-generation.js';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { isMvc, isRazorPages } from './architecture.js';
import { projectFeatures, resolveTarget } from './schema-naming.js';

/**
 * Reject backend features that would generate code that cannot compile or would lose
 * data. Runs while planning, before any file is written.
 *
 * @param {object} config
 * @param {{ hasFileStorage?: boolean }} [context]
 */
export function assertBackendFeatureSupported(config, context = {}) {
  assertSearchAvailable(config);
  assertUniqueMembers(config);
  assertRelationshipTargets(config);
  assertFilesNameAvailable(config, context);
  assertEnumsMatchExisting(config);
}

/**
 * @param {object} config
 */
function assertSearchAvailable(config) {
  const isWeb = isMvc(config.presentation) || isRazorPages(config.presentation);
  if (isWeb && !config.operations.search) {
    throw new Error(
      `Feature "${config.feature.singularName}" cannot use --no-search with MVC or Razor Pages: the Index page is built on the search query.`,
    );
  }
}

/**
 * Every generated entity, DTO, and command member must have a distinct name.
 * @param {object} config
 */
function assertUniqueMembers(config) {
  const { singularName } = config.feature;
  /** @type {Map<string, string>} */
  const owners = new Map();
  for (const name of SYSTEM_FIELD_NAMES) {
    owners.set(name, 'the BaseEntity infrastructure');
  }

  for (const field of config.fields) {
    const names = new Set(
      [field.name, field.foreignKeyName, field.displayName, field.commandIdsName].filter(Boolean),
    );
    for (const name of names) {
      if (name === singularName) {
        throw new Error(
          `Field "${field.name}" cannot use the name of its own feature "${singularName}": C# does not allow a member named after its enclosing type.`,
        );
      }
      if (owners.has(name)) {
        const isIdList = name === field.commandIdsName && field.kind === 'relationship';
        throw new Error(
          isIdList
            ? `Relationships ${owners.get(name)} and "${field.name}" both target "${field.target}" and would both be saved as "${name}". Only one to-many relationship per target entity is supported.`
            : `Field "${field.name}" generates a member named "${name}" that is already used by ${owners.get(name)}. Rename one of the fields.`,
        );
      }
      owners.set(name, `"${field.name}"`);
    }
  }
}

/**
 * The display member is read as text from the target entity.
 * @param {object} config
 */
function assertRelationshipTargets(config) {
  for (const field of groupFields(config.fields).relationships) {
    const target = resolveTarget(config, field);
    if (!target.fields) {
      continue;
    }

    const display = target.fields.find((candidate) => candidate.name === field.display);
    if (!display || display.kind !== 'string') {
      const available = target.fields
        .filter((candidate) => candidate.kind === 'string')
        .map((candidate) => candidate.name);
      throw new Error(
        `Relationship "${field.name}" displays "${field.target}.${field.display}", but ${
          display ? `that field is ${display.kind}, not a string` : 'that field does not exist'
        }. ${
          available.length > 0
            ? `Use display=<field> with one of: ${available.join(', ')}.`
            : `Add a string field to "${field.target}" first.`
        }`,
      );
    }
  }
}

/**
 * Uploaded files are stored as the `StoredFile` entity in the `Files` table.
 * @param {object} config
 * @param {{ hasFileStorage?: boolean }} context
 */
function assertFilesNameAvailable(config, context) {
  const usesStorage = hasMediaField(config.fields) || context.hasFileStorage === true;
  if (!usesStorage) {
    return;
  }

  const names = [
    { entity: config.feature.singularName, plural: config.feature.pluralName },
    ...Object.values(projectFeatures(config)),
  ];
  const clash = names.find(
    (feature) => feature?.plural === 'Files' || feature?.entity === 'StoredFile',
  );
  if (clash) {
    throw new Error(
      `Feature "${clash.entity}" conflicts with the file storage used by image and file fields, which owns the StoredFile entity and the Files table and routes. Use a different feature name or plural.`,
    );
  }
}

/**
 * Enum files are shared between features and never overwritten, so a second feature
 * that declares other values would silently get the first feature's members.
 * @param {object} config
 */
function assertEnumsMatchExisting(config) {
  if (!config.projectRoot) {
    return;
  }

  for (const field of groupFields(config.fields).enums) {
    const file = path.join(
      config.projectRoot,
      getBackendFilePath(config, 'Domain', 'Enums', `${field.enumName}.cs`),
    );
    if (!fs.existsSync(file)) {
      continue;
    }

    const body = fs.readFileSync(file, 'utf8').match(/enum\s+\w+[^{]*\{([^}]*)\}/)?.[1] ?? '';
    const members = body
      .replace(/\/\/.*$/gm, '')
      .split(',')
      .map((member) => member.split('=')[0].replace(/\[[^\]]*\]/g, '').trim())
      .filter(Boolean);
    const missing = field.enumValues.filter((value) => !members.includes(value));
    if (missing.length > 0) {
      throw new Error(
        `Enum "${field.enumName}" already exists with the values ${members.join(', ')} and does not define ${missing.join(', ')}. Use another enum name, or add the values to ${field.enumName}.cs first.`,
      );
    }
  }
}
