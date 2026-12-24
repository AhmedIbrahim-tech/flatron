import {
  modulePaths,
  isWebPresentation,
  dbSetUpdates,
  currentUserAbstraction,
  moduleRegistrationFile,
  finalizePlan,
} from '../modules-orchestrator-helpers.js';

function permissionsRegistryPath(config) {
  const paths = modulePaths(config.manifest);
  return paths.application('Common', 'Authorization', 'AppPermissions.cs');
}

export function planPermissionsModule(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;

  const files = [];
  const registryUpdates = [...dbSetUpdates(config, 'RolePermission', 'RolePermissions')];

  files.push({
    relativePath: paths.domain('Entities', 'RolePermission.cs'),
    contents: renderRolePermissionEntity(ns),
  });

  files.push({
    relativePath: paths.infrastructure(
      'Persistence',
      'Configurations',
      'RolePermissionConfiguration.cs',
    ),
    contents: renderRolePermissionConfiguration(ns),
  });

  files.push({
    writeMode: 'ifMissing',
    relativePath: permissionsRegistryPath(config),
    contents: renderRegistry(ns, [
      { feature: 'Users', actions: ['View', 'Manage'] },
      { feature: 'Audit', actions: ['View'] },
      { feature: 'Notifications', actions: ['Send'] },
    ]),
  });

  const isWeb = isWebPresentation(config);
  const presentationPath = isWeb ? paths.web : paths.api;
  const presentationNs = isWeb ? 'Web' : 'API';

  files.push(...currentUserAbstraction(config));
  files.push(
    {
      writeMode: 'ifMissing',
      relativePath: paths.application(
        'Abstractions',
        'Authorization',
        'IPermissionService.cs',
      ),
      contents: renderPermissionServiceAbstraction(ns),
    },
    {
      writeMode: 'ifMissing',
      relativePath: presentationPath(
        'Authorization',
        'PermissionRequirement.cs',
      ),
      contents: renderPermissionRequirement(ns, presentationNs),
    },
    {
      relativePath: presentationPath(
        'Authorization',
        'PermissionAuthorizationHandler.cs',
      ),
      contents: renderPermissionHandler(ns, presentationNs),
    },
    {
      writeMode: 'ifMissing',
      relativePath: presentationPath(
        'Authorization',
        'PermissionPolicyProvider.cs',
      ),
      contents: renderPolicyProvider(ns, presentationNs),
    },
    {
      writeMode: 'ifMissing',
      relativePath: presentationPath(
        'Attributes',
        'HasPermissionAttribute.cs',
      ),
      contents: renderHasPermissionAttribute(ns, presentationNs),
    },
  );

  files.push(
    {
      relativePath: paths.infrastructure('Authorization', 'Services', 'PermissionService.cs'),
      contents: renderPermissionServiceImplementation(ns),
    },
    {
      relativePath: paths.infrastructure(
        'Seeders',
        'Identity',
        'RolePermissionSeeder.cs',
      ),
      contents: renderRolePermissionSeeder(ns),
    },
  );

  const { file: registrationFile, registration } = moduleRegistrationFile({
    config,
    moduleName: 'Permissions',
    usings: [
      `using ${ns}.Application.Abstractions.Authorization;`,
      `using ${ns}.Infrastructure.Authorization.Services;`,
    ],
    body: [
      '        services.AddScoped<IPermissionService, PermissionService>();',
    ],
  });
  files.push(registrationFile);

  return finalizePlan({
    id: 'permissions',
    requires: ['auth'],
    files,
    registryUpdates,
    registrations: [registration],
    notes: [
      'The Admin role receives every permission at startup. Grant permissions to other roles through the RolePermissions table (see RolePermissionSeeder.SeedRoleAsync).',
      'Feature generators append their permissions via registerFeaturePermissions().',
    ],
  });
}

export function registerFeaturePermissions(config, featureName, actions) {
  const ns = config.projectName;
  const cleanActions = (actions ?? []).filter(Boolean);

  return {
    relativePath: permissionsRegistryPath(config),
    update: (existing) => {
      let content =
        existing && existing.trim().length > 0
          ? existing
          : renderRegistry(ns, []);

      content = appendPermissionGroup(content, featureName, cleanActions);
      return content;
    },
  };
}

