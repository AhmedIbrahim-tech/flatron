import { adminRoleConst } from './auth-backend.generator.js';

export function renderApplicationUser({ ns }) {
  return `using Microsoft.AspNetCore.Identity;

namespace ${ns}.Infrastructure.Identity.Entities;

public sealed class ApplicationUser : IdentityUser<Guid>
{
    public string DisplayName { get; set; } = string.Empty;
}
`;
}

export function renderApplicationRole({ ns }) {
  return `using Microsoft.AspNetCore.Identity;

namespace ${ns}.Infrastructure.Identity.Entities;

public sealed class ApplicationRole : IdentityRole<Guid>
{
    public ApplicationRole()
    {
    }

    public ApplicationRole(string roleName)
        : base(roleName)
    {
    }
}
`;
}

export function renderJwtOptions({ ns }) {
  return `namespace ${ns}.Infrastructure.Authentication.Options;

public sealed class JwtOptions
{
    public const string SectionName = "Jwt";

    public string Issuer { get; init; } = string.Empty;

    public string Audience { get; init; } = string.Empty;

    public string SigningKey { get; set; } = string.Empty;

    public int AccessTokenMinutes { get; init; } = 15;
}
`;
}

export function renderRefreshTokenCookieOptions({ ns, presentation }) {
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const folder = isWeb ? 'Web' : 'API';
  return `namespace ${ns}.${folder}.Authentication.Options;

public sealed class RefreshTokenCookieOptions
{
    public const string SectionName = "RefreshToken";

    public string CookieName { get; init; } = "refreshToken";

    public string Path { get; init; } = "/";

    public bool HttpOnly { get; init; } = true;

    public bool Secure { get; init; } = true;

    public string SameSite { get; init; } = "Lax";

    public int Days { get; init; } = 7;
}
`;
}

export function renderIJwtTokenService({ ns }) {
  return `namespace ${ns}.Infrastructure.Authentication.Services;

public interface IJwtTokenService
{
    AccessTokenResult CreateAccessToken(
        Guid userId,
        string email,
        IEnumerable<string> roles,
        IEnumerable<string> permissions);
}

public sealed record AccessTokenResult(string AccessToken, DateTime ExpiresAtUtc);
`;
}

export function renderJwtTokenService({ ns }) {
  return `using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using ${ns}.Application.Common.Authorization;
using ${ns}.Infrastructure.Authentication.Options;

namespace ${ns}.Infrastructure.Authentication.Services;

public sealed class JwtTokenService : IJwtTokenService
{
    private readonly JwtOptions _options;

    public JwtTokenService(IOptions<JwtOptions> options)
    {
        _options = options.Value;
    }

    public AccessTokenResult CreateAccessToken(
        Guid userId,
        string email,
        IEnumerable<string> roles,
        IEnumerable<string> permissions)
    {
        var minutes = _options.AccessTokenMinutes <= 0 ? 15 : _options.AccessTokenMinutes;
        var issuedAt = DateTime.UtcNow;
        var expiresAtUtc = issuedAt.AddMinutes(minutes);

        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, userId.ToString()),
            new(JwtRegisteredClaimNames.Email, email),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString()),
        };

        foreach (var role in roles)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        foreach (var permission in permissions)
        {
            claims.Add(new Claim(AppPermissions.ClaimType, permission));
        }

        var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_options.SigningKey));
        var credentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);

        var token = new JwtSecurityToken(
            issuer: _options.Issuer,
            audience: _options.Audience,
            claims: claims,
            notBefore: issuedAt,
            expires: expiresAtUtc,
            signingCredentials: credentials);

        var accessToken = new JwtSecurityTokenHandler().WriteToken(token);
        return new AccessTokenResult(accessToken, expiresAtUtc);
    }
}
`;
}

export function renderIRefreshTokenService({ ns }) {
  return `namespace ${ns}.Infrastructure.Authentication.Services;

public interface IRefreshTokenService
{
    Task<RefreshTokenIssueResult> IssueAsync(
        Guid userId,
        string? createdByIp,
        CancellationToken cancellationToken);

    Task<RefreshTokenRotationResult> RotateAsync(
        string rawToken,
        string? requestIp,
        CancellationToken cancellationToken);

    Task RevokeAsync(
        string rawToken,
        string? requestIp,
        CancellationToken cancellationToken);

    Task RevokeAllForUserAsync(
        Guid userId,
        string? requestIp,
        CancellationToken cancellationToken);
}

public sealed record RefreshTokenIssueResult(string RawToken, DateTime ExpiresAtUtc);

public sealed record RefreshTokenRotationResult(
    bool Succeeded,
    Guid UserId,
    string RawToken,
    DateTime ExpiresAtUtc)
{
    public static RefreshTokenRotationResult Failure() =>
        new(false, Guid.Empty, string.Empty, DateTime.MinValue);

    public static RefreshTokenRotationResult Success(
        Guid userId,
        string rawToken,
        DateTime expiresAtUtc) =>
        new(true, userId, rawToken, expiresAtUtc);
}
`;
}

