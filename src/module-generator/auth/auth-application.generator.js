export function toRoleConst(role) {
  const cleaned = String(role)
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  if (!cleaned) {
    return 'Role';
  }
  return /^[0-9]/.test(cleaned) ? `Role${cleaned}` : cleaned;
}

export function renderIEmailSender({ ns }) {
  return `namespace ${ns}.Application.Abstractions.Email;

public interface IEmailSender
{
    Task SendEmailAsync(
        string to,
        string subject,
        string htmlBody,
        CancellationToken cancellationToken = default);
}
`;
}

export function renderIIdentityService(ctx) {
  const { ns, isJwt, architecture } = ctx;
  const dtoNs = `${ns}.Application.${architecture === 'services' ? 'Modules' : 'Features'}.Authentication.DTOs`;

  return `${isJwt ? `using ${ns}.Application.Abstractions.Authentication;\n` : ''}using ${ns}.Application.Common.Results;
using ${dtoNs};

namespace ${ns}.Application.Abstractions.Identity;

public interface IIdentityService
{
    Task<Result<Guid>> RegisterAsync(
        string email,
        string password,
        string displayName,
        string role,
        CancellationToken cancellationToken = default);
${isJwt ? `
    Task<Result<AuthTokens>> PasswordSignInAsync(
        string email,
        string password,
        CancellationToken cancellationToken = default);

    Task<Result<AuthTokens>> RefreshAsync(
        string rawRefreshToken,
        CancellationToken cancellationToken = default);

    Task RevokeRefreshTokenAsync(
        string rawRefreshToken,
        CancellationToken cancellationToken = default);
` : `
    Task<Result<UserInfoDto>> SignInCookieAsync(
        string email,
        string password,
        bool isPersistent,
        CancellationToken cancellationToken = default);

    Task SignOutCookieAsync(CancellationToken cancellationToken = default);
`}
    Task<Result<UserInfoDto>> GetUserInfoAsync(Guid userId, CancellationToken cancellationToken = default);
}
`;
}

export function renderIAuthCookieService({ ns }) {
  return `namespace ${ns}.Application.Abstractions.Authentication;

public interface IAuthCookieService
{
    string? ReadRefreshToken();

    void WriteRefreshToken(string rawToken, DateTime expiresAtUtc);

    void DeleteRefreshToken();
}
`;
}

export function renderAuthTokens({ ns, architecture }) {
  const dtoNs = `${ns}.Application.${architecture === 'services' ? 'Modules' : 'Features'}.Authentication.DTOs`;

  return `using ${dtoNs};

namespace ${ns}.Application.Abstractions.Authentication;

public sealed record AuthTokens
{
    public string AccessToken { get; init; } = string.Empty;

    public DateTime ExpiresAtUtc { get; init; }

    public string RefreshToken { get; init; } = string.Empty;

    public DateTime RefreshExpiresAtUtc { get; init; }

    public UserInfoDto User { get; init; } = new();
}
`;
}

export function renderAppRoles({ ns, roles }) {
  const constants = roles
    .map((role) => `    public const string ${toRoleConst(role)} = "${role}";`)
    .join('\n\n');
  const allEntries = roles.map((role) => `        ${toRoleConst(role)},`).join('\n');

  return `namespace ${ns}.Application.Common.Authorization;

public static class AppRoles
{
${constants}

    public static readonly IReadOnlyList<string> All = new[]
    {
${allEntries}
    };
}
`;
}

export function renderAppPermissions({ ns }) {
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
    public const string UsersView = "Users.View";
    public const string UsersManage = "Users.Manage";
    public const string NotificationsSend = "Notifications.Send";
    public const string AuditView = "Audit.View";

    public static readonly IReadOnlyList<string> All = new[]
    {
        UsersView,
        UsersManage,
        NotificationsSend,
        AuditView,
    };
}
`;
}

export function renderUserInfoDto({ ns, architecture }) {
  const layer = architecture === 'services' ? 'Modules' : 'Features';
  return `namespace ${ns}.Application.${layer}.Authentication.DTOs;

