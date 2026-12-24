import { getBackendFilePath } from '../../utils/project-paths.js';
import { isControllers, isDapperOnly, isMinimalApi, isServicesArchitecture } from './architecture.js';
import { upsertServiceRegistration } from './application-services.generator.js';
import { upsertInfrastructureRegistration } from './dapper-persistence.generator.js';
import {
  applicationDiPath,
  infrastructureDiPath,
  planDbSetUpdates,
  planRouterUpdate,
} from './clean-architecture.js';
import { usesIdentityAuth } from '../feature-profile.js';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  MAX_ALLOWED_UPLOAD_BYTES,
  isImageOnlyMediaConfig,
  planFilePolicyUpdates,
  renderFileUploadPolicy,
  resolveMaxUploadBytes,
} from './file-policy.js';
import { requireAuthorizationInSource } from './authorization.js';
import { planEndpointMapping, planEndpointResults } from './minimal-api.generator.js';
import { planWebFileFiles, planWebFileRegistryUpdates } from './web-files.generator.js';

export { DEFAULT_MAX_UPLOAD_BYTES, MAX_ALLOWED_UPLOAD_BYTES, resolveMaxUploadBytes, isImageOnlyMediaConfig };

/**
 * Plan the shared file-storage infrastructure. These files are only meant to be
 * created the first time a feature declares a file/image field, so every plan
 * uses `writeMode: 'ifMissing'` and will never overwrite existing code.
 *
 * @param {string} projectName - root namespace of the backend project
 * @param {object} [config]
 * @returns {{ relativePath: string, contents: string, writeMode: string }[]}
 */
export function planFileStorageInfrastructure(projectName, config = {}) {
  const ns = projectName;
  const servicesMode = isServicesArchitecture(config.architecture);
  const dapperOnly = isDapperOnly(config.orm);
  const presentation = config.presentation ?? config.manifest?.backend?.presentation ?? 'controllers';
  const minimalApiMode = isMinimalApi(presentation);
  const maxUploadBytes = resolveMaxUploadBytes(config);
  const imageOnly = isImageOnlyMediaConfig(config);

  const dtoNamespace = servicesMode
    ? `${ns}.Application.Modules.Files.DTOs`
    : `${ns}.Application.Features.Files.DTOs`;

  /** @param {string} contents */
  const infra = (projectFolder, segments, contents) => ({
    relativePath: getBackendFilePath(config, projectFolder, ...segments),
    contents,
    writeMode: 'ifMissing',
  });

  const files = [
    infra('Domain', ['Entities', 'StoredFile.cs'], renderStoredFileEntity(ns)),
    infra('Application', ['Abstractions', 'Storage', 'IFileStorageService.cs'], renderStorageAbstraction(ns)),
    infra(
      'Application',
      ['Abstractions', 'Storage', 'FileUploadPolicy.cs'],
      renderFileUploadPolicy(ns, { maxUploadBytes, imageOnly }),
    ),
    infra('Infrastructure', ['Services', 'LocalFileStorageService.cs'], renderLocalStorageService(ns)),
    infra('Infrastructure', ['Services', 'FileStorageRegistration.cs'], renderStorageRegistration(ns)),
  ];

  if (dapperOnly) {
    files.push(
      infra('Application', ['Abstractions', 'Persistence', 'IFilesRepository.cs'], renderFilesRepositoryInterface(ns)),
      infra('Infrastructure', ['Persistence', 'Repositories', 'FilesRepository.cs'], renderFilesRepository(ns, config.database)),
    );
  } else {
    files.push(
      infra('Infrastructure', ['Persistence', 'Configurations', 'StoredFileConfiguration.cs'], renderStoredFileConfiguration(ns)),
    );
  }

  if (servicesMode) {
    files.push(
      infra('Application', ['Modules', 'Files', 'DTOs', 'StoredFileDto.cs'], renderStoredFileDto(dtoNamespace)),
      infra('Application', ['Modules', 'Files', 'DTOs', 'FileDownload.cs'], renderFileDownload(dtoNamespace)),
      infra('Application', ['Modules', 'Files', 'Interfaces', 'IFilesService.cs'], renderFilesServiceInterface(ns)),
      infra('Application', ['Modules', 'Files', 'Services', 'FilesService.cs'], renderFilesService(ns, dapperOnly)),
    );
  } else {
    files.push(
      infra('Application', ['Features', 'Files', 'DTOs', 'StoredFileDto.cs'], renderStoredFileDto(dtoNamespace)),
      infra('Application', ['Features', 'Files', 'DTOs', 'FileDownload.cs'], renderFileDownload(dtoNamespace)),
      infra('Application', ['Features', 'Files', 'Commands', 'Upload', 'UploadFileCommand.cs'], renderUploadCommand(ns)),
      infra('Application', ['Features', 'Files', 'Commands', 'Upload', 'UploadFileCommandHandler.cs'], renderUploadHandler(ns, dapperOnly)),
      infra('Application', ['Features', 'Files', 'Queries', 'Download', 'DownloadFileQuery.cs'], renderDownloadQuery(ns)),
      infra('Application', ['Features', 'Files', 'Queries', 'Download', 'DownloadFileQueryHandler.cs'], renderDownloadHandler(ns, dapperOnly)),
    );
  }

  if (minimalApiMode) {
    files.push(planEndpointResults(config));
  }
  if (minimalApiMode || presentation === 'controllers') {
    files.push({ ...planFileEndpointFile(ns, config), writeMode: 'ifMissing' });
  } else {
    files.push(...planWebFileFiles(ns, config).map((file) => ({ ...file, writeMode: 'ifMissing' })));
  }

  return files;
}

