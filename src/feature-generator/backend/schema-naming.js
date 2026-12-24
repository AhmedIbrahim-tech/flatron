import fs from 'node:fs';
import path from 'node:path';
import { pluralizePascal } from '../utils/feature-naming.js';
import { isMediaMultiple } from '../fields/field-types.js';
import { isDapperOnly } from './architecture.js';

export const FILES_TABLE = 'Files';
export const FILE_LINK_COLUMN = 'StoredFileId';

export function projectFeatures(config) {
  if (config.projectFeatures) {
    return config.projectFeatures;
  }
  if (!config.projectRoot) {
    return {};
  }
  try {
    const raw = fs.readFileSync(path.join(config.projectRoot, '.fullstack-app.json'), 'utf8');
    return JSON.parse(raw.replace(/^\uFEFF/, ''))?.features ?? {};
  } catch {
    return {};
  }
}

export function resolveTarget(config, field) {
  const target = String(field.target);
  if (target === config.feature.singularName) {
    return { singular: target, plural: config.feature.pluralName, fields: null };
  }

  const known = Object.values(projectFeatures(config)).find(
    (feature) => String(feature?.entity ?? '').toLowerCase() === target.toLowerCase(),
  );
  return {
    singular: target,
    plural: known?.plural ?? pluralizePascal(target),
    fields: Array.isArray(known?.fields) ? known.fields : null,
  };
}

export function collectionStorage(config, field) {
  const owner = config.feature.singularName;
  const ownerColumn = `${owner}Id`;

  if (isMediaMultiple(field)) {
    return {
      kind: 'join',
      table: `${owner}${field.collectionName}`,
      ownerColumn,
      itemColumn: FILE_LINK_COLUMN,
      itemTable: FILES_TABLE,
      uniqueItem: false,
    };
  }

  const target = resolveTarget(config, field);
  if (field.relationshipType === 'one-to-many' && !isDapperOnly(config.orm)) {
    return {
      kind: 'foreignKey',
      table: target.plural,
      ownerColumn: `${owner}${field.collectionName}Id`,
      itemColumn: 'Id',
      itemTable: target.plural,
      uniqueItem: true,
    };
  }

  return {
    kind: 'join',
    table: `${owner}${field.collectionName}`,
    ownerColumn,
    itemColumn: target.singular === owner ? `Related${owner}Id` : `${target.singular}Id`,
    itemTable: target.plural,
    uniqueItem: field.relationshipType === 'one-to-many',
  };
}

export function toManyFilterName(groups, field) {
  const name = `${field.target}Id`;
  return groups.toOne.some((other) => other.foreignKeyName === name)
    ? `${field.collectionName}ItemId`
    : name;
}

export function relationshipDeleteBehavior(config, field) {
  const behavior = field.deleteBehavior;
  if (config.database !== 'sqlserver' || !['Cascade', 'SetNull'].includes(behavior)) {
    return behavior;
  }

  const cascadingToTarget = config.fields.filter(
    (other) =>
      other.kind === 'relationship'
      && other.relationshipType !== 'many-to-many'
      && other.target === field.target
      && ['Cascade', 'SetNull'].includes(other.deleteBehavior),
  );
  const isFirst = cascadingToTarget[0] === field;
  const isSelfReference = field.target === config.feature.singularName;
  return isFirst && !isSelfReference ? behavior : `Client${behavior}`;
}

export function mediaDeleteBehavior(config, field) {
  if (field.required && !field.nullable) {
    return 'Restrict';
  }
  return config.database === 'sqlserver' ? 'ClientSetNull' : 'SetNull';
}
