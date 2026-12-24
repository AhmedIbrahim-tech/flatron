import { canBeLookupTarget } from './lookup.generator.js';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { isServicesArchitecture } from './architecture.js';
import { endpointAuthorization, endpointAuthorizationUsings } from './authorization.js';
import { applicationFeatureName, planRouterUpdate } from './clean-architecture.js';
import { insertBeforeRun, prependUsing } from './source-text.js';

/**
 * @param {object} config
 * @returns {{ relativePath: string, contents: string, writeMode?: string }[]}
 */
export function planMinimalApiFiles(config) {
  const { singularName, pluralName } = config.feature;
  const endpoints = describeEndpoints(config);

  const base = (...segments) =>
    getBackendFilePath(config, 'API', 'Endpoints', pluralName, ...segments);

  return [
    planEndpointResults(config),
    ...endpoints.map((endpoint) => ({
      relativePath: base(`${endpoint.name}Endpoint.cs`),
      contents: renderEndpoint(config, endpoint),
    })),
    {
      relativePath: base(`${singularName}Endpoints.cs`),
      contents: renderEndpointsRoot(config, endpoints),
    },
  ];
}

/**
 * Shared mapping from application errors to HTTP status codes, mirroring
 * ApiControllerBase so both API styles answer the same way.
 *
 * @param {object} config
 */
export function planEndpointResults(config) {
  return {
    relativePath: getBackendFilePath(config, 'API', 'Endpoints', 'EndpointResults.cs'),
    contents: renderEndpointResults(config.projectName),
    writeMode: 'ifMissing',
  };
}

/**
 * @param {object} config
 */
export function planMinimalApiRegistryUpdates(config) {
  const { singularName, pluralName } = config.feature;
  const ops = config.operations;
  const ns = config.projectName;

  /** @type {{ name: string, suffix?: string }[]} */
  const routes = [{ name: 'Root' }];
  if (ops.list) routes.push({ name: 'Search', suffix: '/Search' });
  if (canBeLookupTarget(config)) routes.push({ name: 'Lookup', suffix: '/Lookup' });
  if (ops.getById) routes.push({ name: 'ById', suffix: '/{id:guid}' });
  if (ops.create) routes.push({ name: 'Create' });
  if (ops.update) routes.push({ name: 'Update', suffix: '/{id:guid}' });
  if (ops.delete) routes.push({ name: 'Delete', suffix: '/{id:guid}' });
  if (ops.restore) routes.push({ name: 'Restore', suffix: '/{id:guid}/Restore' });

  return [
    planRouterUpdate(config, ns, pluralName, pluralName, routes),
    planEndpointMapping(config, `${ns}.API.Endpoints.${pluralName}`, `Map${singularName}Endpoints`),
  ];
}

/**
 * Map an endpoint group in Program.cs.
 * @param {object} config
 * @param {string} endpointNamespace
 * @param {string} mapMethod
 */
export function planEndpointMapping(config, endpointNamespace, mapMethod) {
  return {
    relativePath: getBackendFilePath(config, 'API', 'Program.cs'),
    update: (existing) =>
      insertBeforeRun(prependUsing(existing, `using ${endpointNamespace};`), `app.${mapMethod}();`),
  };
}

/**
 * @typedef {object} EndpointSpec
 * @property {string} name
 * @property {string} verb
 * @property {string} route
 * @property {string} action
 * @property {string[]} params
 * @property {string} call
 * @property {string} result
 * @property {string[]} usings
 */

/**
 * @param {object} config
 * @returns {EndpointSpec[]}
 */
