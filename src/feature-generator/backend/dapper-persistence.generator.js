import { getBackendFilePath } from '../../utils/project-paths.js';
import { groupFields } from '../fields/field-mappers.js';
import {
  canBeLookupTarget,
  LOOKUP_DEFAULT_TAKE,
  lookupDisplayMember,
  lookupMaxTake,
} from './lookup.generator.js';
import { hasReferences } from './dapper-application.generator.js';
import { planDapperSchemaFiles } from './dapper-schema.generator.js';
import { fileFieldKey } from './file-policy.js';
import { collectionStorage, FILES_TABLE, resolveTarget, toManyFilterName } from './schema-naming.js';
import {
  dapperReadRepositoryClassName,
  dapperReadRepositoryName,
  isDapperOnly,
  isServicesArchitecture,
} from './architecture.js';
import {
  applicationFeatureNamespace,
  applicationModuleNamespace,
  infrastructureDiPath,
  upsertInfrastructureRegistration as upsertInfraRegistrations,
} from './clean-architecture.js';

/**
 * Plan the Dapper repository, and the SQL schema script when no EF Core migrations exist.
 * @param {object} config
 */
export function planDapperPersistenceFiles(config) {
  const interfaceName = dapperReadRepositoryName(config);
  const className = dapperReadRepositoryClassName(config);

  return [
    {
      relativePath: getBackendFilePath(
        config,
        'Application',
        'Abstractions',
        'Persistence',
        `${interfaceName}.cs`,
      ),
      contents: renderRepositoryInterface(config),
    },
    {
      relativePath: getBackendFilePath(
        config,
        'Infrastructure',
        'Persistence',
        'Repositories',
        `${className}.cs`,
      ),
      contents: renderRepositoryImplementation(config),
    },
    ...(isDapperOnly(config.orm) ? planDapperSchemaFiles(config) : []),
  ];
}

/**
 * @param {object} config
 */
export function planDapperRepositoryRegistry(config) {
  const ns = config.projectName;
  const interfaceName = dapperReadRepositoryName(config);
  const className = dapperReadRepositoryClassName(config);
  return {
    relativePath: infrastructureDiPath(config),
    update: (existing) =>
      upsertInfrastructureRegistration(
        existing,
        ns,
        `using ${ns}.Application.Abstractions.Persistence;`,
        `using ${ns}.Infrastructure.Persistence.Repositories;`,
        `        services.AddScoped<${interfaceName}, ${className}>();`,
      ),
  };
}

/**
 * @param {string} existing
 * @param {string} ns
 * @param {string} usingA
 * @param {string} usingB
 * @param {string} registration
 */
export function upsertInfrastructureRegistration(existing, ns, usingA, usingB, registration) {
  return upsertInfraRegistrations(existing, ns, [usingA, usingB], registration);
}

/**
 * Resolve query/DTO namespaces referenced by Dapper repository interfaces and
 * implementations so they always match the canonical CQRS (`Features.{Singular}`)
 * or Application Services (`Modules.{Plural}`) namespace model.
 *
 * @param {object} config
 * @returns {string[]}
 */
export function dapperQueryUsings(config) {
  const ns = config.projectName;
  const ops = config.operations;
  const isServices = isServicesArchitecture(config.architecture);
  /** @type {string[]} */
  const usings = [];

  if (ops.search) {
    usings.push(
      isServices
        ? `using ${applicationModuleNamespace(config, 'DTOs')};`
        : `using ${applicationFeatureNamespace(config, 'Queries', 'Search')};`,
    );
  }

  if (canBeLookupTarget(config)) {
    usings.push(`using ${ns}.Application.Common.Models;`);
    if (!isServices) {
      usings.push(`using ${applicationFeatureNamespace(config, 'Queries', 'Lookup')};`);
    }
  }

  return usings;
}

/**
 * @param {object} config
 */