export function renderRefreshTokenService({ ns }) {
  return `using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using ${ns}.Infrastructure.Persistence;
using ${ns}.Infrastructure.Persistence.Entities;

namespace ${ns}.Infrastructure.Authentication.Services;

public sealed class RefreshTokenService : IRefreshTokenService
{
    private const int TokenLifetimeDays = 7;
    private readonly ApplicationDbContext _dbContext;

    public RefreshTokenService(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<RefreshTokenIssueResult> IssueAsync(
        Guid userId,
        string? createdByIp,
        CancellationToken cancellationToken)
    {
        var (rawToken, tokenHash) = GenerateToken();
        var now = DateTime.UtcNow;

        var entity = new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            TokenHash = tokenHash,
            CreatedAtUtc = now,
            ExpiresAtUtc = now.AddDays(TokenLifetimeDays),
            CreatedByIp = createdByIp,
        };

        _dbContext.RefreshTokens.Add(entity);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return new RefreshTokenIssueResult(rawToken, entity.ExpiresAtUtc);
    }

    public async Task<RefreshTokenRotationResult> RotateAsync(
        string rawToken,
        string? requestIp,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return RefreshTokenRotationResult.Failure();
        }

        var tokenHash = Hash(rawToken);
        var existing = await _dbContext.RefreshTokens
            .FirstOrDefaultAsync(token => token.TokenHash == tokenHash, cancellationToken);

        if (existing is null)
        {
            return RefreshTokenRotationResult.Failure();
        }

        if (existing.RevokedAtUtc is not null)
        {
            await RevokeAllForUserAsync(existing.UserId, requestIp, cancellationToken);
            return RefreshTokenRotationResult.Failure();
        }

        if (DateTime.UtcNow >= existing.ExpiresAtUtc)
        {
            return RefreshTokenRotationResult.Failure();
        }

        var (newRawToken, newTokenHash) = GenerateToken();
        var now = DateTime.UtcNow;

        var replacement = new RefreshToken
        {
            Id = Guid.NewGuid(),
            UserId = existing.UserId,
            TokenHash = newTokenHash,
            CreatedAtUtc = now,
            ExpiresAtUtc = now.AddDays(TokenLifetimeDays),
            CreatedByIp = requestIp,
        };

        existing.RevokedAtUtc = now;
        existing.RevokedByIp = requestIp;
        existing.ReplacedByTokenId = replacement.Id;

        _dbContext.RefreshTokens.Add(replacement);
        await _dbContext.SaveChangesAsync(cancellationToken);

        return RefreshTokenRotationResult.Success(
            existing.UserId,
            newRawToken,
            replacement.ExpiresAtUtc);
    }

    public async Task RevokeAsync(
        string rawToken,
        string? requestIp,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return;
        }

        var tokenHash = Hash(rawToken);
        var existing = await _dbContext.RefreshTokens
            .FirstOrDefaultAsync(token => token.TokenHash == tokenHash, cancellationToken);

        if (existing is null || existing.RevokedAtUtc is not null)
        {
            return;
        }

        existing.RevokedAtUtc = DateTime.UtcNow;
        existing.RevokedByIp = requestIp;
        await _dbContext.SaveChangesAsync(cancellationToken);
    }

    public async Task RevokeAllForUserAsync(
        Guid userId,
        string? requestIp,
        CancellationToken cancellationToken)
    {
        var activeTokens = await _dbContext.RefreshTokens
            .Where(token => token.UserId == userId && token.RevokedAtUtc == null)
            .ToListAsync(cancellationToken);

        if (activeTokens.Count == 0)
        {
            return;
        }

        var now = DateTime.UtcNow;
        foreach (var token in activeTokens)
        {
            token.RevokedAtUtc = now;
            token.RevokedByIp = requestIp;
        }

        await _dbContext.SaveChangesAsync(cancellationToken);
    }

    private static (string RawToken, string TokenHash) GenerateToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(64);
        var rawToken = Convert.ToBase64String(bytes);
        return (rawToken, Hash(rawToken));
    }

    private static string Hash(string rawToken)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(hash);
    }
}
`;
}

export function renderRefreshTokenCookieManager({ ns, presentation }) {
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const folder = isWeb ? 'Web' : 'API';
  return `using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using ${ns}.${folder}.Authentication.Options;

namespace ${ns}.${folder}.Authentication.Services;

public interface IRefreshTokenCookieManager
{
    void SetCookie(HttpResponse response, string rawToken, DateTime expiresAtUtc);

    void DeleteCookie(HttpResponse response);

    string? ReadCookie(HttpRequest request);
}

public sealed class RefreshTokenCookieManager : IRefreshTokenCookieManager
{
    private readonly RefreshTokenCookieOptions _options;

    public RefreshTokenCookieManager(IOptions<RefreshTokenCookieOptions> options)
    {
        _options = options.Value;
    }

    public void SetCookie(HttpResponse response, string rawToken, DateTime expiresAtUtc)
    {
        response.Cookies.Append(_options.CookieName, rawToken, BuildOptions(expiresAtUtc));
    }

    public void DeleteCookie(HttpResponse response)
    {
        response.Cookies.Delete(_options.CookieName, BuildOptions(DateTime.UtcNow.AddDays(-1)));
    }

    public string? ReadCookie(HttpRequest request)
    {
        return request.Cookies.TryGetValue(_options.CookieName, out var value) ? value : null;
    }

    private CookieOptions BuildOptions(DateTime expiresAtUtc)
    {
        return new CookieOptions
        {
            HttpOnly = _options.HttpOnly,
            Secure = _options.Secure,
            Path = _options.Path,
            Expires = expiresAtUtc,
            SameSite = ParseSameSite(_options.SameSite),
            IsEssential = true,
        };
    }

    private static SameSiteMode ParseSameSite(string value)
    {
        return value?.Trim().ToLowerInvariant() switch
        {
            "none" => SameSiteMode.None,
            "strict" => SameSiteMode.Strict,
            "lax" => SameSiteMode.Lax,
            _ => SameSiteMode.Lax,
        };
    }
}
`;
}

