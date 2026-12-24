using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Hosting;
using __PASCAL_NAME__.Application.Common.Exceptions;
using __PASCAL_NAME__.Domain.Exceptions;

namespace __PASCAL_NAME__.API.Middleware;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private const string GenericErrorDetail = "An unexpected error occurred. Please try again later.";

    private readonly ILogger<GlobalExceptionHandler> _logger;
    private readonly IHostEnvironment _environment;

    public GlobalExceptionHandler(
        ILogger<GlobalExceptionHandler> logger,
        IHostEnvironment environment)
    {
        _logger = logger;
        _environment = environment;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        if (exception is ApplicationValidationException validationException)
        {
            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            await httpContext.Response.WriteAsJsonAsync(
                new
                {
                    title = "Validation failed",
                    status = StatusCodes.Status400BadRequest,
                    errors = validationException.Errors
                },
                cancellationToken);
            return true;
        }

        if (exception is DomainException domainException)
        {
            _logger.LogWarning(
                domainException,
                "Domain rule violation while processing {Method} {Path}",
                httpContext.Request.Method,
                httpContext.Request.Path);

            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            await httpContext.Response.WriteAsJsonAsync(
                new ProblemDetails
                {
                    Status = StatusCodes.Status400BadRequest,
                    Title = "Business rule violation",
                    Detail = domainException.Message,
                    Instance = httpContext.Request.Path
                },
                cancellationToken);
            return true;
        }

        if (exception is BadHttpRequestException badRequestException)
        {
            // Raised by the server for malformed or oversized request bodies.
            _logger.LogWarning(
                badRequestException,
                "Rejected request while processing {Method} {Path}",
                httpContext.Request.Method,
                httpContext.Request.Path);

            httpContext.Response.StatusCode = badRequestException.StatusCode;
            await httpContext.Response.WriteAsJsonAsync(
                new ProblemDetails
                {
                    Status = badRequestException.StatusCode,
                    Title = badRequestException.StatusCode == StatusCodes.Status413PayloadTooLarge
                        ? "The request body is too large"
                        : "The request could not be read",
                    Instance = httpContext.Request.Path
                },
                cancellationToken);
            return true;
        }

        _logger.LogError(
            exception,
            "Unhandled exception while processing {Method} {Path}",
            httpContext.Request.Method,
            httpContext.Request.Path);

        var problemDetails = new ProblemDetails
        {
            Status = StatusCodes.Status500InternalServerError,
            Title = "An unexpected error occurred",
            Detail = _environment.IsDevelopment()
                ? exception.Message
                : GenericErrorDetail,
            Instance = httpContext.Request.Path
        };
        problemDetails.Extensions["traceId"] = httpContext.TraceIdentifier;

        httpContext.Response.StatusCode = StatusCodes.Status500InternalServerError;
        await httpContext.Response.WriteAsJsonAsync(problemDetails, cancellationToken);

        return true;
    }
}