function renderRepositoryInterface(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;
  const ops = config.operations;
  const queriesOnly = !isDapperOnly(config.orm);
  const interfaceName = dapperReadRepositoryName(config);
  const isServices = isServicesArchitecture(config.architecture);
  const searchQueryType = isServices ? `Search${pluralName}Dto` : `Search${pluralName}Query`;
  const methods = [];

  if (ops.search) {
    methods.push(
      `    Task<(IReadOnlyList<${singularName}> Items, int TotalCount)> SearchAsync(${searchQueryType} query, CancellationToken cancellationToken);`,
    );
  }
  if (canBeLookupTarget(config)) {
    if (isServices) {
      methods.push(
        '    Task<IReadOnlyList<LookupItemDto>> LookupAsync(string? search, int take, CancellationToken cancellationToken);',
      );
    } else {
      methods.push(
        `    Task<IReadOnlyList<LookupItemDto>> LookupAsync(Lookup${pluralName}Query query, CancellationToken cancellationToken);`,
      );
    }
  }
  if (needsGetById(config)) {
    methods.push(
      `    Task<${singularName}?> GetByIdAsync(Guid id, CancellationToken cancellationToken);`,
    );
  }
  if (!queriesOnly && (ops.create || ops.update) && hasReferences(config)) {
    methods.push(`
    /// <summary>Returns an error when a referenced entity is missing or a file breaks its field limits.</summary>
    Task<Error?> ValidateReferencesAsync(${singularName} entity, CancellationToken cancellationToken);
`);
  }
  if (!queriesOnly && ops.create) {
    methods.push(`    Task InsertAsync(${singularName} entity, CancellationToken cancellationToken);`);
  }
  if (!queriesOnly && ops.update) {
    methods.push(`    /// <summary>Returns false when the row was changed or deleted since it was read.</summary>
    Task<bool> UpdateAsync(${singularName} entity, byte[] expectedRowVersion, CancellationToken cancellationToken);`);
  }
  if (!queriesOnly && ops.delete) {
    methods.push(`    Task<bool> SoftDeleteAsync(Guid id, CancellationToken cancellationToken);`);
  }
  if (!queriesOnly && ops.restore) {
    methods.push(`    Task<bool> RestoreAsync(Guid id, CancellationToken cancellationToken);`);
  }

  const usings = [
    `using ${ns}.Domain.Entities;`,
    ...dapperQueryUsings(config),
  ];
  if (!queriesOnly && (ops.create || ops.update) && hasReferences(config)) {
    usings.push(`using ${ns}.Application.Common.Results;`);
  }

  return `${[...new Set(usings)].join('\n')}

namespace ${ns}.Application.Abstractions.Persistence;

public interface ${interfaceName}
{
${methods.join('\n')}
}
`;
}

/**
 * Create, update, and restore re-read the row to return hydrated relations.
 * @param {object} config
 */
function needsGetById(config) {
  const ops = config.operations;
  return Boolean(
    ops.getById || (isDapperOnly(config.orm) && (ops.create || ops.update || ops.restore)),
  );
}

/**
 * @param {object} config
 */