function renderRegistry(ns, groups) {
  const constLines = [];
  const allEntries = [];

  for (const group of groups) {
    for (const action of group.actions) {
      const name = `${group.feature}${action}`;
      constLines.push(`    public const string ${name} = "${group.feature}.${action}";`);
      allEntries.push(`        ${name},`);
    }
  }

  const constBlock = constLines.length > 0 ? `${constLines.join('\n')}\n\n` : '';
  const allBlock = allEntries.length > 0 ? `${allEntries.join('\n')}\n` : '';

  return `namespace ${ns}.Application.Common.Authorization;

public static class AppPermissions
{
    public const string ClaimType = "permission";

    public static class Users
    {
        public const string View = "Users.View";
        public const string Manage = "Users.Manage";
    }

    public static class Notifications
    {
        public const string Send = "Notifications.Send";
    }

    public static class Audit
    {
        public const string View = "Audit.View";
    }

    public static string For(string feature, string action) => $"{feature}.{action}";

    public static readonly IReadOnlyList<string> All = new[]
    {
        Users.View,
        Users.Manage,
        Notifications.Send,
        Audit.View,
    };
}

public static class PermissionConstants
{
${constBlock}    public static readonly IReadOnlyList<string> All = new[]
    {
${allBlock}    };
}
`;
}

function appendPermissionGroup(content, featureName, actions) {
  const marker = 'public static class PermissionConstants';
  const classIndex = content.indexOf(marker);
  const prefix = classIndex >= 0 ? content.slice(0, classIndex) : '';
  let section = classIndex >= 0 ? content.slice(classIndex) : content;

  for (const action of actions) {
    const name = `${featureName}${action}`;
    const constLine = `    public const string ${name} = "${featureName}.${action}";`;
    const allEntry = `        ${name},`;

    if (!section.includes(`public const string ${name} `)) {
      section = section.replace(
        /(\n)( {4}public static readonly IReadOnlyList<string> All)/,
        `\n${constLine}$1$2`,
      );
    }

    if (!new RegExp(`\\n        ${name},\\n`).test(section)) {
      section = section.replace(
        /(\n)( {4}\};\n)/,
        `\n${allEntry}$1$2`,
      );
    }
  }

  return `${prefix}${section}`;
}

function renderRolePermissionEntity(ns) {
  return `namespace ${ns}.Domain.Entities;

public sealed class RolePermission
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid RoleId { get; set; }

    public string Permission { get; set; } = string.Empty;

    public DateTime CreatedAtUtc { get; set; }
}
`;
}

function renderRolePermissionConfiguration(ns) {
  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class RolePermissionConfiguration : IEntityTypeConfiguration<RolePermission>
{
    public void Configure(EntityTypeBuilder<RolePermission> builder)
    {
        builder.ToTable("RolePermissions");
        builder.HasKey(entity => entity.Id);

        builder.Property(entity => entity.Permission)
            .IsRequired()
            .HasMaxLength(200);

        builder.HasIndex(entity => new { entity.RoleId, entity.Permission })
            .IsUnique();
    }
}
`;
}

function renderPermissionServiceAbstraction(ns) {
  return `namespace ${ns}.Application.Abstractions.Authorization;

public interface IPermissionService
{
    Task<IReadOnlyCollection<string>> GetPermissionsForRolesAsync(
        IEnumerable<string> roleNames,
        CancellationToken cancellationToken = default);

    Task<bool> HasPermissionAsync(
        IEnumerable<string> roleNames,
        string permission,
        CancellationToken cancellationToken = default);
}
`;
}

function renderPermissionRequirement(ns, presentationNs = 'API') {
  return `using Microsoft.AspNetCore.Authorization;

namespace ${ns}.${presentationNs}.Authorization;

public sealed class PermissionRequirement : IAuthorizationRequirement
{
    public PermissionRequirement(string permission)
    {
        Permission = permission;
    }

    public string Permission { get; }
}
`;
}

function renderPermissionHandler(ns, presentationNs = 'API') {
  return `using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using ${ns}.Application.Abstractions.Authorization;

namespace ${ns}.${presentationNs}.Authorization;

public sealed class PermissionAuthorizationHandler
    : AuthorizationHandler<PermissionRequirement>
{
    private readonly IPermissionService _permissionService;

    public PermissionAuthorizationHandler(IPermissionService permissionService)
    {
        _permissionService = permissionService;
    }

    protected override async Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        PermissionRequirement requirement)
    {
        if (context.User.Identity?.IsAuthenticated != true)
        {
            return;
        }

        var hasClaim = context.User.Claims.Any(claim =>
            claim.Type == "permission" && claim.Value == requirement.Permission);
        if (hasClaim)
        {
            context.Succeed(requirement);
            return;
        }

        var roleNames = context.User.Claims
            .Where(claim => claim.Type == ClaimTypes.Role)
            .Select(claim => claim.Value)
            .ToArray();

        if (roleNames.Length == 0)
        {
            return;
        }

        var granted = await _permissionService.HasPermissionAsync(
            roleNames,
            requirement.Permission);

        if (granted)
        {
            context.Succeed(requirement);
        }
    }
}
`;
}

function renderPolicyProvider(ns, presentationNs = 'API') {
  return `using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;

