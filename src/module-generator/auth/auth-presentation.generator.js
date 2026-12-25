export function renderPermissionRequirement(ns, project) {
  return `using Microsoft.AspNetCore.Authorization;

namespace ${ns}.${project}.Authorization;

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

export function renderPermissionAuthorizationHandler(ns, project) {
  return `using Microsoft.AspNetCore.Authorization;
using ${ns}.Application.Common.Authorization;

namespace ${ns}.${project}.Authorization;

public sealed class PermissionAuthorizationHandler : AuthorizationHandler<PermissionRequirement>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        PermissionRequirement requirement)
    {
        var hasPermission = context.User.Claims.Any(claim =>
            claim.Type == AppPermissions.ClaimType &&
            string.Equals(claim.Value, requirement.Permission, StringComparison.Ordinal));

        if (hasPermission)
        {
            context.Succeed(requirement);
        }

        return Task.CompletedTask;
    }
}
`;
}

export function renderPermissionPolicyProvider(ns, project) {
  return `using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;

namespace ${ns}.${project}.Authorization;

public sealed class PermissionPolicyProvider : IAuthorizationPolicyProvider
{
    public const string PolicyPrefix = "perm:";

    private readonly DefaultAuthorizationPolicyProvider _fallbackPolicyProvider;

    public PermissionPolicyProvider(IOptions<AuthorizationOptions> options)
    {
        _fallbackPolicyProvider = new DefaultAuthorizationPolicyProvider(options);
    }

    public Task<AuthorizationPolicy> GetDefaultPolicyAsync() =>
        _fallbackPolicyProvider.GetDefaultPolicyAsync();

    public Task<AuthorizationPolicy?> GetFallbackPolicyAsync() =>
        _fallbackPolicyProvider.GetFallbackPolicyAsync();

    public Task<AuthorizationPolicy?> GetPolicyAsync(string policyName)
    {
        if (policyName.StartsWith(PolicyPrefix, StringComparison.OrdinalIgnoreCase))
        {
            var permission = policyName[PolicyPrefix.Length..];
            var policy = new AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser()
                .AddRequirements(new PermissionRequirement(permission))
                .Build();
            return Task.FromResult<AuthorizationPolicy?>(policy);
        }

        return _fallbackPolicyProvider.GetPolicyAsync(policyName);
    }
}
`;
}

export function renderHasPermissionAttribute(ns, project) {
  return `using Microsoft.AspNetCore.Authorization;
using ${ns}.${project}.Authorization;

namespace ${ns}.${project}.Attributes;

public sealed class HasPermissionAttribute : AuthorizeAttribute
{
    public HasPermissionAttribute(string permission)
        : base(PermissionPolicyProvider.PolicyPrefix + permission)
    {
    }
}
`;
}

export function renderAuthController({ ns, isJwt, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ${ns}.API.Contracts;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.API.Controllers;

[ApiController]
public sealed class AuthController : ApiControllerBase
{
    private readonly IAuthService _authService;

    public AuthController(IAuthService authService)
    {
        _authService = authService;
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost(Router.Authentication.Register)]
    public async Task<IActionResult> Register(
        [FromBody] RegisterRequestDto dto,
        CancellationToken cancellationToken)
    {
        var result = await _authService.RegisterAsync(dto, cancellationToken);
        return ToActionResult(result);
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost(Router.Authentication.Login)]
    public async Task<IActionResult> Login(
        [FromBody] LoginRequestDto dto,
        CancellationToken cancellationToken)
    {
        var result = await _authService.LoginAsync(dto, cancellationToken);
        return ToActionResult(result);
    }
${isJwt ? `
    [AllowAnonymous]
    [EnableRateLimiting("session")]
    [HttpPost(Router.Authentication.Refresh)]
    public async Task<IActionResult> Refresh(CancellationToken cancellationToken)
    {
        var result = await _authService.RefreshAsync(cancellationToken);
        return ToActionResult(result);
    }