function renderRepositoryImplementation(config) {
  const { singularName } = config.feature;
  const ns = config.projectName;
  const ops = config.operations;
  const interfaceName = dapperReadRepositoryName(config);
  const className = dapperReadRepositoryClassName(config);
  const groups = groupFields(config.fields);
  const sql = sqlDialect(config.database ?? 'sqlserver');
  const model = { config, groups, sql, table: sql.id(config.feature.pluralName) };
  const collections = collectionFields(model);
  const display = lookupDisplayMember(config);

  const writes = isDapperOnly(config.orm);
  const saves = writes && (ops.create || ops.update);
  const validates = saves && hasReferences(config);
  const reads = ops.search || needsGetById(config);

  const usings = [
    'using System.Data;',
    'using Dapper;',
    `using ${ns}.Application.Abstractions.Persistence;`,
    `using ${ns}.Domain.Entities;`,
    ...dapperQueryUsings(config),
  ];
  if (validates) {
    usings.push(`using ${ns}.Application.Common.Results;`);
    if (groups.media.length > 0) {
      usings.push(`using ${ns}.Application.Abstractions.Storage;`);
    }
  }

  const methods = [];
  if (ops.search) methods.push(renderSearchMethod(model));
  if (canBeLookupTarget(config) && display) methods.push(renderLookupMethod(model, display));
  if (needsGetById(config)) methods.push(renderGetByIdMethod(model));
  if (validates) methods.push(renderValidateReferences(model));
  if (writes && ops.create) methods.push(renderInsertMethod(model, collections));
  if (writes && ops.update) methods.push(renderUpdateMethod(model, collections));
  if (writes && ops.delete) methods.push(renderSoftDeleteMethod(model));
  if (writes && ops.restore) methods.push(renderRestoreMethod(model));
  if (reads) methods.push(renderQueryHelper(model));
  if (reads && collections.length > 0) methods.push(renderLoadCollections(model, collections));
  if (saves && collections.length > 0) methods.push(renderSaveCollections(model, collections));

  const constants = reads
    ? `    private const string SelectColumns =
        "${selectColumns(model).join(', ')}";

    private const string FromTable =
        "${fromClause(model)}";

`
    : '';
  const linkRow = reads && collections.length > 0
    ? `

    private sealed class LinkedItem
    {
        public Guid OwnerId { get; init; }

        public Guid Id { get; init; }

        public string? DisplayName { get; init; }
    }`
    : '';

  return `${[...new Set(usings)].join('\n')}

namespace ${ns}.Infrastructure.Persistence.Repositories;

public sealed class ${className} : ${interfaceName}
{
${constants}    private readonly IDbConnectionFactory _connections;

    public ${className}(IDbConnectionFactory connections)
    {
        _connections = connections;
    }

${methods.join('\n\n')}${linkRow}
}
`;
}

/**
 * SQL fragments that differ between providers. Quoted identifiers are escaped for use
 * inside a C# string literal.
 *
 * @param {string} database
 */
function sqlDialect(database) {
  const isPostgres = database === 'postgresql';
  const isSqlServer = database === 'sqlserver';
  return {
    database,
    /** @param {string} name */
    id: (name) => (isSqlServer ? `[${name}]` : `\\"${name}\\"`),
    false: isPostgres ? 'FALSE' : '0',
    true: isPostgres ? 'TRUE' : '1',
    like: isPostgres ? 'ILIKE' : 'LIKE',
    paging: isSqlServer
      ? 'OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY'
      : 'LIMIT @PageSize OFFSET @Offset',
    top: isSqlServer ? 'OFFSET 0 ROWS FETCH NEXT @Take ROWS ONLY' : 'LIMIT @Take',
    /**
     * Npgsql binds an array parameter; the other providers rely on Dapper list expansion.
     * @param {string} parameter
     */
    in: (parameter) => (isPostgres ? `= ANY(${parameter})` : `IN ${parameter}`),
  };
}

/**
 * Columns written on both insert and update.
 * @param {ReturnType<typeof groupFields>} groups
 */
function fieldColumns(groups) {
  return [
    ...groups.scalar.map((field) => field.name),
    ...groups.enums.map((field) => field.name),
    ...groups.toOne.map((field) => field.foreignKeyName),
    ...groups.mediaSingle.map((field) => field.foreignKeyName),
  ];
}

/**
 * To-many relationships and multiple media, with where their links are stored.
 * @param {{ config: object, groups: ReturnType<typeof groupFields> }} model
 */
function collectionFields({ config, groups }) {
  return [
    ...groups.toMany.map((field) => ({ field, type: field.target, display: field.display })),
    ...groups.mediaMultiple.map((field) => ({ field, type: 'StoredFile', display: null })),
  ].map((entry) => ({
    ...entry,
    name: entry.field.collectionName,
    storage: collectionStorage(config, entry.field),
  }));
}

/** Aliases of the joined to-one tables: r0, r1, ... */
const joinAlias = (index) => `r${index}`;

function selectColumns({ groups, sql }) {
  const own = [
    'Id',
    'CreatedAtUtc',
    'UpdatedAtUtc',
    'IsDeleted',
    'DeletedAtUtc',
    'RowVersion',
    ...fieldColumns(groups),
  ].map((name) => `t.${sql.id(name)}`);
  const related = groups.toOne.flatMap((field, index) => [
    `${joinAlias(index)}.${sql.id('Id')}`,
    `${joinAlias(index)}.${sql.id(field.display)}`,
  ]);
  return [...own, ...related];
}

