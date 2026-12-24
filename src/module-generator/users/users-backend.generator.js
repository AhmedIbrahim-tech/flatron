import { modulePaths } from '../modules-orchestrator-helpers.js';

export function planUsersBackend(config, { servicesArch, minimalApi }) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  const dtoNamespace = servicesArch
    ? `${ns}.Application.Modules.Users.DTOs`
    : `${ns}.Application.Features.Users.DTOs`;

  const files = [
    {
      relativePath: paths.application('Abstractions', 'Identity', 'IUserDirectory.cs'),
      contents: renderUserDirectoryAbstraction(ns, dtoNamespace),
    },
    {
      relativePath: paths.infrastructure('Identity', 'Services', 'UserDirectory.cs'),
      contents: renderUserDirectoryImplementation(ns, dtoNamespace),
    },
  ];

  if (servicesArch) {
    const mod = (...segments) => paths.application('Modules', 'Users', ...segments);
    files.push(
      { relativePath: mod('DTOs', 'UserDto.cs'), contents: renderUserDto(ns, dtoNamespace) },
      { relativePath: mod('DTOs', 'UserRequests.cs'), contents: renderUsersServiceRequests(ns) },
      { relativePath: mod('Validators', 'UserRequestValidators.cs'), contents: renderUsersServiceValidators(ns) },
      { relativePath: mod('Interfaces', 'IUsersService.cs'), contents: renderUsersServiceInterface(ns) },
      { relativePath: mod('Services', 'UsersService.cs'), contents: renderUsersServiceImplementation(ns) },
    );
  } else {
    const base = (...segments) => paths.application('Features', 'Users', ...segments);
    files.push(
      { relativePath: base('DTOs', 'UserDto.cs'), contents: renderUserDto(ns, dtoNamespace) },
      { relativePath: base('Queries', 'Search', 'SearchUsersQuery.cs'), contents: renderSearchQuery(ns) },
      {
        relativePath: base('Queries', 'Search', 'SearchUsersQueryHandler.cs'),
        contents: renderSearchHandler(ns),
      },
      {
        relativePath: base('Queries', 'Search', 'SearchUsersQueryValidator.cs'),
        contents: renderSearchValidator(ns),
      },
      { relativePath: base('Queries', 'GetById', 'GetUserByIdQuery.cs'), contents: renderGetByIdQuery(ns) },
      {
        relativePath: base('Queries', 'GetById', 'GetUserByIdQueryHandler.cs'),
        contents: renderGetByIdHandler(ns),
      },
      { relativePath: base('Commands', 'Create', 'CreateUserCommand.cs'), contents: renderCreateCommand(ns) },
      {
        relativePath: base('Commands', 'Create', 'CreateUserCommandHandler.cs'),
        contents: renderCreateHandler(ns),
      },
      {
        relativePath: base('Commands', 'Create', 'CreateUserCommandValidator.cs'),
        contents: renderCreateValidator(ns),
      },
      { relativePath: base('Commands', 'Update', 'UpdateUserCommand.cs'), contents: renderUpdateCommand(ns) },
      {
        relativePath: base('Commands', 'Update', 'UpdateUserCommandHandler.cs'),
        contents: renderUpdateHandler(ns),
      },
      {
        relativePath: base('Commands', 'Update', 'UpdateUserCommandValidator.cs'),
        contents: renderUpdateValidator(ns),
      },
      {
        relativePath: base('Commands', 'ChangeRoles', 'ChangeUserRolesCommand.cs'),
        contents: renderChangeRolesCommand(ns),
      },
      {
        relativePath: base('Commands', 'ChangeRoles', 'ChangeUserRolesCommandHandler.cs'),
        contents: renderChangeRolesHandler(ns),
      },
      {
        relativePath: base('Commands', 'ChangeRoles', 'ChangeUserRolesCommandValidator.cs'),
        contents: renderChangeRolesValidator(ns),
      },
    );
  }

  if (minimalApi) {
    files.push({
      relativePath: paths.api('Endpoints', 'Users', 'UserEndpoints.cs'),
      contents: renderMinimalApiEndpoints(ns, servicesArch),
    });
  } else {
    files.push({
      relativePath: paths.api('Controllers', 'UsersController.cs'),
      contents: renderController(ns, servicesArch),
    });
  }

  return files;
}

