import fs from 'node:fs';
import path from 'node:path';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { groupFields } from '../fields/field-mappers.js';
import { collectionStorage, FILES_TABLE, resolveTarget } from './schema-naming.js';

/**
 * SQL schema scripts for Dapper-only projects, which have no EF Core migrations.
 * One numbered script per feature: a feature can only reference features that already
 * exist, so running the scripts in name order satisfies every foreign key.
 */

const SCRIPT_NAME = /^(\d{4})_(.+)\.sql$/;

const TYPES = {
  sqlserver: {
    int: 'int', long: 'bigint', double: 'float', boolean: 'bit', Guid: 'uniqueidentifier',
    DateTime: 'datetime2', DateTimeOffset: 'datetimeoffset', enum: 'int', bytes: 'varbinary(16)',
    string: (field) => (field.maxLength > 4000 ? 'nvarchar(max)' : `nvarchar(${field.maxLength})`),
    decimal: (field) => `decimal(${field.precision}, ${field.scale})`,
  },
  postgresql: {
    int: 'integer', long: 'bigint', double: 'double precision', boolean: 'boolean', Guid: 'uuid',
    DateTime: 'timestamp with time zone', DateTimeOffset: 'timestamp with time zone',
    enum: 'integer', bytes: 'bytea',
    string: (field) => `varchar(${field.maxLength})`,
    decimal: (field) => `numeric(${field.precision}, ${field.scale})`,
  },
  sqlite: {
    int: 'INTEGER', long: 'INTEGER', double: 'REAL', boolean: 'INTEGER', Guid: 'TEXT',
    DateTime: 'TEXT', DateTimeOffset: 'TEXT', enum: 'INTEGER', bytes: 'BLOB',
    string: () => 'TEXT',
    decimal: () => 'TEXT',
  },
};

/**
 * @param {object} config
 * @returns {{ relativePath: string, contents: string, writeMode?: string }[]}
 */
export function planDapperSchemaFiles(config) {
  const { pluralName } = config.feature;
  const directory = getBackendFilePath(config, 'Infrastructure', 'Persistence', 'Schema');
  const files = [
    {
      relativePath: getBackendFilePath(config, 'Infrastructure', 'Persistence', 'Schema', 'README.md'),
      contents: renderSchemaReadme(config.database),
      writeMode: 'ifMissing',
    },
  ];

  if (groupFields(config.fields).media.length > 0) {
    files.push({
      relativePath: getBackendFilePath(config, 'Infrastructure', 'Persistence', 'Schema', '0000_Files.sql'),
      contents: renderFilesSchema(config.database),
      writeMode: 'ifMissing',
    });
  }

  files.push({
    relativePath: getBackendFilePath(
      config,
      'Infrastructure',
      'Persistence',
      'Schema',
      scriptName(config.projectRoot, directory, pluralName),
    ),
    contents: renderFeatureSchema(config),
  });
  return files;
}

/**
 * Reuse the script of a feature that is regenerated; otherwise take the next number.
 *
 * @param {string | undefined} projectRoot
 * @param {string} directory
 * @param {string} pluralName
 */
function scriptName(projectRoot, directory, pluralName) {
  const absolute = projectRoot ? path.join(projectRoot, directory) : null;
  const scripts = (absolute && fs.existsSync(absolute) ? fs.readdirSync(absolute) : [])
    .map((name) => name.match(SCRIPT_NAME))
    .filter((match) => match != null);
  const existing = scripts.find((match) => match[2] === pluralName);
  if (existing) {
    return existing[0];
  }
  const last = Math.max(0, ...scripts.map((match) => Number(match[1])));
  return `${String(last + 1).padStart(4, '0')}_${pluralName}.sql`;
}

/**
 * @param {string} database
 */
function dialect(database) {
  const name = TYPES[database] ? database : 'sqlserver';
  const types = TYPES[name];
  const id = (value) => (name === 'sqlserver' ? `[${value}]` : `"${value}"`);
  return {
    name,
    id,
    /** @param {object} field */
    type: (field) => {
      const type = types[field.type];
      return typeof type === 'function' ? type(field) : type;
    },
    /** @param {string} type */
    named: (type) => types[type],
  };
}

/**
 * @param {ReturnType<typeof dialect>} sql
 * @param {string} table
 * @param {string[]} lines
 */
function createTable(sql, table, lines) {
  if (sql.name !== 'sqlserver') {
    return `CREATE TABLE IF NOT EXISTS ${sql.id(table)} (\n${lines.map((line) => `    ${line}`).join(',\n')}\n);`;
  }
  return `IF OBJECT_ID(N'[${table}]', N'U') IS NULL
BEGIN
    CREATE TABLE [${table}] (
${lines.map((line) => `        ${line}`).join(',\n')}
    );
END;`;
}

/**
 * @param {ReturnType<typeof dialect>} sql
 * @param {string} table
 * @param {string} column
 * @param {boolean} [unique]
 */
function createIndex(sql, table, column, unique = false) {
  const name = `IX_${table}_${column}`;
  const kind = unique ? 'UNIQUE INDEX' : 'INDEX';
  if (sql.name !== 'sqlserver') {
    return `CREATE ${kind} IF NOT EXISTS ${sql.id(name)} ON ${sql.id(table)} (${sql.id(column)});`;
  }
  return `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'${name}' AND object_id = OBJECT_ID(N'[${table}]'))
    CREATE ${kind} [${name}] ON [${table}] ([${column}]);`;
}