` : ''}
    [Authorize]
    [HttpPost(Router.Authentication.Logout)]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        var result = await _authService.LogoutAsync(cancellationToken);
        return ToActionResult(result);
    }

    [Authorize]
    [HttpGet(Router.Authentication.Me)]
    public async Task<IActionResult> Me(CancellationToken cancellationToken)
    {
        var result = await _authService.GetMeAsync(cancellationToken);
        return ToActionResult(result);
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ${ns}.API.Contracts;
using ${ns}.Application.Features.Authentication.Commands.Login;
using ${ns}.Application.Features.Authentication.Commands.Logout;
using ${ns}.Application.Features.Authentication.Queries.GetMe;
${isJwt ? `using ${ns}.Application.Features.Authentication.Commands.RefreshToken;\n` : ''}using ${ns}.Application.Features.Authentication.Commands.Register;

namespace ${ns}.API.Controllers;

[ApiController]
public sealed class AuthController : ApiControllerBase
{
    private readonly ISender _sender;

    public AuthController(ISender sender)
    {
        _sender = sender;
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost(Router.Authentication.Register)]
    public async Task<IActionResult> Register(
        [FromBody] RegisterCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command, cancellationToken);
        return ToActionResult(result);
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost(Router.Authentication.Login)]
    public async Task<IActionResult> Login(
        [FromBody] LoginCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command, cancellationToken);
        return ToActionResult(result);
    }
${isJwt ? `
    [AllowAnonymous]
    [EnableRateLimiting("session")]
    [HttpPost(Router.Authentication.Refresh)]
    public async Task<IActionResult> Refresh(CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new RefreshTokenCommand(), cancellationToken);
        return ToActionResult(result);
    }
` : ''}
    [Authorize]
    [HttpPost(Router.Authentication.Logout)]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new LogoutCommand(), cancellationToken);
        return ToActionResult(result);
    }

    [Authorize]
    [HttpGet(Router.Authentication.Me)]
    public async Task<IActionResult> Me(CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new GetMeQuery(), cancellationToken);
        return ToActionResult(result);
    }
}
`;
}