function renderUserDto(ns, dtoNamespace = `${ns}.Application.Features.Users.DTOs`) {
  return `namespace ${dtoNamespace};

public sealed record UserDto
{
    public Guid Id { get; init; }

    public string UserName { get; init; } = string.Empty;

    public string Email { get; init; } = string.Empty;

    public bool EmailConfirmed { get; init; }

    public bool IsActive { get; init; }

    public DateTimeOffset? LockoutEndUtc { get; init; }

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();
}
`;
}

function renderUserDirectoryAbstraction(ns, dtoNamespace = `${ns}.Application.Features.Users.DTOs`) {
  return `using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${dtoNamespace};

namespace ${ns}.Application.Abstractions.Identity;

public sealed record UserSearchCriteria(
    int Page,
    int PageSize,
    string? SearchTerm,
    string? Role,
    bool? IsActive,
    string? SortBy,
    string? SortDirection);

public sealed record CreateUserInput(
    string UserName,
    string Email,
    string Password,
    IReadOnlyList<string> Roles);

public sealed record UpdateUserInput(
    Guid UserId,
    string Email,
    bool EmailConfirmed,
    bool IsActive);

public interface IUserDirectory
{
    Task<PaginationResult<UserDto>> SearchAsync(
        UserSearchCriteria criteria,
        CancellationToken cancellationToken = default);

    Task<UserDto?> GetByIdAsync(Guid userId, CancellationToken cancellationToken = default);

    Task<Result<UserDto>> CreateAsync(
        CreateUserInput input,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> UpdateAsync(
        UpdateUserInput input,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> ChangeRolesAsync(
        Guid userId,
        IReadOnlyList<string> roles,
        CancellationToken cancellationToken = default);
}
`;
}

function renderSearchQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Queries.Search;

public sealed class SearchUsersQuery : SearchRequest, IRequest<Result<PaginationResult<UserDto>>>
{
    public string? Role { get; init; }

    public bool? IsActive { get; init; }
}
`;
}

function renderSearchHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Queries.Search;

public sealed class SearchUsersQueryHandler
    : IRequestHandler<SearchUsersQuery, Result<PaginationResult<UserDto>>>
{
    private readonly IUserDirectory _directory;

    public SearchUsersQueryHandler(IUserDirectory directory)
    {
        _directory = directory;
    }

    public async Task<Result<PaginationResult<UserDto>>> Handle(
        SearchUsersQuery request,
        CancellationToken cancellationToken)
    {
        var criteria = new UserSearchCriteria(
            request.Page,
            request.PageSize,
            request.SearchTerm,
            request.Role,
            request.IsActive,
            request.SortBy,
            request.SortDirection);

        var result = await _directory.SearchAsync(criteria, cancellationToken);
        return Result.Success(result);
    }
}
`;
}

function renderSearchValidator(ns) {
  return `using FluentValidation;
using ${ns}.Application.Common.Models;

namespace ${ns}.Application.Features.Users.Queries.Search;

public sealed class SearchUsersQueryValidator : AbstractValidator<SearchUsersQuery>
{
    public SearchUsersQueryValidator()
    {
        RuleFor(request => request.Page)
            .GreaterThanOrEqualTo(1);

        RuleFor(request => request.PageSize)
            .InclusiveBetween(1, PaginationRequest.MaxPageSize);
    }
}
`;
}

function renderGetByIdQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Queries.GetById;

public sealed record GetUserByIdQuery(Guid Id) : IRequest<Result<UserDto>>;
`;
}

function renderGetByIdHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Queries.GetById;

public sealed class GetUserByIdQueryHandler
    : IRequestHandler<GetUserByIdQuery, Result<UserDto>>
{
    private readonly IUserDirectory _directory;

    public GetUserByIdQueryHandler(IUserDirectory directory)
    {
        _directory = directory;
    }

    public async Task<Result<UserDto>> Handle(
        GetUserByIdQuery request,
        CancellationToken cancellationToken)
    {
        var user = await _directory.GetByIdAsync(request.Id, cancellationToken);

        if (user is null)
        {
            return Result.Failure<UserDto>(
                Error.NotFound("User.NotFound", $"User '{request.Id}' was not found."));
        }

        return Result.Success(user);
    }
}
`;
}

function renderCreateCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.Create;