public sealed record UserInfoDto
{
    public Guid Id { get; init; }

    public string Email { get; init; } = string.Empty;

    public string DisplayName { get; init; } = string.Empty;

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();

    public IReadOnlyList<string> Permissions { get; init; } = Array.Empty<string>();
}
`;
}

export function renderAuthResponseDto({ ns, architecture }) {
  const layer = architecture === 'services' ? 'Modules' : 'Features';
  return `namespace ${ns}.Application.${layer}.Authentication.DTOs;

public sealed record AuthResponseDto
{
    public string AccessToken { get; init; } = string.Empty;

    public DateTime ExpiresAtUtc { get; init; }

    public UserInfoDto User { get; init; } = new();
}
`;
}

export function renderRegisterCommand({ ns }) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Authentication.Commands.Register;

public sealed record RegisterCommand : IRequest<Result>
{
    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public string DisplayName { get; init; } = string.Empty;
}
`;
}

export function renderRegisterHandler(ctx) {
  const { ns } = ctx;
  const defaultConst = toRoleConst(ctx.defaultRole);
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Authentication.Commands.Register;

public sealed class RegisterCommandHandler : IRequestHandler<RegisterCommand, Result>
{
    private readonly IIdentityService _identityService;

    public RegisterCommandHandler(IIdentityService identityService)
    {
        _identityService = identityService;
    }

    public async Task<Result> Handle(RegisterCommand request, CancellationToken cancellationToken)
    {
        var result = await _identityService.RegisterAsync(
            request.Email,
            request.Password,
            request.DisplayName,
            AppRoles.${defaultConst},
            cancellationToken);

        return result.IsSuccess ? Result.Success() : Result.Failure(result.Error);
    }
}
`;
}

export function renderRegisterValidator({ ns }) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Authentication.Commands.Register;

public sealed class RegisterCommandValidator : AbstractValidator<RegisterCommand>
{
    public RegisterCommandValidator()
    {
        RuleFor(command => command.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(256);

        RuleFor(command => command.Password)
            .NotEmpty()
            .MinimumLength(8)
            .MaximumLength(128);

        RuleFor(command => command.DisplayName)
            .MaximumLength(128);
    }
}
`;
}