function fromClause({ config, groups, sql, table }) {
  const joins = groups.toOne.map((field, index) => {
    const alias = joinAlias(index);
    return ` LEFT JOIN ${sql.id(resolveTarget(config, field).plural)} ${alias} ON ${alias}.${sql.id('Id')} = t.${sql.id(field.foreignKeyName)}`;
  });
  return `${table} t${joins.join('')}`;
}

function searchFilter(property, condition) {
  return `        if (query.${property}.HasValue)
        {
            filters.Add("${condition}");
            parameters.Add("${property}", query.${property});
        }`;
}

function linkFilter({ config, groups, sql }, field) {
  const { kind, table, ownerColumn, itemColumn } = collectionStorage(config, field);
  const property = toManyFilterName(groups, field);
  // The foreign key form (hybrid one-to-many) keeps the owner id on the item itself.
  const owner = `l.${sql.id(ownerColumn)} = t.${sql.id('Id')}`;
  const item = `l.${sql.id(kind === 'join' ? itemColumn : 'Id')} = @${property}`;
  return searchFilter(
    property,
    `EXISTS (SELECT 1 FROM ${sql.id(table)} l WHERE ${owner} AND ${item})`,
  );
}

function renderSearchMethod(model) {
  const { config, groups, sql, table } = model;
  const { singularName, pluralName } = config.feature;
  const column = (name) => `t.${sql.id(name)}`;

  const filterLines = [
    ...groups.toOne.map((field) =>
      searchFilter(field.foreignKeyName, `${column(field.foreignKeyName)} = @${field.foreignKeyName}`)),
    ...groups.enums.map((field) =>
      searchFilter(field.name, `${column(field.name)} = @${field.name}`)),
    ...groups.toMany.map((field) => linkFilter(model, field)),
  ];

  const searchPredicates = groups.scalar
    .filter((field) => field.type === 'string' && field.searchable)
    .map((field) => `${column(field.name)} ${sql.like} @SearchTerm`)
    .join(' OR ');
  if (searchPredicates) {
    filterLines.push(`        if (!string.IsNullOrWhiteSpace(query.SearchTerm))
        {
            filters.Add("(${searchPredicates})");
            parameters.Add("SearchTerm", $"%{query.SearchTerm.Trim()}%");
        }`);
  }

  // SQLite stores these types as text: "10" would sort before "9", and offsets would be ignored.
  const sortExpression = (field) => {
    if (sql.database === 'sqlite' && field.type === 'decimal') {
      return `CAST(${column(field.name)} AS REAL)`;
    }
    if (sql.database === 'sqlite' && field.type === 'DateTimeOffset') {
      return `julianday(${column(field.name)})`;
    }
    return column(field.name);
  };
  const sortCases = [...groups.scalar, ...groups.enums]
    .map((field) => `            "${String(field.name).toLowerCase()}" => "${sortExpression(field)}",`)
    .join('\n');

  const queryType = isServicesArchitecture(config.architecture)
    ? `Search${pluralName}Dto`
    : `Search${pluralName}Query`;

  return `    public async Task<(IReadOnlyList<${singularName}> Items, int TotalCount)> SearchAsync(${queryType} query, CancellationToken cancellationToken)
    {
        var filters = new List<string> { "${column('IsDeleted')} = ${sql.false}" };
        var parameters = new DynamicParameters();
${filterLines.join('\n\n')}${filterLines.length > 0 ? '\n' : ''}
        var where = string.Join(" AND ", filters);
        var sortColumn = query.SortBy?.Trim().ToLowerInvariant() switch
        {
${sortCases}
            "createdatutc" => "${column('CreatedAtUtc')}",
            "updatedatutc" => "${column('UpdatedAtUtc')}",
            _ => null,
        };
        // Without a sort column, list the newest rows first.
        var direction = sortColumn is null
            || string.Equals(query.SortDirection, "desc", StringComparison.OrdinalIgnoreCase)
            ? "DESC"
            : "ASC";
        sortColumn ??= "${column('CreatedAtUtc')}";
        parameters.Add("Offset", Math.Max((query.Page - 1) * query.PageSize, 0));
        parameters.Add("PageSize", query.PageSize);

        using var connection = _connections.CreateConnection();
        var totalCount = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            $"SELECT COUNT(1) FROM ${table} t WHERE {where}",
            parameters,
            cancellationToken: cancellationToken));
        var items = await QueryAsync(
            connection,
            $"SELECT {SelectColumns} FROM {FromTable} WHERE {where} ORDER BY {sortColumn} {direction}, t.${sql.id('Id')} ${sql.paging}",
            parameters,
            cancellationToken);

        return (items, totalCount);
    }`;
}

