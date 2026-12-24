import { groupFields } from '../fields/field-mappers.js';
import { dapperReadRepositoryName, usesDapper } from './architecture.js';
import { applicationFeatureNamespace, entityClrName } from './clean-architecture.js';
import {
  mappingCtorAssign,
  mappingCtorParam,
  mappingFields,
  mappingUsing,
  toDtoCall,
  toDtoListCall,
} from './mapping.js';

/**
 * @param {object} config
 * @param {string} indent
 * @param {string} prefix
 * @param {string} end
 */
function requestAssignments(config, indent, prefix, end) {
  const groups = groupFields(config.fields);
  const entities = `${config.projectName}.Domain.Entities`;
  const direct = [
    ...[...groups.scalar, ...groups.enums].map((field) => field.name),
    ...[...groups.toOne, ...groups.mediaSingle].map((field) => field.foreignKeyName),
  ].map((name) => `${indent}${prefix}${name} = request.${name}${end}`);
  const collections = [
    ...groups.toMany.map((field) => ({ field, type: field.target })),
    ...groups.mediaMultiple.map((field) => ({ field, type: 'StoredFile' })),
  ].map(
    ({ field, type }) =>
      `${indent}${prefix}${field.collectionName} = request.${field.commandIdsName}
${indent}    .Distinct()
${indent}    .Select(itemId => new ${entities}.${type} { Id = itemId })
${indent}    .ToList()${end}`,
  );
  return [...direct, ...collections].join('\n');
}

/**
 * @param {object} config
 */
function referenceCheck(config) {
  return hasReferences(config)
    ? `        var referenceError = await _repository.ValidateReferencesAsync(entity, cancellationToken);
        if (referenceError is not null)
        {
            return Result.Failure<${config.feature.singularName}Dto>(referenceError);
        }

`
    : '';
}

/**
 * True when the entity points at other entities or stored files.
 * @param {object} config
 */
export function hasReferences(config) {
  const groups = groupFields(config.fields);
  return groups.toOne.length + groups.toMany.length + groups.media.length > 0;
}

/**
 * Method body shared by the CQRS handler and the application service.
 * @param {object} config
 */
export function dapperCreateBody(config) {
  return `        var entity = new ${entityClrName(config)}
        {
${requestAssignments(config, '            ', '', ',')}
        };

${referenceCheck(config)}        await _repository.InsertAsync(entity, cancellationToken);
        var created = await _repository.GetByIdAsync(entity.Id, cancellationToken) ?? entity;
        return Result.Success(${toDtoCall(config, 'created')});`;
}

/**
 * @param {object} config
 * @param {string} idExpr
 */
export function dapperUpdateBody(config, idExpr) {
  const { singularName } = config.feature;
  return `        var entity = await _repository.GetByIdAsync(${idExpr}, cancellationToken);
        if (entity is null)
        {
            return Result.Failure<${singularName}Dto>(
                Error.NotFound(
                    "${singularName}.NotFound",
                    $"${singularName} '{${idExpr}}' was not found."));
        }

${requestAssignments(config, '        ', 'entity.', ';')}

${referenceCheck(config)}        var expectedRowVersion = Convert.FromBase64String(request.RowVersion);
        if (!await _repository.UpdateAsync(entity, expectedRowVersion, cancellationToken))
        {
            return Result.Failure<${singularName}Dto>(
                Error.Conflict(
                    "${singularName}.ConcurrencyConflict",
                    $"${singularName} '{${idExpr}}' was modified by another user."));
        }

        var updated = await _repository.GetByIdAsync(${idExpr}, cancellationToken) ?? entity;
        return Result.Success(${toDtoCall(config, 'updated')});`;
}

/**
 * @param {object} config
 * @param {string} idExpr
 */
export function dapperRestoreBody(config, idExpr) {
  const { singularName } = config.feature;
  return `        var restored = await _repository.RestoreAsync(${idExpr}, cancellationToken)
            ? await _repository.GetByIdAsync(${idExpr}, cancellationToken)
            : null;
        if (restored is null)
        {
            return Result.Failure<${singularName}Dto>(
                Error.NotFound(
                    "${singularName}.NotFound",
                    $"Deleted ${singularName} '{${idExpr}}' was not found."));
        }

        return Result.Success(${toDtoCall(config, 'restored')});`;
}

/**
 * @param {object} config
 */
export function renderDapperSearchHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `${mappingUsing(config)}using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${applicationFeatureNamespace(config, 'DTOs')};
using ${applicationFeatureNamespace(config, 'Mapping')};

namespace ${applicationFeatureNamespace(config, 'Queries', 'Search')};

public sealed class Search${pluralName}QueryHandler
    : IRequestHandler<Search${pluralName}Query, Result<PaginationResult<${singularName}Dto>>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;${mappingFields(config)}

    public Search${pluralName}QueryHandler(${dapperReadRepositoryName(config)} repository${mappingCtorParam(config)})
    {
        _repository = repository;${mappingCtorAssign(config)}
    }

    public async Task<Result<PaginationResult<${singularName}Dto>>> Handle(
        Search${pluralName}Query request,
        CancellationToken cancellationToken)
    {
        var (items, totalCount) = await _repository.SearchAsync(request, cancellationToken);
        var data = ${toDtoListCall(config, 'items')};
        var result = PaginationResult<${singularName}Dto>.Create(
            data,
            totalCount,
            request.Page,
            request.PageSize);
        return Result.Success(result);
    }
}
`;
}

/**
 * @param {object} config
 */
