import fs from 'node:fs';
import path from 'node:path';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { upsertUsing } from '../../utils/csharp-source.js';
import { groupFields } from '../fields/field-mappers.js';
import { usesIdentityAuth } from '../feature-profile.js';
import { isMinimalApi, isMvc, isRazorPages } from './architecture.js';
import { infrastructureDiPath } from './clean-architecture.js';
import { upsertInfrastructureRegistration } from './dapper-persistence.generator.js';
import { projectFeatures } from './schema-naming.js';

function publicFileOwners(config) {
  const current = config.feature;
  const owners = Object.values(projectFeatures(config))
    .filter((feature) => feature?.publicRead === true && feature.plural !== current?.pluralName)
    .map((feature) => ({
      entity: feature.entity,
      plural: feature.plural,
      media: (feature.fields ?? [])
        .filter((field) => ['file', 'image'].includes(field.kind) && typeof field.multiple === 'boolean')
        .map((field) => ({ name: field.name, multiple: field.multiple })),
    }));

  if (current && config.surface?.public === true) {
    owners.push({
      entity: current.singularName,
      plural: current.pluralName,
      media: groupFields(config.fields).media.map((field) => ({
        name: field.name,
        multiple: field.cardinality === 'multiple',
      })),
    });
  }
  return owners.filter((owner) => owner.media.length > 0);
}

export function planPublicFileAccess(config) {
  if (!usesIdentityAuth(config)) {
    return [];
  }

  const ns = config.projectName;
  const owners = publicFileOwners(config);
  const implementation = getBackendFilePath(config, 'Infrastructure', 'Services', 'PublicFileAccess.cs');
  const exists = Boolean(config.projectRoot) && fs.existsSync(path.join(config.projectRoot, implementation));
  if (owners.length === 0 && !exists) {
    return [];
  }

  const contents = renderAccess(ns, owners);
  const updates = [
    {
      relativePath: getBackendFilePath(config, 'Application', 'Abstractions', 'Storage', 'IPublicFileAccess.cs'),
      update: (existing) => (existing?.trim() ? existing : renderAbstraction(ns)),
    },
    { relativePath: implementation, update: () => contents },
    {
      relativePath: infrastructureDiPath(config),
      update: (existing) =>
        upsertInfrastructureRegistration(
          existing,
          ns,
          `using ${ns}.Application.Abstractions.Storage;`,
          `using ${ns}.Infrastructure.Services;`,
          '        services.AddScoped<IPublicFileAccess, PublicFileAccess>();',
        ),
    },
  ];

  if (isMinimalApi(config.presentation)) {
    updates.push(
      {
        relativePath: getBackendFilePath(config, 'API', 'Endpoints', 'Files', 'FileReadAccess.cs'),
        update: (existing) => (existing?.trim() ? existing : renderEndpointAccess(ns)),
      },
      {
        relativePath: getBackendFilePath(config, 'API', 'Endpoints', 'Files', 'FilesEndpoints.cs'),
        update: allowPublicFilesInSource,
      },
    );
    return updates;
  }

  const isWeb = isMvc(config.presentation) || isRazorPages(config.presentation);
  const project = isWeb ? 'Web' : 'API';
  const attributeUsing = `using ${ns}.${project}.Attributes;`;
  updates.push(
    {
      relativePath: getBackendFilePath(config, project, 'Attributes', 'FileReadAccessAttribute.cs'),
      update: (existing) => (existing?.trim() ? existing : renderAccessAttribute(ns, project)),
    },
    {
      relativePath: isRazorPages(config.presentation)
        ? getBackendFilePath(config, 'Web', 'Pages', 'Files', 'Download.cshtml.cs')
        : getBackendFilePath(config, project, 'Controllers', 'FilesController.cs'),
      update: (existing) => {
        const next = allowPublicFilesInSource(existing);
        return next === existing ? existing : upsertUsing(next, attributeUsing);
      },
    },
  );
  return updates;
}

export function allowPublicFilesInSource(source) {
  if (!source?.trim() || /\[FileReadAccess\]|\.AllowPublicFiles\(/.test(source)) {
    return source;
  }

  const minimal = source.indexOf('app.MapGet(Router.Files.Download');
  if (minimal !== -1) {
    return source.slice(0, minimal) + source.slice(minimal).replace('.RequireAuthorization()', '.AllowPublicFiles()');
  }

  if (/class DownloadModel\b/.test(source)) {
    return source.replace(/^\[Authorize\](?=\r?\n)/m, '[AllowAnonymous]\n[FileReadAccess]');
  }
  return source.replace(
    /^([ \t]*)(\[HttpGet\((?:Router\.Files\.Download|"\/Files\/\{id:guid\}")\)\])/m,
    '$1[AllowAnonymous]\n$1[FileReadAccess]\n$1$2',
  );
}

function renderAbstraction(ns) {
  return `namespace ${ns}.Application.Abstractions.Storage;

public interface IPublicFileAccess
{
    Task<bool> IsPublicAsync(Guid fileId, CancellationToken cancellationToken);
}
`;
}

function renderAccess(ns, owners) {
  const checks = owners.map(({ entity, media }) => {
    const uses = media.map(({ name, multiple }) =>
      multiple ? `entity.${name}.Any(file => file.Id == fileId)` : `entity.${name}Id == fileId`,
    );
    return `        if (await _dbContext.Set<${entity}>().AnyAsync(
            entity => ${uses.join('\n                || ')},
            cancellationToken))
        {
            return true;
        }`;
  });

  return `using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Services;

public sealed class PublicFileAccess : IPublicFileAccess
{
    private readonly IApplicationDbContext _dbContext;

    public PublicFileAccess(IApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public ${checks.length > 0 ? 'async ' : ''}Task<bool> IsPublicAsync(Guid fileId, CancellationToken cancellationToken)
    {
${checks.length > 0 ? `${checks.join('\n\n')}\n\n        return false;` : '        return Task.FromResult(false);'}
    }
}
`;
}

function renderAccessAttribute(ns, project) {
  return `using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using ${ns}.Application.Abstractions.Storage;

namespace ${ns}.${project}.Attributes;

[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class FileReadAccessAttribute : Attribute, IAsyncAuthorizationFilter
{
    public async Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        var http = context.HttpContext;
        if (http.User.Identity?.IsAuthenticated == true)
        {
            return;
        }

        var isPublic = Guid.TryParse(context.RouteData.Values["id"]?.ToString(), out var fileId)
            && await http.RequestServices
                .GetRequiredService<IPublicFileAccess>()
                .IsPublicAsync(fileId, http.RequestAborted);
        if (!isPublic)
        {
            context.Result = new ChallengeResult();
        }
    }
}
`;
}

function renderEndpointAccess(ns) {
  return `using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ${ns}.Application.Abstractions.Storage;

namespace ${ns}.API.Endpoints.Files;

public static class FileReadAccess
{
    public static RouteHandlerBuilder AllowPublicFiles(this RouteHandlerBuilder builder) =>
        builder.AllowAnonymous().AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            if (http.User.Identity?.IsAuthenticated == true)
            {
                return await next(context);
            }

            var isPublic = Guid.TryParse(http.GetRouteValue("id")?.ToString(), out var fileId)
                && await http.RequestServices
                    .GetRequiredService<IPublicFileAccess>()
                    .IsPublicAsync(fileId, http.RequestAborted);
            return isPublic ? await next(context) : Results.Challenge();
        });
}
`;
}
