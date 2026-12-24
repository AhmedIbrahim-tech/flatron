import fs from 'node:fs';
import path from 'node:path';
import { pluralizePascal } from '../utils/feature-naming.js';
import { isMediaMultiple } from '../fields/field-types.js';
import { isDapperOnly } from './architecture.js';

/**
 * Database names shared by the EF Core configuration, the Dapper SQL, and the
 * Dapper-only schema scripts. All three must agree: hybrid projects read through
 * Dapper what EF Core migrations created.
 */

export const FILES_TABLE = 'Files';
export const FILE_LINK_COLUMN = 'StoredFileId';

/**
 * Features already registered in the project, in creation order.
 *
 * @param {object} config
 * @returns {Record<string, { entity: string, plural: string, fields?: { name: string, kind: string, required?: boolean }[] }>}
 */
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

/**
 * Resolve the entity a relationship points at. The plural is taken from the project
 * manifest because the target may have been created with `--plural`.
 *
 * @param {object} config
 * @param {object} field
 * @returns {{ singular: string, plural: string, fields: { name: string, kind: string, required?: boolean }[] | null }}
 */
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

/**
 * How a to-many relationship or multiple-media field is stored.
 *
 * - `join`: a link table owned by this feature (many-to-many, multiple media, and
 *   one-to-many in Dapper-only projects, where another feature's table is never altered).
 *   `uniqueItem` marks links whose item belongs to at most one owner.
 * - `foreignKey`: EF Core one-to-many, a foreign key column on the target table.
 *
 * @param {object} config
 * @param {object} field
 */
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

/**
 * Search filter property for a to-many relationship, e.g. `TagId`.
 * Falls back to the collection name when a to-one field already uses that name.
 *
 * @param {ReturnType<typeof import('../fields/field-types.js').groupFields>} groups
 * @param {object} field
 */
export function toManyFilterName(groups, field) {
  const name = `${field.target}Id`;
  return groups.toOne.some((other) => other.foreignKeyName === name)
    ? `${field.collectionName}ItemId`
    : name;
}

/**
 * EF Core delete behavior that SQL Server can actually apply.
 *
 * SQL Server refuses a table with more than one cascading path to the same parent
 * (error 1785), and `dotnet ef migrations add` does not detect it. Duplicated or
 * self-referencing cascades therefore run on the client for that provider.
 *
 * @param {object} config
 * @param {object} field
 */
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

/**
 * @param {object} config
 * @param {object} field
 */
export function mediaDeleteBehavior(config, field) {
  if (field.required && !field.nullable) {
    return 'Restrict';
  }
  // Two SET NULL paths from one table to Files are also rejected by SQL Server.
  return config.database === 'sqlserver' ? 'ClientSetNull' : 'SetNull';
}