/**
 * The API controller or Minimal API endpoint file that serves uploads and downloads.
 * @param {string} ns
 * @param {object} config
 */
function planFileEndpointFile(ns, config) {
  const servicesMode = isServicesArchitecture(config.architecture);
  const options = { servicesMode, authEnabled: usesIdentityAuth(config) };
  return isMinimalApi(config.presentation)
    ? {
        relativePath: getBackendFilePath(config, 'API', 'Endpoints', 'Files', 'FilesEndpoints.cs'),
        contents: renderFilesMinimalEndpoints(ns, options),
      }
    : {
        relativePath: getBackendFilePath(config, 'API', 'Controllers', 'FilesController.cs'),
        contents: renderFilesController(ns, options),
      };
}

/**
 * Updates required by every feature with media fields, including those added after the
 * storage infrastructure exists: extend the upload limits, and close file endpoints that
 * were generated before the project had authentication.
 *
 * @param {object} config
 */
export function planFileFeatureUpdates(config) {
  const updates = planFilePolicyUpdates(config);
  if (!usesIdentityAuth(config)) {
    return updates;
  }

  const ns = config.projectName;
  const isApi = isMinimalApi(config.presentation) || isControllers(config.presentation);
  const endpoints = isApi
    ? [planFileEndpointFile(ns, config)]
    : planWebFileFiles(ns, config).filter((file) => file.isEndpoint);
  for (const { relativePath, contents } of endpoints) {
    updates.push({
      relativePath,
      update: (existing) => (existing?.trim() ? requireAuthorizationInSource(existing) : contents),
    });
  }
  return updates;
}

/**
 * @param {object} config
 */