export function renderAuthCookieService({ ns, presentation }) {
  const isWeb = presentation === 'mvc' || presentation === 'razor-pages';
  const folder = isWeb ? 'Web' : 'API';
  return `using Microsoft.AspNetCore.Http;
using ${ns}.Application.Abstractions.Authentication;

namespace ${ns}.${folder}.Authentication.Services;

public sealed class AuthCookieService : IAuthCookieService
{
    private readonly IHttpContextAccessor _httpContextAccessor;
    private readonly IRefreshTokenCookieManager _cookieManager;

    public AuthCookieService(
        IHttpContextAccessor httpContextAccessor,
        IRefreshTokenCookieManager cookieManager)
    {
        _httpContextAccessor = httpContextAccessor;
        _cookieManager = cookieManager;
    }

    public string? ReadRefreshToken()
    {
        var request = _httpContextAccessor.HttpContext?.Request;
        return request is null ? null : _cookieManager.ReadCookie(request);
    }

    public void WriteRefreshToken(string rawToken, DateTime expiresAtUtc)
    {
        var response = _httpContextAccessor.HttpContext?.Response;
        if (response is not null)
        {
            _cookieManager.SetCookie(response, rawToken, expiresAtUtc);
        }
    }

    public void DeleteRefreshToken()
    {
        var response = _httpContextAccessor.HttpContext?.Response;
        if (response is not null)
        {
            _cookieManager.DeleteCookie(response);
        }
    }
}
`;
}

