/**
 * V4 Notifications module generator.
 *
 * Backend:
 *   - Notification entity (UserId, Type, Title, Message, TargetUrl?, IsRead,
 *     ReadAtUtc?, CreatedAtUtc) indexed on (UserId, IsRead, CreatedAtUtc)
 *   - GetMyNotifications / GetUnreadCount / MarkAsRead / MarkAllAsRead — every
 *     one resolves the acting user from ICurrentUser.UserId and NEVER trusts a
 *     client-supplied user id (ownership is always enforced server-side)
 *   - Admin SendNotificationToUser guarded by Notifications.Send
 *   - INotificationService abstraction + Infrastructure implementation
 *
 * Frontend: notification bell + unread badge + list page (React and Angular).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  paths,
  isReact,
  isAngular,
  isNext,
  isServicesArchitecture,
  isMinimalApi,
  getReactStateMode,
  minimalApiProgramUpdate,
  applicationServiceRegistrationUpdate,
  dbSetUpdates,
  currentUserAbstraction,
  moduleRegistrationFile,
  reactReducerUpdate,
  reactDashboardNavUpdate,
  finalizePlan,
  routerUpdate,
} from '../modules-orchestrator-helpers.js';
import { viteDashboardRouteUpdate } from '../../feature-generator/frontend/react/vite-feature.generator.js';
import {
  buildAngularGeneratedRoutes,
  buildAngularDashboardNav,
} from '../../feature-generator/frontend/angular/angular-registries.js';
import { registerFeaturePermissions } from '../permissions/permissions.generator.js';

/**
 * @param {object} config
 */
export function planNotificationsModule(config) {
  const ns = config.projectName;
  const servicesArch = isServicesArchitecture(config);
  const minimalApi = isMinimalApi(config);
  const reactState = getReactStateMode(config);

  /** @type {{ relativePath: string, contents: string, writeMode?: string }[]} */
  const files = [];
  /** @type {{ relativePath: string, update: (existing: string) => string }[]} */
  const registryUpdates = [];

  registryUpdates.push(registerFeaturePermissions(config, 'Notifications', ['Send']));
  registryUpdates.push(...dbSetUpdates(ns, 'Notification', 'Notifications'));
  registryUpdates.push(
    routerUpdate(ns, 'Notifications', 'Notifications', [
      { name: 'Root' },
      { name: 'Mine', suffix: '/Mine' },
      { name: 'UnreadCount', suffix: '/UnreadCount' },
      { name: 'Read', suffix: '/{id:guid}/Read' },
      { name: 'ReadAll', suffix: '/ReadAll' },
      { name: 'Send', suffix: '/Send' },
    ]),
  );

  if (servicesArch) {
    registryUpdates.push(
      applicationServiceRegistrationUpdate(
        ns,
        'Notifications',
        'Notifications',
        config.manifest?.backend?.mapping ?? 'manual',
      ),
    );
  }

  if (minimalApi) {
    registryUpdates.push(
      minimalApiProgramUpdate(ns, 'Notifications', 'app.MapNotificationEndpoints();'),
    );
  }

  // Backend ---------------------------------------------------------
  const realtime = isRealtime(config);
  /** @type {string[]} */
  const frontendNotes = [];
  files.push(...planNotificationsBackend(ns, { servicesArch, minimalApi, realtime }));
  if (realtime) {
    registryUpdates.push(realtimeProgramUpdate(ns));
  }
  const { file: registrationFile, registration } = moduleRegistrationFile({
    projectName: ns,
    moduleName: 'Notifications',
    usings: [
      `using ${ns}.Application.Abstractions.Notifications;`,
      `using ${ns}.Infrastructure.Notifications.Services;`,
    ],
    body: ['        services.AddScoped<INotificationService, NotificationService>();'],
  });
  files.push(registrationFile);

  // Frontend --------------------------------------------------------
  if (isReact(config)) {
    files.push(...planNotificationsReact(config, reactState));
    if (hasNotificationSlot(config)) {
      registryUpdates.push(reactBellUpdate(config));
    } else {
      frontendNotes.push(
        'The dashboard shell has no notification slot. Render <NotificationBell /> from "@/modules/notifications" in your layout.',
      );
    }
    if (reactState === 'redux') {
      registryUpdates.push({
        relativePath: paths.client('store', 'generated-reducers.ts'),
        update: reactReducerUpdate({
          reducerKey: 'notifications',
          importName: 'notificationsReducer',
          importPath: '@/modules/notifications/slices/notifications.slice',
        }),
      });
    }
    registryUpdates.push({
      relativePath: paths.client('navigation', 'generated-dashboard-nav.ts'),
      update: reactDashboardNavUpdate({
        navKey: 'notifications',
        label: 'Notifications',
        href: '/dashboard/notifications',
        icon: 'Bell',
      }),
    });
    if (!isNext(config)) {
      registryUpdates.push({
        relativePath: paths.client('app', 'router', 'generated-routes.tsx'),
        update: viteDashboardRouteUpdate({
          component: 'NotificationsPage',
          from: '@/modules/notifications/pages/NotificationsPage',
          path: '/dashboard/notifications',
        }),
      });
    }
  }

  if (isAngular(config)) {
    files.push(...planNotificationsAngular(config));
    registryUpdates.push(
      { relativePath: paths.client('app', 'app.config.ts'), update: ngAppConfigUpdate },
      {
        relativePath: paths.client(
          'app',
          'layouts',
          'dashboard-layout',
          'dashboard-layout.component.ts',
        ),
        update: ngBellUpdate,
      },
    );
    const angularConfig = {
      feature: {
        kebabName: 'notification',
        kebabPluralName: 'notifications',
        camelName: 'notifications',
        camelPluralName: 'notifications',
        pluralName: 'Notifications',
      },
      surface: { dashboard: true, public: false },
      labels: { enPlural: 'Notifications' },
    };
    registryUpdates.push({
      relativePath: paths.client('app', 'router', 'generated-routes.ts'),
      update: (existing) => buildAngularGeneratedRoutes(angularConfig, existing).contents,
    });
    registryUpdates.push({
      relativePath: paths.client('app', 'navigation', 'generated-dashboard-nav.ts'),
      update: (existing) => buildAngularDashboardNav(angularConfig, existing).contents,
    });
  }

  return finalizePlan({
    id: 'notifications',
    requires: ['auth'],
    files,
    registryUpdates,
    registrations: [registration],
    notes: [
      'My-notification queries/commands always use ICurrentUser.UserId; client-provided user ids are ignored.',
      'Only SendNotificationToUser targets another user, and it requires the Notifications.Send permission.',
      ...(isRealtime(config)
        ? ['New notifications are pushed to the recipient over the authenticated hub at /hubs/notifications.']
        : []),
      ...frontendNotes,
    ],
  });
}

/* ================================================================== */
/* Backend                                                            */
/* ================================================================== */

/**
 * @param {string} ns
 * @param {{ servicesArch?: boolean, minimalApi?: boolean, realtime?: boolean }} [opts]
 * @returns {{ relativePath: string, contents: string, writeMode?: string }[]}
 */
function planNotificationsBackend(
  ns,
  { servicesArch = false, minimalApi = false, realtime = false } = {},
) {
  /** @type {{ relativePath: string, contents: string, writeMode?: string }[]} */
  const files = [];

  files.push({
    relativePath: paths.domain('Entities', 'Notification.cs'),
    contents: renderNotificationEntity(ns),
  });

  files.push({
    relativePath: paths.infrastructure(
      'Persistence',
      'Configurations',
      'NotificationConfiguration.cs',
    ),
    contents: renderNotificationConfiguration(ns),
  });

  files.push(...currentUserAbstraction(ns));

  files.push(
    {
      relativePath: paths.application(
        'Abstractions',
        'Notifications',
        'INotificationService.cs',
      ),
      contents: renderNotificationServiceAbstraction(ns),
    },
    {
      relativePath: paths.infrastructure('Notifications', 'Services', 'NotificationService.cs'),
      contents: renderNotificationServiceImplementation(ns, realtime),
    },
  );

  if (realtime) {
    files.push(...planRealtimeBackend(ns));
  }

  if (servicesArch) {
    const mod = (...segments) => paths.application('Modules', 'Notifications', ...segments);
    files.push(
      {
        relativePath: mod('DTOs', 'NotificationDto.cs'),
        contents: renderNotificationDto(ns, `${ns}.Application.Modules.Notifications.DTOs`),
      },
      {
        relativePath: mod('DTOs', 'NotificationRequests.cs'),
        contents: renderNotificationsServiceRequests(ns),
      },
      {
        relativePath: mod('Mapping', 'NotificationMappings.cs'),
        contents: renderNotificationMappings(
          ns,
          `${ns}.Application.Modules.Notifications.DTOs`,
          `${ns}.Application.Modules.Notifications.Mapping`,
        ),
      },
      {
        relativePath: mod('Validators', 'SendNotificationToUserRequestValidator.cs'),
        contents: renderNotificationsServiceValidator(ns),
      },
      {
        relativePath: mod('Interfaces', 'INotificationsService.cs'),
        contents: renderNotificationsServiceInterface(ns),
      },
      {
        relativePath: mod('Services', 'NotificationsService.cs'),
        contents: renderNotificationsServiceImplementation(ns),
      },
    );
  } else {
    const feature = (...segments) =>
      paths.application('Features', 'Notifications', ...segments);
    files.push(
      { relativePath: feature('DTOs', 'NotificationDto.cs'), contents: renderNotificationDto(ns) },
      {
        relativePath: feature('Mapping', 'NotificationMappings.cs'),
        contents: renderNotificationMappings(ns),
      },
      {
        relativePath: feature('Queries', 'GetMy', 'GetMyNotificationsQuery.cs'),
        contents: renderGetMyQuery(ns),
      },
      {
        relativePath: feature('Queries', 'GetMy', 'GetMyNotificationsQueryHandler.cs'),
        contents: renderGetMyHandler(ns),
      },
      {
        relativePath: feature('Queries', 'GetUnreadCount', 'GetUnreadCountQuery.cs'),
        contents: renderUnreadCountQuery(ns),
      },
      {
        relativePath: feature('Queries', 'GetUnreadCount', 'GetUnreadCountQueryHandler.cs'),
        contents: renderUnreadCountHandler(ns),
      },
      {
        relativePath: feature('Commands', 'MarkAsRead', 'MarkAsReadCommand.cs'),
        contents: renderMarkAsReadCommand(ns),
      },
      {
        relativePath: feature('Commands', 'MarkAsRead', 'MarkAsReadCommandHandler.cs'),
        contents: renderMarkAsReadHandler(ns),
      },
      {
        relativePath: feature('Commands', 'MarkAllAsRead', 'MarkAllAsReadCommand.cs'),
        contents: renderMarkAllAsReadCommand(ns),
      },
      {
        relativePath: feature('Commands', 'MarkAllAsRead', 'MarkAllAsReadCommandHandler.cs'),
        contents: renderMarkAllAsReadHandler(ns),
      },
      {
        relativePath: feature('Commands', 'Send', 'SendNotificationToUserCommand.cs'),
        contents: renderSendCommand(ns),
      },
      {
        relativePath: feature('Commands', 'Send', 'SendNotificationToUserCommandHandler.cs'),
        contents: renderSendHandler(ns),
      },
      {
        relativePath: feature('Commands', 'Send', 'SendNotificationToUserCommandValidator.cs'),
        contents: renderSendValidator(ns),
      },
    );
  }

  if (minimalApi) {
    files.push({
      relativePath: paths.api('Endpoints', 'Notifications', 'NotificationEndpoints.cs'),
      contents: renderMinimalApiEndpoints(ns, servicesArch),
    });
  } else {
    files.push({
      relativePath: paths.api('Controllers', 'NotificationsController.cs'),
      contents: renderController(ns, servicesArch),
    });
  }

  return files;
}