export function planFileStorageRegistry(config) {
  const ns = config.projectName;
  const presentation = config.presentation ?? config.manifest?.backend?.presentation ?? 'controllers';
  const minimalApiMode = isMinimalApi(presentation);

  /** @type {{ relativePath: string, update: (existing: string) => string }[]} */
  const updates = [];

  if (presentation === 'controllers' || minimalApiMode) {
    updates.push(planRouterUpdate(config, ns, 'Files', 'Files', [
      { name: 'Upload' },
      { name: 'Download', suffix: '/{id:guid}' },
    ]));
  }

  if (!isDapperOnly(config.orm)) {
    updates.push(...planDbSetUpdates(config, ns, 'StoredFile', 'StoredFiles'));
  }

  updates.push({
    relativePath: infrastructureDiPath(config),
    update: (existing) =>
      upsertInfrastructureRegistration(
        existing,
        ns,
        `using ${ns}.Infrastructure.Services;`,
        '',
        '        services.AddFileStorage();',
      ),
  });

  if (isServicesArchitecture(config.architecture)) {
    updates.push({
      relativePath: applicationDiPath(config),
      update: (existing) => upsertServiceRegistration(existing, ns, 'Files', 'Files'),
    });
  }

  if (isDapperOnly(config.orm)) {
    updates.push({
      relativePath: infrastructureDiPath(config),
      update: (existing) =>
        upsertInfrastructureRegistration(
          existing,
          ns,
          `using ${ns}.Application.Abstractions.Persistence;`,
          `using ${ns}.Infrastructure.Persistence.Repositories;`,
          '        services.AddScoped<IFilesRepository, FilesRepository>();',
        ),
    });
  }

  if (minimalApiMode) {
    updates.push(planEndpointMapping(config, `${ns}.API.Endpoints.Files`, 'MapFilesEndpoints'));
  } else if (presentation !== 'controllers') {
    updates.push(...planWebFileRegistryUpdates(config));
  }

  return updates;
}

/**
 * @param {string} ns
 */
function renderStoredFileEntity(ns) {
  return `using ${ns}.Domain.Common;

namespace ${ns}.Domain.Entities;

public sealed class StoredFile : BaseEntity
{
    public string FileName { get; set; } = string.Empty;

    public string ContentType { get; set; } = string.Empty;

    public long Size { get; set; }

    public string StoragePath { get; set; } = string.Empty;
}
`;
}

/**
 * @param {string} ns
 */
function renderStorageAbstraction(ns) {
  return `namespace ${ns}.Application.Abstractions.Storage;

public interface IFileStorageService
{
    Task<StoredFileResult> SaveAsync(
        Stream content,
        string fileName,
        string contentType,
        CancellationToken cancellationToken);

    Task<Stream?> OpenReadAsync(string storagePath, CancellationToken cancellationToken);

    Task DeleteAsync(string storagePath, CancellationToken cancellationToken);
}

public sealed record StoredFileResult(string StoragePath, long Size);
`;
}

/**
 * @param {string} dtoNamespace
 */
function renderStoredFileDto(dtoNamespace) {
  return `namespace ${dtoNamespace};

public sealed record StoredFileDto
{
    public Guid Id { get; init; }

    public string FileName { get; init; } = string.Empty;

    public string ContentType { get; init; } = string.Empty;

    public long Size { get; init; }
}
`;
}

/**
 * @param {string} ns
 */
