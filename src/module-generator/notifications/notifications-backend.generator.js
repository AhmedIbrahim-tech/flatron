import { currentUserAbstraction, modulePaths } from '../modules-orchestrator-helpers.js';

export function planNotificationsBackend(config, { servicesArch, minimalApi, realtime }) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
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

  files.push(...currentUserAbstraction(config));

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
    files.push(...planRealtimeBackend(config));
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

function planRealtimeBackend(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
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

export function realtimeProgramUpdate(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  return {
    relativePath: paths.api('Program.cs'),
    update: (existing) => {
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

function renderGetMyQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Notifications.DTOs;

namespace ${ns}.Application.Features.Notifications.Queries.GetMy;

public sealed class GetMyNotificationsQuery
    : PaginationRequest, IRequest<Result<PaginationResult<NotificationDto>>>
{
    public bool UnreadOnly { get; init; }
}
`;
}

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

function renderUnreadCountQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Queries.GetUnreadCount;

public sealed record GetUnreadCountQuery : IRequest<Result<int>>;
`;
}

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

function renderMarkAsReadCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAsRead;

public sealed record MarkAsReadCommand(Guid Id) : IRequest<Result>;
`;
}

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

function renderMarkAllAsReadCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.MarkAllAsRead;

public sealed record MarkAllAsReadCommand : IRequest<Result<int>>;
`;
}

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

function renderSendCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Notifications.Commands.Send;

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