public sealed record CreateUserCommand : IRequest<Result<UserDto>>
{
    public string UserName { get; init; } = string.Empty;

    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();
}
`;
}

function renderCreateHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.Create;

public sealed class CreateUserCommandHandler
    : IRequestHandler<CreateUserCommand, Result<UserDto>>
{
    private readonly IUserDirectory _directory;

    public CreateUserCommandHandler(IUserDirectory directory)
    {
        _directory = directory;
    }

    public Task<Result<UserDto>> Handle(
        CreateUserCommand request,
        CancellationToken cancellationToken)
    {
        var input = new CreateUserInput(
            request.UserName,
            request.Email,
            request.Password,
            request.Roles);

        return _directory.CreateAsync(input, cancellationToken);
    }
}
`;
}

function renderCreateValidator(ns) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Users.Commands.Create;

public sealed class CreateUserCommandValidator : AbstractValidator<CreateUserCommand>
{
    public CreateUserCommandValidator()
    {
        RuleFor(command => command.UserName)
            .NotEmpty()
            .MaximumLength(256);

        RuleFor(command => command.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(256);

        RuleFor(command => command.Password)
            .NotEmpty()
            .MinimumLength(8)
            .MaximumLength(128);

        RuleForEach(command => command.Roles)
            .NotEmpty();
    }
}
`;
}

function renderUpdateCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.Update;

public sealed record UpdateUserCommand : IRequest<Result<UserDto>>
{
    public Guid Id { get; init; }

    public string Email { get; init; } = string.Empty;

    public bool EmailConfirmed { get; init; }

    public bool IsActive { get; init; }
}
`;
}

function renderUpdateHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.Update;

public sealed class UpdateUserCommandHandler
    : IRequestHandler<UpdateUserCommand, Result<UserDto>>
{
    private readonly IUserDirectory _directory;

    public UpdateUserCommandHandler(IUserDirectory directory)
    {
        _directory = directory;
    }

    public Task<Result<UserDto>> Handle(
        UpdateUserCommand request,
        CancellationToken cancellationToken)
    {
        var input = new UpdateUserInput(
            request.Id,
            request.Email,
            request.EmailConfirmed,
            request.IsActive);

        return _directory.UpdateAsync(input, cancellationToken);
    }
}
`;
}

function renderUpdateValidator(ns) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Users.Commands.Update;

public sealed class UpdateUserCommandValidator : AbstractValidator<UpdateUserCommand>
{
    public UpdateUserCommandValidator()
    {
        RuleFor(command => command.Id)
            .NotEmpty();

        RuleFor(command => command.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(256);
    }
}
`;
}

function renderChangeRolesCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.ChangeRoles;

public sealed record ChangeUserRolesCommand : IRequest<Result<UserDto>>
{
    public Guid Id { get; init; }

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();
}
`;
}

function renderChangeRolesHandler(ns) {
  return `using MediatR;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Users.DTOs;

namespace ${ns}.Application.Features.Users.Commands.ChangeRoles;

public sealed class ChangeUserRolesCommandHandler
    : IRequestHandler<ChangeUserRolesCommand, Result<UserDto>>
{
    private readonly IUserDirectory _directory;

    public ChangeUserRolesCommandHandler(IUserDirectory directory)
    {
        _directory = directory;
    }

    public Task<Result<UserDto>> Handle(
        ChangeUserRolesCommand request,
        CancellationToken cancellationToken)
    {
        return _directory.ChangeRolesAsync(request.Id, request.Roles, cancellationToken);
    }
}
`;
}

function renderChangeRolesValidator(ns) {
  return `using FluentValidation;

namespace ${ns}.Application.Features.Users.Commands.ChangeRoles;

public sealed class ChangeUserRolesCommandValidator : AbstractValidator<ChangeUserRolesCommand>
{
    public ChangeUserRolesCommandValidator()
    {
        RuleFor(command => command.Id)
            .NotEmpty();

        RuleForEach(command => command.Roles)
            .NotEmpty();
    }
}
`;
}

function renderUsersServiceRequests(ns) {
  return `using ${ns}.Application.Common.Models;

namespace ${ns}.Application.Modules.Users.DTOs;

public sealed class SearchUsersRequest : SearchRequest
{
    public string? Role { get; init; }

    public bool? IsActive { get; init; }
}

public sealed record CreateUserRequest
{
    public string UserName { get; init; } = string.Empty;

    public string Email { get; init; } = string.Empty;

    public string Password { get; init; } = string.Empty;

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();
}

public sealed record UpdateUserRequest
{
    public Guid Id { get; init; }