function renderLookupMethod({ config, sql, table }, display) {
  const isServices = isServicesArchitecture(config.architecture);
  const signature = isServices
    ? 'string? search, int take, CancellationToken cancellationToken'
    : `Lookup${config.feature.pluralName}Query query, CancellationToken cancellationToken`;
  const take = isServices ? 'take' : 'query.Take';
  const search = isServices ? 'search' : 'query.Search';

  return `    public async Task<IReadOnlyList<LookupItemDto>> LookupAsync(${signature})
    {
        var parameters = new DynamicParameters();
        parameters.Add("Take", ${take} <= 0 ? ${LOOKUP_DEFAULT_TAKE} : Math.Min(${take}, ${lookupMaxTake(config)}));
        var where = "${sql.id('IsDeleted')} = ${sql.false}";
        if (!string.IsNullOrWhiteSpace(${search}))
        {
            where += " AND ${sql.id(display)} ${sql.like} @Search";
            parameters.Add("Search", $"%{${search}.Trim()}%");
        }

        using var connection = _connections.CreateConnection();
        var items = await connection.QueryAsync<LookupItemDto>(new CommandDefinition(
            $"SELECT ${sql.id('Id')} AS ${sql.id('Id')}, COALESCE(${sql.id(display)}, '') AS ${sql.id('DisplayName')} FROM ${table} WHERE {where} ORDER BY ${sql.id(display)} ${sql.top}",
            parameters,
            cancellationToken: cancellationToken));
        return items.AsList();
    }`;
}

function renderGetByIdMethod({ config, sql }) {
  return `    public async Task<${config.feature.singularName}?> GetByIdAsync(Guid id, CancellationToken cancellationToken)
    {
        using var connection = _connections.CreateConnection();
        var items = await QueryAsync(
            connection,
            $"SELECT {SelectColumns} FROM {FromTable} WHERE t.${sql.id('Id')} = @Id AND t.${sql.id('IsDeleted')} = ${sql.false}",
            new { Id = id },
            cancellationToken);
        return items.SingleOrDefault();
    }`;
}

/**
 * Read rows with their to-one navigations, then attach the linked items.
 */
function renderQueryHelper({ config, groups }) {
  const { singularName } = config.feature;
  const hasCollections = groups.toMany.length + groups.mediaMultiple.length > 0;
  const load = hasCollections
    ? `
        await LoadCollectionsAsync(connection, items, cancellationToken);`
    : '';

  if (groups.toOne.length === 0) {
    return `    private static async Task<List<${singularName}>> QueryAsync(
        IDbConnection connection,
        string sql,
        object parameters,
        CancellationToken cancellationToken)
    {
        var items = (await connection.QueryAsync<${singularName}>(new CommandDefinition(
            sql,
            parameters,
            cancellationToken: cancellationToken))).AsList();${load}
        return items;
    }`;
  }

  const types = [singularName, ...groups.toOne.map((field) => field.target)];
  const assignments = groups.toOne
    .map((field, index) => `                entity.${field.name} = (${field.target}?)row[${index + 1}];`)
    .join('\n');
  return `    private static async Task<List<${singularName}>> QueryAsync(
        IDbConnection connection,
        string sql,
        object parameters,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var items = (await connection.QueryAsync(
            sql,
            new[] { ${types.map((type) => `typeof(${type})`).join(', ')} },
            row =>
            {
                var entity = (${singularName})row[0];
${assignments}
                return entity;
            },
            parameters,
            splitOn: "${groups.toOne.map(() => 'Id').join(',')}")).AsList();${load}
        return items;
    }`;
}

