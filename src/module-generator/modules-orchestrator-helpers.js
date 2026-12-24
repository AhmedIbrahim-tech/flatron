import { getBackendFilePath, getFrontendFilePath } from '../utils/project-paths.js';
import { ensureImport, ensureObjectEntry } from '../utils/ts-source.js';
import {
  planRouterUpdate,
  upsertContextDbSet,
  upsertInterfaceDbSet,
  upsertApplicationServiceRegistration,
} from '../feature-generator/backend/clean-architecture.js';

let currentManifestContext = null;

export function setModuleManifestContext(manifest) {
  currentManifestContext = manifest;
}

export const paths = {
  domain: (...segments) => getBackendFilePath(currentManifestContext, 'Domain', ...segments),
  application: (...segments) => getBackendFilePath(currentManifestContext, 'Application', ...segments),
  infrastructure: (...segments) => getBackendFilePath(currentManifestContext, 'Infrastructure', ...segments),
  api: (...segments) => getBackendFilePath(currentManifestContext, 'API', ...segments),
  web: (...segments) => getBackendFilePath(currentManifestContext, 'Web', ...segments),
  client: (...segments) => getFrontendFilePath(currentManifestContext, 'src', ...segments),
  reactModule: (kebabModule, ...segments) =>
    getFrontendFilePath(currentManifestContext, 'src', 'modules', kebabModule, ...segments),
  angularFeature: (kebabFeature, ...segments) =>
    getFrontendFilePath(currentManifestContext, 'src', 'app', 'features', kebabFeature, ...segments),
};

export function hasBackend(config) {
  const manifest = config?.manifest ?? currentManifestContext;
  if (!manifest) return true;
  return manifest.mode !== 'frontend-only' && manifest.backend?.enabled !== false;
}

export function hasFrontend(config) {
  const manifest = config?.manifest ?? currentManifestContext;
  if (manifest && (manifest.mode === 'backend-only' || manifest.frontend?.enabled === false)) {
    return false;
  }
  return Boolean(config?.frontendStrategy?.library || manifest?.frontend?.library);
}

export function getBackendArchitecture(config) {
  const manifest = config?.manifest ?? currentManifestContext;
  return manifest?.backend?.architecture === 'services' ? 'services' : 'cqrs-mediatr';
}

export function isServicesArchitecture(config) {
  return getBackendArchitecture(config) === 'services';
}

export function getBackendPresentation(config) {
  const manifest = config?.manifest ?? currentManifestContext;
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
  const manifest = config?.manifest ?? currentManifestContext;
  const state = manifest?.frontend?.state;
  if (state === 'zustand') return 'zustand';
  if (state === 'none') return 'none';
  return 'redux';
}

export function hasAuthConfigured(config) {
  const manifest = config?.manifest ?? currentManifestContext;
  if (!manifest) return true;
  if (manifest.modules?.auth?.enabled || manifest.modules?.permissions?.enabled) {
    return true;
  }
  const auth = manifest.backend?.authentication;
  return Boolean(auth && auth !== 'none');
}

export function isReact(config) {
  return hasFrontend(config) && config?.frontendStrategy?.library === 'react';
}

export function isAngular(config) {
  return hasFrontend(config) && config?.frontendStrategy?.library === 'angular';
}

export function isNext(config) {
  return (
    isReact(config) && config?.frontendStrategy?.framework === 'next'
  );
}

export function minimalApiProgramUpdate(projectName, endpointsSubNamespace, mapStatement) {
  return {
    relativePath: paths.api('Program.cs'),
    update: (existing) => {
      let content = existing ?? '';
      const usingLine = `using ${projectName}.API.Endpoints.${endpointsSubNamespace};`;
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
  projectName,
  serviceBaseName,
  moduleFolderName = serviceBaseName,
  mapping = 'manual',
) {
  return {
    relativePath: paths.application('DependencyInjection', 'ApplicationServiceExtensions.cs'),
    update: (existing) =>
      upsertApplicationServiceRegistration(
        existing,
        projectName,
        serviceBaseName,
        moduleFolderName,
        mapping,
      ),
  };
}

export function dbSetUpdates(projectName, singularEntity, pluralDbSet, entityNamespace) {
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
          projectName,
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
          projectName,
          singularEntity,
          pluralDbSet,
          entityNamespace,
        ),
    },
  ];
}