function describeEndpoints(config) {
  const { singularName, pluralName } = config.feature;
  const ops = config.operations;
  const isServices = isServicesArchitecture(config.architecture);
  const feature = `${config.projectName}.Application.Features.${applicationFeatureName(config)}`;
  const module = `${config.projectName}.Application.Modules.${pluralName}`;
  const dtoUsing = isServices ? [`using ${module}.DTOs;`] : [];
  const cqrsUsing = (segment) => (isServices ? [] : [`using ${feature}.${segment};`]);
  const invoke = (service, request) =>
    isServices ? `service.${service}` : `sender.Send(${request}, cancellationToken)`;

  /** @type {EndpointSpec[]} */
  const endpoints = [];

  if (ops.list) {
    endpoints.push({
      name: `Get${pluralName}`,
      endpointName: `Search${pluralName}`,
      verb: 'MapPost',
      route: 'Search',
      action: 'View',
      params: [`Search${pluralName}${isServices ? 'Dto' : 'Query'} request`],
      call: invoke('SearchAsync(request, cancellationToken)', 'request'),
      result: 'Results.Ok(result.Value)',
      usings: [...dtoUsing, ...cqrsUsing('Queries.Search')],
    });
  }

  if (canBeLookupTarget(config)) {
    endpoints.push({
      name: `Lookup${pluralName}`,
      verb: 'MapGet',
      route: 'Lookup',
      action: 'View',
      params: ['string? search', 'int? take'],
      call: invoke(
        'LookupAsync(search, take ?? 50, cancellationToken)',
        `new Lookup${pluralName}Query(search, take ?? 50)`,
      ),
      result: 'Results.Ok(result.Value)',
      usings: cqrsUsing('Queries.Lookup'),
    });
  }

  if (ops.getById) {
    endpoints.push({
      name: `Get${singularName}ById`,
      verb: 'MapGet',
      route: 'ById',
      action: 'View',
      params: ['Guid id'],
      call: invoke('GetByIdAsync(id, cancellationToken)', `new Get${singularName}ByIdQuery(id)`),
      result: 'Results.Ok(result.Value)',
      usings: cqrsUsing('Queries.GetById'),
    });
  }

  if (ops.create) {
    endpoints.push({
      name: `Create${singularName}`,
      verb: 'MapPost',
      route: 'Create',
      action: 'Create',
      params: [`Create${singularName}${isServices ? 'Dto' : 'Command'} request`],
      call: invoke('CreateAsync(request, cancellationToken)', 'request'),
      result: `Results.Created($"/{Router.${pluralName}.Root}/{result.Value.Id}", result.Value)`,
      usings: [...dtoUsing, ...cqrsUsing('Commands.Create')],
    });
  }

  if (ops.update) {
    endpoints.push({
      name: `Update${singularName}`,
      verb: 'MapPut',
      route: 'Update',
      action: 'Update',
      params: ['Guid id', `Update${singularName}${isServices ? 'Dto' : 'Command'} request`],
      call: invoke('UpdateAsync(id, request, cancellationToken)', 'request with { Id = id }'),
      result: 'Results.Ok(result.Value)',
      usings: [...dtoUsing, ...cqrsUsing('Commands.Update')],
    });
  }

  if (ops.delete) {
    endpoints.push({
      name: `Delete${singularName}`,
      verb: 'MapDelete',
      route: 'Delete',
      action: 'Delete',
      params: ['Guid id'],
      call: invoke('DeleteAsync(id, cancellationToken)', `new Delete${singularName}Command(id)`),
      result: 'Results.NoContent()',
      usings: cqrsUsing('Commands.Delete'),
    });
  }

  if (ops.restore) {
    endpoints.push({
      name: `Restore${singularName}`,
      verb: 'MapPost',
      route: 'Restore',
      action: 'Restore',
      params: ['Guid id'],
      call: invoke('RestoreAsync(id, cancellationToken)', `new Restore${singularName}Command(id)`),
      result: 'Results.Ok(result.Value)',
      usings: cqrsUsing('Commands.Restore'),
    });
  }

  return endpoints;
}

/**
 * @param {object} config
 * @param {EndpointSpec} endpoint
 */
function renderEndpoint(config, endpoint) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;
  const isServices = isServicesArchitecture(config.architecture);

  const usings = [
    'using Microsoft.AspNetCore.Builder;',
    'using Microsoft.AspNetCore.Http;',
    'using Microsoft.AspNetCore.Routing;',
    `using ${ns}.API.Contracts;`,
    ...endpointAuthorizationUsings(config, endpoint.route),
    ...(isServices
      ? [`using ${ns}.Application.Modules.${pluralName}.Interfaces;`]
      : ['using MediatR;']),
    ...endpoint.usings,
  ];
  const params = [
    ...endpoint.params,
    isServices ? `I${singularName}Service service` : 'ISender sender',
    'CancellationToken cancellationToken',
  ].join(', ');

  return `${[...new Set(usings)].join('\n')}

namespace ${ns}.API.Endpoints.${pluralName};

public static class ${endpoint.name}Endpoint
{
    public static void Map${endpoint.name}Endpoint(this IEndpointRouteBuilder app)
    {
        app.${endpoint.verb}(Router.${pluralName}.${endpoint.route}, async (${params}) =>
        {
            var result = await ${endpoint.call};
            return result.IsSuccess
                ? ${endpoint.result}
                : EndpointResults.Problem(result.Error);
        })${endpointAuthorization(config, endpoint.action, endpoint.route)}
        .WithName("${endpoint.endpointName ?? endpoint.name}")
        .WithTags("${pluralName}");
    }
}
`;
}

/**
 * @param {object} config
 * @param {EndpointSpec[]} endpoints
 */
function renderEndpointsRoot(config, endpoints) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;

  return `using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;

namespace ${ns}.API.Endpoints.${pluralName};

public static class ${singularName}Endpoints
{
    public static IEndpointRouteBuilder Map${singularName}Endpoints(this IEndpointRouteBuilder app)
    {
${endpoints.map((endpoint) => `        app.Map${endpoint.name}Endpoint();`).join('\n')}
        return app;
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderEndpointResults(ns) {
  return `using Microsoft.AspNetCore.Http;
using ${ns}.Application.Common.Results;

namespace ${ns}.API.Endpoints;

internal static class EndpointResults
{
    public static IResult Problem(Error error)
    {
        var statusCode = error.Type switch
        {
            ErrorType.Validation => StatusCodes.Status400BadRequest,
            ErrorType.NotFound => StatusCodes.Status404NotFound,
            ErrorType.Conflict => StatusCodes.Status409Conflict,
            ErrorType.Unauthorized => StatusCodes.Status401Unauthorized,
            ErrorType.Forbidden => StatusCodes.Status403Forbidden,
            _ => StatusCodes.Status500InternalServerError,
        };

        return Results.Problem(
            detail: error.Message,
            statusCode: statusCode,
            title: error.Code);
    }
}
`;
}