    public string Email { get; init; } = string.Empty;

    public bool EmailConfirmed { get; init; }

    public bool IsActive { get; init; }
}

public sealed record ChangeUserRolesRequest
{
    public Guid Id { get; init; }

    public IReadOnlyList<string> Roles { get; init; } = Array.Empty<string>();
}
`;
}

function renderUsersServiceValidators(ns) {
  return `using FluentValidation;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Modules.Users.DTOs;

namespace ${ns}.Application.Modules.Users.Validators;

public sealed class SearchUsersRequestValidator : AbstractValidator<SearchUsersRequest>
{
    public SearchUsersRequestValidator()
    {
        RuleFor(request => request.Page).GreaterThanOrEqualTo(1);
        RuleFor(request => request.PageSize).InclusiveBetween(1, PaginationRequest.MaxPageSize);
    }
}

public sealed class CreateUserRequestValidator : AbstractValidator<CreateUserRequest>
{
    public CreateUserRequestValidator()
    {
        RuleFor(request => request.UserName).NotEmpty().MaximumLength(256);
        RuleFor(request => request.Email).NotEmpty().EmailAddress().MaximumLength(256);
        RuleFor(request => request.Password).NotEmpty().MinimumLength(8).MaximumLength(128);
        RuleForEach(request => request.Roles).NotEmpty();
    }
}

public sealed class UpdateUserRequestValidator : AbstractValidator<UpdateUserRequest>
{
    public UpdateUserRequestValidator()
    {
        RuleFor(request => request.Id).NotEmpty();
        RuleFor(request => request.Email).NotEmpty().EmailAddress().MaximumLength(256);
    }
}

public sealed class ChangeUserRolesRequestValidator : AbstractValidator<ChangeUserRolesRequest>
{
    public ChangeUserRolesRequestValidator()
    {
        RuleFor(request => request.Id).NotEmpty();
        RuleForEach(request => request.Roles).NotEmpty();
    }
}
`;
}

function renderUsersServiceInterface(ns) {
  return `using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Users.DTOs;

namespace ${ns}.Application.Modules.Users.Interfaces;

