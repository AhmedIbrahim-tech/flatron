import { promises as fs } from 'node:fs';
import path from 'node:path';
import { upsertTypeMember } from '../../utils/csharp-source.js';
import { isMinimalApi, isServicesArchitecture, modulePaths } from '../modules-orchestrator-helpers.js';

function planAuditEndpoints(config, { servicesArch, minimalApi, hasAuth }) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  return minimalApi
    ? {
        relativePath: paths.api('Endpoints', 'AuditLogs', 'AuditLogEndpoints.cs'),
        contents: renderAuditMinimalApiEndpoints(ns, servicesArch, hasAuth),
      }
    : {
        relativePath: paths.api('Controllers', 'AuditLogsController.cs'),
        contents: renderAuditController(ns, servicesArch, hasAuth),
      };
}

export function planProtectedAuditEndpoints(config) {
  return planAuditEndpoints(config, {
    servicesArch: isServicesArchitecture(config),
    minimalApi: isMinimalApi(config),
    hasAuth: true,
  });
}

export async function resolveBaseEntityUpgrade(config) {
  const paths = modulePaths(config.manifest);
  const relative = paths.domain('Common', 'BaseEntity.cs');

  const files = [];
  const notes = [];

  const projectRoot = config.projectRoot;
  let existing = null;
  if (projectRoot) {
    try {
      existing = await fs.readFile(path.join(projectRoot, relative), 'utf8');
    } catch {
      existing = null;
    }
  }

  if (existing === null) {
    notes.push(
      'BaseEntity.cs could not be read; emitting interceptor-only audit (no CreatedByUserId/UpdatedByUserId/DeletedByUserId columns).',
    );
    return { hasAuditUserFields: false, files, notes };
  }

  if (existing.includes('CreatedByUserId')) {
    notes.push('BaseEntity already has audit-user columns.');
    return { hasAuditUserFields: true, files, notes };
  }

  try {
    let next = existing;
    next = upsertTypeMember(next, 'BaseEntity', '    public Guid? CreatedByUserId { get; set; }');
    next = upsertTypeMember(next, 'BaseEntity', '    public Guid? UpdatedByUserId { get; set; }');
    next = upsertTypeMember(next, 'BaseEntity', '    public Guid? DeletedByUserId { get; set; }');
    files.push({ relativePath: relative, contents: next, writeMode: 'replace' });
  } catch {
    notes.push(
      'BaseEntity is not a recognizable class; emitting interceptor-only audit.',
    );
    return { hasAuditUserFields: false, files, notes };
  }

  notes.push(
    'BaseEntity audit-user columns added (run an EF migration to create them).',
  );
  return { hasAuditUserFields: true, files, notes };
}

export function renderAuditActionEnum(ns) {
  return `namespace ${ns}.Domain.Enums;

public enum AuditAction
{
    Created = 0,
    Updated = 1,
    Deleted = 2,
    Restored = 3,
}
`;
}

export function renderAuditLogEntity(ns) {
  return `using ${ns}.Domain.Enums;

namespace ${ns}.Domain.Entities;

public sealed class AuditLog
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public string EntityName { get; set; } = string.Empty;

    public string EntityId { get; set; } = string.Empty;

    public AuditAction Action { get; set; }

    public string ChangesJson { get; set; } = string.Empty;

    public Guid? UserId { get; set; }

    public DateTime CreatedAtUtc { get; set; }
}
`;
}