function renderLoadCollections({ config, sql }, collections) {
  const { singularName } = config.feature;
  const blocks = collections.map(({ name, type, display, storage }) => {
    const link = storage.kind === 'join' ? 'l' : 'i';
    const owner = `${link}.${sql.id(storage.ownerColumn)}`;
    const displayColumn = display ? `, i.${sql.id(display)} AS ${sql.id('DisplayName')}` : '';
    const from = storage.kind === 'join'
      ? `${sql.id(storage.table)} l INNER JOIN ${sql.id(storage.itemTable)} i ON i.${sql.id('Id')} = l.${sql.id(storage.itemColumn)}`
      : `${sql.id(storage.table)} i`;
    const order = display ? `i.${sql.id(display)}` : `i.${sql.id('CreatedAtUtc')}`;
    const initializer = display
      ? `Id = link.Id, ${display} = link.DisplayName ?? string.Empty`
      : 'Id = link.Id';
    return `        foreach (var link in await connection.QueryAsync<LinkedItem>(new CommandDefinition(
            "SELECT ${owner} AS ${sql.id('OwnerId')}, i.${sql.id('Id')} AS ${sql.id('Id')}${displayColumn} FROM ${from} WHERE ${owner} ${sql.in('@OwnerIds')} AND i.${sql.id('IsDeleted')} = ${sql.false} ORDER BY ${order}",
            new { OwnerIds = ownerIds },
            cancellationToken: cancellationToken)))
        {
            owners[link.OwnerId].${name}.Add(new ${type} { ${initializer} });
        }`;
  });

  return `    private static async Task LoadCollectionsAsync(
        IDbConnection connection,
        IReadOnlyCollection<${singularName}> items,
        CancellationToken cancellationToken)
    {
        if (items.Count == 0)
        {
            return;
        }

        var owners = items.ToDictionary(item => item.Id);
        var ownerIds = owners.Keys.ToArray();

${blocks.join('\n\n')}
    }`;
}

function renderValidateReferences({ config, groups, sql }) {
  const { singularName } = config.feature;
  /** @type {string[]} */
  const blocks = [];

  const count = (table, ids) => `await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(1) FROM ${sql.id(table)} WHERE ${sql.id('Id')} ${sql.in('@Ids')} AND ${sql.id('IsDeleted')} = ${sql.false}",
            new { Ids = ${ids} },
            cancellationToken: cancellationToken))`;

  for (const field of groups.toOne) {
    const id = `entity.${field.foreignKeyName}`;
    const ids = `${field.foreignKeyName[0].toLowerCase()}${field.foreignKeyName.slice(1)}s`;
    blocks.push(`        Guid[] ${ids} = ${field.nullable ? `${id}.HasValue ? [${id}.Value] : []` : `[${id}]`};
        if (${ids}.Length > 0 && ${count(resolveTarget(config, field).plural, ids)} == 0)
        {
            return Error.NotFound(
                "${field.target}.NotFound",
                $"${field.target} '{${id}}' was not found.");
        }`);
  }

  for (const field of groups.toMany) {
    const ids = `${field.collectionName[0].toLowerCase()}${field.collectionName.slice(1)}Ids`;
    blocks.push(`        var ${ids} = entity.${field.collectionName}.Select(item => item.Id).Distinct().ToArray();
        if (${ids}.Length > 0 && ${count(resolveTarget(config, field).plural, ids)} != ${ids}.Length)
        {
            return Error.NotFound(
                "${field.target}.NotFound",
                "One or more ${field.collectionName} were not found.");
        }`);
  }

  if (groups.media.length > 0) {
    const single = groups.mediaSingle.map((field) => {
      const required = field.required && !field.nullable;
      const add = `fileUses.Add(("${fileFieldKey(config, field)}", entity.${field.foreignKeyName}${required ? '' : '.Value'}));`;
      return required
        ? `        ${add}`
        : `        if (entity.${field.foreignKeyName}.HasValue)
        {
            ${add}
        }
`;
    });
    const multiple = groups.mediaMultiple.map(
      (field) =>
        `        fileUses.AddRange(entity.${field.collectionName}.Select(file => ("${fileFieldKey(config, field)}", file.Id)));`,
    );
    blocks.push(`        var fileUses = new List<(string Field, Guid FileId)>();
${[...single, ...multiple].join('\n')}
        if (fileUses.Count > 0)
        {
            var files = (await connection.QueryAsync<StoredFile>(new CommandDefinition(
                "SELECT ${['Id', 'FileName', 'ContentType', 'Size'].map(sql.id).join(', ')} FROM ${sql.id(FILES_TABLE)} WHERE ${sql.id('Id')} ${sql.in('@Ids')} AND ${sql.id('IsDeleted')} = ${sql.false}",
                new { Ids = fileUses.Select(use => use.FileId).Distinct().ToArray() },
                cancellationToken: cancellationToken))).ToDictionary(file => file.Id);
            foreach (var (field, fileId) in fileUses)
            {
                if (!files.TryGetValue(fileId, out var file))
                {
                    return Error.NotFound("File.NotFound", $"File '{fileId}' was not found.");
                }

                var fileError = FileFieldRules.Validate(field, file);
                if (fileError is not null)
                {
                    return fileError;
                }
            }
        }`);
  }

  return `    public async Task<Error?> ValidateReferencesAsync(${singularName} entity, CancellationToken cancellationToken)
    {
        using var connection = _connections.CreateConnection();

${blocks.join('\n\n')}

        return null;
    }`;
}