export function renderIdentityService(ctx) {
  const { ns, isJwt, architecture } = ctx;
  const dtoNs = `${ns}.Application.${architecture === 'services' ? 'Modules' : 'Features'}.Authentication.DTOs`;

  if (!isJwt) {
    return `using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Common.Results;
using ${dtoNs};
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Identity.Services;

public sealed class IdentityService : IIdentityService
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly RoleManager<ApplicationRole> _roleManager;
    private readonly SignInManager<ApplicationUser> _signInManager;
    private readonly IHttpContextAccessor _httpContextAccessor;

    public IdentityService(
        UserManager<ApplicationUser> userManager,
        RoleManager<ApplicationRole> roleManager,
        SignInManager<ApplicationUser> signInManager,
        IHttpContextAccessor httpContextAccessor)
    {
        _userManager = userManager;
        _roleManager = roleManager;
        _signInManager = signInManager;
        _httpContextAccessor = httpContextAccessor;
    }

    public async Task<Result<Guid>> RegisterAsync(
        string email,
        string password,
        string displayName,
        string role,
        CancellationToken cancellationToken = default)
    {
        var existing = await _userManager.FindByEmailAsync(email);
        if (existing is not null)
        {
            return Result.Failure<Guid>(
                Error.Conflict("Auth.EmailInUse", "An account with this email already exists."));
        }

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            Email = email,
            UserName = email,
            DisplayName = string.IsNullOrWhiteSpace(displayName) ? email : displayName,
        };

        var createResult = await _userManager.CreateAsync(user, password);
        if (!createResult.Succeeded)
        {
            return Result.Failure<Guid>(
                Error.Validation("Auth.RegistrationFailed", DescribeIdentityErrors(createResult)));
        }

        if (await _roleManager.RoleExistsAsync(role))
        {
            await _userManager.AddToRoleAsync(user, role);
        }

        return Result.Success(user.Id);
    }

    public async Task<Result<UserInfoDto>> SignInCookieAsync(
        string email,
        string password,
        bool isPersistent,
        CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByEmailAsync(email);
        if (user is null)
        {
            return Result.Failure<UserInfoDto>(InvalidCredentials());
        }

        var result = await _signInManager.PasswordSignInAsync(user, password, isPersistent, lockoutOnFailure: false);
        if (!result.Succeeded)
        {
            return Result.Failure<UserInfoDto>(InvalidCredentials());
        }

        var (roles, permissions) = await GetRolesAndPermissionsAsync(user);
        return Result.Success(BuildUserInfo(user, roles, permissions));
    }

    public async Task SignOutCookieAsync(CancellationToken cancellationToken = default)
    {
        await _signInManager.SignOutAsync();
    }

    public async Task<Result<UserInfoDto>> GetUserInfoAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return Result.Failure<UserInfoDto>(
                Error.NotFound("Auth.UserNotFound", "The user was not found."));
        }

        var (roles, permissions) = await GetRolesAndPermissionsAsync(user);
        return Result.Success(BuildUserInfo(user, roles, permissions));
    }

    private async Task<(IReadOnlyList<string> Roles, IReadOnlyList<string> Permissions)> GetRolesAndPermissionsAsync(
        ApplicationUser user)
    {
        var roles = await _userManager.GetRolesAsync(user);
        var permissions = new HashSet<string>(StringComparer.Ordinal);

        foreach (var roleName in roles)
        {
            var role = await _roleManager.FindByNameAsync(roleName);
            if (role is null)
            {
                continue;
            }

            var claims = await _roleManager.GetClaimsAsync(role);
            foreach (var claim in claims.Where(claim => claim.Type == AppPermissions.ClaimType))
            {
                permissions.Add(claim.Value);
            }
        }

        return (roles.ToList(), permissions.ToList());
    }

    private static UserInfoDto BuildUserInfo(
        ApplicationUser user,
        IReadOnlyList<string> roles,
        IReadOnlyList<string> permissions) =>
        new()
        {
            Id = user.Id,
            Email = user.Email ?? string.Empty,
            DisplayName = user.DisplayName,
            Roles = roles,
            Permissions = permissions,
        };

    private static Error InvalidCredentials() =>
        Error.Unauthorized("Auth.InvalidCredentials", "Invalid email or password.");

    private static string DescribeIdentityErrors(IdentityResult result) =>
        string.Join(" ", result.Errors.Select(error => error.Description));
}
`;
  }

  return `using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using ${ns}.Application.Abstractions.Authentication;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
using ${ns}.Application.Common.Results;
using ${dtoNs};
using ${ns}.Infrastructure.Authentication.Services;
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Identity.Services;

public sealed class IdentityService : IIdentityService
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly RoleManager<ApplicationRole> _roleManager;
    private readonly IJwtTokenService _jwtTokenService;
    private readonly IRefreshTokenService _refreshTokenService;
    private readonly IHttpContextAccessor _httpContextAccessor;

    public IdentityService(
        UserManager<ApplicationUser> userManager,
        RoleManager<ApplicationRole> roleManager,
        IJwtTokenService jwtTokenService,
        IRefreshTokenService refreshTokenService,
        IHttpContextAccessor httpContextAccessor)
    {
        _userManager = userManager;
        _roleManager = roleManager;
        _jwtTokenService = jwtTokenService;
        _refreshTokenService = refreshTokenService;
        _httpContextAccessor = httpContextAccessor;
    }

    private string? RequestIp =>
        _httpContextAccessor.HttpContext?.Connection.RemoteIpAddress?.ToString();

    public async Task<Result<Guid>> RegisterAsync(
        string email,
        string password,
        string displayName,
        string role,
        CancellationToken cancellationToken = default)
    {
        var existing = await _userManager.FindByEmailAsync(email);
        if (existing is not null)
        {
            return Result.Failure<Guid>(
                Error.Conflict("Auth.EmailInUse", "An account with this email already exists."));
        }

        var user = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            Email = email,
            UserName = email,
            DisplayName = string.IsNullOrWhiteSpace(displayName) ? email : displayName,
        };

        var createResult = await _userManager.CreateAsync(user, password);
        if (!createResult.Succeeded)
        {
            return Result.Failure<Guid>(
                Error.Validation("Auth.RegistrationFailed", DescribeIdentityErrors(createResult)));
        }

        if (await _roleManager.RoleExistsAsync(role))
        {
            await _userManager.AddToRoleAsync(user, role);
        }

        return Result.Success(user.Id);
    }

    public async Task<Result<AuthTokens>> PasswordSignInAsync(
        string email,
        string password,
        CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByEmailAsync(email);
        if (user is null || !await _userManager.CheckPasswordAsync(user, password))
        {
            return Result.Failure<AuthTokens>(InvalidCredentials());
        }

        var tokens = await BuildTokensAsync(user, issueRefreshToken: true, existingRefresh: null, cancellationToken);
        return Result.Success(tokens);
    }

    public async Task<Result<AuthTokens>> RefreshAsync(
        string rawRefreshToken,
        CancellationToken cancellationToken = default)
    {
        var rotation = await _refreshTokenService.RotateAsync(rawRefreshToken, RequestIp, cancellationToken);
        if (!rotation.Succeeded)
        {
            return Result.Failure<AuthTokens>(
                Error.Unauthorized("Auth.InvalidRefreshToken", "The refresh token is invalid or expired."));
        }

        var user = await _userManager.FindByIdAsync(rotation.UserId.ToString());
        if (user is null)
        {
            return Result.Failure<AuthTokens>(
                Error.Unauthorized("Auth.InvalidRefreshToken", "The refresh token is invalid or expired."));
        }

        var refresh = new RefreshTokenIssueResult(rotation.RawToken, rotation.ExpiresAtUtc);
        var tokens = await BuildTokensAsync(user, issueRefreshToken: false, existingRefresh: refresh, cancellationToken);
        return Result.Success(tokens);
    }

    public Task RevokeRefreshTokenAsync(string rawRefreshToken, CancellationToken cancellationToken = default) =>
        _refreshTokenService.RevokeAsync(rawRefreshToken, RequestIp, cancellationToken);

    public async Task<Result<UserInfoDto>> GetUserInfoAsync(Guid userId, CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return Result.Failure<UserInfoDto>(
                Error.NotFound("Auth.UserNotFound", "The user was not found."));
        }

        var (roles, permissions) = await GetRolesAndPermissionsAsync(user);
        return Result.Success(BuildUserInfo(user, roles, permissions));
    }

    private async Task<AuthTokens> BuildTokensAsync(
        ApplicationUser user,
        bool issueRefreshToken,
        RefreshTokenIssueResult? existingRefresh,
        CancellationToken cancellationToken)
    {
        var (roles, permissions) = await GetRolesAndPermissionsAsync(user);
        var access = _jwtTokenService.CreateAccessToken(user.Id, user.Email ?? string.Empty, roles, permissions);

        var refresh = issueRefreshToken
            ? await _refreshTokenService.IssueAsync(user.Id, RequestIp, cancellationToken)
            : existingRefresh ?? throw new InvalidOperationException("A rotated refresh token is required.");

        return new AuthTokens
        {
            AccessToken = access.AccessToken,
            ExpiresAtUtc = access.ExpiresAtUtc,
            RefreshToken = refresh.RawToken,
            RefreshExpiresAtUtc = refresh.ExpiresAtUtc,
            User = BuildUserInfo(user, roles, permissions),
        };
    }

    private async Task<(IReadOnlyList<string> Roles, IReadOnlyList<string> Permissions)> GetRolesAndPermissionsAsync(
        ApplicationUser user)
    {
        var roles = await _userManager.GetRolesAsync(user);
        var permissions = new HashSet<string>(StringComparer.Ordinal);

        foreach (var roleName in roles)
        {
            var role = await _roleManager.FindByNameAsync(roleName);
            if (role is null)
            {
                continue;
            }

            var claims = await _roleManager.GetClaimsAsync(role);
            foreach (var claim in claims.Where(claim => claim.Type == AppPermissions.ClaimType))
            {
                permissions.Add(claim.Value);
            }
        }

        return (roles.ToList(), permissions.ToList());
    }

    private static UserInfoDto BuildUserInfo(
        ApplicationUser user,
        IReadOnlyList<string> roles,
        IReadOnlyList<string> permissions) =>
        new()
        {
            Id = user.Id,
            Email = user.Email ?? string.Empty,
            DisplayName = user.DisplayName,
            Roles = roles,
            Permissions = permissions,
        };

    private static Error InvalidCredentials() =>
        Error.Unauthorized("Auth.InvalidCredentials", "Invalid email or password.");

    private static string DescribeIdentityErrors(IdentityResult result) =>
        string.Join(" ", result.Errors.Select(error => error.Description));
}
`;
}