export function renderAuditLogConfiguration(ns) {
  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class AuditLogConfiguration : IEntityTypeConfiguration<AuditLog>
{
    public void Configure(EntityTypeBuilder<AuditLog> builder)
    {
        builder.ToTable("AuditLogs");
        builder.HasKey(entity => entity.Id);

        builder.Property(entity => entity.EntityName)
            .IsRequired()
            .HasMaxLength(256);

        builder.Property(entity => entity.EntityId)
            .IsRequired()
            .HasMaxLength(128);

        builder.Property(entity => entity.Action)
            .HasConversion<int>();

        builder.Property(entity => entity.ChangesJson)
            .IsRequired();

        builder.HasIndex(entity => new { entity.EntityName, entity.CreatedAtUtc });
        builder.HasIndex(entity => entity.UserId);
        builder.HasIndex(entity => entity.CreatedAtUtc);
    }
}
`;
}

export function renderInterceptor(ns, hasAuditUserFields) {
  const baseEntityUsing = hasAuditUserFields
    ? `using ${ns}.Domain.Common;\n`
    : '';

  const stampBlock = hasAuditUserFields
    ? `
            if (entry.Entity is BaseEntity trackable)
            {
                if (entry.State == EntityState.Added)
                {
                    trackable.CreatedByUserId = userId;
                }
                else if (action == AuditAction.Deleted)
                {
                    trackable.DeletedByUserId = userId;
                }
                else
                {
                    trackable.UpdatedByUserId = userId;
                }
            }
`
    : '';

  return `using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using ${ns}.Application.Abstractions.Identity;
${baseEntityUsing}using ${ns}.Domain.Entities;
using ${ns}.Domain.Enums;

namespace ${ns}.Infrastructure.Auditing;

public sealed class AuditSaveChangesInterceptor : SaveChangesInterceptor
{
    private const string RedactedValue = "***REDACTED***";

    private static readonly string[] RedactedKeywords =
    {
        "password",
        "token",
        "hash",
        "securitystamp",
        "cookie",
    };

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.Never,
    };

    private readonly ICurrentUser? _currentUser;

    public AuditSaveChangesInterceptor(ICurrentUser? currentUser = null)
    {
        _currentUser = currentUser;
    }

    public override InterceptionResult<int> SavingChanges(
        DbContextEventData eventData,
        InterceptionResult<int> result)
    {
        if (eventData.Context is not null)
        {
            Capture(eventData.Context);
        }

        return base.SavingChanges(eventData, result);
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData,
        InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context is not null)
        {
            Capture(eventData.Context);
        }

        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    private void Capture(DbContext context)
    {
        var userId = _currentUser?.UserId;
        var utcNow = DateTime.UtcNow;
        var logs = new List<AuditLog>();

        foreach (var entry in context.ChangeTracker.Entries().ToArray())
        {
            if (entry.Entity is AuditLog)
            {
                continue;
            }

            if (entry.State is not (EntityState.Added or EntityState.Modified or EntityState.Deleted))
            {
                continue;
            }

            var action = ResolveAction(entry);
${stampBlock}
            var changes = BuildChanges(entry, action);
            if (changes.Count == 0 && action == AuditAction.Updated)
            {
                continue;
            }

            logs.Add(new AuditLog
            {
                EntityName = entry.Metadata.ClrType.Name,
                EntityId = ResolveKey(entry),
                Action = action,
                ChangesJson = JsonSerializer.Serialize(changes, SerializerOptions),
                UserId = userId,
                CreatedAtUtc = utcNow,
            });
        }

        if (logs.Count > 0)
        {
            context.Set<AuditLog>().AddRange(logs);
        }
    }

    private static AuditAction ResolveAction(EntityEntry entry)
    {
        if (entry.State == EntityState.Added)
        {
            return AuditAction.Created;
        }

        if (entry.State == EntityState.Deleted)
        {
            return AuditAction.Deleted;
        }

        var isDeleted = entry.Properties
            .FirstOrDefault(property => property.Metadata.Name == "IsDeleted");

        if (isDeleted is { IsModified: true })
        {
            var original = isDeleted.OriginalValue as bool?;
            var current = isDeleted.CurrentValue as bool?;

            if (original == true && current == false)
            {
                return AuditAction.Restored;
            }

            if (original == false && current == true)
            {
                return AuditAction.Deleted;
            }
        }

        return AuditAction.Updated;
    }

    private static Dictionary<string, object?> BuildChanges(EntityEntry entry, AuditAction action)
    {
        var changes = new Dictionary<string, object?>();

        foreach (var property in entry.Properties)
        {
            if (property.Metadata.IsPrimaryKey())
            {
                continue;
            }

            var name = property.Metadata.Name;
            var redacted = IsRedacted(name);

            switch (action)
            {
                case AuditAction.Created:
                    changes[name] = redacted ? RedactedValue : property.CurrentValue;
                    break;
                case AuditAction.Deleted:
                    changes[name] = redacted ? RedactedValue : property.OriginalValue;
                    break;
                default:
                    if (property.IsModified &&
                        !Equals(property.OriginalValue, property.CurrentValue))
                    {
                        changes[name] = redacted
                            ? RedactedValue
                            : new Dictionary<string, object?>
                            {
                                ["old"] = property.OriginalValue,
                                ["new"] = property.CurrentValue,
                            };
                    }

                    break;
            }
        }

        return changes;
    }

    private static bool IsRedacted(string name) =>
        RedactedKeywords.Any(keyword =>
            name.Contains(keyword, StringComparison.OrdinalIgnoreCase));

    private static string ResolveKey(EntityEntry entry)
    {
        var key = entry.Properties
            .FirstOrDefault(property => property.Metadata.IsPrimaryKey());
        return key?.CurrentValue?.ToString() ?? string.Empty;
    }
}
`;
}

export function planAuditApplication(config, { servicesArch, minimalApi, hasAuth }) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  const files = [];

  if (servicesArch) {
    const mod = (...segments) => paths.application('Modules', 'AuditLogs', ...segments);
    files.push(
      {
        relativePath: mod('DTOs', 'AuditLogDto.cs'),
        contents: renderAuditDto(ns, `${ns}.Application.Modules.AuditLogs.DTOs`),
      },
      {
        relativePath: mod('DTOs', 'AuditLogRequests.cs'),
        contents: renderAuditServiceRequests(ns),
      },
      {
        relativePath: mod('Mapping', 'AuditLogMappings.cs'),
        contents: renderAuditMappings(
          ns,
          `${ns}.Application.Modules.AuditLogs.DTOs`,
          `${ns}.Application.Modules.AuditLogs.Mapping`,
        ),
      },
      {
        relativePath: mod('Validators', 'SearchAuditLogsRequestValidator.cs'),
        contents: renderAuditServiceValidator(ns),
      },
      {
        relativePath: mod('Interfaces', 'IAuditLogsService.cs'),
        contents: renderAuditServiceInterface(ns),
      },
      {
        relativePath: mod('Services', 'AuditLogsService.cs'),
        contents: renderAuditServiceImplementation(ns),
      },
    );
  } else {
    const base = (...segments) => paths.application('Features', 'AuditLogs', ...segments);
    files.push(
      { relativePath: base('DTOs', 'AuditLogDto.cs'), contents: renderAuditDto(ns) },
      { relativePath: base('Mapping', 'AuditLogMappings.cs'), contents: renderAuditMappings(ns) },
      { relativePath: base('Queries', 'Search', 'SearchAuditLogsQuery.cs'), contents: renderAuditSearchQuery(ns) },
      {
        relativePath: base('Queries', 'Search', 'SearchAuditLogsQueryHandler.cs'),
        contents: renderAuditSearchHandler(ns),
      },
      {
        relativePath: base('Queries', 'Search', 'SearchAuditLogsQueryValidator.cs'),
        contents: renderAuditSearchValidator(ns),
      },
      { relativePath: base('Queries', 'GetById', 'GetAuditLogByIdQuery.cs'), contents: renderAuditGetByIdQuery(ns) },
      {
        relativePath: base('Queries', 'GetById', 'GetAuditLogByIdQueryHandler.cs'),
        contents: renderAuditGetByIdHandler(ns),
      },
    );
  }

  files.push(planAuditEndpoints(config, { servicesArch, minimalApi, hasAuth }));

  return files;
}

function renderAuditDto(ns, dtoNamespace = `${ns}.Application.Features.AuditLogs.DTOs`) {
  return `namespace ${dtoNamespace};