public interface IUsersService
{
    Task<Result<PaginationResult<UserDto>>> SearchAsync(
        SearchUsersRequest request,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> CreateAsync(
        CreateUserRequest request,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> UpdateAsync(
        UpdateUserRequest request,
        CancellationToken cancellationToken = default);

    Task<Result<UserDto>> ChangeRolesAsync(
        ChangeUserRolesRequest request,
        CancellationToken cancellationToken = default);
}
`;
}

function renderUsersServiceImplementation(ns) {
  return `using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Users.DTOs;
using ${ns}.Application.Modules.Users.Interfaces;

namespace ${ns}.Application.Modules.Users.Services;

public sealed class UsersService : IUsersService
{
    private readonly IUserDirectory _directory;

    public UsersService(IUserDirectory directory)
    {
        _directory = directory;
    }

    public async Task<Result<PaginationResult<UserDto>>> SearchAsync(
        SearchUsersRequest request,
        CancellationToken cancellationToken = default)
    {
        var criteria = new UserSearchCriteria(
            request.Page,
            request.PageSize,
            request.SearchTerm,
            request.Role,
            request.IsActive,
            request.SortBy,
            request.SortDirection);

        var result = await _directory.SearchAsync(criteria, cancellationToken);
        return Result.Success(result);
    }

    public async Task<Result<UserDto>> GetByIdAsync(
        Guid id,
        CancellationToken cancellationToken = default)
    {
        var user = await _directory.GetByIdAsync(id, cancellationToken);
        if (user is null)
        {
            return Result.Failure<UserDto>(
                Error.NotFound("User.NotFound", $"User '{id}' was not found."));
        }

        return Result.Success(user);
    }

    public Task<Result<UserDto>> CreateAsync(
        CreateUserRequest request,
        CancellationToken cancellationToken = default)
    {
        var input = new CreateUserInput(
            request.UserName,
            request.Email,
            request.Password,
            request.Roles);

        return _directory.CreateAsync(input, cancellationToken);
    }

    public Task<Result<UserDto>> UpdateAsync(
        UpdateUserRequest request,
        CancellationToken cancellationToken = default)
    {
        var input = new UpdateUserInput(
            request.Id,
            request.Email,
            request.EmailConfirmed,
            request.IsActive);

        return _directory.UpdateAsync(input, cancellationToken);
    }

    public Task<Result<UserDto>> ChangeRolesAsync(
        ChangeUserRolesRequest request,
        CancellationToken cancellationToken = default)
    {
        return _directory.ChangeRolesAsync(request.Id, request.Roles, cancellationToken);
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
using ${ns}.Application.Modules.Users.DTOs;
using ${ns}.Application.Modules.Users.Interfaces;

namespace ${ns}.API.Controllers;

[ApiController]
[Authorize]
public sealed class UsersController : ApiControllerBase
{
    private readonly IUsersService _usersService;

    public UsersController(IUsersService usersService)
    {
        _usersService = usersService;
    }

    [HasPermission(PermissionConstants.UsersView)]
    [HttpPost(Router.Users.Search)]
    public async Task<IActionResult> Search(
        [FromBody] SearchUsersRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _usersService.SearchAsync(request, cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersView)]
    [HttpGet(Router.Users.ById)]
    public async Task<IActionResult> GetById(Guid id, CancellationToken cancellationToken)
    {
        var result = await _usersService.GetByIdAsync(id, cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPost(Router.Users.Create)]
    public async Task<IActionResult> Create(
        [FromBody] CreateUserRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _usersService.CreateAsync(request, cancellationToken);
        return ToCreatedResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPut(Router.Users.Update)]
    public async Task<IActionResult> Update(
        Guid id,
        [FromBody] UpdateUserRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _usersService.UpdateAsync(request with { Id = id }, cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPut(Router.Users.ChangeRoles)]
    public async Task<IActionResult> ChangeRoles(
        Guid id,
        [FromBody] ChangeUserRolesRequest request,
        CancellationToken cancellationToken)
    {
        var result = await _usersService.ChangeRolesAsync(request with { Id = id }, cancellationToken);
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
using ${ns}.Application.Features.Users.Commands.ChangeRoles;
using ${ns}.Application.Features.Users.Commands.Create;
using ${ns}.Application.Features.Users.Queries.GetById;
using ${ns}.Application.Features.Users.Queries.Search;
using ${ns}.Application.Features.Users.Commands.Update;

namespace ${ns}.API.Controllers;

[ApiController]
[Authorize]
public sealed class UsersController : ApiControllerBase
{
    private readonly ISender _sender;

    public UsersController(ISender sender)
    {
        _sender = sender;
    }

    [HasPermission(PermissionConstants.UsersView)]
    [HttpPost(Router.Users.Search)]
    public async Task<IActionResult> Search(
        [FromBody] SearchUsersQuery query,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(query, cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersView)]
    [HttpGet(Router.Users.ById)]
    public async Task<IActionResult> GetById(Guid id, CancellationToken cancellationToken)
    {
        var result = await _sender.Send(new GetUserByIdQuery(id), cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPost(Router.Users.Create)]
    public async Task<IActionResult> Create(
        [FromBody] CreateUserCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command, cancellationToken);
        return ToCreatedResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPut(Router.Users.Update)]
    public async Task<IActionResult> Update(
        Guid id,
        [FromBody] UpdateUserCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command with { Id = id }, cancellationToken);
        return ToActionResult(result);
    }

    [HasPermission(PermissionConstants.UsersManage)]
    [HttpPut(Router.Users.ChangeRoles)]
    public async Task<IActionResult> ChangeRoles(
        Guid id,
        [FromBody] ChangeUserRolesCommand command,
        CancellationToken cancellationToken)
    {
        var result = await _sender.Send(command with { Id = id }, cancellationToken);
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
using ${ns}.Application.Modules.Users.DTOs;
using ${ns}.Application.Modules.Users.Interfaces;

namespace ${ns}.API.Endpoints.Users;

public static class UserEndpoints
{
    public static IEndpointRouteBuilder MapUserEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Users.Search, async (
            SearchUsersRequest request,
            IUsersService usersService,
            CancellationToken cancellationToken) =>
        {
            var result = await usersService.SearchAsync(request, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersView)
        .WithTags("Users");

        app.MapGet(Router.Users.ById, async (
            Guid id,
            IUsersService usersService,
            CancellationToken cancellationToken) =>
        {
            var result = await usersService.GetByIdAsync(id, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.NotFound(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersView)
        .WithTags("Users");

        app.MapPost(Router.Users.Create, async (
            CreateUserRequest request,
            IUsersService usersService,
            CancellationToken cancellationToken) =>
        {
            var result = await usersService.CreateAsync(request, cancellationToken);
            return result.IsSuccess
                ? Results.Created($"{Router.Users.Root}/{result.Value.Id}", result.Value)
                : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

        app.MapPut(Router.Users.Update, async (
            Guid id,
            UpdateUserRequest request,
            IUsersService usersService,
            CancellationToken cancellationToken) =>
        {
            var result = await usersService.UpdateAsync(request with { Id = id }, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

        app.MapPut(Router.Users.ChangeRoles, async (
            Guid id,
            ChangeUserRolesRequest request,
            IUsersService usersService,
            CancellationToken cancellationToken) =>
        {
            var result = await usersService.ChangeRolesAsync(request with { Id = id }, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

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
using ${ns}.Application.Features.Users.Commands.ChangeRoles;
using ${ns}.Application.Features.Users.Commands.Create;
using ${ns}.Application.Features.Users.Commands.Update;
using ${ns}.Application.Features.Users.Queries.GetById;
using ${ns}.Application.Features.Users.Queries.Search;

namespace ${ns}.API.Endpoints.Users;

public static class UserEndpoints
{
    public static IEndpointRouteBuilder MapUserEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Users.Search, async (
            SearchUsersQuery query,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(query, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersView)
        .WithTags("Users");

        app.MapGet(Router.Users.ById, async (
            Guid id,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(new GetUserByIdQuery(id), cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.NotFound(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersView)
        .WithTags("Users");

        app.MapPost(Router.Users.Create, async (
            CreateUserCommand command,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(command, cancellationToken);
            return result.IsSuccess
                ? Results.Created($"{Router.Users.Root}/{result.Value.Id}", result.Value)
                : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

        app.MapPut(Router.Users.Update, async (
            Guid id,
            UpdateUserCommand command,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(command with { Id = id }, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

        app.MapPut(Router.Users.ChangeRoles, async (
            Guid id,
            ChangeUserRolesCommand command,
            ISender sender,
            CancellationToken cancellationToken) =>
        {
            var result = await sender.Send(command with { Id = id }, cancellationToken);
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
        .RequireAuthorization(PermissionPolicyProvider.PolicyPrefix + PermissionConstants.UsersManage)
        .WithTags("Users");

        return app;
    }
}
`;
}

function renderUserDirectoryImplementation(ns, dtoNamespace = `${ns}.Application.Features.Users.DTOs`) {
  return `using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using ${ns}.Application.Abstractions.Identity;
using ${ns}.Application.Common.Models;
using ${ns}.Application.Common.Results;
using ${dtoNamespace};
using ${ns}.Infrastructure.Identity.Entities;

namespace ${ns}.Infrastructure.Identity.Services;

public sealed class UserDirectory : IUserDirectory
{
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly RoleManager<ApplicationRole> _roleManager;

    public UserDirectory(
        UserManager<ApplicationUser> userManager,
        RoleManager<ApplicationRole> roleManager)
    {
        _userManager = userManager;
        _roleManager = roleManager;
    }

    public async Task<PaginationResult<UserDto>> SearchAsync(
        UserSearchCriteria criteria,
        CancellationToken cancellationToken = default)
    {
        var query = _userManager.Users.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(criteria.SearchTerm))
        {
            var term = criteria.SearchTerm.Trim();
            query = query.Where(user =>
                (user.UserName != null && EF.Functions.Like(user.UserName, $"%{term}%")) ||
                (user.Email != null && EF.Functions.Like(user.Email, $"%{term}%")));
        }

        if (criteria.IsActive.HasValue)
        {
            var now = DateTimeOffset.UtcNow;
            query = criteria.IsActive.Value
                ? query.Where(user => user.LockoutEnd == null || user.LockoutEnd <= now)
                : query.Where(user => user.LockoutEnd != null && user.LockoutEnd > now);
        }

        query = query.OrderBy(user => user.UserName);

        var totalCount = await query.CountAsync(cancellationToken);
        var page = await query
            .Skip((criteria.Page - 1) * criteria.PageSize)
            .Take(criteria.PageSize)
            .ToListAsync(cancellationToken);

        var items = new List<UserDto>(page.Count);
        foreach (var user in page)
        {
            var roles = await _userManager.GetRolesAsync(user);
            if (!string.IsNullOrWhiteSpace(criteria.Role) &&
                !roles.Contains(criteria.Role))
            {
                continue;
            }

            items.Add(ToDto(user, roles));
        }

        return PaginationResult<UserDto>.Create(
            items,
            totalCount,
            criteria.Page,
            criteria.PageSize);
    }

    public async Task<UserDto?> GetByIdAsync(
        Guid userId,
        CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return null;
        }

        var roles = await _userManager.GetRolesAsync(user);
        return ToDto(user, roles);
    }

    public async Task<Result<UserDto>> CreateAsync(
        CreateUserInput input,
        CancellationToken cancellationToken = default)
    {
        var user = new ApplicationUser
        {
            UserName = input.UserName,
            Email = input.Email,
        };

        var created = await _userManager.CreateAsync(user, input.Password);
        if (!created.Succeeded)
        {
            return Result.Failure<UserDto>(ToError(created));
        }

        var rolesResult = await EnsureRolesAsync(user, input.Roles);
        if (rolesResult.IsFailure)
        {
            return Result.Failure<UserDto>(rolesResult.Error);
        }

        var roles = await _userManager.GetRolesAsync(user);
        return Result.Success(ToDto(user, roles));
    }

    public async Task<Result<UserDto>> UpdateAsync(
        UpdateUserInput input,
        CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByIdAsync(input.UserId.ToString());
        if (user is null)
        {
            return Result.Failure<UserDto>(
                Error.NotFound("User.NotFound", $"User '{input.UserId}' was not found."));
        }

        user.Email = input.Email;
        user.EmailConfirmed = input.EmailConfirmed;

        var updated = await _userManager.UpdateAsync(user);
        if (!updated.Succeeded)
        {
            return Result.Failure<UserDto>(ToError(updated));
        }

        var lockout = input.IsActive ? (DateTimeOffset?)null : DateTimeOffset.MaxValue;
        await _userManager.SetLockoutEndDateAsync(user, lockout);

        var roles = await _userManager.GetRolesAsync(user);
        return Result.Success(ToDto(user, roles));
    }

    public async Task<Result<UserDto>> ChangeRolesAsync(
        Guid userId,
        IReadOnlyList<string> roles,
        CancellationToken cancellationToken = default)
    {
        var user = await _userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return Result.Failure<UserDto>(
                Error.NotFound("User.NotFound", $"User '{userId}' was not found."));
        }

        var rolesResult = await EnsureRolesAsync(user, roles, replace: true);
        if (rolesResult.IsFailure)
        {
            return Result.Failure<UserDto>(rolesResult.Error);
        }

        var currentRoles = await _userManager.GetRolesAsync(user);
        return Result.Success(ToDto(user, currentRoles));
    }

    private async Task<Result> EnsureRolesAsync(
        ApplicationUser user,
        IReadOnlyList<string> roles,
        bool replace = false)
    {
        foreach (var role in roles.Distinct())
        {
            if (!await _roleManager.RoleExistsAsync(role))
            {
                return Result.Failure(
                    Error.Validation("User.UnknownRole", $"Role '{role}' does not exist."));
            }
        }

        if (replace)
        {
            var existing = await _userManager.GetRolesAsync(user);
            var toRemove = existing.Except(roles).ToArray();
            if (toRemove.Length > 0)
            {
                await _userManager.RemoveFromRolesAsync(user, toRemove);
            }
        }

        var current = await _userManager.GetRolesAsync(user);
        var toAdd = roles.Distinct().Except(current).ToArray();
        if (toAdd.Length > 0)
        {
            await _userManager.AddToRolesAsync(user, toAdd);
        }

        return Result.Success();
    }

    private static UserDto ToDto(ApplicationUser user, IEnumerable<string> roles)
    {
        var now = DateTimeOffset.UtcNow;
        var isActive = user.LockoutEnd is null || user.LockoutEnd <= now;

        return new UserDto
        {
            Id = user.Id,
            UserName = user.UserName ?? string.Empty,
            Email = user.Email ?? string.Empty,
            EmailConfirmed = user.EmailConfirmed,
            IsActive = isActive,
            LockoutEndUtc = user.LockoutEnd,
            Roles = roles.ToArray(),
        };
    }

    private static Error ToError(IdentityResult result)
    {
        var message = string.Join(
            " ",
            result.Errors.Select(error => error.Description));
        return Error.Validation("User.IdentityError", message);
    }
}
`;
}