export function renderDapperGetByIdHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `${mappingUsing(config)}using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;
using ${applicationFeatureNamespace(config, 'DTOs')};
using ${applicationFeatureNamespace(config, 'Mapping')};

namespace ${applicationFeatureNamespace(config, 'Queries', 'GetById')};

public sealed class Get${singularName}ByIdQueryHandler
    : IRequestHandler<Get${singularName}ByIdQuery, Result<${singularName}Dto>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;${mappingFields(config)}

    public Get${singularName}ByIdQueryHandler(${dapperReadRepositoryName(config)} repository${mappingCtorParam(config)})
    {
        _repository = repository;${mappingCtorAssign(config)}
    }

    public async Task<Result<${singularName}Dto>> Handle(
        Get${singularName}ByIdQuery request,
        CancellationToken cancellationToken)
    {
        var entity = await _repository.GetByIdAsync(request.Id, cancellationToken);
        if (entity is null)
        {
            return Result.Failure<${singularName}Dto>(
                Error.NotFound(
                    "${singularName}.NotFound",
                    $"${singularName} '{request.Id}' was not found."));
        }

        return Result.Success(${toDtoCall(config, 'entity')});
    }
}
`;
}

/**
 * @param {object} config
 */
export function renderDapperCreateHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `${mappingUsing(config)}using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;
using ${applicationFeatureNamespace(config, 'DTOs')};
using ${applicationFeatureNamespace(config, 'Mapping')};
using ${ns}.Domain.Entities;

namespace ${applicationFeatureNamespace(config, 'Commands', 'Create')};

public sealed class Create${singularName}CommandHandler
    : IRequestHandler<Create${singularName}Command, Result<${singularName}Dto>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;${mappingFields(config)}

    public Create${singularName}CommandHandler(${dapperReadRepositoryName(config)} repository${mappingCtorParam(config)})
    {
        _repository = repository;${mappingCtorAssign(config)}
    }

    public async Task<Result<${singularName}Dto>> Handle(
        Create${singularName}Command request,
        CancellationToken cancellationToken)
    {
${dapperCreateBody(config)}
    }
}
`;
}

/**
 * @param {object} config
 */
export function renderDapperUpdateHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `${mappingUsing(config)}using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;
using ${applicationFeatureNamespace(config, 'DTOs')};
using ${applicationFeatureNamespace(config, 'Mapping')};

namespace ${applicationFeatureNamespace(config, 'Commands', 'Update')};

public sealed class Update${singularName}CommandHandler
    : IRequestHandler<Update${singularName}Command, Result<${singularName}Dto>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;${mappingFields(config)}

    public Update${singularName}CommandHandler(${dapperReadRepositoryName(config)} repository${mappingCtorParam(config)})
    {
        _repository = repository;${mappingCtorAssign(config)}
    }

    public async Task<Result<${singularName}Dto>> Handle(
        Update${singularName}Command request,
        CancellationToken cancellationToken)
    {
${dapperUpdateBody(config, 'request.Id')}
    }
}
`;
}

/**
 * @param {object} config
 */
export function renderDapperDeleteHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;

namespace ${applicationFeatureNamespace(config, 'Commands', 'Delete')};

public sealed class Delete${singularName}CommandHandler
    : IRequestHandler<Delete${singularName}Command, Result>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;

    public Delete${singularName}CommandHandler(${dapperReadRepositoryName(config)} repository)
    {
        _repository = repository;
    }

    public async Task<Result> Handle(
        Delete${singularName}Command request,
        CancellationToken cancellationToken)
    {
        if (!await _repository.SoftDeleteAsync(request.Id, cancellationToken))
        {
            return Result.Failure(
                Error.NotFound(
                    "${singularName}.NotFound",
                    $"${singularName} '{request.Id}' was not found."));
        }

        return Result.Success();
    }
}
`;
}

/**
 * @param {object} config
 */
export function renderDapperRestoreHandler(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `${mappingUsing(config)}using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;
using ${applicationFeatureNamespace(config, 'DTOs')};
using ${applicationFeatureNamespace(config, 'Mapping')};

namespace ${applicationFeatureNamespace(config, 'Commands', 'Restore')};

public sealed class Restore${singularName}CommandHandler
    : IRequestHandler<Restore${singularName}Command, Result<${singularName}Dto>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;${mappingFields(config)}

    public Restore${singularName}CommandHandler(${dapperReadRepositoryName(config)} repository${mappingCtorParam(config)})
    {
        _repository = repository;${mappingCtorAssign(config)}
    }

    public async Task<Result<${singularName}Dto>> Handle(
        Restore${singularName}Command request,
        CancellationToken cancellationToken)
    {
${dapperRestoreBody(config, 'request.Id')}
    }
}
`;
}

/**
 * @param {object} config
 * @param {string} display
 */
export function renderDapperLookupHandler(config, display) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;
  void display;

  return `using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;

namespace ${applicationFeatureNamespace(config, 'Queries', 'Lookup')};

public sealed class Lookup${pluralName}QueryHandler
    : IRequestHandler<Lookup${pluralName}Query, Result<IReadOnlyList<LookupItemDto>>>
{
    private readonly ${dapperReadRepositoryName(config)} _repository;

    public Lookup${pluralName}QueryHandler(${dapperReadRepositoryName(config)} repository)
    {
        _repository = repository;
    }

    public async Task<Result<IReadOnlyList<LookupItemDto>>> Handle(
        Lookup${pluralName}Query request,
        CancellationToken cancellationToken)
    {
        var items = await _repository.LookupAsync(request, cancellationToken);
        return Result.Success(items);
    }
}
`;
}

export function usesDapperHandlers(config) {
  return usesDapper(config.orm);
}