export function renderLoginCommand({ ns, isJwt }) {
  if (!isJwt) {
    return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.Login;

public sealed record LoginCommand : IRequest<Result<UserInfoDto>>
{
    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public bool RememberMe { get; init; }
}
`;
  }

  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.Login;

public sealed record LoginCommand : IRequest<Result<AuthResponseDto>>
{
    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;
}
`;
}

export function renderLoginHandler({ ns, isJwt }) {
  if (!isJwt) {
    return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.Login;

public sealed class LoginCommandHandler : IRequestHandler<LoginCommand, Result<UserInfoDto>>
{
    private readonly IIdentityService _identityService;

    public LoginCommandHandler(IIdentityService identityService)
    {
        _identityService = identityService;
    }

    public async Task<Result<UserInfoDto>> Handle(
        LoginCommand request,
        CancellationToken cancellationToken)
    {
        return await _identityService.SignInCookieAsync(
            request.Email,
            request.Password,
            request.RememberMe,
            cancellationToken);
    }
}
`;
  }

  return `using MediatR;
using ${ns}.Application.Abstractions.Authentication;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.Login;

public sealed class LoginCommandHandler : IRequestHandler<LoginCommand, Result<AuthResponseDto>>
{
    private readonly IIdentityService _identityService;
    private readonly IAuthCookieService _cookieService;

    public LoginCommandHandler(IIdentityService identityService, IAuthCookieService cookieService)
    {
        _identityService = identityService;
        _cookieService = cookieService;
    }

    public async Task<Result<AuthResponseDto>> Handle(
        LoginCommand request,
        CancellationToken cancellationToken)
    {
        var result = await _identityService.PasswordSignInAsync(
            request.Email,
            request.Password,
            cancellationToken);

        if (result.IsFailure)
        {
            return Result.Failure<AuthResponseDto>(result.Error);
        }

        var tokens = result.Value;

        _cookieService.WriteRefreshToken(tokens.RefreshToken, tokens.RefreshExpiresAtUtc);

        return Result.Success(new AuthResponseDto
        {
            AccessToken = tokens.AccessToken,
            ExpiresAtUtc = tokens.ExpiresAtUtc,
            User = tokens.User,
        });
    }
}
`;
}

export function renderLoginValidator({ ns }) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Authentication.Commands.Login;

public sealed class LoginCommandValidator : AbstractValidator<LoginCommand>
{
    public LoginCommandValidator()
    {
        RuleFor(command => command.Email)
            .NotEmpty()
            .EmailAddress();

        RuleFor(command => command.Password)
            .NotEmpty();
    }
}
`;
}

export function renderRefreshCommand({ ns }) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.RefreshToken;

public sealed record RefreshTokenCommand : IRequest<Result<AuthResponseDto>>;
`;
}

export function renderRefreshHandler({ ns }) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Authentication;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Commands.RefreshToken;

public sealed class RefreshTokenCommandHandler : IRequestHandler<RefreshTokenCommand, Result<AuthResponseDto>>
{
    private readonly IIdentityService _identityService;
    private readonly IAuthCookieService _cookieService;

    public RefreshTokenCommandHandler(IIdentityService identityService, IAuthCookieService cookieService)
    {
        _identityService = identityService;
        _cookieService = cookieService;
    }

    public async Task<Result<AuthResponseDto>> Handle(
        RefreshTokenCommand request,
        CancellationToken cancellationToken)
    {
        var rawToken = _cookieService.ReadRefreshToken();
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return Result.Failure<AuthResponseDto>(
                Error.Unauthorized("Auth.MissingRefreshToken", "No refresh token was provided."));
        }

        var result = await _identityService.RefreshAsync(rawToken, cancellationToken);
        if (result.IsFailure)
        {
            _cookieService.DeleteRefreshToken();
            return Result.Failure<AuthResponseDto>(result.Error);
        }

        var tokens = result.Value;
        _cookieService.WriteRefreshToken(tokens.RefreshToken, tokens.RefreshExpiresAtUtc);

        return Result.Success(new AuthResponseDto
        {
            AccessToken = tokens.AccessToken,
            ExpiresAtUtc = tokens.ExpiresAtUtc,
            User = tokens.User,
        });
    }
}
`;
}

export function renderLogoutCommand({ ns }) {
  return `using MediatR;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Authentication.Commands.Logout;

public sealed record LogoutCommand : IRequest<Result>;
`;
}

export function renderLogoutHandler({ ns, isJwt }) {
  if (!isJwt) {
    return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Authentication.Commands.Logout;

public sealed class LogoutCommandHandler : IRequestHandler<LogoutCommand, Result>
{
    private readonly IIdentityService _identityService;

    public LogoutCommandHandler(IIdentityService identityService)
    {
        _identityService = identityService;
    }

    public async Task<Result> Handle(LogoutCommand request, CancellationToken cancellationToken)
    {
        await _identityService.SignOutCookieAsync(cancellationToken);
        return Result.Success();
    }
}
`;
  }

  return `using MediatR;
using ${ns}.Application.Abstractions.Authentication;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Features.Authentication.Commands.Logout;

public sealed class LogoutCommandHandler : IRequestHandler<LogoutCommand, Result>
{
    private readonly IIdentityService _identityService;
    private readonly IAuthCookieService _cookieService;

    public LogoutCommandHandler(IIdentityService identityService, IAuthCookieService cookieService)
    {
        _identityService = identityService;
        _cookieService = cookieService;
    }

    public async Task<Result> Handle(LogoutCommand request, CancellationToken cancellationToken)
    {
        var rawToken = _cookieService.ReadRefreshToken();
        if (!string.IsNullOrWhiteSpace(rawToken))
        {
            await _identityService.RevokeRefreshTokenAsync(rawToken, cancellationToken);
        }

        _cookieService.DeleteRefreshToken();
        return Result.Success();
    }
}
`;
}

export function renderGetMeQuery({ ns, architecture }) {
  const layer = architecture === 'services' ? 'Modules' : 'Features';
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.${layer}.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Queries.GetMe;

public sealed record GetMeQuery : IRequest<Result<UserInfoDto>>;
`;
}

export function renderGetMeHandler({ ns, architecture }) {
  const layer = architecture === 'services' ? 'Modules' : 'Features';
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.${layer}.Authentication.DTOs;

namespace ${ns}.Application.Features.Authentication.Queries.GetMe;

public sealed class GetMeQueryHandler : IRequestHandler<GetMeQuery, Result<UserInfoDto>>
{
    private readonly ICurrentUser _currentUser;
    private readonly IIdentityService _identityService;

    public GetMeQueryHandler(ICurrentUser currentUser, IIdentityService identityService)
    {
        _currentUser = currentUser;
        _identityService = identityService;
    }

    public async Task<Result<UserInfoDto>> Handle(GetMeQuery request, CancellationToken cancellationToken)
    {
        if (!_currentUser.IsAuthenticated || _currentUser.UserId is null)
        {
            return Result.Failure<UserInfoDto>(
                Error.Unauthorized("Auth.NotAuthenticated", "You are not authenticated."));
        }

        return await _identityService.GetUserInfoAsync(_currentUser.UserId.Value, cancellationToken);
    }
}
`;
}

export function renderRegisterRequestDto({ ns }) {
  return `namespace ${ns}.Application.Modules.Authentication.DTOs;

public sealed record RegisterRequestDto
{
    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public string DisplayName { get; init; } = string.Empty;
}
`;
}

export function renderLoginRequestDto({ ns }) {
  return `namespace ${ns}.Application.Modules.Authentication.DTOs;

public sealed record LoginRequestDto
{
    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public bool RememberMe { get; init; }
}
`;
}

export function renderRegisterRequestValidator({ ns }) {
  return `using FluentValidation;
using ${ns}.Application.Modules.Authentication.DTOs;

namespace ${ns}.Application.Modules.Authentication.Validators;

public sealed class RegisterRequestValidator : AbstractValidator<RegisterRequestDto>
{
    public RegisterRequestValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(256);

        RuleFor(x => x.Password)
            .NotEmpty()
            .MinimumLength(8)
            .MaximumLength(128);

        RuleFor(x => x.DisplayName)
            .MaximumLength(128);
    }
}
`;
}

export function renderLoginRequestValidator({ ns }) {
  return `using FluentValidation;
using ${ns}.Application.Modules.Authentication.DTOs;

namespace ${ns}.Application.Modules.Authentication.Validators;

public sealed class LoginRequestValidator : AbstractValidator<LoginRequestDto>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty()
            .EmailAddress();

        RuleFor(x => x.Password)
            .NotEmpty();
    }
}
`;
}

export function renderIAuthService({ ns, isJwt }) {
  return `using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Authentication.DTOs;

