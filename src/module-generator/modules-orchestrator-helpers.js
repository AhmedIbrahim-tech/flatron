import { readAngularSharedTemplate } from '../feature-generator/frontend/angular/shared-controls.generator.js';
import { readReactTemplate, readSharedTemplate } from '../feature-generator/frontend/react/shared-controls.generator.js';
import { getBackendFilePath, getFrontendFilePath } from '../utils/project-paths.js';
import {
  planRouterUpdate,
  upsertContextDbSet,
  upsertInterfaceDbSet,
  upsertApplicationServiceRegistration,
} from '../feature-generator/backend/clean-architecture.js';

export function modulePaths(manifest) {
  const backend = (project) => (...segments) => getBackendFilePath(manifest, project, ...segments);
  const frontend = (...folders) => (...segments) => getFrontendFilePath(manifest, ...folders, ...segments);
  return {
    domain: backend('Domain'),
    application: backend('Application'),
    infrastructure: backend('Infrastructure'),
    api: backend('API'),
    web: backend('Web'),
    client: frontend('src'),
    reactModule: frontend('src', 'modules'),
    angularFeature: frontend('src', 'app', 'features'),
  };
}

export function hasBackend(config) {
  const manifest = config.manifest;
  if (!manifest) return true;
  return manifest.mode !== 'frontend-only' && manifest.backend?.enabled !== false;
}

export function hasFrontend(config) {
  const manifest = config.manifest;
  if (manifest && (manifest.mode === 'backend-only' || manifest.frontend?.enabled === false)) {
    return false;
  }
  return Boolean(config.frontendStrategy?.library || manifest?.frontend?.library);
}

function getBackendArchitecture(config) {
  const manifest = config.manifest;
  return manifest?.backend?.architecture === 'services' ? 'services' : 'cqrs-mediatr';
}

export function isServicesArchitecture(config) {
  return getBackendArchitecture(config) === 'services';
}

function getBackendPresentation(config) {
  const manifest = config.manifest;
  return manifest?.backend?.presentation ?? 'controllers';
}

export function isMinimalApi(config) {
  return getBackendPresentation(config) === 'minimal-api';
}

export function isWebPresentation(config) {
  const presentation = getBackendPresentation(config);
  return presentation === 'mvc' || presentation === 'razor-pages';
}

export function getReactStateMode(config) {
  const manifest = config.manifest;
  const state = manifest?.frontend?.state;
  if (state === 'zustand') return 'zustand';
  if (state === 'none') return 'none';
  return 'redux';
}

export function hasAuthConfigured(config) {
  const manifest = config.manifest;
  if (!manifest) return true;
  if (manifest.modules?.auth?.enabled || manifest.modules?.permissions?.enabled) {
    return true;
  }
  const auth = manifest.backend?.authentication;
  return Boolean(auth && auth !== 'none');
}

export function isReact(config) {
  return hasFrontend(config) && config.frontendStrategy?.library === 'react';
}

export function isAngular(config) {
  return hasFrontend(config) && config.frontendStrategy?.library === 'angular';
}

export function isNext(config) {
  return (
    isReact(config) && config.frontendStrategy?.framework === 'next'
  );
}

export function sharedReactFiles(config, ...names) {
  return names.map((name) => ({
    relativePath: modulePaths(config.manifest).client('shared', ...name.split('/')),
    contents: readSharedTemplate(name),
    writeMode: 'ifMissing',
  }));
}

export function reactLinkFile(config) {
  const framework = isNext(config) ? 'next' : 'vite';
  return {
    relativePath: modulePaths(config.manifest).client('app', 'navigation', 'app-link.tsx'),
    contents: readReactTemplate(framework, 'app/navigation/app-link.tsx'),
    writeMode: 'ifMissing',
  };
}

export function sharedAngularFiles(config, ...names) {
  return names.map((name) => ({
    relativePath: modulePaths(config.manifest).client('app', 'shared', ...name.split('/')),
    contents: readAngularSharedTemplate(name),
    writeMode: 'ifMissing',
  }));
}

export function minimalApiProgramUpdate(config, endpointsSubNamespace, mapStatement) {
  return {
    relativePath: modulePaths(config.manifest).api('Program.cs'),
    update: (existing) => {
      let content = existing ?? '';
      const usingLine = `using ${config.projectName}.API.Endpoints.${endpointsSubNamespace};`;
      if (!content.includes(usingLine)) {
        content = `${usingLine}\n${content}`;
      }
      if (!content.includes(mapStatement) && /app\.Run\(\);/.test(content)) {
        content = content.replace(/app\.Run\(\);/, `${mapStatement}\napp.Run();`);
      }
      return content;
    },
  };
}

export function applicationServiceRegistrationUpdate(
  config,
  serviceBaseName,
  moduleFolderName = serviceBaseName,
  mapping = 'manual',
) {
  return {
    relativePath: modulePaths(config.manifest).application('DependencyInjection', 'ApplicationServiceExtensions.cs'),
    update: (existing) =>
      upsertApplicationServiceRegistration(
        existing,
        config.projectName,
        serviceBaseName,
        moduleFolderName,
        mapping,
      ),
  };
}