namespace ${ns}.${presentationNs}.Authorization;

public sealed class PermissionPolicyProvider : DefaultAuthorizationPolicyProvider
{
    public const string PolicyPrefix = "perm:";

    public PermissionPolicyProvider(IOptions<AuthorizationOptions> options)
        : base(options)
    {
    }

    public override async Task<AuthorizationPolicy?> GetPolicyAsync(string policyName)
    {
        var existing = await base.GetPolicyAsync(policyName);
        if (existing is not null)
        {
            return existing;
        }

        var permission = policyName.StartsWith(PolicyPrefix, StringComparison.OrdinalIgnoreCase)
            ? policyName[PolicyPrefix.Length..]
            : policyName;

        return new AuthorizationPolicyBuilder()
            .RequireAuthenticatedUser()
            .AddRequirements(new PermissionRequirement(permission))
            .Build();
    }
}
`;
}

function renderHasPermissionAttribute(ns, presentationNs = 'API') {
  return `using Microsoft.AspNetCore.Authorization;
using ${ns}.${presentationNs}.Authorization;

namespace ${ns}.${presentationNs}.Attributes;

public sealed class HasPermissionAttribute : AuthorizeAttribute
{
    public HasPermissionAttribute(string permission)
        : base(PermissionPolicyProvider.PolicyPrefix + permission)
    {
    }
}
`;
}

function renderPermissionServiceImplementation(ns) {
  return `using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Authorization;
using ${ns}.Infrastructure.Persistence;

namespace ${ns}.Infrastructure.Authorization.Services;

public sealed class PermissionService : IPermissionService
{
    private readonly ApplicationDbContext _dbContext;

    public PermissionService(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<IReadOnlyCollection<string>> GetPermissionsForRolesAsync(
        IEnumerable<string> roleNames,
        CancellationToken cancellationToken = default)
    {
        return await GrantedPermissions(roleNames)
            .Distinct()
            .ToArrayAsync(cancellationToken);
    }

    public async Task<bool> HasPermissionAsync(
        IEnumerable<string> roleNames,
        string permission,
        CancellationToken cancellationToken = default)
    {
        return await GrantedPermissions(roleNames)
            .AnyAsync(granted => granted == permission, cancellationToken);
    }

    private IQueryable<string> GrantedPermissions(IEnumerable<string> roleNames)
    {
        var names = roleNames.Distinct().ToList();
        return
            from granted in _dbContext.RolePermissions.AsNoTracking()
            join role in _dbContext.Roles on granted.RoleId equals role.Id
            where role.Name != null && names.Contains(role.Name)
            select granted.Permission;
    }
}
`;
}

function renderRolePermissionSeeder(ns) {
  return `using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Seeders.Identity;

public static class RolePermissionSeeder
{
    public static async Task SeedRoleAsync(
        IApplicationDbContext dbContext,
        Guid roleId,
        IEnumerable<string> permissions,
        CancellationToken cancellationToken = default)
    {
        var desired = permissions.Distinct().ToArray();
        if (desired.Length == 0)
        {
            return;
        }

        var existing = await dbContext.RolePermissions
            .Where(item => item.RoleId == roleId && desired.Contains(item.Permission))
            .Select(item => item.Permission)
            .ToListAsync(cancellationToken);

        var missing = desired.Except(existing).ToArray();
        if (missing.Length == 0)
        {
            return;
        }

        foreach (var permission in missing)
        {
            dbContext.RolePermissions.Add(new RolePermission
            {
                RoleId = roleId,
                Permission = permission,
                CreatedAtUtc = DateTime.UtcNow,
            });
        }

        await dbContext.SaveChangesAsync(cancellationToken);
    }
}
`;
}