/**
 * @param {ReturnType<typeof dialect>} sql
 */
function baseColumns(sql) {
  const column = (name, type, suffix) => `${sql.id(name)} ${sql.named(type)} ${suffix}`;
  return [
    column('Id', 'Guid', 'NOT NULL PRIMARY KEY'),
    column('CreatedAtUtc', 'DateTime', 'NOT NULL'),
    column('UpdatedAtUtc', 'DateTime', 'NULL'),
    column('IsDeleted', 'boolean', 'NOT NULL'),
    column('DeletedAtUtc', 'DateTime', 'NULL'),
    column('RowVersion', 'bytes', 'NOT NULL'),
  ];
}

/**
 * @param {ReturnType<typeof dialect>} sql
 * @param {string} table
 * @param {string} column
 * @param {string} target
 * @param {string} [onDelete]
 */
function foreignKey(sql, table, column, target, onDelete = 'NO ACTION') {
  return `CONSTRAINT ${sql.id(`FK_${table}_${column}`)} FOREIGN KEY (${sql.id(column)}) REFERENCES ${sql.id(target)} (${sql.id('Id')}) ON DELETE ${onDelete}`;
}

/**
 * Rows are soft-deleted, so foreign keys never cascade from a referenced entity.
 *
 * @param {object} config
 */
export function renderFeatureSchema(config) {
  const sql = dialect(config.database);
  const groups = groupFields(config.fields);
  const table = config.feature.pluralName;

  const references = [
    ...groups.toOne.map((field) => ({
      column: field.foreignKeyName,
      nullable: field.nullable,
      target: resolveTarget(config, field).plural,
    })),
    ...groups.mediaSingle.map((field) => ({
      column: field.foreignKeyName,
      nullable: !field.required || field.nullable,
      target: FILES_TABLE,
    })),
  ];

  const lines = [
    ...baseColumns(sql),
    ...[...groups.scalar, ...groups.enums].map(
      (field) => `${sql.id(field.name)} ${sql.type(field)} ${field.nullable ? 'NULL' : 'NOT NULL'}`,
    ),
    ...references.map(
      ({ column, nullable }) => `${sql.id(column)} ${sql.named('Guid')} ${nullable ? 'NULL' : 'NOT NULL'}`,
    ),
    ...references.map(({ column, target }) => foreignKey(sql, table, column, target)),
  ];

  const statements = [
    createTable(sql, table, lines),
    ...references.map(({ column }) => createIndex(sql, table, column)),
  ];

  for (const field of [...groups.toMany, ...groups.mediaMultiple]) {
    const link = collectionStorage(config, field);
    statements.push(
      createTable(sql, link.table, [
        `${sql.id(link.ownerColumn)} ${sql.named('Guid')} NOT NULL`,
        `${sql.id(link.itemColumn)} ${sql.named('Guid')} NOT NULL`,
        `CONSTRAINT ${sql.id(`PK_${link.table}`)} PRIMARY KEY (${sql.id(link.ownerColumn)}, ${sql.id(link.itemColumn)})`,
        foreignKey(sql, link.table, link.ownerColumn, table, 'CASCADE'),
        foreignKey(sql, link.table, link.itemColumn, link.itemTable),
      ]),
      createIndex(sql, link.table, link.itemColumn, link.uniqueItem),
    );
  }

  return `-- ${table}: tables used by the generated Dapper repository. Safe to run more than once.\n\n${statements.join('\n\n')}\n`;
}

/**
 * @param {string} database
 */
export function renderFilesSchema(database) {
  const sql = dialect(database);
  const text = (name, maxLength) => `${sql.id(name)} ${sql.type({ type: 'string', maxLength })} NOT NULL`;
  return `-- Metadata of uploaded images and files. Safe to run more than once.\n\n${createTable(sql, FILES_TABLE, [
    ...baseColumns(sql),
    text('FileName', 260),
    text('ContentType', 128),
    `${sql.id('Size')} ${sql.named('long')} NOT NULL`,
    text('StoragePath', 512),
  ])}\n`;
}

const APPLY_COMMANDS = {
  sqlserver: 'Get-ChildItem *.sql | Sort-Object Name | ForEach-Object { sqlcmd -S <server> -d <database> -E -I -b -i $_.FullName }',
  postgresql: 'for script in *.sql; do psql "<connection-url>" -v ON_ERROR_STOP=1 --single-transaction -f "$script"; done',
  sqlite: 'for script in *.sql; do sqlite3 <path-to-app.db> < "$script"; done',
};

/**
 * @param {string} database
 */
function renderSchemaReadme(database) {
  return `# Database schema

This project uses Dapper without EF Core, so there are no migrations. The generator writes
one SQL script per feature in this folder.

Run the scripts in file name order from this folder:

\`\`\`
${APPLY_COMMANDS[database] ?? APPLY_COMMANDS.sqlserver}
\`\`\`

- The number is the order in which features were created. A feature only references features
  with a lower number.
- Every statement checks whether its table or index exists, so the scripts can run again.
- The scripts create missing tables. They do not change existing ones: after regenerating a
  feature with different fields, write the matching \`ALTER TABLE\` statements yourself.
- If a regenerated feature now references a feature with a higher number, rename its script
  so it comes after that feature.
`;
}