public sealed record AuditLogDto
{
    public Guid Id { get; init; }

    public string EntityName { get; init; } = string.Empty;

    public string EntityId { get; init; } = string.Empty;

    public string Action { get; init; } = string.Empty;

    public string ChangesJson { get; init; } = string.Empty;

    public Guid? UserId { get; init; }

    public DateTime CreatedAtUtc { get; init; }
}
`;
}

function renderAuditMappings(
  ns,
  dtoNamespace = `${ns}.Application.Features.AuditLogs.DTOs`,
  mappingNamespace = `${ns}.Application.Features.AuditLogs.Mapping`,
) {
  return `using ${ns}.Domain.Entities;
using ${dtoNamespace};

namespace ${mappingNamespace};

public static class AuditLogMappings
{
    public static AuditLogDto ToDto(AuditLog entity)
    {
        return new AuditLogDto
        {
            Id = entity.Id,
            EntityName = entity.EntityName,
            EntityId = entity.EntityId,
            Action = entity.Action.ToString(),
            ChangesJson = entity.ChangesJson,
            UserId = entity.UserId,
            CreatedAtUtc = entity.CreatedAtUtc,
        };
    }
}
`;
}

function renderAuditSearchQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.AuditLogs.DTOs;
using ${ns}.Domain.Enums;

namespace ${ns}.Application.Features.AuditLogs.Queries.Search;

public sealed class SearchAuditLogsQuery
    : SearchRequest, IRequest<Result<PaginationResult<AuditLogDto>>>
{
    public string? EntityName { get; init; }

    public AuditAction? Action { get; init; }

    public Guid? UserId { get; init; }

    public DateTime? FromUtc { get; init; }

    public DateTime? ToUtc { get; init; }
}
`;
}

function renderAuditSearchHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.AuditLogs.DTOs;
using ${ns}.Application.Features.AuditLogs.Mapping;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Features.AuditLogs.Queries.Search;

public sealed class SearchAuditLogsQueryHandler
    : IRequestHandler<SearchAuditLogsQuery, Result<PaginationResult<AuditLogDto>>>
{
    private readonly IApplicationDbContext _dbContext;

    public SearchAuditLogsQueryHandler(IApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<Result<PaginationResult<AuditLogDto>>> Handle(
        SearchAuditLogsQuery request,
        CancellationToken cancellationToken)
    {
        IQueryable<AuditLog> query = _dbContext.AuditLogs.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(request.EntityName))
        {
            query = query.Where(entry => entry.EntityName == request.EntityName);
        }

        if (request.Action.HasValue)
        {
            query = query.Where(entry => entry.Action == request.Action.Value);
        }

        if (request.UserId.HasValue)
        {
            query = query.Where(entry => entry.UserId == request.UserId.Value);
        }

        if (request.FromUtc.HasValue)
        {
            query = query.Where(entry => entry.CreatedAtUtc >= request.FromUtc.Value);
        }

        if (request.ToUtc.HasValue)
        {
            query = query.Where(entry => entry.CreatedAtUtc <= request.ToUtc.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var pattern = $"%{request.SearchTerm.Trim()}%";
            query = query.Where(entry =>
                EF.Functions.Like(entry.EntityName, pattern) ||
                EF.Functions.Like(entry.EntityId, pattern));
        }

        query = query.OrderByDescending(entry => entry.CreatedAtUtc);

        var totalCount = await query.CountAsync(cancellationToken);
        var page = await query
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(cancellationToken);

        var data = page.Select(AuditLogMappings.ToDto).ToList();

        var result = PaginationResult<AuditLogDto>.Create(
            data,
            totalCount,
            request.Page,
            request.PageSize);

        return Result.Success(result);
    }
}
`;
}

function renderAuditSearchValidator(ns) {
  return `using FluentValidation;
using ${ns}.Application.Common.Models;

namespace ${ns}.Application.Features.AuditLogs.Queries.Search;

public sealed class SearchAuditLogsQueryValidator : AbstractValidator<SearchAuditLogsQuery>
{
    public SearchAuditLogsQueryValidator()
    {
        RuleFor(request => request.Page)
            .GreaterThanOrEqualTo(1);

        RuleFor(request => request.PageSize)
            .InclusiveBetween(1, PaginationRequest.MaxPageSize);
    }
}
`;
}

function renderAuditGetByIdQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.AuditLogs.DTOs;

namespace ${ns}.Application.Features.AuditLogs.Queries.GetById;

public sealed record GetAuditLogByIdQuery(Guid Id) : IRequest<Result<AuditLogDto>>;
`;
}

function renderAuditGetByIdHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.AuditLogs.DTOs;
using ${ns}.Application.Features.AuditLogs.Mapping;

namespace ${ns}.Application.Features.AuditLogs.Queries.GetById;