/**
 * Wrap a write in a transaction when it also touches link tables.
 */
function renderInsertMethod({ config, groups, sql, table }, collections) {
  const { singularName } = config.feature;
  const columns = ['Id', 'CreatedAtUtc', 'IsDeleted', 'RowVersion', ...fieldColumns(groups)];
  const statement = `INSERT INTO ${table} (${columns.map(sql.id).join(', ')}) VALUES (${columns.map((name) => `@${name}`).join(', ')})`;
  const stamp = `        entity.CreatedAtUtc = DateTime.UtcNow;
        entity.IsDeleted = false;
        entity.RowVersion = Guid.NewGuid().ToByteArray();
        using var connection = _connections.CreateConnection();`;

  if (collections.length === 0) {
    return `    public async Task InsertAsync(${singularName} entity, CancellationToken cancellationToken)
    {
${stamp}
        await connection.ExecuteAsync(new CommandDefinition(
            "${statement}",
            entity,
            cancellationToken: cancellationToken));
    }`;
  }

  return `    public async Task InsertAsync(${singularName} entity, CancellationToken cancellationToken)
    {
${stamp}
        connection.Open();
        using var transaction = connection.BeginTransaction();
        await connection.ExecuteAsync(new CommandDefinition(
            "${statement}",
            entity,
            transaction,
            cancellationToken: cancellationToken));
        await SaveCollectionsAsync(connection, transaction, entity, cancellationToken);
        transaction.Commit();
    }`;
}

function renderUpdateMethod({ config, groups, sql, table }, collections) {
  const { singularName } = config.feature;
  const assignments = ['UpdatedAtUtc', 'RowVersion', ...fieldColumns(groups)]
    .map((name) => `${sql.id(name)} = @${name}`)
    .join(', ');
  const hasCollections = collections.length > 0;

  return `    public async Task<bool> UpdateAsync(${singularName} entity, byte[] expectedRowVersion, CancellationToken cancellationToken)
    {
        entity.UpdatedAtUtc = DateTime.UtcNow;
        entity.RowVersion = Guid.NewGuid().ToByteArray();
        var parameters = new DynamicParameters(entity);
        parameters.Add("ExpectedRowVersion", expectedRowVersion, DbType.Binary);

        using var connection = _connections.CreateConnection();${hasCollections ? `
        connection.Open();
        using var transaction = connection.BeginTransaction();` : ''}
        var affected = await connection.ExecuteAsync(new CommandDefinition(
            "UPDATE ${table} SET ${assignments} WHERE ${sql.id('Id')} = @Id AND ${sql.id('IsDeleted')} = ${sql.false} AND ${sql.id('RowVersion')} = @ExpectedRowVersion",
            parameters,${hasCollections ? `
            transaction,` : ''}
            cancellationToken: cancellationToken));
${hasCollections ? `        if (affected == 0)
        {
            return false;
        }

        await SaveCollectionsAsync(connection, transaction, entity, cancellationToken);
        transaction.Commit();
        return true;` : '        return affected > 0;'}
    }`;
}