export function dbSetUpdates(config, singularEntity, pluralDbSet, entityNamespace) {
  const paths = modulePaths(config.manifest);
  return [
    {
      relativePath: paths.application(
        'Abstractions',
        'Persistence',
        'IApplicationDbContext.cs',
      ),
      update: (existing) =>
        upsertInterfaceDbSet(
          existing,
          config.projectName,
          singularEntity,
          pluralDbSet,
          entityNamespace,
        ),
    },
    {
      relativePath: paths.infrastructure('Persistence', 'ApplicationDbContext.cs'),
      update: (existing) =>
        upsertContextDbSet(
          existing,
          config.projectName,
          singularEntity,
          pluralDbSet,
          entityNamespace,
        ),
    },
  ];
}

export function routerUpdate(config, className, resourcePath, routes) {
  return planRouterUpdate(config.manifest, config.projectName, className, resourcePath, routes);
}

export function currentUserAbstraction(config) {
  const paths = modulePaths(config.manifest);
  const project = isWebPresentation(config) ? 'Web' : 'API';
  const projectPath = isWebPresentation(config) ? paths.web : paths.api;
  return [
    {
      writeMode: 'ifMissing',
      relativePath: paths.application('Abstractions', 'Identity', 'ICurrentUser.cs'),
      contents: currentUserSource(config.projectName),
    },
    {
      writeMode: 'ifMissing',
      relativePath: projectPath('Services', 'CurrentUserService.cs'),
      contents: currentUserServiceSource(config.projectName, project),
    },
  ];
}

export function currentUserSource(ns) {
  return `namespace ${ns}.Application.Abstractions.Identity;

public interface ICurrentUser
{
    Guid? UserId { get; }

    bool IsAuthenticated { get; }

    string? Email { get; }

    IReadOnlyList<string> Roles { get; }

    IReadOnlyList<string> Permissions { get; }
}
`;
}

export function currentUserServiceSource(ns, project, hasAppPermissions = false) {
  const claimType = hasAppPermissions ? 'AppPermissions.ClaimType' : '"permission"';
  return `using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using ${ns}.Application.Abstractions.Identity;
${hasAppPermissions ? `using ${ns}.Application.Common.Authorization;\n` : ''}
namespace ${ns}.${project}.Services;

public sealed class CurrentUserService : ICurrentUser
{
    private readonly IHttpContextAccessor _httpContextAccessor;

    public CurrentUserService(IHttpContextAccessor httpContextAccessor)
    {
        _httpContextAccessor = httpContextAccessor;
    }

    private ClaimsPrincipal? Principal => _httpContextAccessor.HttpContext?.User;

    public bool IsAuthenticated => Principal?.Identity?.IsAuthenticated ?? false;

    public Guid? UserId
    {
        get
        {
            var value = Principal?.FindFirstValue("sub")
                ?? Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(value, out var id) ? id : null;
        }
    }

    public string? Email =>
        Principal?.FindFirstValue("email")
        ?? Principal?.FindFirstValue(ClaimTypes.Email);

    public IReadOnlyList<string> Roles =>
        Principal?.FindAll(ClaimTypes.Role).Select(claim => claim.Value).ToList()
        ?? new List<string>();

    public IReadOnlyList<string> Permissions =>
        Principal?.FindAll(${claimType}).Select(claim => claim.Value).ToList()
        ?? new List<string>();
}
`;
}

export function moduleRegistrationFile(options) {
  const { config, moduleName, usings = [], body } = options;
  const ns = config.projectName;
  const method = `Add${moduleName}Module`;
  const namespace = `${ns}.Infrastructure.DependencyInjection`;
  const usingBlock = usings.length > 0 ? `${usings.join('\n')}\n` : '';

  return {
    registration: { method, namespace },
    file: {
      relativePath: modulePaths(config.manifest).infrastructure(
        'DependencyInjection',
        `${moduleName}ServiceExtensions.cs`,
      ),
      contents: `using Microsoft.Extensions.DependencyInjection;
${usingBlock}
namespace ${namespace};

public static class ${moduleName}ServiceExtensions
{
    public static IServiceCollection ${method}(this IServiceCollection services)
    {
${body.join('\n')}

        return services;
    }
}
`,
    },
  };
}

export function finalizePlan(plan) {
  const files = plan.files ?? [];
  const backendCount = files.filter((file) =>
    /^(Backend[\\/]|Domain[\\/]|Application[\\/]|Infrastructure[\\/]|API[\\/]|Web[\\/])/.test(file.relativePath),
  ).length;
  const frontendCount = files.filter((file) =>
    /^(Frontend[\\/]|Client[\\/]|src[\\/])/.test(file.relativePath),
  ).length;

  return {
    id: plan.id,
    requires: plan.requires ?? [],
    files,
    registryUpdates: plan.registryUpdates ?? [],
    registrations: plan.registrations ?? [],
    packages: plan.packages ?? {},
    notes: plan.notes ?? [],
    warnings: plan.warnings ?? [],
    summary: {
      total: files.length,
      backend: backendCount,
      frontend: frontendCount,
      registryUpdates: (plan.registryUpdates ?? []).length,
      registrations: (plan.registrations ?? []).length,
    },
  };
}

export function isRealtime(config) {
  return config.manifest?.backend?.realtime === 'signalr';
}

export function isRealtimeClient(config) {
  return isRealtime(config) && config.manifest?.frontend?.realtime === 'signalr';
}