function renderUploadCommand(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Files.DTOs;

namespace ${ns}.Application.Features.Files.Commands.Upload;

public sealed record UploadFileCommand(
    Stream Content,
    string FileName,
    string ContentType,
    long Length) : IRequest<Result<StoredFileDto>>;
`;
}

/**
 * @param {string} ns
 * @param {boolean} [dapperOnly]
 */
function renderUploadHandler(ns, dapperOnly = false) {
  const persistField = dapperOnly
    ? '    private readonly IFilesRepository _files;'
    : '    private readonly IApplicationDbContext _dbContext;';
  const persistParam = dapperOnly
    ? 'IFilesRepository files'
    : 'IApplicationDbContext dbContext';
  const persistAssign = dapperOnly
    ? '        _files = files;'
    : '        _dbContext = dbContext;';
  const persistCall = dapperOnly
    ? '        await _files.InsertAsync(entity, cancellationToken);'
    : '        _dbContext.StoredFiles.Add(entity);\n        await _dbContext.SaveChangesAsync(cancellationToken);';

  return `using MediatR;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Files.DTOs;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Features.Files.Commands.Upload;

public sealed class UploadFileCommandHandler
    : IRequestHandler<UploadFileCommand, Result<StoredFileDto>>
{
${persistField}
    private readonly IFileStorageService _storage;

    public UploadFileCommandHandler(
        ${persistParam},
        IFileStorageService storage)
    {
${persistAssign}
        _storage = storage;
    }

    public async Task<Result<StoredFileDto>> Handle(
        UploadFileCommand request,
        CancellationToken cancellationToken)
    {
        var validation = await FileUploadPolicy.ValidateAsync(
            request.Content,
            request.FileName,
            request.ContentType,
            request.Length,
            cancellationToken);
        if (validation.IsFailure)
        {
            return Result.Failure<StoredFileDto>(validation.Error);
        }

        var validated = validation.Value;
        var saved = await _storage.SaveAsync(
            request.Content,
            validated.SafeFileName,
            validated.CanonicalContentType,
            cancellationToken);

        var entity = new StoredFile
        {
            FileName = validated.SafeFileName,
            ContentType = validated.CanonicalContentType,
            Size = saved.Size,
            StoragePath = saved.StoragePath,
        };

${persistCall}

        var dto = new StoredFileDto
        {
            Id = entity.Id,
            FileName = entity.FileName,
            ContentType = entity.ContentType,
            Size = entity.Size,
        };

        return Result.Success(dto);
    }
}
`;
}

/**
 * @param {string} dtoNamespace
 */
function renderFileDownload(dtoNamespace) {
  return `namespace ${dtoNamespace};

public sealed record FileDownload(Stream Content, string FileName, string ContentType);
`;
}

/**
 * @param {string} ns
 */
function renderDownloadQuery(ns) {
  return `using MediatR;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Files.DTOs;

namespace ${ns}.Application.Features.Files.Queries.Download;

public sealed record DownloadFileQuery(Guid Id) : IRequest<Result<FileDownload>>;
`;
}

/**
 * @param {boolean} dapperOnly
 * @param {string} id
 */
function renderDownloadBody(dapperOnly, id) {
  const load = dapperOnly
    ? `await _files.GetByIdAsync(${id}, cancellationToken)`
    : `await _dbContext.StoredFiles
            .AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == ${id}, cancellationToken)`;
  return `        var file = ${load};
        var content = file is null
            ? null
            : await _storage.OpenReadAsync(file.StoragePath, cancellationToken);
        if (file is null || content is null)
        {
            return Result.Failure<FileDownload>(
                Error.NotFound("File.NotFound", $"File '{${id}}' was not found."));
        }

        return Result.Success(new FileDownload(content, file.FileName, file.ContentType));`;
}

/**
 * @param {string} ns
 * @param {boolean} dapperOnly
 */
function renderDownloadHandler(ns, dapperOnly) {
  const type = dapperOnly ? 'IFilesRepository' : 'IApplicationDbContext';
  const name = dapperOnly ? 'files' : 'dbContext';

  return `using MediatR;
${dapperOnly ? '' : 'using Microsoft.EntityFrameworkCore;\n'}using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Features.Files.DTOs;

namespace ${ns}.Application.Features.Files.Queries.Download;