public sealed class GetAuditLogByIdQueryHandler
    : IRequestHandler<GetAuditLogByIdQuery, Result<AuditLogDto>>
{
    private readonly IApplicationDbContext _dbContext;

    public GetAuditLogByIdQueryHandler(IApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<Result<AuditLogDto>> Handle(
        GetAuditLogByIdQuery request,
        CancellationToken cancellationToken)
    {
        var entity = await _dbContext.AuditLogs
            .AsNoTracking()
            .FirstOrDefaultAsync(entry => entry.Id == request.Id, cancellationToken);

        if (entity is null)
        {
            return Result.Failure<AuditLogDto>(
                Error.NotFound(
                    "AuditLog.NotFound",
                    $"Audit log '{request.Id}' was not found."));
        }

        return Result.Success(AuditLogMappings.ToDto(entity));
    }
}
`;
}

function renderAuditServiceRequests(ns) {
  return `using ${ns}.Application.Common.Models;
using ${ns}.Domain.Enums;

namespace ${ns}.Application.Modules.AuditLogs.DTOs;

public sealed class SearchAuditLogsRequest : SearchRequest
{
    public string? EntityName { get; init; }

    public AuditAction? Action { get; init; }

    public Guid? UserId { get; init; }

    public DateTime? FromUtc { get; init; }

    public DateTime? ToUtc { get; init; }
}
`;
}

function renderAuditServiceValidator(ns) {
  return `using FluentValidation;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Modules.AuditLogs.DTOs;

namespace ${ns}.Application.Modules.AuditLogs.Validators;

public sealed class SearchAuditLogsRequestValidator : AbstractValidator<SearchAuditLogsRequest>
{
    public SearchAuditLogsRequestValidator()
    {
        RuleFor(request => request.Page).GreaterThanOrEqualTo(1);
        RuleFor(request => request.PageSize).InclusiveBetween(1, PaginationRequest.MaxPageSize);
    }
}
`;
}

function renderAuditServiceInterface(ns) {
  return `using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.AuditLogs.DTOs;

namespace ${ns}.Application.Modules.AuditLogs.Interfaces;

public interface IAuditLogsService
{
    Task<Result<PaginationResult<AuditLogDto>>> SearchAsync(
        SearchAuditLogsRequest request,
        CancellationToken cancellationToken = default);

    Task<Result<AuditLogDto>> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default);
}
`;
}

function renderAuditServiceImplementation(ns) {
  return `using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.AuditLogs.DTOs;
using ${ns}.Application.Modules.AuditLogs.Interfaces;
using ${ns}.Application.Modules.AuditLogs.Mapping;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Modules.AuditLogs.Services;

public sealed class AuditLogsService : IAuditLogsService
{
    private readonly IApplicationDbContext _dbContext;

    public AuditLogsService(IApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<Result<PaginationResult<AuditLogDto>>> SearchAsync(
        SearchAuditLogsRequest request,
        CancellationToken cancellationToken = default)
    {
        IQueryable<AuditLog> query = _dbContext.AuditLogs.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(request.EntityName))
        {
            query = query.Where(entry => entry.EntityName == request.EntityName);
        }

        if (request.Action.HasValue)
        {
            query = query.Where(entry => entry.Action == request.Action.Value);
        }

        if (request.UserId.HasValue)
        {
            query = query.Where(entry => entry.UserId == request.UserId.Value);
        }

        if (request.FromUtc.HasValue)
        {
            query = query.Where(entry => entry.CreatedAtUtc >= request.FromUtc.Value);
        }

        if (request.ToUtc.HasValue)
        {
            query = query.Where(entry => entry.CreatedAtUtc <= request.ToUtc.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.SearchTerm))
        {
            var pattern = $"%{request.SearchTerm.Trim()}%";
            query = query.Where(entry =>
                EF.Functions.Like(entry.EntityName, pattern) ||
                EF.Functions.Like(entry.EntityId, pattern));
        }

        query = query.OrderByDescending(entry => entry.CreatedAtUtc);

        var totalCount = await query.CountAsync(cancellationToken);
        var page = await query
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(cancellationToken);

        var data = page.Select(AuditLogMappings.ToDto).ToList();

        return Result.Success(PaginationResult<AuditLogDto>.Create(
            data,
            totalCount,
            request.Page,
            request.PageSize));
    }

    public async Task<Result<AuditLogDto>> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var entity = await _dbContext.AuditLogs
            .AsNoTracking()
            .FirstOrDefaultAsync(entry => entry.Id == id, cancellationToken);

        if (entity is null)
        {
            return Result.Failure<AuditLogDto>(
                Error.NotFound(
                    "AuditLog.NotFound",
                    $"Audit log '{id}' was not found."));
        }

        return Result.Success(AuditLogMappings.ToDto(entity));
    }
}
`;
}

function renderAuditController(ns, servicesArch = false, hasAuth = true) {
  const authUsings = hasAuth
    ? `using Microsoft.AspNetCore.Authorization;\nusing ${ns}.API.Attributes;\nusing ${ns}.Application.Common.Authorization;\n`
    : '';
  const classAuthAttr = hasAuth ? '[Authorize]\n' : '';
  const permAttr = hasAuth ? '    [HasPermission(PermissionConstants.AuditView)]\n' : '';

  if (servicesArch) {
    return `${authUsings}using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Contracts;