namespace ${ns}.Application.Modules.Authentication.Interfaces;

public interface IAuthService
{
    Task<Result<Guid>> RegisterAsync(RegisterRequestDto request, CancellationToken cancellationToken = default);
${isJwt ? `
    Task<Result<AuthResponseDto>> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default);

    Task<Result<AuthResponseDto>> RefreshAsync(CancellationToken cancellationToken = default);
` : `
    Task<Result<UserInfoDto>> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default);
`}
    Task<Result> LogoutAsync(CancellationToken cancellationToken = default);

    Task<Result<UserInfoDto>> GetMeAsync(CancellationToken cancellationToken = default);
}
`;
}

export function renderAuthService(ctx) {
  const { ns, isJwt, defaultRole } = ctx;
  const defaultConst = toRoleConst(defaultRole);

  return `${isJwt ? `using ${ns}.Application.Abstractions.Authentication;\n` : ''}using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.Application.Modules.Authentication.Services;

public sealed class AuthService : IAuthService
{
    private readonly IIdentityService _identityService;
    private readonly ICurrentUser _currentUser;
${isJwt ? `    private readonly IAuthCookieService _cookieService;` : ''}

    public AuthService(
        IIdentityService identityService,
        ICurrentUser currentUser${isJwt ? ',\n        IAuthCookieService cookieService' : ''})
    {
        _identityService = identityService;
        _currentUser = currentUser;
${isJwt ? `        _cookieService = cookieService;` : ''}
    }