export function renderDevelopmentEmailSender({ ns }) {
  return `using Microsoft.Extensions.Logging;
using ${ns}.Application.Abstractions.Email;

namespace ${ns}.Infrastructure.Email.Services;

public sealed class DevelopmentEmailSender : IEmailSender
{
    private readonly ILogger<DevelopmentEmailSender> _logger;

    public DevelopmentEmailSender(ILogger<DevelopmentEmailSender> logger)
    {
        _logger = logger;
    }

    public Task SendEmailAsync(
        string to,
        string subject,
        string htmlBody,
        CancellationToken cancellationToken = default)
    {
        _logger.LogInformation(
            "Email suppressed in development. Recipient: {Recipient}, Subject: {Subject}",
            to,
            subject);
        return Task.CompletedTask;
    }
}
`;
}

export function renderDatabaseSeeder({ ns }) {
  return `using Microsoft.Extensions.Logging;
using ${ns}.Infrastructure.Seeders.Identity;

namespace ${ns}.Infrastructure.Seeders;

public sealed class DatabaseSeeder
{
    private readonly RoleSeeder? _roleSeeder;
    private readonly PermissionSeeder? _permissionSeeder;
    private readonly AdminUserSeeder? _adminUserSeeder;
    private readonly ILogger<DatabaseSeeder> _logger;

    public DatabaseSeeder(
        ILogger<DatabaseSeeder> logger,
        RoleSeeder? roleSeeder = null,
        PermissionSeeder? permissionSeeder = null,
        AdminUserSeeder? adminUserSeeder = null)
    {
        _logger = logger;
        _roleSeeder = roleSeeder;
        _permissionSeeder = permissionSeeder;
        _adminUserSeeder = adminUserSeeder;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        _logger.LogInformation("Starting database seeding...");

        if (_roleSeeder is not null)
        {
            await _roleSeeder.SeedAsync(cancellationToken);
        }

        if (_permissionSeeder is not null)
        {
            await _permissionSeeder.SeedAsync(cancellationToken);
        }

        if (_adminUserSeeder is not null)
        {
            await _adminUserSeeder.SeedAsync(cancellationToken);
        }

        _logger.LogInformation("Database seeding completed.");
    }
}
`;
}