using ${ns}.Application.Modules.AuditLogs.DTOs;
using ${ns}.Application.Modules.AuditLogs.Interfaces;

namespace ${ns}.API.Controllers;

[ApiController]
${classAuthAttr}public sealed class AuditLogsController : ApiControllerBase
{
    private readonly IAuditLogsService _auditLogsService;

    public AuditLogsController(IAuditLogsService auditLogsService)
    {
        _auditLogsService = auditLogsService;
    }

${permAttr}    [HttpPost(Router.AuditLogs.Search)]
    public async Task<IActionResult> Search(
        [FromBody] SearchAuditLogsRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _auditLogsService.SearchAsync(request, cancellationToken);
        return ToActionResult(result);
    }

${permAttr}    [HttpGet(Router.AuditLogs.ById)]
    public async Task<IActionResult> GetById(Guid id, CancellationToken cancellationToken)
    {
        var result = await _auditLogsService.GetByIdAsync(id, cancellationToken);
        return ToActionResult(result);
    }
}
`;
  }

  return `using MediatR;
${authUsings}using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Contracts;
using ${ns}.Application.Features.AuditLogs.Queries.GetById;
using ${ns}.Application.Features.AuditLogs.Queries.Search;

namespace ${ns}.API.Controllers;

[ApiController]
${classAuthAttr}public sealed class AuditLogsController : ApiControllerBase
{
    private readonly ISender _sender;

    public AuditLogsController(ISender sender)
    {
        _sender = sender;
    }

${permAttr}    [HttpPost(Router.AuditLogs.Search)]
    public async Task<IActionResult> Search(
        [FromBody] SearchAuditLogsQuery query,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(query, cancellationToken);
        return ToActionResult(result);
    }

${permAttr}    [HttpGet(Router.AuditLogs.ById)]
    public async Task<IActionResult> GetById(Guid id, CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new GetAuditLogByIdQuery(id), cancellationToken);
        return ToActionResult(result);
    }
}
`;
}

function renderAuditMinimalApiEndpoints(ns, servicesArch, hasAuth) {
  const authUsings = hasAuth
    ? `using ${ns}.API.Authorization;\nusing ${ns}.Application.Common.Authorization;\n`
    : '';
  const authChain = hasAuth
    ? '\n        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.AuditView)'
    : '';

  if (servicesArch) {
    return `using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
${authUsings}using ${ns}.API.Contracts;
using ${ns}.Application.Modules.AuditLogs.DTOs;
using ${ns}.Application.Modules.AuditLogs.Interfaces;

namespace ${ns}.API.Endpoints.AuditLogs;

public static class AuditLogEndpoints
{
    public static IEndpointRouteBuilder MapAuditLogEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.AuditLogs.Search, async (
            SearchAuditLogsRequest request,
            IAuditLogsService auditLogsService,
            CancellationToken cancellationToken) =>
        {
            var result = await auditLogsService.SearchAsync(request, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })${authChain}
        .WithTags("AuditLogs");

        app.MapGet(Router.AuditLogs.ById, async (
            Guid id,
            IAuditLogsService auditLogsService,
            CancellationToken cancellationToken) =>
        {
            var result = await auditLogsService.GetByIdAsync(id, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.NotFound(result.Error);
        })${authChain}
        .WithTags("AuditLogs");

        return app;
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
${authUsings}using ${ns}.API.Contracts;
using ${ns}.Application.Features.AuditLogs.Queries.GetById;
using ${ns}.Application.Features.AuditLogs.Queries.Search;

namespace ${ns}.API.Endpoints.AuditLogs;

public static class AuditLogEndpoints
{
    public static IEndpointRouteBuilder MapAuditLogEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.AuditLogs.Search, async (
            SearchAuditLogsQuery query,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(query, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })${authChain}
        .WithTags("AuditLogs");

        app.MapGet(Router.AuditLogs.ById, async (
            Guid id,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(new GetAuditLogByIdQuery(id), cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.NotFound(result.Error);
        })${authChain}
        .WithTags("AuditLogs");

        return app;
    }
}
`;
}