public sealed class DownloadFileQueryHandler
    : IRequestHandler<DownloadFileQuery, Result<FileDownload>>
{
    private readonly ${type} _${name};
    private readonly IFileStorageService _storage;

    public DownloadFileQueryHandler(${type} ${name}, IFileStorageService storage)
    {
        _${name} = ${name};
        _storage = storage;
    }

    public async Task<Result<FileDownload>> Handle(
        DownloadFileQuery request,
        CancellationToken cancellationToken)
    {
${renderDownloadBody(dapperOnly, 'request.Id')}
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderLocalStorageService(ns) {
  return `using System.Text.RegularExpressions;
using ${ns}.Application.Abstractions.Storage;

namespace ${ns}.Infrastructure.Services;

public sealed class LocalFileStorageService : IFileStorageService
{
    private static readonly Regex SafeExtensionPattern = new(@"^\\.[a-z0-9]{1,10}$", RegexOptions.Compiled);
    private readonly string _root;

    public LocalFileStorageService()
        : this(Path.Combine(Directory.GetCurrentDirectory(), "App_Data", "uploads"))
    {
    }

    public LocalFileStorageService(string rootPath)
    {
        if (string.IsNullOrWhiteSpace(rootPath))
        {
            throw new ArgumentException("Storage root path is required.", nameof(rootPath));
        }

        _root = Path.GetFullPath(rootPath);
        Directory.CreateDirectory(_root);
    }

    public string ResolveSafePath(string storagePath)
    {
        if (string.IsNullOrWhiteSpace(storagePath))
        {
            throw new ArgumentException("Storage path is required.", nameof(storagePath));
        }

        if (storagePath.IndexOf('\\0') >= 0)
        {
            throw new UnauthorizedAccessException("Storage path contains invalid characters.");
        }

        if (Path.IsPathRooted(storagePath) ||
            storagePath.StartsWith('/') ||
            storagePath.StartsWith('\\\\') ||
            (storagePath.Length >= 2 && storagePath[1] == ':'))
        {
            throw new UnauthorizedAccessException("Rooted storage paths are not allowed.");
        }

        var segments = storagePath.Split(new[] { '/', '\\\\' }, StringSplitOptions.None);
        foreach (var segment in segments)
        {
            if (string.IsNullOrEmpty(segment) || segment == "." || segment == "..")
            {
                throw new UnauthorizedAccessException("Path traversal segments are not allowed.");
            }
        }

        var combined = Path.Combine(_root, Path.Combine(segments));
        var fullPath = Path.GetFullPath(combined);
        var rootWithSeparator = _root.EndsWith(Path.DirectorySeparatorChar)
            ? _root
            : _root + Path.DirectorySeparatorChar;
        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;

        if (!fullPath.StartsWith(rootWithSeparator, comparison))
        {
            throw new UnauthorizedAccessException("Storage path resolves outside the configured storage root.");
        }

        return fullPath;
    }

    public async Task<StoredFileResult> SaveAsync(
        Stream content,
        string fileName,
        string contentType,
        CancellationToken cancellationToken)
    {
        var rawExt = Path.GetExtension(Path.GetFileName(fileName ?? string.Empty)).ToLowerInvariant();
        var safeExt = SafeExtensionPattern.IsMatch(rawExt) ? rawExt : string.Empty;
        var safeName = $"{Guid.NewGuid():N}{safeExt}";
        var fullPath = ResolveSafePath(safeName);

        long totalBytes = 0;
        try
        {
            await using var target = new FileStream(
                fullPath,
                FileMode.CreateNew,
                FileAccess.Write,
                FileShare.None,
                bufferSize: 81920,
                useAsync: true);

            var buffer = new byte[81920];
            int bytesRead;
            while ((bytesRead = await content.ReadAsync(buffer.AsMemory(0, buffer.Length), cancellationToken)) > 0)
            {
                totalBytes += bytesRead;
                if (totalBytes > FileUploadPolicy.MaxUploadBytes)
                {
                    throw new InvalidOperationException(
                        $"Upload exceeds the maximum allowed size of {FileUploadPolicy.MaxUploadBytes} bytes.");
                }

                await target.WriteAsync(buffer.AsMemory(0, bytesRead), cancellationToken);
            }
        }
        catch
        {
            if (File.Exists(fullPath))
            {
                File.Delete(fullPath);
            }

            throw;
        }

        return new StoredFileResult(safeName, totalBytes);
    }

    public Task<Stream?> OpenReadAsync(string storagePath, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var fullPath = ResolveSafePath(storagePath);
        if (!File.Exists(fullPath))
        {
            return Task.FromResult<Stream?>(null);
        }

        Stream stream = File.OpenRead(fullPath);
        return Task.FromResult<Stream?>(stream);
    }

    public Task DeleteAsync(string storagePath, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var fullPath = ResolveSafePath(storagePath);
        if (File.Exists(fullPath))
        {
            File.Delete(fullPath);
        }

        return Task.CompletedTask;
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderStorageRegistration(ns) {
  return `using Microsoft.Extensions.DependencyInjection;
using ${ns}.Application.Abstractions.Storage;

namespace ${ns}.Infrastructure.Services;

public static class FileStorageRegistration
{
    public static IServiceCollection AddFileStorage(this IServiceCollection services)
    {
        services.AddScoped<IFileStorageService, LocalFileStorageService>();
        return services;
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderStoredFileConfiguration(ns) {
  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class StoredFileConfiguration : IEntityTypeConfiguration<StoredFile>
{
    public void Configure(EntityTypeBuilder<StoredFile> builder)
    {
        builder.ToTable("Files");
        builder.HasKey(entity => entity.Id);

        builder.Property(entity => entity.FileName)
            .IsRequired()
            .HasMaxLength(260);

        builder.Property(entity => entity.ContentType)
            .IsRequired()
            .HasMaxLength(128);

        builder.Property(entity => entity.StoragePath)
            .IsRequired()
            .HasMaxLength(512);
    }
}
`;
}

/**
 * Response hardening for stored files. Uploaded bytes are untrusted: only raster images are
 * shown inline, everything else downloads, and nothing may be sniffed or run as a document.
 *
 * @param {string} target C# expression of the header dictionary
 * @param {string} indent
 */
export function renderFileResponseHeaders(target, indent) {
  return [
    ['X-Content-Type-Options', 'nosniff'],
    ['Content-Security-Policy', "default-src 'none'; sandbox"],
    ['Cache-Control', 'private, max-age=3600'],
  ]
    .map(([name, value]) => `${indent}${target}["${name}"] = "${value}";`)
    .join('\n');
}

/**
 * @param {string} ns
 * @param {{ servicesMode?: boolean, authEnabled?: boolean }} [options]
 */
function renderFilesController(ns, { servicesMode = false, authEnabled = false } = {}) {
  const usings = [
    'using Microsoft.AspNetCore.Http;',
    'using Microsoft.AspNetCore.Mvc;',
    `using ${ns}.API.Contracts;`,
    `using ${ns}.Application.Abstractions.Storage;`,
    ...(authEnabled ? ['using Microsoft.AspNetCore.Authorization;'] : []),
    ...(servicesMode
      ? [`using ${ns}.Application.Modules.Files.Interfaces;`]
      : [
          'using MediatR;',
          `using ${ns}.Application.Features.Files.Commands.Upload;`,
          `using ${ns}.Application.Features.Files.Queries.Download;`,
        ]),
  ];
  const type = servicesMode ? 'IFilesService' : 'ISender';
  const name = servicesMode ? 'service' : 'sender';
  const upload = servicesMode
    ? `_service.UploadAsync(
            stream,
            file.FileName,
            file.ContentType,
            file.Length,
            cancellationToken)`
    : `_sender.Send(
            new UploadFileCommand(stream, file.FileName, file.ContentType, file.Length),
            cancellationToken)`;
  const download = servicesMode
    ? '_service.DownloadAsync(id, cancellationToken)'
    : '_sender.Send(new DownloadFileQuery(id), cancellationToken)';

  return `${usings.join('\n')}

namespace ${ns}.API.Controllers;

${authEnabled ? '[Authorize]\n' : ''}[ApiController]
public sealed class FilesController : ApiControllerBase
{
    private readonly ${type} _${name};

    public FilesController(${type} ${name})
    {
        _${name} = ${name};
    }

    [HttpPost(Router.Files.Upload)]
    [RequestSizeLimit(FileUploadPolicy.MaxRequestBytes)]
    public async Task<IActionResult> Upload(
        IFormFile file,
        CancellationToken cancellationToken)
    {
        await using var stream = file.OpenReadStream();
        var result = await ${upload};
        return ToActionResult(result);
    }

    [HttpGet(Router.Files.Download)]
    public async Task<IActionResult> Download(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${download};
        if (result.IsFailure)
        {
            return ToActionResult(result);
        }

        var file = result.Value;
${renderFileResponseHeaders('Response.Headers', '        ')}
        return file.ContentType.StartsWith("image/", StringComparison.Ordinal)
            ? File(file.Content, file.ContentType, enableRangeProcessing: true)
            : File(file.Content, file.ContentType, file.FileName, enableRangeProcessing: true);
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderFilesServiceInterface(ns) {
  return `using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Files.DTOs;

namespace ${ns}.Application.Modules.Files.Interfaces;

public interface IFilesService
{
    Task<Result<StoredFileDto>> UploadAsync(
        Stream content,
        string fileName,
        string contentType,
        long length,
        CancellationToken cancellationToken);

    Task<Result<FileDownload>> DownloadAsync(Guid id, CancellationToken cancellationToken);
}
`;
}

/**
 * @param {string} ns
 * @param {boolean} [dapperOnly]
 */
function renderFilesService(ns, dapperOnly = false) {
  const persistField = dapperOnly
    ? '    private readonly IFilesRepository _files;'
    : '    private readonly IApplicationDbContext _dbContext;';
  const persistParam = dapperOnly
    ? 'IFilesRepository files'
    : 'IApplicationDbContext dbContext';
  const persistAssign = dapperOnly
    ? '        _files = files;'
    : '        _dbContext = dbContext;';
  const persistCall = dapperOnly
    ? '        await _files.InsertAsync(entity, cancellationToken);'
    : '        _dbContext.StoredFiles.Add(entity);\n        await _dbContext.SaveChangesAsync(cancellationToken);';

  return `${dapperOnly ? '' : 'using Microsoft.EntityFrameworkCore;\n'}using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Common.Results;
using ${ns}.Application.Modules.Files.DTOs;
using ${ns}.Application.Modules.Files.Interfaces;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Modules.Files.Services;

public sealed class FilesService : IFilesService
{
${persistField}
    private readonly IFileStorageService _storage;

    public FilesService(${persistParam}, IFileStorageService storage)
    {
${persistAssign}
        _storage = storage;
    }

    public async Task<Result<StoredFileDto>> UploadAsync(
        Stream content,
        string fileName,
        string contentType,
        long length,
        CancellationToken cancellationToken)
    {
        var validation = await FileUploadPolicy.ValidateAsync(
            content,
            fileName,
            contentType,
            length,
            cancellationToken);
        if (validation.IsFailure)
        {
            return Result.Failure<StoredFileDto>(validation.Error);
        }

        var validated = validation.Value;
        var saved = await _storage.SaveAsync(
            content,
            validated.SafeFileName,
            validated.CanonicalContentType,
            cancellationToken);

        var entity = new StoredFile
        {
            FileName = validated.SafeFileName,
            ContentType = validated.CanonicalContentType,
            Size = saved.Size,
            StoragePath = saved.StoragePath,
        };

${persistCall}

        var dto = new StoredFileDto
        {
            Id = entity.Id,
            FileName = entity.FileName,
            ContentType = entity.ContentType,
            Size = entity.Size,
        };

        return Result.Success(dto);
    }

    public async Task<Result<FileDownload>> DownloadAsync(Guid id, CancellationToken cancellationToken)
    {
${renderDownloadBody(dapperOnly, 'id')}
    }
}
`;
}

/**
 * @param {string} ns
 * @param {{ servicesMode?: boolean, authEnabled?: boolean }} [options]
 */
function renderFilesMinimalEndpoints(ns, { servicesMode = false, authEnabled = false } = {}) {
  const usings = [
    'using Microsoft.AspNetCore.Builder;',
    'using Microsoft.AspNetCore.Http;',
    'using Microsoft.AspNetCore.Mvc;',
    'using Microsoft.AspNetCore.Routing;',
    `using ${ns}.API.Contracts;`,
    `using ${ns}.Application.Abstractions.Storage;`,
    ...(servicesMode
      ? [`using ${ns}.Application.Modules.Files.Interfaces;`]
      : [
          'using MediatR;',
          `using ${ns}.Application.Features.Files.Commands.Upload;`,
          `using ${ns}.Application.Features.Files.Queries.Download;`,
        ]),
  ];

  const handler = servicesMode ? 'IFilesService service' : 'ISender sender';
  const upload = servicesMode
    ? `service.UploadAsync(
                stream,
                file.FileName,
                file.ContentType,
                file.Length,
                cancellationToken)`
    : `sender.Send(
                new UploadFileCommand(stream, file.FileName, file.ContentType, file.Length),
                cancellationToken)`;
  const download = servicesMode
    ? 'service.DownloadAsync(id, cancellationToken)'
    : 'sender.Send(new DownloadFileQuery(id), cancellationToken)';
  const authChain = authEnabled ? '\n            .RequireAuthorization()' : '';

  return `${usings.join('\n')}

namespace ${ns}.API.Endpoints.Files;

public static class FilesEndpoints
{
    public static IEndpointRouteBuilder MapFilesEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Files.Upload, async (
            IFormFile file,
            ${handler},
            CancellationToken cancellationToken) =>
        {
            await using var stream = file.OpenReadStream();
            var result = await ${upload};
            return result.IsSuccess
                ? Results.Ok(result.Value)
                : EndpointResults.Problem(result.Error);
        })
            // Called by API clients with a bearer token or a SameSite cookie, not by HTML forms.
            .DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(FileUploadPolicy.MaxRequestBytes))${authChain}
            .WithTags("Files")
            .WithName("UploadFile");

        app.MapGet(Router.Files.Download, async (
            Guid id,
            HttpResponse response,
            ${handler},
            CancellationToken cancellationToken) =>
        {
            var result = await ${download};
            if (result.IsFailure)
            {
                return EndpointResults.Problem(result.Error);
            }

            var file = result.Value;
${renderFileResponseHeaders('response.Headers', '            ')}
            var isImage = file.ContentType.StartsWith("image/", StringComparison.Ordinal);
            return Results.File(
                file.Content,
                file.ContentType,
                isImage ? null : file.FileName,
                enableRangeProcessing: true);
        })${authChain}
            .WithTags("Files")
            .WithName("DownloadFile");

        return app;
    }
}
`;
}

/**
 * @param {string} ns
 */
function renderFilesRepositoryInterface(ns) {
  return `using ${ns}.Domain.Entities;

namespace ${ns}.Application.Abstractions.Persistence;

public interface IFilesRepository
{
    Task InsertAsync(StoredFile entity, CancellationToken cancellationToken);

    Task<StoredFile?> GetByIdAsync(Guid id, CancellationToken cancellationToken);
}
`;
}

/**
 * @param {string} ns
 * @param {string} [database]
 */
function renderFilesRepository(ns, database = 'sqlserver') {
  const table = database === 'sqlserver' ? '[Files]' : '\\"Files\\"';
  const q = (name) => (database === 'sqlserver' ? `[${name}]` : `\\"${name}\\"`);
  const columns = ['Id', 'CreatedAtUtc', 'IsDeleted', 'RowVersion', 'FileName', 'ContentType', 'Size', 'StoragePath'];

  return `using Dapper;
using ${ns}.Application.Abstractions.Persistence;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Repositories;

public sealed class FilesRepository : IFilesRepository
{
    private readonly IDbConnectionFactory _connections;

    public FilesRepository(IDbConnectionFactory connections)
    {
        _connections = connections;
    }

    public async Task InsertAsync(StoredFile entity, CancellationToken cancellationToken)
    {
        entity.CreatedAtUtc = DateTime.UtcNow;
        entity.IsDeleted = false;
        entity.RowVersion = Guid.NewGuid().ToByteArray();
        using var connection = _connections.CreateConnection();
        await connection.ExecuteAsync(new CommandDefinition(
            "INSERT INTO ${table} (${columns.map(q).join(', ')}) VALUES (${columns.map((name) => `@${name}`).join(', ')})",
            entity,
            cancellationToken: cancellationToken));
    }

    public async Task<StoredFile?> GetByIdAsync(Guid id, CancellationToken cancellationToken)
    {
        using var connection = _connections.CreateConnection();
        return await connection.QuerySingleOrDefaultAsync<StoredFile>(new CommandDefinition(
            "SELECT ${columns.map(q).join(', ')} FROM ${table} WHERE ${q('Id')} = @Id AND ${q('IsDeleted')} = ${database === 'postgresql' ? 'FALSE' : '0'}",
            new { Id = id },
            cancellationToken: cancellationToken));
    }
}
`;
}