export function renderRoleSeeder(ctx) {
  const { ns } = ctx;
  return `using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging;
using ${ns}.Application.Common.Authorization;
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Seeders.Identity;

public sealed class RoleSeeder
{
    private readonly RoleManager<ApplicationRole> _roleManager;
    private readonly ILogger<RoleSeeder> _logger;

    public RoleSeeder(
        RoleManager<ApplicationRole> roleManager,
        ILogger<RoleSeeder> logger)
    {
        _roleManager = roleManager;
        _logger = logger;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        foreach (var roleName in AppRoles.All)
        {
            if (await _roleManager.RoleExistsAsync(roleName))
            {
                continue;
            }

            var role = new ApplicationRole(roleName);
            var result = await _roleManager.CreateAsync(role);
            if (!result.Succeeded)
            {
                _logger.LogError("Failed to create role {Role}.", roleName);
            }
            else
            {
                _logger.LogInformation("Seeded role {Role}.", roleName);
            }
        }
    }
}
`;
}

export function renderPermissionSeeder(ctx) {
  const { ns } = ctx;
  const adminConst = adminRoleConst(ctx);
  return `using System.Security.Claims;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Logging;
using ${ns}.Application.Common.Authorization;
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Seeders.Identity;

public sealed class PermissionSeeder
{
    private readonly RoleManager<ApplicationRole> _roleManager;
    private readonly ILogger<PermissionSeeder> _logger;

    public PermissionSeeder(
        RoleManager<ApplicationRole> roleManager,
        ILogger<PermissionSeeder> logger)
    {
        _roleManager = roleManager;
        _logger = logger;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        var adminRole = await _roleManager.FindByNameAsync(AppRoles.${adminConst});
        if (adminRole is null)
        {
            _logger.LogWarning("Admin role {Role} not found for permission seeding.", AppRoles.${adminConst});
            return;
        }

        var existingClaims = await _roleManager.GetClaimsAsync(adminRole);
        var existingPermissions = existingClaims
            .Where(claim => claim.Type == AppPermissions.ClaimType)
            .Select(claim => claim.Value)
            .ToHashSet(StringComparer.Ordinal);

        foreach (var permission in AppPermissions.All.Union(PermissionConstants.All, StringComparer.Ordinal))
        {
            if (!existingPermissions.Contains(permission))
            {
                await _roleManager.AddClaimAsync(adminRole, new Claim(AppPermissions.ClaimType, permission));
                _logger.LogInformation("Granted permission {Permission} to role {Role}.", permission, AppRoles.${adminConst});
            }
        }
    }
}
`;
}

export function renderAdminUserSeeder(ctx) {
  const { ns } = ctx;
  const adminConst = adminRoleConst(ctx);
  return `using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using ${ns}.Application.Common.Authorization;
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Seeders.Identity;

public sealed class AdminUserSeeder
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AdminUserSeeder> _logger;

    public AdminUserSeeder(
        UserManager<ApplicationUser> userManager,
        IConfiguration configuration,
        ILogger<AdminUserSeeder> logger)
    {
        _userManager = userManager;
        _configuration = configuration;
        _logger = logger;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        var enabled = _configuration.GetValue<bool>("Auth:SeedAdmin:Enabled");
        if (!enabled)
        {
            return;
        }

        var email = _configuration["Auth:SeedAdmin:Email"];
        var password = _configuration["Auth:SeedAdmin:Password"];

        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
        {
            _logger.LogWarning(
                "Auth:SeedAdmin is enabled but Email/Password are not configured. Skipping admin seed.");
            return;
        }

        var existing = await _userManager.FindByEmailAsync(email);
        if (existing is not null)
        {
            return;
        }

        var admin = new ApplicationUser
        {
            Id = Guid.NewGuid(),
            Email = email,
            UserName = email,
            DisplayName = "Administrator",
            EmailConfirmed = true,
        };

        var result = await _userManager.CreateAsync(admin, password);
        if (!result.Succeeded)
        {
            _logger.LogError("Failed to seed administrator account: {Errors}", string.Join(", ", result.Errors.Select(e => e.Description)));
            return;
        }

        await _userManager.AddToRoleAsync(admin, AppRoles.${adminConst});
        _logger.LogInformation("Seeded administrator account {Email}.", email);
    }
}
`;
}