export function renderMinimalApiAuthEndpoints({ ns, isJwt, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using ${ns}.API.Contracts;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.API.Endpoints.Authentication;

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthenticationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Authentication.Register, async (RegisterRequestDto dto, IAuthService authService, CancellationToken ct) =>
        {
            var result = await authService.RegisterAsync(dto, ct);
            return result.IsSuccess ? Results.Ok() : Results.BadRequest(result.Error);
        })
        .AllowAnonymous()
        .RequireRateLimiting("auth")
        .WithName("Register");

        app.MapPost(Router.Authentication.Login, async (LoginRequestDto dto, IAuthService authService, CancellationToken ct) =>
        {
            var result = await authService.LoginAsync(dto, ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .AllowAnonymous()
        .RequireRateLimiting("auth")
        .WithName("Login");
${isJwt ? `
        app.MapPost(Router.Authentication.Refresh, async (IAuthService authService, CancellationToken ct) =>
        {
            var result = await authService.RefreshAsync(ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.Unauthorized();
        })
        .AllowAnonymous()
        .RequireRateLimiting("session")
        .WithName("Refresh");
` : ''}
        app.MapPost(Router.Authentication.Logout, async (IAuthService authService, CancellationToken ct) =>
        {
            var result = await authService.LogoutAsync(ct);
            return result.IsSuccess ? Results.Ok() : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithName("Logout");

        app.MapGet(Router.Authentication.Me, async (IAuthService authService, CancellationToken ct) =>
        {
            var result = await authService.GetMeAsync(ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.Unauthorized();
        })
        .RequireAuthorization()
        .WithName("GetMe");

        return app;
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using ${ns}.API.Contracts;
using ${ns}.Application.Features.Authentication.Commands.Login;
using ${ns}.Application.Features.Authentication.Commands.Logout;
using ${ns}.Application.Features.Authentication.Queries.GetMe;
${isJwt ? `using ${ns}.Application.Features.Authentication.Commands.RefreshToken;\n` : ''}using ${ns}.Application.Features.Authentication.Commands.Register;

namespace ${ns}.API.Endpoints.Authentication;

public static class AuthEndpoints
{
    public static IEndpointRouteBuilder MapAuthenticationEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Authentication.Register, async (RegisterCommand command, ISender sender, CancellationToken ct) =>
        {
            var result = await sender.Send(command, ct);
            return result.IsSuccess ? Results.Ok() : Results.BadRequest(result.Error);
        })
        .AllowAnonymous()
        .RequireRateLimiting("auth")
        .WithName("Register");

        app.MapPost(Router.Authentication.Login, async (LoginCommand command, ISender sender, CancellationToken ct) =>
        {
            var result = await sender.Send(command, ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .AllowAnonymous()
        .RequireRateLimiting("auth")
        .WithName("Login");
${isJwt ? `
        app.MapPost(Router.Authentication.Refresh, async (ISender sender, CancellationToken ct) =>
        {
            var result = await sender.Send(new RefreshTokenCommand(), ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.Unauthorized();
        })
        .AllowAnonymous()
        .RequireRateLimiting("session")
        .WithName("Refresh");
` : ''}
        app.MapPost(Router.Authentication.Logout, async (ISender sender, CancellationToken ct) =>
        {
            var result = await sender.Send(new LogoutCommand(), ct);
            return result.IsSuccess ? Results.Ok() : Results.BadRequest(result.Error);
        })
        .RequireAuthorization()
        .WithName("Logout");

        app.MapGet(Router.Authentication.Me, async (ISender sender, CancellationToken ct) =>
        {
            var result = await sender.Send(new GetMeQuery(), ct);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.Unauthorized();
        })
        .RequireAuthorization()
        .WithName("GetMe");

        return app;
    }
}
`;
}

export function renderMvcAccountController({ ns, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;
using ${ns}.Web.ViewModels.Account;

namespace ${ns}.Web.Controllers;

public sealed class AccountController : Controller
{
    private readonly IAuthService _authService;

    public AccountController(IAuthService authService)
    {
        _authService = authService;
    }

    [HttpGet]
    [AllowAnonymous]
    public IActionResult Login(string? returnUrl = null)
    {
        return View(new LoginViewModel { ReturnUrl = returnUrl });
    }

    [HttpPost]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Login(LoginViewModel model, CancellationToken cancellationToken)
    {
        if (!ModelState.IsValid)
        {
            return View(model);
        }

        var result = await _authService.LoginAsync(
            new LoginRequestDto { Email = model.Email, Password = model.Password, RememberMe = model.RememberMe },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Invalid login attempt.");
            return View(model);
        }

        if (!string.IsNullOrEmpty(model.ReturnUrl) && Url.IsLocalUrl(model.ReturnUrl))
        {
            return Redirect(model.ReturnUrl);
        }

        return RedirectToAction("Index", "Home");
    }

    [HttpGet]
    [AllowAnonymous]
    public IActionResult Register()
    {
        return View(new RegisterViewModel());
    }

    [HttpPost]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Register(RegisterViewModel model, CancellationToken cancellationToken)
    {
        if (!ModelState.IsValid)
        {
            return View(model);
        }

        var result = await _authService.RegisterAsync(
            new RegisterRequestDto { Email = model.Email, Password = model.Password, DisplayName = model.DisplayName },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Registration failed.");
            return View(model);
        }

        return RedirectToAction(nameof(Login));
    }

    [HttpPost]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        await _authService.LogoutAsync(cancellationToken);
        return RedirectToAction("Index", "Home");
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ${ns}.Application.Features.Authentication.Commands.Login;
using ${ns}.Application.Features.Authentication.Commands.Logout;
using ${ns}.Application.Features.Authentication.Commands.Register;
using ${ns}.Web.ViewModels.Account;

namespace ${ns}.Web.Controllers;

public sealed class AccountController : Controller
{
    private readonly ISender _sender;

    public AccountController(ISender sender)
    {
        _sender = sender;
    }

    [HttpGet]
    [AllowAnonymous]
    public IActionResult Login(string? returnUrl = null)
    {
        return View(new LoginViewModel { ReturnUrl = returnUrl });
    }

    [HttpPost]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Login(LoginViewModel model, CancellationToken cancellationToken)
    {
        if (!ModelState.IsValid)
        {
            return View(model);
        }

        var result = await _sender.Send(
            new LoginCommand { Email = model.Email, Password = model.Password, RememberMe = model.RememberMe },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Invalid login attempt.");
            return View(model);
        }

        if (!string.IsNullOrEmpty(model.ReturnUrl) && Url.IsLocalUrl(model.ReturnUrl))
        {
            return Redirect(model.ReturnUrl);
        }

        return RedirectToAction("Index", "Home");
    }

    [HttpGet]
    [AllowAnonymous]
    public IActionResult Register()
    {
        return View(new RegisterViewModel());
    }

    [HttpPost]
    [AllowAnonymous]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Register(RegisterViewModel model, CancellationToken cancellationToken)
    {
        if (!ModelState.IsValid)
        {
            return View(model);
        }

        var result = await _sender.Send(
            new RegisterCommand { Email = model.Email, Password = model.Password, DisplayName = model.DisplayName },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Registration failed.");
            return View(model);
        }

        return RedirectToAction(nameof(Login));
    }

    [HttpPost]
    [Authorize]
    [ValidateAntiForgeryToken]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        await _sender.Send(new LogoutCommand(), cancellationToken);
        return RedirectToAction("Index", "Home");
    }
}
`;
}

export function renderLoginViewModel({ ns }) {
  return `using System.ComponentModel.DataAnnotations;

namespace ${ns}.Web.ViewModels.Account;

public sealed class LoginViewModel
{
    [Required]
    [EmailAddress]
    public string Email { get; set; } = string.Empty;

    [Required]
    [DataType(DataType.Password)]
    public string Password { get; set; } = string.Empty;

    public bool RememberMe { get; set; }

    public string? ReturnUrl { get; set; }
}
`;
}

export function renderRegisterViewModel({ ns }) {
  return `using System.ComponentModel.DataAnnotations;

namespace ${ns}.Web.ViewModels.Account;

public sealed class RegisterViewModel
{
    [Required]
    [EmailAddress]
    public string Email { get; set; } = string.Empty;

    [Required]
    [StringLength(100, MinimumLength = 8)]
    [DataType(DataType.Password)]
    public string Password { get; set; } = string.Empty;

    [DataType(DataType.Password)]
    [Compare("Password", ErrorMessage = "The password and confirmation password do not match.")]
    public string ConfirmPassword { get; set; } = string.Empty;

    public string DisplayName { get; set; } = string.Empty;
}
`;
}

export function renderLoginView({ ns }) {
  return `@model ${ns}.Web.ViewModels.Account.LoginViewModel
@{
    ViewData["Title"] = "Log In";
}

<div class="row justify-content-center">
    <div class="col-md-5">
        <h2 class="mb-4">Log In</h2>
        <form asp-action="Login" method="post">
            <input type="hidden" asp-for="ReturnUrl" />
            <div asp-validation-summary="All" class="text-danger mb-3"></div>
            <div class="mb-3">
                <label asp-for="Email" class="form-label"></label>
                <input asp-for="Email" class="form-control" />
                <span asp-validation-for="Email" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Password" class="form-label"></label>
                <input asp-for="Password" class="form-control" />
                <span asp-validation-for="Password" class="text-danger"></span>
            </div>
            <div class="mb-3 form-check">
                <input asp-for="RememberMe" class="form-check-input" />
                <label asp-for="RememberMe" class="form-check-label"></label>
            </div>
            <button type="submit" class="btn btn-primary w-100">Log In</button>
        </form>
    </div>
</div>
`;
}

export function renderRegisterView({ ns }) {
  return `@model ${ns}.Web.ViewModels.Account.RegisterViewModel
@{
    ViewData["Title"] = "Register";
}

<div class="row justify-content-center">
    <div class="col-md-5">
        <h2 class="mb-4">Create Account</h2>
        <form asp-action="Register" method="post">
            <div asp-validation-summary="All" class="text-danger mb-3"></div>
            <div class="mb-3">
                <label asp-for="DisplayName" class="form-label"></label>
                <input asp-for="DisplayName" class="form-control" />
                <span asp-validation-for="DisplayName" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Email" class="form-label"></label>
                <input asp-for="Email" class="form-control" />
                <span asp-validation-for="Email" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Password" class="form-label"></label>
                <input asp-for="Password" class="form-control" />
                <span asp-validation-for="Password" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="ConfirmPassword" class="form-label"></label>
                <input asp-for="ConfirmPassword" class="form-control" />
                <span asp-validation-for="ConfirmPassword" class="text-danger"></span>
            </div>
            <button type="submit" class="btn btn-primary w-100">Register</button>
        </form>
    </div>
</div>
`;
}

export function renderRazorLoginPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.LoginModel
@{
    ViewData["Title"] = "Log In";
}

<div class="row justify-content-center">
    <div class="col-md-5">
        <h2 class="mb-4">Log In</h2>
        <form method="post">
            <div asp-validation-summary="All" class="text-danger mb-3"></div>
            <div class="mb-3">
                <label asp-for="Input.Email" class="form-label"></label>
                <input asp-for="Input.Email" class="form-control" />
                <span asp-validation-for="Input.Email" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Input.Password" class="form-label"></label>
                <input asp-for="Input.Password" class="form-control" />
                <span asp-validation-for="Input.Password" class="text-danger"></span>
            </div>
            <div class="mb-3 form-check">
                <input asp-for="Input.RememberMe" class="form-check-input" />
                <label asp-for="Input.RememberMe" class="form-check-label"></label>
            </div>
            <button type="submit" class="btn btn-primary w-100">Log In</button>
        </form>
    </div>
</div>
`;
}

export function renderRazorLoginPageModel({ ns, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.Web.Pages.Account;

public sealed class LoginModel : PageModel
{
    private readonly IAuthService _authService;

    public LoginModel(IAuthService authService)
    {
        _authService = authService;
    }

    [BindProperty]
    public InputModel Input { get; set; } = new();

    public string? ReturnUrl { get; set; }

    public class InputModel
    {
        [Required]
        [EmailAddress]
        public string Email { get; set; } = string.Empty;

        [Required]
        [DataType(DataType.Password)]
        public string Password { get; set; } = string.Empty;

        public bool RememberMe { get; set; }
    }

    public void OnGet(string? returnUrl = null)
    {
        ReturnUrl = returnUrl;
    }

    public async Task<IActionResult> OnPostAsync(string? returnUrl = null, CancellationToken cancellationToken = default)
    {
        ReturnUrl = returnUrl;
        if (!ModelState.IsValid)
        {
            return Page();
        }

        var result = await _authService.LoginAsync(
            new LoginRequestDto { Email = Input.Email, Password = Input.Password, RememberMe = Input.RememberMe },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Invalid login attempt.");
            return Page();
        }

        if (!string.IsNullOrEmpty(returnUrl) && Url.IsLocalUrl(returnUrl))
        {
            return Redirect(returnUrl);
        }

        return RedirectToPage("/Index");
    }
}
`;
  }

  return `using System.ComponentModel.DataAnnotations;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Features.Authentication.Commands.Login;

namespace ${ns}.Web.Pages.Account;

public sealed class LoginModel : PageModel
{
    private readonly ISender _sender;

    public LoginModel(ISender sender)
    {
        _sender = sender;
    }

    [BindProperty]
    public InputModel Input { get; set; } = new();

    public string? ReturnUrl { get; set; }

    public class InputModel
    {
        [Required]
        [EmailAddress]
        public string Email { get; set; } = string.Empty;

        [Required]
        [DataType(DataType.Password)]
        public string Password { get; set; } = string.Empty;

        public bool RememberMe { get; set; }
    }

    public void OnGet(string? returnUrl = null)
    {
        ReturnUrl = returnUrl;
    }

    public async Task<IActionResult> OnPostAsync(string? returnUrl = null, CancellationToken cancellationToken = default)
    {
        ReturnUrl = returnUrl;
        if (!ModelState.IsValid)
        {
            return Page();
        }

        var result = await _sender.Send(
            new LoginCommand { Email = Input.Email, Password = Input.Password, RememberMe = Input.RememberMe },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Invalid login attempt.");
            return Page();
        }

        if (!string.IsNullOrEmpty(returnUrl) && Url.IsLocalUrl(returnUrl))
        {
            return Redirect(returnUrl);
        }

        return RedirectToPage("/Index");
    }
}
`;
}

export function renderRazorRegisterPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.RegisterModel
@{
    ViewData["Title"] = "Register";
}

<div class="row justify-content-center">
    <div class="col-md-5">
        <h2 class="mb-4">Create Account</h2>
        <form method="post">
            <div asp-validation-summary="All" class="text-danger mb-3"></div>
            <div class="mb-3">
                <label asp-for="Input.DisplayName" class="form-label"></label>
                <input asp-for="Input.DisplayName" class="form-control" />
                <span asp-validation-for="Input.DisplayName" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Input.Email" class="form-label"></label>
                <input asp-for="Input.Email" class="form-control" />
                <span asp-validation-for="Input.Email" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Input.Password" class="form-label"></label>
                <input asp-for="Input.Password" class="form-control" />
                <span asp-validation-for="Input.Password" class="text-danger"></span>
            </div>
            <div class="mb-3">
                <label asp-for="Input.ConfirmPassword" class="form-label"></label>
                <input asp-for="Input.ConfirmPassword" class="form-control" />
                <span asp-validation-for="Input.ConfirmPassword" class="text-danger"></span>
            </div>
            <button type="submit" class="btn btn-primary w-100">Register</button>
        </form>
    </div>
</div>
`;
}

export function renderRazorRegisterPageModel({ ns, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Modules.Authentication.DTOs;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.Web.Pages.Account;

public sealed class RegisterModel : PageModel
{
    private readonly IAuthService _authService;

    public RegisterModel(IAuthService authService)
    {
        _authService = authService;
    }

    [BindProperty]
    public InputModel Input { get; set; } = new();

    public class InputModel
    {
        [Required]
        [EmailAddress]
        public string Email { get; set; } = string.Empty;

        [Required]
        [StringLength(100, MinimumLength = 8)]
        [DataType(DataType.Password)]
        public string Password { get; set; } = string.Empty;

        [DataType(DataType.Password)]
        [Compare("Password", ErrorMessage = "The password and confirmation password do not match.")]
        public string ConfirmPassword { get; set; } = string.Empty;

        public string DisplayName { get; set; } = string.Empty;
    }

    public void OnGet() { }

    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken = default)
    {
        if (!ModelState.IsValid)
        {
            return Page();
        }

        var result = await _authService.RegisterAsync(
            new RegisterRequestDto { Email = Input.Email, Password = Input.Password, DisplayName = Input.DisplayName },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Registration failed.");
            return Page();
        }

        return RedirectToPage("/Account/Login");
    }
}
`;
  }

  return `using System.ComponentModel.DataAnnotations;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Features.Authentication.Commands.Register;

namespace ${ns}.Web.Pages.Account;

public sealed class RegisterModel : PageModel
{
    private readonly ISender _sender;

    public RegisterModel(ISender sender)
    {
        _sender = sender;
    }

    [BindProperty]
    public InputModel Input { get; set; } = new();

    public class InputModel
    {
        [Required]
        [EmailAddress]
        public string Email { get; set; } = string.Empty;

        [Required]
        [StringLength(100, MinimumLength = 8)]
        [DataType(DataType.Password)]
        public string Password { get; set; } = string.Empty;

        [DataType(DataType.Password)]
        [Compare("Password", ErrorMessage = "The password and confirmation password do not match.")]
        public string ConfirmPassword { get; set; } = string.Empty;

        public string DisplayName { get; set; } = string.Empty;
    }

    public void OnGet() { }

    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken = default)
    {
        if (!ModelState.IsValid)
        {
            return Page();
        }

        var result = await _sender.Send(
            new RegisterCommand { Email = Input.Email, Password = Input.Password, DisplayName = Input.DisplayName },
            cancellationToken);

        if (result.IsFailure)
        {
            ModelState.AddModelError(string.Empty, result.Error.Message ?? "Registration failed.");
            return Page();
        }

        return RedirectToPage("/Account/Login");
    }
}
`;
}

export function renderRazorLogoutPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.LogoutModel
@{
    ViewData["Title"] = "Log out";
}

<div class="row justify-content-center">
    <div class="col-md-5">
        <h2 class="mb-4">Log Out</h2>
        <form method="post">
            <p>Are you sure you want to log out?</p>
            <button type="submit" class="btn btn-danger w-100">Log Out</button>
        </form>
    </div>
</div>
`;
}

export function renderRazorLogoutPageModel({ ns, architecture }) {
  const isServices = architecture === 'services';

  if (isServices) {
    return `using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Modules.Authentication.Interfaces;

namespace ${ns}.Web.Pages.Account;

public sealed class LogoutModel : PageModel
{
    private readonly IAuthService _authService;

    public LogoutModel(IAuthService authService)
    {
        _authService = authService;
    }

    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken = default)
    {
        await _authService.LogoutAsync(cancellationToken);
        return RedirectToPage("/Index");
    }
}
`;
  }

  return `using MediatR;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using ${ns}.Application.Features.Authentication.Commands.Logout;

namespace ${ns}.Web.Pages.Account;

public sealed class LogoutModel : PageModel
{
    private readonly ISender _sender;

    public LogoutModel(ISender sender)
    {
        _sender = sender;
    }

    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken = default)
    {
        await _sender.Send(new LogoutCommand(), cancellationToken);
        return RedirectToPage("/Index");
    }
}
`;
}