/**
 * Replace the links of one owner. Links to soft-deleted items are kept so that
 * restoring the item also restores the link.
 */
function renderSaveCollections({ config, sql }, collections) {
  const { singularName } = config.feature;
  const blocks = collections.map(({ name, storage }) => {
    const table = sql.id(storage.table);
    const owner = sql.id(storage.ownerColumn);
    const item = sql.id(storage.itemColumn);
    const rows = `${name[0].toLowerCase()}${name.slice(1)}Links`;
    const release = storage.uniqueItem
      ? `
            // An item belongs to one owner at a time, so take it over from a previous owner.
            await connection.ExecuteAsync(new CommandDefinition(
                "DELETE FROM ${table} WHERE ${item} = @ItemId",
                ${rows},
                transaction,
                cancellationToken: cancellationToken));`
      : '';
    return `        await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM ${table} WHERE ${owner} = @OwnerId AND ${item} IN (SELECT ${sql.id('Id')} FROM ${sql.id(storage.itemTable)} WHERE ${sql.id('IsDeleted')} = ${sql.false})",
            new { OwnerId = entity.Id },
            transaction,
            cancellationToken: cancellationToken));
        var ${rows} = entity.${name}
            .Select(item => item.Id)
            .Distinct()
            .Select(itemId => new { OwnerId = entity.Id, ItemId = itemId })
            .ToList();
        if (${rows}.Count > 0)
        {${release}
            await connection.ExecuteAsync(new CommandDefinition(
                "INSERT INTO ${table} (${owner}, ${item}) VALUES (@OwnerId, @ItemId)",
                ${rows},
                transaction,
                cancellationToken: cancellationToken));
        }`;
  });

  return `    private static async Task SaveCollectionsAsync(
        IDbConnection connection,
        IDbTransaction transaction,
        ${singularName} entity,
        CancellationToken cancellationToken)
    {
${blocks.join('\n\n')}
    }`;
}

function renderSoftDeleteMethod({ sql, table }) {
  return `    public async Task<bool> SoftDeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        using var connection = _connections.CreateConnection();
        return await connection.ExecuteAsync(new CommandDefinition(
            "UPDATE ${table} SET ${sql.id('IsDeleted')} = ${sql.true}, ${sql.id('DeletedAtUtc')} = @DeletedAtUtc, ${sql.id('RowVersion')} = @RowVersion WHERE ${sql.id('Id')} = @Id AND ${sql.id('IsDeleted')} = ${sql.false}",
            new { Id = id, DeletedAtUtc = DateTime.UtcNow, RowVersion = Guid.NewGuid().ToByteArray() },
            cancellationToken: cancellationToken)) > 0;
    }`;
}

function renderRestoreMethod({ sql, table }) {
  return `    public async Task<bool> RestoreAsync(Guid id, CancellationToken cancellationToken)
    {
        using var connection = _connections.CreateConnection();
        return await connection.ExecuteAsync(new CommandDefinition(
            "UPDATE ${table} SET ${sql.id('IsDeleted')} = ${sql.false}, ${sql.id('DeletedAtUtc')} = NULL, ${sql.id('RowVersion')} = @RowVersion WHERE ${sql.id('Id')} = @Id AND ${sql.id('IsDeleted')} = ${sql.true}",
            new { Id = id, RowVersion = Guid.NewGuid().ToByteArray() },
            cancellationToken: cancellationToken)) > 0;
    }`;
}