    public async Task<Result<Guid>> RegisterAsync(RegisterRequestDto request, CancellationToken cancellationToken = default)
    {
        return await _identityService.RegisterAsync(
            request.Email,
            request.Password,
            request.DisplayName,
            AppRoles.${defaultConst},
            cancellationToken);
    }
${isJwt ? `
    public async Task<Result<AuthResponseDto>> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default)
    {
        var result = await _identityService.PasswordSignInAsync(request.Email, request.Password, cancellationToken);
        if (result.IsFailure)
        {
            return Result.Failure<AuthResponseDto>(result.Error);
        }

        var tokens = result.Value;
        _cookieService.WriteRefreshToken(tokens.RefreshToken, tokens.RefreshExpiresAtUtc);

        return Result.Success(new AuthResponseDto
        {
            AccessToken = tokens.AccessToken,
            ExpiresAtUtc = tokens.ExpiresAtUtc,
            User = tokens.User,
        });
    }

    public async Task<Result<AuthResponseDto>> RefreshAsync(CancellationToken cancellationToken = default)
    {
        var rawToken = _cookieService.ReadRefreshToken();
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return Result.Failure<AuthResponseDto>(
                Error.Unauthorized("Auth.MissingRefreshToken", "No refresh token was provided."));
        }

        var result = await _identityService.RefreshAsync(rawToken, cancellationToken);
        if (result.IsFailure)
        {
            _cookieService.DeleteRefreshToken();
            return Result.Failure<AuthResponseDto>(result.Error);
        }

        var tokens = result.Value;
        _cookieService.WriteRefreshToken(tokens.RefreshToken, tokens.RefreshExpiresAtUtc);

        return Result.Success(new AuthResponseDto
        {
            AccessToken = tokens.AccessToken,
            ExpiresAtUtc = tokens.ExpiresAtUtc,
            User = tokens.User,
        });
    }

    public async Task<Result> LogoutAsync(CancellationToken cancellationToken = default)
    {
        var rawToken = _cookieService.ReadRefreshToken();
        if (!string.IsNullOrWhiteSpace(rawToken))
        {
            await _identityService.RevokeRefreshTokenAsync(rawToken, cancellationToken);
        }

        _cookieService.DeleteRefreshToken();
        return Result.Success();
    }
` : `
    public async Task<Result<UserInfoDto>> LoginAsync(LoginRequestDto request, CancellationToken cancellationToken = default)
    {
        return await _identityService.SignInCookieAsync(request.Email, request.Password, request.RememberMe, cancellationToken);
    }

    public async Task<Result> LogoutAsync(CancellationToken cancellationToken = default)
    {
        await _identityService.SignOutCookieAsync(cancellationToken);
        return Result.Success();
    }
`}
    public async Task<Result<UserInfoDto>> GetMeAsync(CancellationToken cancellationToken = default)
    {
        if (!_currentUser.IsAuthenticated || _currentUser.UserId is null)
        {
            return Result.Failure<UserInfoDto>(
                Error.Unauthorized("Auth.NotAuthenticated", "You are not authenticated."));
        }

        return await _identityService.GetUserInfoAsync(_currentUser.UserId.Value, cancellationToken);
    }
}
`;
}