export function routerUpdate(projectName, className, resourcePath, routes) {
  return planRouterUpdate(currentManifestContext, projectName, className, resourcePath, routes);
}

export function currentUserAbstraction(projectName) {
  const ns = projectName;
  const isWeb = currentManifestContext?.backend?.presentation === 'mvc' || currentManifestContext?.backend?.presentation === 'razor-pages';
  const targetFolder = isWeb ? 'Web' : 'API';
  const targetFn = isWeb ? paths.web : paths.api;
  return [
    {
      writeMode: 'ifMissing',
      relativePath: paths.application('Abstractions', 'Identity', 'ICurrentUser.cs'),
      contents: `namespace ${ns}.Application.Abstractions.Identity;

public interface ICurrentUser
{
    Guid? UserId { get; }

    bool IsAuthenticated { get; }

    string? Email { get; }

    IReadOnlyList<string> Roles { get; }

    IReadOnlyList<string> Permissions { get; }
}
`,
    },
    {
      writeMode: 'ifMissing',
      relativePath: targetFn('Services', 'CurrentUserService.cs'),
      contents: `using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using ${ns}.Application.Abstractions.Identity;

namespace ${ns}.${targetFolder}.Services;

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
        Principal?.FindAll("permission").Select(claim => claim.Value).ToList()
        ?? new List<string>();
}
`,
    },
  ];
}

export function moduleRegistrationFile(options) {
  const { projectName: ns, moduleName, usings = [], body } = options;
  const method = `Add${moduleName}Module`;
  const namespace = `${ns}.Infrastructure.DependencyInjection`;
  const usingBlock = usings.length > 0 ? `${usings.join('\n')}\n` : '';

  return {
    registration: { method, namespace },
    file: {
      relativePath: paths.infrastructure(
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

export function reactReducerUpdate(options) {
  const { reducerKey, importName, importPath } = options;
  const importLine = `import ${importName} from "${importPath}";`;
  const entryLine = `  ${reducerKey}: ${importName},`;

  return (existing) => {
    let content =
      existing && existing.trim().length > 0
        ? existing
        : `export const generatedReducers = {};\n`;

    if (content.includes(entryLine)) {
      return content;
    }

    content = ensureImport(content, importLine);
    content = ensureObjectEntry(content, 'generatedReducers', entryLine);
    return content;
  };
}

export function reactDashboardNavUpdate(options) {
  const { navKey, label, href, icon = 'Boxes' } = options;

  return (existing) => {
    let content =
      existing && existing.trim().length > 0
        ? existing
        : defaultReactNav();

    const hrefMarker = `href: "${href}"`;
    if (content.includes(hrefMarker)) {
      return content;
    }

    content = ensureImport(content, `import { ${icon} } from "lucide-react";`);

    const entry = `  {
    labelKey: "nav.${navKey}",
    label: ${JSON.stringify(label)},
    href: "${href}",
    icon: ${icon},
  },`;

    content = ensureArrayEntry(content, 'generatedDashboardNav', entry, hrefMarker);
    return content;
  };
}

function defaultReactNav() {
  return `import type { LucideIcon } from "lucide-react";
import { Boxes } from "lucide-react";

export type DashboardNavItem = {
  labelKey: string;
  label: string;
  href: string;
  icon: LucideIcon;
};

export const generatedDashboardNav: DashboardNavItem[] = [];
`;
}

export function ensureArrayEntry(content, arrayName, entry, marker) {
  if (content.includes(marker)) {
    return content;
  }

  const emptyPattern = new RegExp(
    `(export const ${arrayName}(?:: DashboardNavItem\\[\\])? = )\\[\\];`,
  );
  if (emptyPattern.test(content)) {
    return content.replace(
      emptyPattern,
      (match, declaration) => `${declaration}[\n${entry}\n];`,
    );
  }

  const filledPattern = new RegExp(
    `(export const ${arrayName}(?:: DashboardNavItem\\[\\])? = \\[)([\\s\\S]*?)(\\n\\];)`,
  );
  return content.replace(filledPattern, (match, open, inner, close) => {
    const body = inner.replace(/\s+$/, '');
    return `${open}${body}\n${entry}${close}`;
  });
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