/**
 * @param {string} ns
 */
function renderNotificationEntity(ns) {
  return `namespace ${ns}.Domain.Entities;

public sealed class Notification
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid UserId { get; set; }

    public string Type { get; set; } = string.Empty;

    public string Title { get; set; } = string.Empty;

    public string Message { get; set; } = string.Empty;

    public string? TargetUrl { get; set; }

    public bool IsRead { get; set; }

    public DateTime? ReadAtUtc { get; set; }

    public DateTime CreatedAtUtc { get; set; }
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationConfiguration(ns) {
  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class NotificationConfiguration : IEntityTypeConfiguration<Notification>
{
    public void Configure(EntityTypeBuilder<Notification> builder)
    {
        builder.ToTable("Notifications");
        builder.HasKey(entity => entity.Id);

        builder.Property(entity => entity.Type)
            .IsRequired()
            .HasMaxLength(100);

        builder.Property(entity => entity.Title)
            .IsRequired()
            .HasMaxLength(200);

        builder.Property(entity => entity.Message)
            .IsRequired()
            .HasMaxLength(2000);

        builder.Property(entity => entity.TargetUrl)
            .HasMaxLength(2048);

        // Supports the primary access pattern: a user's unread inbox, newest first.
        builder.HasIndex(entity => new
        {
            entity.UserId,
            entity.IsRead,
            entity.CreatedAtUtc,
        });
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationServiceAbstraction(ns) {
  return `namespace ${ns}.Application.Abstractions.Notifications;

public sealed record NotificationRequest(
    Guid UserId,
    string Type,
    string Title,
    string Message,
    string? TargetUrl);

public interface INotificationService
{
    Task SendAsync(NotificationRequest request, CancellationToken cancellationToken = default);
}
`;
}

/**
 * @param {string} ns
 * @param {boolean} realtime
 */
function renderNotificationServiceImplementation(ns, realtime) {
  const field = realtime ? '\n    private readonly INotificationPushService _pushService;' : '';
  const constructor = realtime
    ? `    public NotificationService(
        IApplicationDbContext dbContext,
        INotificationPushService pushService)
    {
        _dbContext = dbContext;
        _pushService = pushService;
    }`
    : `    public NotificationService(IApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }`;
  const publish = realtime
    ? `

        // The notification is already stored, so the push never throws on delivery problems.
        await _pushService.PushAsync(
            notification.UserId,
            new NotificationMessage(
                notification.Id,
                notification.Type,
                notification.Title,
                notification.Message,
                notification.TargetUrl,
                notification.CreatedAtUtc),
            cancellationToken);`
    : '';

  return `using ${ns}.Application.Abstractions.Notifications;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Notifications.Services;

public sealed class NotificationService : INotificationService
{
    private readonly IApplicationDbContext _dbContext;${field}

${constructor}

    public async Task SendAsync(
        NotificationRequest request,
        CancellationToken cancellationToken = default)
    {
        var notification = new Notification
        {
            UserId = request.UserId,
            Type = request.Type,
            Title = request.Title,
            Message = request.Message,
            TargetUrl = request.TargetUrl,
            IsRead = false,
            CreatedAtUtc = DateTime.UtcNow,
        };

        _dbContext.Notifications.Add(notification);
        await _dbContext.SaveChangesAsync(cancellationToken);${publish}
    }
}
`;
}

/**
 * @param {string} ns
 */
function planRealtimeBackend(ns) {
  return [
    {
      relativePath: paths.application('Abstractions', 'Notifications', 'INotificationPushService.cs'),
      contents: `namespace ${ns}.Application.Abstractions.Notifications;

public sealed record NotificationMessage(
    Guid Id,
    string Type,
    string Title,
    string Message,
    string? TargetUrl,
    DateTime CreatedAtUtc);

/// <summary>
/// Delivers a stored notification to the recipient's open sessions.
/// </summary>
public interface INotificationPushService
{
    Task PushAsync(
        Guid userId,
        NotificationMessage message,
        CancellationToken cancellationToken = default);
}
`,
    },
    {
      relativePath: paths.api('Hubs', 'NotificationHub.cs'),
      contents: `using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;

namespace ${ns}.API.Hubs;

/// <summary>
/// Server-to-client only. Clients cannot invoke anything here, so one user can never
/// push a notification to another through the hub.
/// </summary>
[Authorize]
public sealed class NotificationHub : Hub
{
    public const string Route = "/hubs/notifications";
    public const string NotificationReceived = "notificationReceived";
}
`,
    },
    {
      relativePath: paths.api('Realtime', 'SignalRNotificationPushService.cs'),
      contents: `using Microsoft.AspNetCore.SignalR;
using ${ns}.API.Hubs;
using ${ns}.Application.Abstractions.Notifications;

namespace ${ns}.API.Realtime;

public sealed class SignalRNotificationPushService : INotificationPushService
{
    private readonly IHubContext<NotificationHub> _hub;
    private readonly ILogger<SignalRNotificationPushService> _logger;

    public SignalRNotificationPushService(
        IHubContext<NotificationHub> hub,
        ILogger<SignalRNotificationPushService> logger)
    {
        _hub = hub;
        _logger = logger;
    }

    public async Task PushAsync(
        Guid userId,
        NotificationMessage message,
        CancellationToken cancellationToken = default)
    {
        try
        {
            await _hub.Clients
                .User(userId.ToString())
                .SendAsync(NotificationHub.NotificationReceived, message, cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            _logger.LogWarning(
                exception,
                "Notification {NotificationId} was stored but could not be pushed",
                message.Id);
        }
    }
}
`,
    },
    {
      relativePath: paths.api('Realtime', 'SubjectUserIdProvider.cs'),
      contents: `using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;

namespace ${ns}.API.Realtime;

/// <summary>
/// Access tokens carry the user id in "sub"; cookies carry it in NameIdentifier.
/// </summary>
public sealed class SubjectUserIdProvider : IUserIdProvider
{
    public string? GetUserId(HubConnectionContext connection) =>
        connection.User?.FindFirstValue("sub")
        ?? connection.User?.FindFirstValue(ClaimTypes.NameIdentifier);
}
`,
    },
    {
      relativePath: paths.api('DependencyInjection', 'NotificationsRealtimeExtensions.cs'),
      contents: `using Microsoft.AspNetCore.SignalR;
using ${ns}.API.Hubs;
using ${ns}.API.Realtime;
using ${ns}.Application.Abstractions.Notifications;

namespace ${ns}.API.DependencyInjection;

public static class NotificationsRealtimeExtensions
{
    public static IServiceCollection AddNotificationsRealtime(this IServiceCollection services)
    {
        services.AddSignalR();
        services.AddSingleton<IUserIdProvider, SubjectUserIdProvider>();
        services.AddSingleton<INotificationPushService, SignalRNotificationPushService>();

        return services;
    }

    public static WebApplication MapNotificationsRealtime(this WebApplication app)
    {
        app.MapHub<NotificationHub>(NotificationHub.Route);

        return app;
    }
}
`,
    },
  ];
}

/**
 * @param {string} ns
 */
function realtimeProgramUpdate(ns) {
  return {
    relativePath: paths.api('Program.cs'),
    update: (/** @type {string} */ existing) => {
      let content = existing ?? '';
      const usingLine = `using ${ns}.API.DependencyInjection;`;
      if (!content.includes(usingLine)) {
        content = `${usingLine}\n${content}`;
      }
      if (!content.includes('AddNotificationsRealtime')) {
        content = content.replace(
          /^([ \t]*)var\s+app\s*=\s*builder\.Build\(\);/m,
          '$1builder.Services.AddNotificationsRealtime();\n\n$&',
        );
      }
      if (!content.includes('MapNotificationsRealtime')) {
        content = content.replace(/^([ \t]*)app\.Run\(\);/m, '$1app.MapNotificationsRealtime();\n$&');
      }
      return content;
    },
  };
}

/**
 * @param {object} config
 */
function isRealtime(config) {
  return config.manifest?.backend?.realtime === 'signalr';
}

/**
 * The client only connects when both sides of the project use SignalR.
 *
 * @param {object} config
 */
function isRealtimeClient(config) {
  return isRealtime(config) && config.manifest?.frontend?.realtime === 'signalr';
}

/**
 * @param {string} ns
 * @param {string} [dtoNamespace]
 */
function renderNotificationDto(ns, dtoNamespace = `${ns}.Application.Features.Notifications.DTOs`) {
  return `namespace ${dtoNamespace};

public sealed record NotificationDto
{
    public Guid Id { get; init; }

    public string Type { get; init; } = string.Empty;

    public string Title { get; init; } = string.Empty;

    public string Message { get; init; } = string.Empty;

    public string? TargetUrl { get; init; }

    public bool IsRead { get; init; }

    public DateTime? ReadAtUtc { get; init; }

    public DateTime CreatedAtUtc { get; init; }
}
`;
}

/**
 * @param {string} ns
 * @param {string} [dtoNamespace]
 * @param {string} [mappingNamespace]
 */
function renderNotificationMappings(
  ns,
  dtoNamespace = `${ns}.Application.Features.Notifications.DTOs`,
  mappingNamespace = `${ns}.Application.Features.Notifications.Mapping`,
) {
  return `using ${ns}.Domain.Entities;
using ${dtoNamespace};

namespace ${mappingNamespace};

public static class NotificationMappings
{
    public static NotificationDto ToDto(Notification entity)
    {
        return new NotificationDto
        {
            Id = entity.Id,
            Type = entity.Type,
            Title = entity.Title,
            Message = entity.Message,
            TargetUrl = entity.TargetUrl,
            IsRead = entity.IsRead,
            ReadAtUtc = entity.ReadAtUtc,
            CreatedAtUtc = entity.CreatedAtUtc,
        };
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderGetMyQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Notifications.DTOs;

namespace ${ns}.Application.Features.Notifications.Queries.GetMy;

/// <summary>
/// Returns the current user's notifications. The user id is resolved from
/// ICurrentUser server-side; there is intentionally no UserId on this query.
/// </summary>
public sealed class GetMyNotificationsQuery
    : PaginationRequest, IRequest<Result<PaginationResult<NotificationDto>>>
{
    public bool UnreadOnly { get; init; }
}
`;
}

/**
 * @param {string} ns
 */
function renderGetMyHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Notifications.DTOs;
using ${ns}.Application.Features.Notifications.Mapping;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Features.Notifications.Queries.GetMy;

public sealed class GetMyNotificationsQueryHandler
    : IRequestHandler<GetMyNotificationsQuery, Result<PaginationResult<NotificationDto>>>
{
    private readonly IApplicationDbContext _dbContext;
    private readonly ICurrentUser _currentUser;

    public GetMyNotificationsQueryHandler(
        IApplicationDbContext dbContext,
        ICurrentUser currentUser)
    {
        _dbContext = dbContext;
        _currentUser = currentUser;
    }

    public async Task<Result<PaginationResult<NotificationDto>>> Handle(
        GetMyNotificationsQuery request,
        CancellationToken cancellationToken)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<PaginationResult<NotificationDto>>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to view notifications."));
        }

        IQueryable<Notification> query = _dbContext.Notifications
            .AsNoTracking()
            .Where(entity => entity.UserId == userId.Value);

        if (request.UnreadOnly)
        {
            query = query.Where(entity => !entity.IsRead);
        }

        query = query.OrderByDescending(entity => entity.CreatedAtUtc);

        var totalCount = await query.CountAsync(cancellationToken);
        var page = await query
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(cancellationToken);

        var data = page.Select(NotificationMappings.ToDto).ToList();

        var result = PaginationResult<NotificationDto>.Create(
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
 * @param {string} ns
 */
function renderUnreadCountQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Queries.GetUnreadCount;

public sealed record GetUnreadCountQuery : IRequest<Result<int>>;
`;
}

/**
 * @param {string} ns
 */
function renderUnreadCountHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Queries.GetUnreadCount;

public sealed class GetUnreadCountQueryHandler
    : IRequestHandler<GetUnreadCountQuery, Result<int>>
{
    private readonly IApplicationDbContext _dbContext;
    private readonly ICurrentUser _currentUser;

    public GetUnreadCountQueryHandler(
        IApplicationDbContext dbContext,
        ICurrentUser currentUser)
    {
        _dbContext = dbContext;
        _currentUser = currentUser;
    }

    public async Task<Result<int>> Handle(
        GetUnreadCountQuery request,
        CancellationToken cancellationToken)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<int>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to view notifications."));
        }

        var count = await _dbContext.Notifications
            .AsNoTracking()
            .CountAsync(
                entity => entity.UserId == userId.Value && !entity.IsRead,
                cancellationToken);

        return Result.Success(count);
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderMarkAsReadCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAsRead;

public sealed record MarkAsReadCommand(Guid Id) : IRequest<Result>;
`;
}

/**
 * @param {string} ns
 */
function renderMarkAsReadHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAsRead;

public sealed class MarkAsReadCommandHandler
    : IRequestHandler<MarkAsReadCommand, Result>
{
    private readonly IApplicationDbContext _dbContext;
    private readonly ICurrentUser _currentUser;

    public MarkAsReadCommandHandler(
        IApplicationDbContext dbContext,
        ICurrentUser currentUser)
    {
        _dbContext = dbContext;
        _currentUser = currentUser;
    }

    public async Task<Result> Handle(
        MarkAsReadCommand request,
        CancellationToken cancellationToken)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to update notifications."));
        }

        // Ownership is enforced in the predicate: a user can only read their own.
        var notification = await _dbContext.Notifications
            .FirstOrDefaultAsync(
                entity => entity.Id == request.Id && entity.UserId == userId.Value,
                cancellationToken);

        if (notification is null)
        {
            return Result.Failure(
                Error.NotFound(
                    "Notification.NotFound",
                    $"Notification '{request.Id}' was not found."));
        }

        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAtUtc = DateTime.UtcNow;
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        return Result.Success();
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderMarkAllAsReadCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAllAsRead;

public sealed record MarkAllAsReadCommand : IRequest<Result<int>>;
`;
}

/**
 * @param {string} ns
 */
function renderMarkAllAsReadHandler(ns) {
  return `using MediatR;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAllAsRead;

public sealed class MarkAllAsReadCommandHandler
    : IRequestHandler<MarkAllAsReadCommand, Result<int>>
{
    private readonly IApplicationDbContext _dbContext;
    private readonly ICurrentUser _currentUser;

    public MarkAllAsReadCommandHandler(
        IApplicationDbContext dbContext,
        ICurrentUser currentUser)
    {
        _dbContext = dbContext;
        _currentUser = currentUser;
    }

    public async Task<Result<int>> Handle(
        MarkAllAsReadCommand request,
        CancellationToken cancellationToken)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<int>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to update notifications."));
        }

        var unread = await _dbContext.Notifications
            .Where(entity => entity.UserId == userId.Value && !entity.IsRead)
            .ToListAsync(cancellationToken);

        if (unread.Count == 0)
        {
            return Result.Success(0);
        }

        var now = DateTime.UtcNow;
        foreach (var notification in unread)
        {
            notification.IsRead = true;
            notification.ReadAtUtc = now;
        }

        await _dbContext.SaveChangesAsync(cancellationToken);
        return Result.Success(unread.Count);
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderSendCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.Send;

/// <summary>
/// Admin-only: sends a notification to an arbitrary user. Requires the
/// Notifications.Send permission (enforced at the controller).
/// </summary>
public sealed record SendNotificationToUserCommand : IRequest<Result>
{
    public Guid TargetUserId { get; init; }

    public string Type { get; init; } = "info";

    public string Title { get; init; } = string.Empty;

    public string Message { get; init; } = string.Empty;

    public string? TargetUrl { get; init; }
}
`;
}

/**
 * @param {string} ns
 */
function renderSendHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Notifications;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.Send;

public sealed class SendNotificationToUserCommandHandler
    : IRequestHandler<SendNotificationToUserCommand, Result>
{
    private readonly INotificationService _notificationService;

    public SendNotificationToUserCommandHandler(INotificationService notificationService)
    {
        _notificationService = notificationService;
    }

    public async Task<Result> Handle(
        SendNotificationToUserCommand request,
        CancellationToken cancellationToken)
    {
        await _notificationService.SendAsync(
            new NotificationRequest(
                request.TargetUserId,
                request.Type,
                request.Title,
                request.Message,
                request.TargetUrl),
            cancellationToken);

        return Result.Success();
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderSendValidator(ns) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Notifications.Commands.Send;

public sealed class SendNotificationToUserCommandValidator
    : AbstractValidator<SendNotificationToUserCommand>
{
    public SendNotificationToUserCommandValidator()
    {
        RuleFor(command => command.TargetUserId)
            .NotEmpty();

        RuleFor(command => command.Type)
            .NotEmpty()
            .MaximumLength(100);

        RuleFor(command => command.Title)
            .NotEmpty()
            .MaximumLength(200);

        RuleFor(command => command.Message)
            .NotEmpty()
            .MaximumLength(2000);

        RuleFor(command => command.TargetUrl)
            .MaximumLength(2048)
            .When(command => command.TargetUrl is not null);
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderRouter(ns) {
  return `namespace ${ns}.API.Routing;

public static partial class Router
{
    public static class Notifications
    {
        public const string Root = Rule + "/Notifications";
        public const string Mine = Root + "/Mine";
        public const string UnreadCount = Root + "/UnreadCount";
        public const string Read = Root + "/{id:guid}/Read";
        public const string ReadAll = Root + "/ReadAll";
        public const string Send = Root + "/Send";
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationsServiceRequests(ns) {
  return `using ${ns}.Application.Common.Models;

namespace ${ns}.Application.Modules.Notifications.DTOs;

public sealed class GetMyNotificationsRequest : PaginationRequest
{
    public bool UnreadOnly { get; init; }
}

public sealed record SendNotificationToUserRequest
{
    public Guid TargetUserId { get; init; }

    public string Type { get; init; } = "info";

    public string Title { get; init; } = string.Empty;

    public string Message { get; init; } = string.Empty;

    public string? TargetUrl { get; init; }
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationsServiceValidator(ns) {
  return `using FluentValidation;
using ${ns}.Application.Modules.Notifications.DTOs;

namespace ${ns}.Application.Modules.Notifications.Validators;

public sealed class SendNotificationToUserRequestValidator
    : AbstractValidator<SendNotificationToUserRequest>
{
    public SendNotificationToUserRequestValidator()
    {
        RuleFor(command => command.TargetUserId).NotEmpty();
        RuleFor(command => command.Type).NotEmpty().MaximumLength(100);
        RuleFor(command => command.Title).NotEmpty().MaximumLength(200);
        RuleFor(command => command.Message).NotEmpty().MaximumLength(2000);
        RuleFor(command => command.TargetUrl)
            .MaximumLength(2048)
            .When(command => command.TargetUrl is not null);
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationsServiceInterface(ns) {
  return `using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Notifications.DTOs;

namespace ${ns}.Application.Modules.Notifications.Interfaces;

public interface INotificationsService
{
    Task<Result<PaginationResult<NotificationDto>>> GetMineAsync(
        GetMyNotificationsRequest request,
        CancellationToken cancellationToken = default);

    Task<Result<int>> GetUnreadCountAsync(CancellationToken cancellationToken = default);

    Task<Result> MarkAsReadAsync(Guid id, CancellationToken cancellationToken = default);

    Task<Result<int>> MarkAllAsReadAsync(CancellationToken cancellationToken = default);

    Task<Result> SendAsync(
        SendNotificationToUserRequest request,
        CancellationToken cancellationToken = default);
}
`;
}

/**
 * @param {string} ns
 */
function renderNotificationsServiceImplementation(ns) {
  return `using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Abstractions.Notifications;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Notifications.DTOs;
using ${ns}.Application.Modules.Notifications.Interfaces;
using ${ns}.Application.Modules.Notifications.Mapping;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Modules.Notifications.Services;

public sealed class NotificationsService : INotificationsService
{
    private readonly IApplicationDbContext _dbContext;
    private readonly ICurrentUser _currentUser;
    private readonly INotificationService _notificationService;

    public NotificationsService(
        IApplicationDbContext dbContext,
        ICurrentUser currentUser,
        INotificationService notificationService)
    {
        _dbContext = dbContext;
        _currentUser = currentUser;
        _notificationService = notificationService;
    }

    public async Task<Result<PaginationResult<NotificationDto>>> GetMineAsync(
        GetMyNotificationsRequest request,
        CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<PaginationResult<NotificationDto>>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to view notifications."));
        }

        IQueryable<Notification> query = _dbContext.Notifications
            .AsNoTracking()
            .Where(entity => entity.UserId == userId.Value);

        if (request.UnreadOnly)
        {
            query = query.Where(entity => !entity.IsRead);
        }

        query = query.OrderByDescending(entity => entity.CreatedAtUtc);

        var totalCount = await query.CountAsync(cancellationToken);
        var page = await query
            .Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize)
            .ToListAsync(cancellationToken);

        var data = page.Select(NotificationMappings.ToDto).ToList();
        return Result.Success(PaginationResult<NotificationDto>.Create(
            data,
            totalCount,
            request.Page,
            request.PageSize));
    }

    public async Task<Result<int>> GetUnreadCountAsync(CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<int>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to view notifications."));
        }

        var count = await _dbContext.Notifications
            .AsNoTracking()
            .CountAsync(
                entity => entity.UserId == userId.Value && !entity.IsRead,
                cancellationToken);

        return Result.Success(count);
    }

    public async Task<Result> MarkAsReadAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to update notifications."));
        }

        var notification = await _dbContext.Notifications
            .FirstOrDefaultAsync(
                entity => entity.Id == id && entity.UserId == userId.Value,
                cancellationToken);

        if (notification is null)
        {
            return Result.Failure(
                Error.NotFound(
                    "Notification.NotFound",
                    $"Notification '{id}' was not found."));
        }

        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAtUtc = DateTime.UtcNow;
            await _dbContext.SaveChangesAsync(cancellationToken);
        }

        return Result.Success();
    }

    public async Task<Result<int>> MarkAllAsReadAsync(CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId;
        if (userId is null)
        {
            return Result.Failure<int>(
                Error.Unauthorized(
                    "Notification.Unauthorized",
                    "You must be signed in to update notifications."));
        }

        var unread = await _dbContext.Notifications
            .Where(entity => entity.UserId == userId.Value && !entity.IsRead)
            .ToListAsync(cancellationToken);

        if (unread.Count == 0)
        {
            return Result.Success(0);
        }

        var now = DateTime.UtcNow;
        foreach (var notification in unread)
        {
            notification.IsRead = true;
            notification.ReadAtUtc = now;
        }

        await _dbContext.SaveChangesAsync(cancellationToken);
        return Result.Success(unread.Count);
    }

    public async Task<Result> SendAsync(
        SendNotificationToUserRequest request,
        CancellationToken cancellationToken = default)
    {
        await _notificationService.SendAsync(
            new NotificationRequest(
                request.TargetUserId,
                request.Type,
                request.Title,
                request.Message,
                request.TargetUrl),
            cancellationToken);

        return Result.Success();
    }
}
`;
}

/**
 * @param {string} ns
 * @param {boolean} [servicesArch]
 */
function renderController(ns, servicesArch = false) {
  if (servicesArch) {
    return `using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Attributes;
using ${ns}.API.Contracts;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Modules.Notifications.DTOs;
using ${ns}.Application.Modules.Notifications.Interfaces;

namespace ${ns}.API.Controllers;

[ApiController]
[Authorize]
public sealed class NotificationsController : ApiControllerBase
{
    private readonly INotificationsService _notificationsService;

    public NotificationsController(INotificationsService notificationsService)
    {
        _notificationsService = notificationsService;
    }

    [HttpGet(Router.Notifications.Mine)]
    public async Task<IActionResult> GetMine(
        [FromQuery] GetMyNotificationsRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _notificationsService.GetMineAsync(request, cancellationToken);
        return ToActionResult(result);
    }

    [HttpGet(Router.Notifications.UnreadCount)]
    public async Task<IActionResult> GetUnreadCount(CancellationToken cancellationToken)
    {
        var result = await _notificationsService.GetUnreadCountAsync(cancellationToken);
        return ToActionResult(result);
    }

    [HttpPost(Router.Notifications.Read)]
    public async Task<IActionResult> MarkAsRead(Guid id, CancellationToken cancellationToken)
    {
        var result = await _notificationsService.MarkAsReadAsync(id, cancellationToken);
        return ToActionResult(result);
    }

    [HttpPost(Router.Notifications.ReadAll)]
    public async Task<IActionResult> MarkAllAsRead(CancellationToken cancellationToken)
    {
        var result = await _notificationsService.MarkAllAsReadAsync(cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.NotificationsSend)]
    [HttpPost(Router.Notifications.Send)]
    public async Task<IActionResult> Send(
        [FromBody] SendNotificationToUserRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _notificationsService.SendAsync(request, cancellationToken);
        return ToActionResult(result);
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Attributes;
using ${ns}.Application.Common.Authorization;
using ${ns}.API.Contracts;
using ${ns}.Application.Features.Notifications.Queries.GetMy;
using ${ns}.Application.Features.Notifications.Queries.GetUnreadCount;
using ${ns}.Application.Features.Notifications.Commands.MarkAllAsRead;
using ${ns}.Application.Features.Notifications.Commands.MarkAsRead;
using ${ns}.Application.Features.Notifications.Commands.Send;

namespace ${ns}.API.Controllers;

[ApiController]
[Authorize]
public sealed class NotificationsController : ApiControllerBase
{
    private readonly ISender _sender;

    public NotificationsController(ISender sender)
    {
        _sender = sender;
    }

    [HttpGet(Router.Notifications.Mine)]
    public async Task<IActionResult> GetMine(
        [FromQuery] GetMyNotificationsQuery query,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(query, cancellationToken);
        return ToActionResult(result);
    }

    [HttpGet(Router.Notifications.UnreadCount)]
    public async Task<IActionResult> GetUnreadCount(CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new GetUnreadCountQuery(), cancellationToken);
        return ToActionResult(result);
    }

    [HttpPost(Router.Notifications.Read)]
    public async Task<IActionResult> MarkAsRead(Guid id, CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new MarkAsReadCommand(id), cancellationToken);
        return ToActionResult(result);
    }

    [HttpPost(Router.Notifications.ReadAll)]
    public async Task<IActionResult> MarkAllAsRead(CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new MarkAllAsReadCommand(), cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.NotificationsSend)]
    [HttpPost(Router.Notifications.Send)]
    public async Task<IActionResult> Send(
        [FromBody] SendNotificationToUserCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command, cancellationToken);
        return ToActionResult(result);
    }
}
`;
}

/**
 * @param {string} ns
 * @param {boolean} servicesArch
 */
function renderMinimalApiEndpoints(ns, servicesArch) {
  if (servicesArch) {
    return `using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using ${ns}.API.Authorization;
using ${ns}.API.Contracts;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Modules.Notifications.DTOs;
using ${ns}.Application.Modules.Notifications.Interfaces;

namespace ${ns}.API.Endpoints.Notifications;

public static class NotificationEndpoints
{
    public static IEndpointRouteBuilder MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet(Router.Notifications.Mine, async (
            INotificationsService notificationsService,
            CancellationToken cancellationToken,
            int page = 1,
            int pageSize = 20,
            bool unreadOnly = false) =>
        {
            var result = await notificationsService.GetMineAsync(
                new GetMyNotificationsRequest { Page = page, PageSize = pageSize, UnreadOnly = unreadOnly },
                cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapGet(Router.Notifications.UnreadCount, async (
            INotificationsService notificationsService,
            CancellationToken cancellationToken) =>
        {
            var result = await notificationsService.GetUnreadCountAsync(cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.Read, async (
            Guid id,
            INotificationsService notificationsService,
            CancellationToken cancellationToken) =>
        {
            var result = await notificationsService.MarkAsReadAsync(id, cancellationToken);
            return result.IsSuccess ? Results.NoContent() : Results.NotFound(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.ReadAll, async (
            INotificationsService notificationsService,
            CancellationToken cancellationToken) =>
        {
            var result = await notificationsService.MarkAllAsReadAsync(cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.Send, async (
            SendNotificationToUserRequest request,
            INotificationsService notificationsService,
            CancellationToken cancellationToken) =>
        {
            var result = await notificationsService.SendAsync(request, cancellationToken);
            return result.IsSuccess ? Results.NoContent() : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.NotificationsSend)
        .WithTags("Notifications");

        return app;
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using ${ns}.API.Authorization;
using ${ns}.API.Contracts;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Features.Notifications.Commands.MarkAllAsRead;
using ${ns}.Application.Features.Notifications.Commands.MarkAsRead;
using ${ns}.Application.Features.Notifications.Commands.Send;
using ${ns}.Application.Features.Notifications.Queries.GetMy;
using ${ns}.Application.Features.Notifications.Queries.GetUnreadCount;

namespace ${ns}.API.Endpoints.Notifications;

public static class NotificationEndpoints
{
    public static IEndpointRouteBuilder MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet(Router.Notifications.Mine, async (
            ISender sender,
            CancellationToken cancellationToken,
            int page = 1,
            int pageSize = 20,
            bool unreadOnly = false) =>
        {
            var result = await sender.Send(
                new GetMyNotificationsQuery { Page = page, PageSize = pageSize, UnreadOnly = unreadOnly },
                cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapGet(Router.Notifications.UnreadCount, async (
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(new GetUnreadCountQuery(), cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.Read, async (
            Guid id,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(new MarkAsReadCommand(id), cancellationToken);
            return result.IsSuccess ? Results.NoContent() : Results.NotFound(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.ReadAll, async (
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(new MarkAllAsReadCommand(), cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithTags("Notifications");

        app.MapPost(Router.Notifications.Send, async (
            SendNotificationToUserCommand command,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(command, cancellationToken);
            return result.IsSuccess ? Results.NoContent() : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.NotificationsSend)
        .WithTags("Notifications");

        return app;
    }
}
`;
}

/* ================================================================== */
/* React frontend                                                     */
/* ================================================================== */

/**
 * @param {object} config
 * @param {'redux' | 'zustand' | 'none'} [reactState]
 * @returns {{ relativePath: string, contents: string }[]}
 */
function planNotificationsReact(config, reactState = 'redux') {
  const mod = (...segments) => paths.reactModule('notifications', ...segments);
  const realtime = isRealtimeClient(config);
  /** @type {{ relativePath: string, contents: string }[]} */
  const files = [
    { relativePath: mod('types', 'notification.types.ts'), contents: reactTypes() },
    { relativePath: mod('services', 'notifications.routes.ts'), contents: reactRoutes() },
    { relativePath: mod('services', 'notifications.service.ts'), contents: reactService() },
  ];

  if (reactState === 'redux') {
    files.push(
      {
        relativePath: mod('slices', 'thunks', 'getMyNotifications.thunk.ts'),
        contents: reactGetMyThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'getUnreadCount.thunk.ts'),
        contents: reactUnreadThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'markAsRead.thunk.ts'),
        contents: reactMarkAsReadThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'markAllAsRead.thunk.ts'),
        contents: reactMarkAllThunk(),
      },
      { relativePath: mod('slices', 'notifications.slice.ts'), contents: reactSlice(realtime) },
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactHook(realtime) },
    );
  } else if (reactState === 'zustand') {
    files.push(
      { relativePath: mod('store', 'useNotificationsStore.ts'), contents: reactZustandStore(realtime) },
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactZustandHook(realtime) },
    );
  } else {
    files.push(
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactLocalHook(realtime) },
    );
  }

  files.push(
    { relativePath: mod('components', 'NotificationBell.tsx'), contents: reactBell() },
    { relativePath: mod('pages', 'NotificationsPage.tsx'), contents: reactPage() },
    { relativePath: mod('index.ts'), contents: reactIndex(reactState) },
  );

  if (realtime) {
    files.push({
      relativePath: mod('services', 'notifications.realtime.ts'),
      contents: reactRealtime(),
    });
  }

  if (isNext(config)) {
    files.push({
      relativePath: paths.client(
        'app',
        '(dashboard)',
        'dashboard',
        'notifications',
        'page.tsx',
      ),
      contents: 'export { default } from "@/modules/notifications/pages/NotificationsPage";\n',
    });
  }

  return files;
}

/**
 * Whether the scaffolded dashboard shell can host the bell. Projects created
 * before the slot existed keep their layout untouched.
 *
 * @param {object} config
 */
function hasNotificationSlot(config) {
  if (!config.projectRoot) {
    return false;
  }
  const shell = paths.client('shared', 'components', 'navigation', 'DashboardShell');
  return ['.tsx', '.jsx'].some((extension) => {
    const file = path.join(config.projectRoot, `${shell}${extension}`);
    return existsSync(file) && /^ {2}notifications,$/m.test(readFileSync(file, 'utf8'));
  });
}

/**
 * Idempotently render the bell in the signed-in dashboard layout.
 *
 * @param {object} config
 */
function reactBellUpdate(config) {
  const importLine =
    'import { NotificationBell } from "@/modules/notifications/components/NotificationBell";';
  return {
    relativePath: isNext(config)
      ? paths.client('app', '(dashboard)', 'layout.tsx')
      : paths.client('app', 'layouts', 'DashboardLayout.tsx'),
    update: (/** @type {string} */ existing) => {
      const anchor = /^( *)Link=\{AppLink\}$/m;
      if (!existing || existing.includes('NotificationBell') || !anchor.test(existing)) {
        return existing;
      }
      const imports = [...existing.matchAll(/^import [^;]*;$/gm)];
      const last = imports[imports.length - 1];
      const end = last.index + last[0].length;
      return `${existing.slice(0, end)}\n${importLine}${existing.slice(end)}`.replace(
        anchor,
        '$&\n$1notifications={<NotificationBell />}',
      );
    },
  };
}

/**
 * One connection is shared by every mounted consumer and follows their
 * lifetime, which is bound to the signed-in user.
 */
function reactRealtime() {
  return `import * as signalR from "@microsoft/signalr";
import { getAccessToken } from "@/lib/api/access-token";
import { publicEnv } from "@/lib/config/env";

const HUB_URL = \`\${publicEnv.apiUrl}/hubs/notifications\`;
const FALLBACK_INTERVAL_MS = 60_000;

type Listener = () => void;

const listeners = new Set<Listener>();
let closeConnection: (() => void) | null = null;

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

/**
 * Opens the hub connection. While it is down, listeners are called on an
 * interval instead, so consumers fall back to polling until it is restored.
 */
function openConnection() {
  // The token authenticates JWT projects; the credentials authenticate cookie projects.
  const connection = new signalR.HubConnectionBuilder()
    .withUrl(HUB_URL, {
      accessTokenFactory: () => getAccessToken() ?? "",
      withCredentials: true,
    })
    .withAutomaticReconnect()
    .configureLogging(signalR.LogLevel.None)
    .build();
  let isClosed = false;

  const start = async () => {
    try {
      await connection.start();
    } catch {
      return; // The interval below keeps polling and tries again.
    }
    if (!isClosed) {
      notifyListeners();
    }
  };

  connection.on("notificationReceived", notifyListeners);
  connection.onreconnected(notifyListeners);
  void start();

  const interval = window.setInterval(() => {
    if (connection.state === signalR.HubConnectionState.Connected) {
      return;
    }
    notifyListeners();
    if (connection.state === signalR.HubConnectionState.Disconnected) {
      void start();
    }
  }, FALLBACK_INTERVAL_MS);

  return () => {
    isClosed = true;
    window.clearInterval(interval);
    void connection.stop();
  };
}

/**
 * Calls the listener whenever notifications may have changed: on a push, after
 * the connection is established or restored, and periodically while it is down.
 */
export function subscribeToNotifications(listener: Listener): () => void {
  listeners.add(listener);
  closeConnection ??= openConnection();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      closeConnection?.();
      closeConnection = null;
    }
  };
}
`;
}

/**
 * Effect that keeps a consumer up to date. Without SignalR only the unread
 * counter is polled.
 *
 * @param {boolean} realtime
 */
function reactUpdatesEffect(realtime) {
  if (realtime) {
    return `  useEffect(() => {
    if (!userId) {
      return;
    }

    const refresh = () => {
      if (tracksUnread) {
        refreshUnread();
      }
      reload();
    };

    if (tracksUnread) {
      refreshUnread();
    }
    return subscribeToNotifications(refresh);
  }, [userId, tracksUnread, refreshUnread, reload]);`;
  }

  return `  useEffect(() => {
    if (!tracksUnread) {
      return;
    }

    refreshUnread();
    const interval = window.setInterval(refreshUnread, 60_000);
    return () => window.clearInterval(interval);
  }, [tracksUnread, refreshUnread]);`;
}

/** Imports and setup lines shared by the three hook variants. */
const REACT_REALTIME_IMPORTS = `import { useAuth } from "@/modules/auth/hooks/useAuth";
`;
const REACT_REALTIME_SETUP = `  const userId = useAuth().user?.id;
`;

function reactTypes() {
  return `export type AppNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  targetUrl: string | null;
  isRead: boolean;
  readAtUtc: string | null;
  createdAtUtc: string;
};

export type MyNotificationsRequest = {
  page: number;
  pageSize: number;
  unreadOnly?: boolean;
};
`;
}

function reactRoutes() {
  return `export const notificationsApiRoutes = {
  mine: "/api/v1/Notifications/Mine",
  unreadCount: "/api/v1/Notifications/UnreadCount",
  read: (id: string) => \`/api/v1/Notifications/\${id}/Read\`,
  readAll: "/api/v1/Notifications/ReadAll",
  send: "/api/v1/Notifications/Send",
} as const;

export const notificationsAppRoutes = {
  dashboard: {
    list: "/dashboard/notifications",
  },
} as const;
`;
}

function reactService() {
  return `import { apiClient } from "@/lib/api/api-client";
import {
  normalizePagination,
  type PaginationResult,
} from "@/shared/state/pagination/pagination.types";
import { notificationsApiRoutes } from "./notifications.routes";
import type {
  AppNotification,
  MyNotificationsRequest,
} from "../types/notification.types";

export const notificationsService = {
  async getMine(
    request: MyNotificationsRequest,
  ): Promise<PaginationResult<AppNotification>> {
    const response = await apiClient.get<PaginationResult<AppNotification>>(
      notificationsApiRoutes.mine,
      { params: request },
    );
    return normalizePagination(response.data);
  },

  async getUnreadCount(): Promise<number> {
    const response = await apiClient.get<number>(notificationsApiRoutes.unreadCount);
    return response.data;
  },

  async markAsRead(id: string): Promise<void> {
    await apiClient.post(notificationsApiRoutes.read(id));
  },

  async markAllAsRead(): Promise<number> {
    const response = await apiClient.post<number>(notificationsApiRoutes.readAll);
    return response.data;
  },
};
`;
}

function reactGetMyThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { notificationsService } from "../../services/notifications.service";
import type {
  AppNotification,
  MyNotificationsRequest,
} from "../../types/notification.types";

export const getMyNotifications = createAsyncThunk<
  PaginationResult<AppNotification>,
  MyNotificationsRequest,
  { rejectValue: string }
>("notifications/getMyNotifications", async (request, { rejectWithValue }) => {
  try {
    return await notificationsService.getMine(request);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactUnreadThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const getUnreadCount = createAsyncThunk<
  number,
  void,
  { rejectValue: string }
>("notifications/getUnreadCount", async (_arg, { rejectWithValue }) => {
  try {
    return await notificationsService.getUnreadCount();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactMarkAsReadThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const markAsRead = createAsyncThunk<
  string,
  string,
  { rejectValue: string }
>("notifications/markAsRead", async (id, { rejectWithValue }) => {
  try {
    await notificationsService.markAsRead(id);
    return id;
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactMarkAllThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const markAllAsRead = createAsyncThunk<
  number,
  void,
  { rejectValue: string }
>("notifications/markAllAsRead", async (_arg, { rejectWithValue }) => {
  try {
    return await notificationsService.markAllAsRead();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactSlice(realtime) {
  return `import { createSlice } from "@reduxjs/toolkit";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";
import { getMyNotifications } from "./thunks/getMyNotifications.thunk";
import { getUnreadCount } from "./thunks/getUnreadCount.thunk";
import { markAsRead } from "./thunks/markAsRead.thunk";
import { markAllAsRead } from "./thunks/markAllAsRead.thunk";

type NotificationsState = {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  /** The list on screen, repeated when a push arrives. */\n  query: MyNotificationsRequest | null;\n' : ''}  isLoading: boolean;
  error: string | null;
};

const initialState: NotificationsState = {
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  isLoading: false,
  error: null,
};

const notificationsSlice = createSlice({
  name: "notifications",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(getMyNotifications.pending, (state${realtime ? ', action' : ''}) => {
        state.isLoading = true;
        state.error = null;
${realtime ? '        state.query = action.meta.arg;\n' : ''}      })
      .addCase(getMyNotifications.fulfilled, (state, action) => {
        state.isLoading = false;
        state.items = action.payload.data;
        state.pagination = action.payload;
      })
      .addCase(getMyNotifications.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load notifications";
      })
      .addCase(getUnreadCount.fulfilled, (state, action) => {
        state.unreadCount = action.payload;
      })
      .addCase(markAsRead.fulfilled, (state, action) => {
        const wasUnread = state.items.some(
          (item) => item.id === action.payload && !item.isRead,
        );
        state.items = state.items.map((item) =>
          item.id === action.payload
            ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
            : item,
        );
        if (wasUnread) {
          state.unreadCount = Math.max(0, state.unreadCount - 1);
        }
      })
      .addCase(markAllAsRead.fulfilled, (state) => {
        state.items = state.items.map((item) => ({
          ...item,
          isRead: true,
          readAtUtc: item.readAtUtc ?? new Date().toISOString(),
        }));
        state.unreadCount = 0;
      });
  },
});

export default notificationsSlice.reducer;
`;
}

function reactHook(realtime) {
  return `"use client";

import { useCallback, useEffect } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import { useAppDispatch, useAppSelector${realtime ? ', useAppStore' : ''} } from "@/store/hooks";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { getMyNotifications } from "../slices/thunks/getMyNotifications.thunk";
import { getUnreadCount } from "../slices/thunks/getUnreadCount.thunk";
import { markAsRead } from "../slices/thunks/markAsRead.thunk";
import { markAllAsRead } from "../slices/thunks/markAllAsRead.thunk";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
  const dispatch = useAppDispatch();
${realtime ? `  const store = useAppStore();\n${REACT_REALTIME_SETUP}` : ''}  const { items, pagination, unreadCount, isLoading, error } = useAppSelector(
    (state) => state.notifications,
  );

  const load = useCallback(
    (page = 1, unreadOnly = false) => {
      void dispatch(getMyNotifications({ page, pageSize: 20, unreadOnly }));
    },
    [dispatch],
  );

${
    realtime
      ? `  const reload = useCallback(() => {
    const { query } = store.getState().notifications;
    if (query) {
      void dispatch(getMyNotifications(query));
    }
  }, [dispatch, store]);

`
      : ''
  }  const refreshUnread = useCallback(() => {
    void dispatch(getUnreadCount());
  }, [dispatch]);

  const read = useCallback(
    (id: string) => {
      void dispatch(markAsRead(id));
    },
    [dispatch],
  );

  const readAll = useCallback(() => {
    void dispatch(markAllAsRead());
  }, [dispatch]);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactBell() {
  return `"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import { useNotifications } from "../hooks/useNotifications";

export function NotificationBell() {
  const { items, unreadCount, load, read, readAll } = useNotifications({
    pollUnread: true,
  });
  const [open, setOpen] = useState(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      load(1);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        className="relative rounded-full p-2 text-zinc-700 hover:bg-zinc-100"
        aria-label="Notifications"
        onClick={toggle}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1 text-xs font-medium text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-md border border-zinc-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2">
            <span className="text-sm font-medium text-zinc-900">Notifications</span>
            <button
              type="button"
              className="text-xs text-zinc-600 underline"
              onClick={readAll}
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-96 divide-y divide-zinc-100 overflow-auto">
            {items.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-zinc-500">
                You&apos;re all caught up.
              </li>
            ) : (
              items.map((item) => (
                <li
                  key={item.id}
                  className={
                    item.isRead
                      ? "px-4 py-3"
                      : "bg-zinc-50 px-4 py-3"
                  }
                >
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => read(item.id)}
                  >
                    <p className="text-sm font-medium text-zinc-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-zinc-600">{item.message}</p>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
`;
}

function reactPage() {
  return `"use client";

import { useEffect } from "react";
import { useNotifications } from "../hooks/useNotifications";

export default function NotificationsPage() {
  const { items, pagination, isLoading, error, load, read, readAll } =
    useNotifications();

  useEffect(() => {
    void load(1);
  }, [load]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-zinc-900">Notifications</h1>
          <p className="mt-1 text-sm text-zinc-600">Your recent notifications.</p>
        </div>
        <button
          type="button"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-900"
          onClick={readAll}
        >
          Mark all read
        </button>
      </header>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {isLoading && items.length === 0 ? (
        <p className="text-sm text-zinc-600">Loading notifications...</p>
      ) : items.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
          You have no notifications.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className={
                item.isRead
                  ? "rounded-md border border-zinc-200 px-4 py-3"
                  : "rounded-md border border-zinc-300 bg-zinc-50 px-4 py-3"
              }
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">{item.title}</p>
                  <p className="mt-0.5 text-sm text-zinc-600">{item.message}</p>
                  {item.targetUrl ? (
                    <a
                      href={item.targetUrl}
                      className="mt-1 inline-block text-xs text-zinc-900 underline"
                    >
                      Open
                    </a>
                  ) : null}
                </div>
                {!item.isRead ? (
                  <button
                    type="button"
                    className="text-xs text-zinc-700 underline"
                    onClick={() => read(item.id)}
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-3 text-sm text-zinc-700">
          <p>
            Page {pagination.currentPage} of {pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasPreviousPage || isLoading}
              onClick={() => load(pagination.currentPage - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasNextPage || isLoading}
              onClick={() => load(pagination.currentPage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
`;
}

function reactZustandStore(realtime) {
  return `import { create } from "zustand";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";

type NotificationsStoreState = {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  /** The list on screen, repeated when a push arrives. */\n  query: MyNotificationsRequest | null;\n' : ''}  isLoading: boolean;
  error: string | null;
  setPageResult: (result: PaginationResult<AppNotification>) => void;
  setUnreadCount: (count: number) => void;
  markReadLocal: (id: string) => void;
  markAllReadLocal: () => void;
${realtime ? '  setQuery: (query: MyNotificationsRequest) => void;\n' : ''}  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
};

export const useNotificationsStore = create<NotificationsStoreState>((set) => ({
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  isLoading: false,
  error: null,
  setPageResult: (result) =>
    set({ items: result.data, pagination: result, isLoading: false, error: null }),
  setUnreadCount: (unreadCount) => set({ unreadCount }),
  markReadLocal: (id) =>
    set((state) => ({
      items: state.items.map((item) =>
        item.id === id
          ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
          : item,
      ),
      unreadCount: state.items.some((item) => item.id === id && !item.isRead)
        ? Math.max(0, state.unreadCount - 1)
        : state.unreadCount,
    })),
  markAllReadLocal: () =>
    set((state) => ({
      items: state.items.map((item) => ({
        ...item,
        isRead: true,
        readAtUtc: item.readAtUtc ?? new Date().toISOString(),
      })),
      unreadCount: 0,
    })),
${realtime ? '  setQuery: (query) => set({ query }),\n' : ''}  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error, isLoading: false }),
}));
`;
}

function reactZustandHook(realtime) {
  return `"use client";

import { useCallback, useEffect } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import { getErrorMessage } from "@/shared/utils/get-error-message";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { notificationsService } from "../services/notifications.service";
import { useNotificationsStore } from "../store/useNotificationsStore";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
${realtime ? REACT_REALTIME_SETUP : ''}  const items = useNotificationsStore((s) => s.items);
  const pagination = useNotificationsStore((s) => s.pagination);
  const unreadCount = useNotificationsStore((s) => s.unreadCount);
  const isLoading = useNotificationsStore((s) => s.isLoading);
  const error = useNotificationsStore((s) => s.error);
  const setPageResult = useNotificationsStore((s) => s.setPageResult);
  const setUnreadCount = useNotificationsStore((s) => s.setUnreadCount);
  const markReadLocal = useNotificationsStore((s) => s.markReadLocal);
  const markAllReadLocal = useNotificationsStore((s) => s.markAllReadLocal);
${realtime ? '  const setQuery = useNotificationsStore((s) => s.setQuery);\n' : ''}  const setLoading = useNotificationsStore((s) => s.setLoading);
  const setError = useNotificationsStore((s) => s.setError);

  const load = useCallback(
    async (page = 1, unreadOnly = false) => {
      const query = { page, pageSize: 20, unreadOnly };
${realtime ? '      setQuery(query);\n' : ''}      setLoading(true);
      setError(null);
      try {
        const result = await notificationsService.getMine(query);
        setPageResult(result);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [setError, setLoading, setPageResult${realtime ? ', setQuery' : ''}],
  );
${
    realtime
      ? `
  const reload = useCallback(() => {
    const { query } = useNotificationsStore.getState();
    if (query) {
      void load(query.page, query.unreadOnly);
    }
  }, [load]);
`
      : ''
  }
  const refreshUnread = useCallback(() => {
    notificationsService
      .getUnreadCount()
      .then((count) => setUnreadCount(count))
      .catch(() => undefined); // Background refreshes fail silently.
  }, [setUnreadCount]);

  const read = useCallback(
    async (id: string) => {
      try {
        await notificationsService.markAsRead(id);
        markReadLocal(id);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [markReadLocal, setError],
  );

  const readAll = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      markAllReadLocal();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [markAllReadLocal, setError]);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactLocalHook(realtime) {
  return `"use client";

import { useCallback, useEffect${realtime ? ', useRef' : ''}, useState } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { getErrorMessage } from "@/shared/utils/get-error-message";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { notificationsService } from "../services/notifications.service";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
${realtime ? `${REACT_REALTIME_SETUP}  const queryRef = useRef<MyNotificationsRequest | null>(null);\n` : ''}  const [items, setItems] = useState<AppNotification[]>([]);
  const [pagination, setPagination] = useState<PaginationResult<AppNotification> | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (page = 1, unreadOnly = false) => {
    const query = { page, pageSize: 20, unreadOnly };
${realtime ? '    queryRef.current = query;\n' : ''}    setIsLoading(true);
    setError(null);
    try {
      const result = await notificationsService.getMine(query);
      setItems(result.data);
      setPagination(result);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

${
    realtime
      ? `  const reload = useCallback(() => {
    if (queryRef.current) {
      void load(queryRef.current.page, queryRef.current.unreadOnly);
    }
  }, [load]);

`
      : ''
  }  const refreshUnread = useCallback(() => {
    notificationsService
      .getUnreadCount()
      .then((count) => setUnreadCount(count))
      .catch(() => undefined); // Background refreshes fail silently.
  }, []);

  const read = useCallback(async (id: string) => {
    try {
      await notificationsService.markAsRead(id);
      setItems((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
            : item,
        ),
      );
      refreshUnread();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [refreshUnread]);

  const readAll = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      setItems((current) =>
        current.map((item) => ({
          ...item,
          isRead: true,
          readAtUtc: item.readAtUtc ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactIndex(reactState = 'redux') {
  const stateExport =
    reactState === 'redux'
      ? 'export { default as notificationsReducer } from "./slices/notifications.slice";\n'
      : reactState === 'zustand'
        ? 'export { useNotificationsStore } from "./store/useNotificationsStore";\n'
        : '';
  return `${stateExport}export { default as NotificationsPage } from "./pages/NotificationsPage";
export { NotificationBell } from "./components/NotificationBell";
export { useNotifications } from "./hooks/useNotifications";
export { notificationsService } from "./services/notifications.service";
export type { AppNotification } from "./types/notification.types";
`;
}

/* ================================================================== */
/* Angular frontend                                                   */
/* ================================================================== */

/**
 * @param {object} config
 * @returns {{ relativePath: string, contents: string }[]}
 */
function planNotificationsAngular(config) {
  const base = (...segments) => paths.angularFeature('notifications', ...segments);
  const realtime = isRealtimeClient(config);
  return [
    { relativePath: base('models', 'notification.model.ts'), contents: ngModel() },
    { relativePath: base('services', 'notification.service.ts'), contents: ngService() },
    { relativePath: base('store', 'notification.state.ts'), contents: ngState(realtime) },
    { relativePath: base('store', 'notification.actions.ts'), contents: ngActions() },
    { relativePath: base('store', 'notification.reducer.ts'), contents: ngReducer(realtime) },
    { relativePath: base('store', 'notification.effects.ts'), contents: ngEffects(realtime) },
    { relativePath: base('store', 'notification.selectors.ts'), contents: ngSelectors() },
    {
      relativePath: base('components', 'notification-bell', 'notification-bell.component.ts'),
      contents: ngBell(),
    },
    {
      relativePath: base('pages', 'notifications-page', 'notifications-page.component.ts'),
      contents: ngPage(),
    },
    { relativePath: base('notification.providers.ts'), contents: ngProviders() },
    { relativePath: base('notification.routes.ts'), contents: ngRoutes() },
    ...(realtime
      ? [
          {
            relativePath: base('services', 'notification-realtime.service.ts'),
            contents: ngRealtimeService(),
          },
        ]
      : []),
  ];
}

/**
 * The bell lives in the dashboard layout, so its state is provided at the root.
 *
 * @param {string} existing
 */
function ngAppConfigUpdate(existing) {
  if (!existing || existing.includes('provideNotifications()')) {
    return existing;
  }
  return `import { provideNotifications } from "./features/notifications/notification.providers";\n${existing}`.replace(
    // After auth when present: the live updates follow the signed-in user.
    /(providers:\s*\[(?:\r?\n\s*\.\.\.provideAuth\(\),)?)(\r?\n)/,
    '$1$2    provideNotifications(),$2',
  );
}

/**
 * Idempotently replace the placeholder of the scaffolded top bar with the bell.
 *
 * @param {string} existing
 */
function ngBellUpdate(existing) {
  const placeholder = /<div class="ui-relative">\s*<button[^>]*\(click\)="notifyOpen[\s\S]*?\n {12}<\/div>/;
  if (!existing || existing.includes('NotificationBellComponent') || !placeholder.test(existing)) {
    return existing;
  }
  return `import { NotificationBellComponent } from "../../features/notifications/components/notification-bell/notification-bell.component";\n${existing}`
    .replace(placeholder, '<app-notification-bell />')
    .replace(/^ *readonly notifyOpen = signal\(false\);\r?\n/m, '')
    .replace(/imports: \[(?=RouterLink)/, 'imports: [NotificationBellComponent, ');
}

function ngProviders() {
  return `import { type EnvironmentProviders, makeEnvironmentProviders } from "@angular/core";
import { provideEffects } from "@ngrx/effects";
import { provideState } from "@ngrx/store";
import { NotificationEffects } from "./store/notification.effects";
import { notificationsReducer } from "./store/notification.reducer";
import { notificationsFeatureKey } from "./store/notification.state";

/** Registered at the root because the dashboard bell is always on screen. */
export function provideNotifications(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideState(notificationsFeatureKey, notificationsReducer),
    provideEffects(NotificationEffects),
  ]);
}
`;
}

function ngRealtimeService() {
  return `import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import { APP_CONFIG_TOKEN } from "../../../core/config/app-config.token";
import { ACCESS_TOKEN_PROVIDER } from "../../../core/services/access-token.provider";

const FALLBACK_INTERVAL_MS = 60_000;

@Injectable({ providedIn: "root" })
export class NotificationRealtimeService {
  private readonly hubUrl = \`\${inject(APP_CONFIG_TOKEN).apiUrl}/hubs/notifications\`;
  private readonly readAccessToken = inject(ACCESS_TOKEN_PROVIDER);

  /**
   * Holds one hub connection per subscription and emits whenever notifications
   * may have changed: on a push, after the connection is established or
   * restored, and periodically while it is down.
   */
  changes(): Observable<void> {
    return new Observable<void>((subscriber) => {
      let stop: (() => void) | null = null;

      // Loaded on demand to keep the client out of the initial bundle.
      void import("@microsoft/signalr").then(
        (signalR) => {
          if (!subscriber.closed) {
            stop = this.connect(signalR, () => subscriber.next());
          }
        },
        () => {
          if (!subscriber.closed) {
            const interval = setInterval(() => subscriber.next(), FALLBACK_INTERVAL_MS);
            stop = () => clearInterval(interval);
          }
        },
      );

      return () => stop?.();
    });
  }

  private connect(signalR: typeof import("@microsoft/signalr"), notify: () => void): () => void {
    // The token authenticates JWT projects; the credentials authenticate cookie projects.
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(this.hubUrl, {
        accessTokenFactory: () => this.readAccessToken() ?? "",
        withCredentials: true,
      })
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.None)
      .build();

    const start = async (): Promise<void> => {
      try {
        await connection.start();
      } catch {
        return; // The interval below keeps polling and tries again.
      }
      notify();
    };

    connection.on("notificationReceived", notify);
    connection.onreconnected(notify);
    void start();

    const interval = setInterval(() => {
      if (connection.state === signalR.HubConnectionState.Connected) {
        return;
      }
      notify();
      if (connection.state === signalR.HubConnectionState.Disconnected) {
        void start();
      }
    }, FALLBACK_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      void connection.stop();
    };
  }
}
`;
}

function ngModel() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  targetUrl: string | null;
  isRead: boolean;
  readAtUtc: string | null;
  createdAtUtc: string;
};

export type MyNotificationsQuery = {
  page: number;
  pageSize: number;
  unreadOnly?: boolean;
};

export type NotificationPage = PaginationResult<AppNotification>;
`;
}

function ngService() {
  return `import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  AppNotification,
  MyNotificationsQuery,
} from "../models/notification.model";

const basePath = "/api/v1/Notifications";

@Injectable({ providedIn: "root" })
export class NotificationService {
  constructor(private readonly http: HttpClient) {}

  getMine(query: MyNotificationsQuery): Observable<PaginationResult<AppNotification>> {
    let params = new HttpParams()
      .set("page", String(query.page))
      .set("pageSize", String(query.pageSize));

    if (query.unreadOnly) {
      params = params.set("unreadOnly", "true");
    }

    return this.http.get<PaginationResult<AppNotification>>(\`\${basePath}/Mine\`, {
      params,
    });
  }

  getUnreadCount(): Observable<number> {
    return this.http.get<number>(\`\${basePath}/UnreadCount\`);
  }

  markAsRead(id: string): Observable<void> {
    return this.http.post<void>(\`\${basePath}/\${id}/Read\`, {});
  }

  markAllAsRead(): Observable<number> {
    return this.http.post<number>(\`\${basePath}/ReadAll\`, {});
  }
}
`;
}

function ngState(realtime) {
  return `import type { PaginationResult } from "../../../shared/models/pagination";
import type { ${realtime ? 'AppNotification, MyNotificationsQuery' : 'AppNotification'} } from "../models/notification.model";

export const notificationsFeatureKey = "notifications";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

export type NotificationsState = {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  /** The list on screen, repeated when a push arrives. */\n  query: MyNotificationsQuery | null;\n' : ''}  status: RequestStatus;
  error: string | null;
};

export const initialNotificationsState: NotificationsState = {
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  status: "idle",
  error: null,
};
`;
}

function ngActions() {
  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  AppNotification,
  MyNotificationsQuery,
} from "../models/notification.model";

export const NotificationActions = createActionGroup({
  source: "Notifications",
  events: {
    "Load Mine": props<{ query: MyNotificationsQuery }>(),
    "Load Mine Success": props<{ result: PaginationResult<AppNotification> }>(),
    "Load Mine Failure": props<{ error: string }>(),
    "Load Unread Count": emptyProps(),
    "Load Unread Count Success": props<{ count: number }>(),
    "Mark As Read": props<{ id: string }>(),
    "Mark As Read Success": props<{ id: string }>(),
    "Mark All As Read": emptyProps(),
    "Mark All As Read Success": emptyProps(),
  },
});
`;
}

function ngReducer(realtime) {
  return `import { createReducer, on } from "@ngrx/store";
import { NotificationActions } from "./notification.actions";
import { initialNotificationsState } from "./notification.state";

export const notificationsReducer = createReducer(
  initialNotificationsState,
  on(NotificationActions.loadMine, (state${realtime ? ', { query }' : ''}) => ({
    ...state,
${realtime ? '    query,\n' : ''}    status: "loading" as const,
    error: null,
  })),
  on(NotificationActions.loadMineSuccess, (state, { result }) => ({
    ...state,
    status: "succeeded" as const,
    items: result.data,
    pagination: result,
  })),
  on(NotificationActions.loadMineFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  })),
  on(NotificationActions.loadUnreadCountSuccess, (state, { count }) => ({
    ...state,
    unreadCount: count,
  })),
  on(NotificationActions.markAsReadSuccess, (state, { id }) => ({
    ...state,
    items: state.items.map((item) =>
      item.id === id
        ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
        : item,
    ),
    unreadCount: state.items.some((item) => item.id === id && !item.isRead)
      ? Math.max(0, state.unreadCount - 1)
      : state.unreadCount,
  })),
  on(NotificationActions.markAllAsReadSuccess, (state) => ({
    ...state,
    items: state.items.map((item) => ({
      ...item,
      isRead: true,
      readAtUtc: item.readAtUtc ?? new Date().toISOString(),
    })),
    unreadCount: 0,
  })),
);
`;
}

function ngEffects(realtime) {
  return `import { Injectable, inject } from "@angular/core";
import { Actions, createEffect, ofType } from "@ngrx/effects";
${
    realtime
      ? 'import { Store } from "@ngrx/store";\nimport {\n  EMPTY,\n  catchError,\n  distinctUntilChanged,\n  map,\n  of,\n  switchMap,\n  withLatestFrom,\n} from "rxjs";\nimport { selectAuthUser } from "../../../core/auth/auth.selectors";'
      : 'import { EMPTY, catchError, map, of, switchMap } from "rxjs";'
  }
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import { NotificationService } from "../services/notification.service";
import { NotificationActions } from "./notification.actions";
${realtime ? 'import { NotificationRealtimeService } from "../services/notification-realtime.service";\nimport { selectNotificationsState } from "./notification.selectors";\n' : ''}
@Injectable()
export class NotificationEffects {
  private readonly actions$ = inject(Actions);
  private readonly notificationService = inject(NotificationService);

${
    realtime
      ? `  private readonly store = inject(Store);
  private readonly realtime = inject(NotificationRealtimeService);

  /** Connected for as long as the same user stays signed in. */
  live$ = createEffect(() =>
    this.store.select(selectAuthUser).pipe(
      map((user) => user?.id ?? null),
      distinctUntilChanged(),
      switchMap((userId) => (userId ? this.realtime.changes() : EMPTY)),
      withLatestFrom(this.store.select(selectNotificationsState)),
      switchMap(([, { query }]) => [
        NotificationActions.loadUnreadCount(),
        ...(query ? [NotificationActions.loadMine({ query })] : []),
      ]),
    ),
  );

`
      : ''
  }  loadMine$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.loadMine),
      switchMap(({ query }) =>
        this.notificationService.getMine(query).pipe(
          map((result) => NotificationActions.loadMineSuccess({ result })),
          catchError((error: unknown) =>
            of(NotificationActions.loadMineFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  loadUnreadCount$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.loadUnreadCount),
      switchMap(() =>
        this.notificationService.getUnreadCount().pipe(
          map((count) => NotificationActions.loadUnreadCountSuccess({ count })),
          catchError(() => EMPTY),
        ),
      ),
    ),
  );

  markAsRead$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.markAsRead),
      switchMap(({ id }) =>
        this.notificationService.markAsRead(id).pipe(
          map(() => NotificationActions.markAsReadSuccess({ id })),
          catchError(() => of(NotificationActions.markAsReadSuccess({ id }))),
        ),
      ),
    ),
  );

  markAllAsRead$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.markAllAsRead),
      switchMap(() =>
        this.notificationService.markAllAsRead().pipe(
          map(() => NotificationActions.markAllAsReadSuccess()),
          catchError(() => of(NotificationActions.markAllAsReadSuccess())),
        ),
      ),
    ),
  );
}
`;
}

function ngSelectors() {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { notificationsFeatureKey, type NotificationsState } from "./notification.state";

export const selectNotificationsState =
  createFeatureSelector<NotificationsState>(notificationsFeatureKey);

export const selectNotifications = createSelector(
  selectNotificationsState,
  (state) => state.items,
);
export const selectUnreadCount = createSelector(
  selectNotificationsState,
  (state) => state.unreadCount,
);
export const selectNotificationsError = createSelector(
  selectNotificationsState,
  (state) => state.error,
);
export const selectNotificationsPagination = createSelector(
  selectNotificationsState,
  (state) => state.pagination,
);
`;
}

function ngBell() {
  return `import { Component, OnInit, inject, signal } from "@angular/core";
import { Store } from "@ngrx/store";
import { NotificationActions } from "../../store/notification.actions";
import {
  selectNotifications,
  selectUnreadCount,
} from "../../store/notification.selectors";

@Component({
  selector: "app-notification-bell",
  standalone: true,
  template: \`
    <div class="relative">
      <button
        type="button"
        class="relative rounded-full p-2 text-zinc-700 hover:bg-zinc-100"
        aria-label="Notifications"
        (click)="toggle()"
      >
        <span aria-hidden="true">🔔</span>
        @if (unreadCount() > 0) {
          <span
            class="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1 text-xs font-medium text-white"
          >
            {{ unreadCount() > 99 ? "99+" : unreadCount() }}
          </span>
        }
      </button>

      @if (open()) {
        <div
          class="absolute right-0 z-50 mt-2 w-80 rounded-md border border-zinc-200 bg-white shadow-lg"
        >
          <div class="flex items-center justify-between border-b border-zinc-100 px-4 py-2">
            <span class="text-sm font-medium text-zinc-900">Notifications</span>
            <button type="button" class="text-xs text-zinc-600 underline" (click)="readAll()">
              Mark all read
            </button>
          </div>
          <ul class="max-h-96 divide-y divide-zinc-100 overflow-auto">
            @if (items().length === 0) {
              <li class="px-4 py-6 text-center text-sm text-zinc-500">
                You're all caught up.
              </li>
            } @else {
              @for (item of items(); track item.id) {
                <li [class]="item.isRead ? 'px-4 py-3' : 'bg-zinc-50 px-4 py-3'">
                  <button type="button" class="w-full text-left" (click)="read(item.id)">
                    <p class="text-sm font-medium text-zinc-900">{{ item.title }}</p>
                    <p class="mt-0.5 text-xs text-zinc-600">{{ item.message }}</p>
                  </button>
                </li>
              }
            }
          </ul>
        </div>
      }
    </div>
  \`,
})
export class NotificationBellComponent implements OnInit {
  private readonly store = inject(Store);

  readonly items = this.store.selectSignal(selectNotifications);
  readonly unreadCount = this.store.selectSignal(selectUnreadCount);
  readonly open = signal(false);

  ngOnInit(): void {
    this.store.dispatch(NotificationActions.loadUnreadCount());
  }

  toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.store.dispatch(
        NotificationActions.loadMine({ query: { page: 1, pageSize: 20 } }),
      );
    }
  }

  read(id: string): void {
    this.store.dispatch(NotificationActions.markAsRead({ id }));
  }

  readAll(): void {
    this.store.dispatch(NotificationActions.markAllAsRead());
  }
}
`;
}

function ngPage() {
  return `import { Component, OnInit, inject } from "@angular/core";
import { Store } from "@ngrx/store";
import { NotificationActions } from "../../store/notification.actions";
import {
  selectNotifications,
  selectNotificationsError,
  selectNotificationsPagination,
} from "../../store/notification.selectors";

@Component({
  selector: "app-notifications-page",
  standalone: true,
  template: \`
    <main class="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold text-zinc-900">Notifications</h1>
          <p class="mt-1 text-sm text-zinc-600">Your recent notifications.</p>
        </div>
        <button
          type="button"
          class="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-900"
          (click)="readAll()"
        >
          Mark all read
        </button>
      </header>

      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }

      @if (items().length === 0) {
        <p class="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
          You have no notifications.
        </p>
      } @else {
        <ul class="flex flex-col gap-2">
          @for (item of items(); track item.id) {
            <li
              [class]="
                item.isRead
                  ? 'rounded-md border border-zinc-200 px-4 py-3'
                  : 'rounded-md border border-zinc-300 bg-zinc-50 px-4 py-3'
              "
            >
              <div class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-sm font-medium text-zinc-900">{{ item.title }}</p>
                  <p class="mt-0.5 text-sm text-zinc-600">{{ item.message }}</p>
                  @if (item.targetUrl) {
                    <a
                      [href]="item.targetUrl"
                      class="mt-1 inline-block text-xs text-zinc-900 underline"
                    >
                      Open
                    </a>
                  }
                </div>
                @if (!item.isRead) {
                  <button
                    type="button"
                    class="text-xs text-zinc-700 underline"
                    (click)="read(item.id)"
                  >
                    Mark read
                  </button>
                }
              </div>
            </li>
          }
        </ul>
      }

      @if (pagination(); as page) {
        @if (page.totalPages > 1) {
          <div class="flex items-center justify-between gap-3 text-sm text-zinc-700">
            <p>Page {{ page.currentPage }} of {{ page.totalPages }}</p>
            <div class="flex gap-2">
              <button
                type="button"
                class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
                [disabled]="!page.hasPreviousPage"
                (click)="load(page.currentPage - 1)"
              >
                Previous
              </button>
              <button
                type="button"
                class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
                [disabled]="!page.hasNextPage"
                (click)="load(page.currentPage + 1)"
              >
                Next
              </button>
            </div>
          </div>
        }
      }
    </main>
  \`,
})
export class NotificationsPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly items = this.store.selectSignal(selectNotifications);
  readonly pagination = this.store.selectSignal(selectNotificationsPagination);
  readonly error = this.store.selectSignal(selectNotificationsError);

  ngOnInit(): void {
    this.load(1);
  }

  load(page: number): void {
    if (page < 1) {
      return;
    }

    this.store.dispatch(
      NotificationActions.loadMine({ query: { page, pageSize: 20 } }),
    );
  }

  read(id: string): void {
    this.store.dispatch(NotificationActions.markAsRead({ id }));
  }

  readAll(): void {
    this.store.dispatch(NotificationActions.markAllAsRead());
  }
}
`;
}

function ngRoutes() {
  return `import { Routes } from "@angular/router";
import { NotificationsPageComponent } from "./pages/notifications-page/notifications-page.component";

export const notificationsRoutes: Routes = [
  { path: "", component: NotificationsPageComponent },
];
`;
}