export function renderAuthDependencyInjection(ctx) {
  const { ns, isCookieAuth, architecture } = ctx;
  const isServices = architecture === 'services';

  if (isCookieAuth) {
    return `using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ${ns}.Application.Abstractions.Email;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
${isServices ? `using ${ns}.Application.Modules.Authentication.Interfaces;\nusing ${ns}.Application.Modules.Authentication.Services;` : ''}
using ${ns}.Infrastructure.Email.Services;
using ${ns}.Infrastructure.Identity.Entities;
using ${ns}.Infrastructure.Identity.Services;
using ${ns}.Infrastructure.Persistence;
using ${ns}.Infrastructure.Seeders;
using ${ns}.Infrastructure.Seeders.Identity;

namespace ${ns}.Infrastructure.DependencyInjection;

public static class AuthenticationServiceExtensions
{
    public static IServiceCollection AddAuthModule(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        services.AddHttpContextAccessor();

        services
            .AddIdentity<ApplicationUser, ApplicationRole>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.Password.RequiredLength = 8;
                options.Password.RequireDigit = true;
                options.Password.RequireLowercase = true;
                options.Password.RequireUppercase = true;
                options.Password.RequireNonAlphanumeric = false;
            })
            .AddEntityFrameworkStores<ApplicationDbContext>()
            .AddDefaultTokenProviders();

        services.ConfigureApplicationCookie(options =>
        {
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            options.ExpireTimeSpan = TimeSpan.FromDays(7);
            options.SlidingExpiration = true;
            options.Events.OnRedirectToLogin = context =>
            {
                if (context.Request.Path.StartsWithSegments("/api")
                    || context.Request.Path.StartsWithSegments("/hubs"))
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return Task.CompletedTask;
                }
                context.Response.Redirect(context.RedirectUri);
                return Task.CompletedTask;
            };
            options.Events.OnRedirectToAccessDenied = context =>
            {
                if (context.Request.Path.StartsWithSegments("/api")
                    || context.Request.Path.StartsWithSegments("/hubs"))
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    return Task.CompletedTask;
                }
                context.Response.Redirect(context.RedirectUri);
                return Task.CompletedTask;
            };
        });

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddFixedWindowLimiter("auth", limiter =>
            {
                limiter.PermitLimit = 30;
                limiter.Window = TimeSpan.FromMinutes(1);
                limiter.QueueLimit = 0;
            });
        });

        services.AddScoped<IIdentityService, IdentityService>();
        services.AddScoped<IEmailSender, DevelopmentEmailSender>();
        services.AddScoped<RoleSeeder>();
        services.AddScoped<PermissionSeeder>();
        services.AddScoped<AdminUserSeeder>();
        services.AddScoped<DatabaseSeeder>();
${isServices ? `        services.AddScoped<IAuthService, AuthService>();` : ''}

        return services;
    }
}
`;
  }

  return `using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using ${ns}.Application.Abstractions.Authentication;
using ${ns}.Application.Abstractions.Email;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Authorization;
${isServices ? `using ${ns}.Application.Modules.Authentication.Interfaces;\nusing ${ns}.Application.Modules.Authentication.Services;` : ''}
using ${ns}.Infrastructure.Authentication.Options;
using ${ns}.Infrastructure.Authentication.Services;
using ${ns}.Infrastructure.Email.Services;
using ${ns}.Infrastructure.Identity.Entities;
using ${ns}.Infrastructure.Identity.Services;
using ${ns}.Infrastructure.Persistence;
using ${ns}.Infrastructure.Seeders;
using ${ns}.Infrastructure.Seeders.Identity;

namespace ${ns}.Infrastructure.DependencyInjection;

public static class AuthenticationServiceExtensions
{
    public static IServiceCollection AddAuthModule(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        services.AddHttpContextAccessor();

        var signingKey = ResolveSigningKey(configuration, environment);

        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.SectionName));
        services.PostConfigure<JwtOptions>(options => options.SigningKey = signingKey);

        services
            .AddIdentityCore<ApplicationUser>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.Password.RequiredLength = 8;
                options.Password.RequireDigit = true;
                options.Password.RequireLowercase = true;
                options.Password.RequireUppercase = true;
                options.Password.RequireNonAlphanumeric = false;
            })
            .AddRoles<ApplicationRole>()
            .AddEntityFrameworkStores<ApplicationDbContext>()
            .AddDefaultTokenProviders();

        var jwtOptions = configuration.GetSection(JwtOptions.SectionName).Get<JwtOptions>()
            ?? new JwtOptions();

        services
            .AddAuthentication(options =>
            {
                options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
                options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
            })
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidateAudience = true,
                    ValidateLifetime = true,
                    ValidateIssuerSigningKey = true,
                    ValidIssuer = jwtOptions.Issuer,
                    ValidAudience = jwtOptions.Audience,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
                    ClockSkew = TimeSpan.FromSeconds(30),
                    NameClaimType = JwtRegisteredClaimNames.Sub,
                    RoleClaimType = ClaimTypes.Role,
                };
                options.Events = new JwtBearerEvents
                {
                    OnMessageReceived = context =>
                    {
                        var accessToken = context.Request.Query["access_token"];
                        if (!string.IsNullOrEmpty(accessToken)
                            && context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                        {
                            context.Token = accessToken;
                        }

                        return Task.CompletedTask;
                    },
                };
            });

        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddFixedWindowLimiter("auth", limiter =>
            {
                limiter.PermitLimit = 30;
                limiter.Window = TimeSpan.FromMinutes(1);
                limiter.QueueLimit = 0;
            });
        });

        services.AddScoped<IJwtTokenService, JwtTokenService>();
        services.AddScoped<IRefreshTokenService, RefreshTokenService>();
        services.AddScoped<IIdentityService, IdentityService>();
        services.AddScoped<IEmailSender, DevelopmentEmailSender>();
        services.AddScoped<RoleSeeder>();
        services.AddScoped<PermissionSeeder>();
        services.AddScoped<AdminUserSeeder>();
        services.AddScoped<DatabaseSeeder>();
${isServices ? `        services.AddScoped<IAuthService, AuthService>();` : ''}

        return services;
    }

    private static string ResolveSigningKey(IConfiguration configuration, IHostEnvironment environment)
    {
        var configured = configuration[$"{JwtOptions.SectionName}:SigningKey"];
        if (string.IsNullOrWhiteSpace(configured))
        {
            if (environment.IsDevelopment())
            {
                return Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
            }

            throw new InvalidOperationException(
                "Jwt:SigningKey is not configured. Set the Jwt__SigningKey environment variable to a random value of at least 32 bytes.");
        }

        if (Encoding.UTF8.GetByteCount(configured) < 32)
        {
            throw new InvalidOperationException("Jwt:SigningKey must be at least 32 bytes long.");
        }

        return configured;
    }
}
`;
}

export function renderAuthApplicationBuilderExtensions({ ns }) {
  return `using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using ${ns}.Infrastructure.Seeders;

namespace ${ns}.Infrastructure.DependencyInjection;

public static class AuthApplicationBuilderExtensions
{
    public static IApplicationBuilder UseAuthModule(this IApplicationBuilder app)
    {
        app.UseAuthentication();
        app.UseAuthorization();
        return app;
    }

    public static async Task SeedAuthModuleAsync(
        this IServiceProvider services,
        CancellationToken cancellationToken = default)
    {
        using var scope = services.CreateScope();
        var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();
        await seeder.SeedAsync(cancellationToken);
    }
}
`;
}

export function renderTrustedOriginMiddleware({ ns }) {
  return `using Microsoft.Extensions.Primitives;

namespace ${ns}.API.Middleware;

public sealed class TrustedOriginMiddleware
{
    private readonly RequestDelegate _next;
    private readonly HashSet<string> _allowedOrigins;

    public TrustedOriginMiddleware(RequestDelegate next, IConfiguration configuration)
    {
        _next = next;
        _allowedOrigins = new HashSet<string>(
            configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [],
            StringComparer.OrdinalIgnoreCase);
    }

    public Task InvokeAsync(HttpContext context)
    {
        if (IsStateChanging(context.Request) && !IsTrusted(context.Request))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        }

        return _next(context);
    }

    private static bool IsStateChanging(HttpRequest request) =>
        !HttpMethods.IsGet(request.Method)
        && !HttpMethods.IsHead(request.Method)
        && !HttpMethods.IsOptions(request.Method);

    private bool IsTrusted(HttpRequest request)
    {
        var origin = request.Headers.Origin;
        if (StringValues.IsNullOrEmpty(origin) || _allowedOrigins.Contains(origin.ToString()))
        {
            return true;
        }

        var site = request.Headers["Sec-Fetch-Site"];
        if (!StringValues.IsNullOrEmpty(site))
        {
            return site == "same-origin";
        }

        return Uri.TryCreate(origin, UriKind.Absolute, out var uri)
            && string.Equals(uri.Authority, request.Host.Value, StringComparison.OrdinalIgnoreCase);
    }
}
`;
}

export function renderRefreshTokenEntity({ ns }) {
  return `namespace ${ns}.Infrastructure.Persistence.Entities;

public sealed class RefreshToken
{
    public Guid Id { get; set; } = Guid.NewGuid();

    public Guid UserId { get; set; }

    public string TokenHash { get; set; } = string.Empty;

    public DateTime CreatedAtUtc { get; set; }

    public DateTime ExpiresAtUtc { get; set; }

    public DateTime? RevokedAtUtc { get; set; }

    public Guid? ReplacedByTokenId { get; set; }

    public string? CreatedByIp { get; set; }

    public string? RevokedByIp { get; set; }

    public bool IsRevoked => RevokedAtUtc is not null;

    public bool IsExpired => DateTime.UtcNow >= ExpiresAtUtc;

    public bool IsActive => !IsRevoked && !IsExpired;
}
`;
}

export function renderRefreshTokenConfiguration({ ns }) {
  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Infrastructure.Persistence.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class RefreshTokenConfiguration : IEntityTypeConfiguration<RefreshToken>
{
    public void Configure(EntityTypeBuilder<RefreshToken> builder)
    {
        builder.ToTable("RefreshTokens");
        builder.HasKey(token => token.Id);

        builder.Property(token => token.TokenHash)
            .IsRequired()
            .HasMaxLength(128);

        builder.HasIndex(token => token.TokenHash).IsUnique();
        builder.HasIndex(token => token.UserId);

        builder.Property(token => token.CreatedByIp).HasMaxLength(64);
        builder.Property(token => token.RevokedByIp).HasMaxLength(64);

        builder.Ignore(token => token.IsRevoked);
        builder.Ignore(token => token.IsExpired);
        builder.Ignore(token => token.IsActive);
    }
}
`;
}
