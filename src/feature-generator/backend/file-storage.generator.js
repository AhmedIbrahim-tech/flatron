import { getBackendFilePath } from '../../utils/project-paths.js';
import { isDapperOnly, isMinimalApi, isServicesArchitecture } from './architecture.js';
import { upsertServiceRegistration } from './application-services.generator.js';
import { upsertInfrastructureRegistration } from './dapper-persistence.generator.js';
import {
  applicationDiPath,
  infrastructureDiPath,
  planDbSetUpdates,
  planRouterUpdate,
} from './clean-architecture.js';
import { usesIdentityAuth } from '../feature-profile.js';
import { groupFields } from '../fields/field-mappers.js';

export const DEFAULT_MAX_UPLOAD_BYTES = 10485760; // 10 MB safe default
export const MAX_ALLOWED_UPLOAD_BYTES = 52428800; // 50 MB hard ceiling

/**
 * Determine the maximum upload size in bytes from the feature's declared media
 * fields, falling back to DEFAULT_MAX_UPLOAD_BYTES and clamping to a safe ceiling.
 *
 * @param {object} [config]
 * @returns {number}
 */
export function resolveMaxUploadBytes(config = {}) {
  const media = groupFields(config.fields).media;
  const declared = media
    .map((field) => Number(field.maxSize))
    .filter((value) => Number.isFinite(value) && value > 0);

  if (declared.length === 0) {
    return DEFAULT_MAX_UPLOAD_BYTES;
  }

  return Math.min(Math.max(...declared), MAX_ALLOWED_UPLOAD_BYTES);
}

/**
 * Determine whether the generating feature only declares image media fields.
 *
 * @param {object} [config]
 * @returns {boolean}
 */
export function isImageOnlyMediaConfig(config = {}) {
  const media = groupFields(config.fields).media;
  return media.length > 0 && media.every((field) => field.kind === 'image');
}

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
  const authEnabled = usesIdentityAuth(config);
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
      infra('Application', ['Modules', 'Files', 'Interfaces', 'IFilesService.cs'], renderFilesServiceInterface(ns)),
      infra('Application', ['Modules', 'Files', 'Services', 'FilesService.cs'], renderFilesService(ns, dapperOnly)),
    );
  } else {
    files.push(
      infra('Application', ['Features', 'Files', 'DTOs', 'StoredFileDto.cs'], renderStoredFileDto(dtoNamespace)),
      infra('Application', ['Features', 'Files', 'Commands', 'Upload', 'UploadFileCommand.cs'], renderUploadCommand(ns)),
      infra('Application', ['Features', 'Files', 'Commands', 'Upload', 'UploadFileCommandHandler.cs'], renderUploadHandler(ns, dapperOnly)),
    );
  }

  if (minimalApiMode) {
    files.push(
      infra(
        'API',
        ['Endpoints', 'Files', 'FilesEndpoints.cs'],
        renderFilesMinimalEndpoints(ns, { servicesMode, authEnabled }),
      ),
    );
  } else if (presentation === 'controllers') {
    files.push(
      infra(
        'API',
        ['Controllers', 'FilesController.cs'],
        servicesMode
          ? renderFilesServiceController(ns, { authEnabled })
          : renderFilesController(ns, { authEnabled }),
      ),
    );
  }

  return files;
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
    updates.push(planRouterUpdate(config, ns, 'Files', 'Files', [{ name: 'Upload' }]));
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
    const programCsPath = getBackendFilePath(config, 'API', 'Program.cs');
    updates.push({
      relativePath: programCsPath,
      update: (existing) => {
        let content = existing;
        const usingLine = `using ${ns}.API.Endpoints.Files;`;
        if (!content.includes(usingLine)) {
          content = `${usingLine}\n${content}`;
        }
        const mapLine = 'app.MapFilesEndpoints();';
        if (!content.includes(mapLine)) {
          const runAnchor = /app\.Run\(\);/;
          if (runAnchor.test(content)) {
            content = content.replace(runAnchor, `${mapLine}\napp.Run();`);
          }
        }
        return content;
      },
    });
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
 * @param {string} ns
 * @param {{ maxUploadBytes: number, imageOnly: boolean }} options
 */
function renderFileUploadPolicy(ns, { maxUploadBytes, imageOnly }) {
  const allowedEntries = imageOnly
    ? [
        '        [".jpg"] = "image/jpeg",',
        '        [".jpeg"] = "image/jpeg",',
        '        [".png"] = "image/png",',
        '        [".gif"] = "image/gif",',
        '        [".webp"] = "image/webp",',
      ]
    : [
        '        [".jpg"] = "image/jpeg",',
        '        [".jpeg"] = "image/jpeg",',
        '        [".png"] = "image/png",',
        '        [".gif"] = "image/gif",',
        '        [".webp"] = "image/webp",',
        '        [".pdf"] = "application/pdf",',
        '        [".txt"] = "text/plain",',
        '        [".csv"] = "text/csv",',
        '        [".doc"] = "application/msword",',
        '        [".docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",',
        '        [".xls"] = "application/vnd.ms-excel",',
        '        [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",',
        '        [".zip"] = "application/zip",',
      ];

  return `using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Abstractions.Storage;

public sealed record ValidatedUpload(
    string SafeFileName,
    string Extension,
    string CanonicalContentType);

public static class FileUploadPolicy
{
    public const long MaxUploadBytes = ${maxUploadBytes}L;

    public static readonly IReadOnlyDictionary<string, string> AllowedExtensions =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
${allowedEntries.join('\n')}
        };

    public static async Task<Result<ValidatedUpload>> ValidateAsync(
        Stream content,
        string? rawFileName,
        string? claimedContentType,
        long claimedLength,
        CancellationToken cancellationToken)
    {
        if (content is null)
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation("Files.Empty", "A non-empty file is required."));
        }

        if (claimedLength <= 0)
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation("Files.Empty", "A non-empty file is required."));
        }

        if (claimedLength > MaxUploadBytes)
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation(
                    "Files.TooLarge",
                    $"File exceeds the maximum allowed size of {MaxUploadBytes} bytes."));
        }

        var safeFileName = SanitizeFileName(rawFileName);
        var extension = Path.GetExtension(safeFileName).ToLowerInvariant();
        if (string.IsNullOrEmpty(extension) || !AllowedExtensions.TryGetValue(extension, out var canonicalContentType))
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation(
                    "Files.UnsupportedType",
                    $"File extension '{extension}' is not allowed."));
        }

        var normalizedClaimedType = NormalizeContentType(claimedContentType);
        if (!string.IsNullOrEmpty(normalizedClaimedType) &&
            !string.Equals(normalizedClaimedType, canonicalContentType, StringComparison.OrdinalIgnoreCase) &&
            !string.Equals(normalizedClaimedType, "application/octet-stream", StringComparison.OrdinalIgnoreCase))
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation(
                    "Files.ContentTypeMismatch",
                    $"Content type '{normalizedClaimedType}' does not match file extension '{extension}'."));
        }

        if (content.CanSeek)
        {
            var originalPosition = content.Position;
            var header = new byte[16];
            var bytesRead = await content.ReadAsync(header.AsMemory(0, header.Length), cancellationToken);
            content.Position = originalPosition;

            if (bytesRead == 0)
            {
                return Result.Failure<ValidatedUpload>(
                    Error.Validation("Files.Empty", "A non-empty file is required."));
            }

            if (!MatchesSignature(extension, header.AsSpan(0, bytesRead)))
            {
                return Result.Failure<ValidatedUpload>(
                    Error.Validation(
                        "Files.InvalidSignature",
                        $"File content does not match the expected signature for '{extension}'."));
            }
        }

        return Result.Success(new ValidatedUpload(safeFileName, extension, canonicalContentType));
    }

    public static string SanitizeFileName(string? rawFileName)
    {
        var baseName = Path.GetFileName(rawFileName ?? string.Empty).Trim();
        var cleaned = new string(baseName
            .Where(ch => !char.IsControl(ch) && ch != '/' && ch != '\\\\' && ch != '\\0')
            .ToArray());

        if (string.IsNullOrWhiteSpace(cleaned))
        {
            return "file";
        }

        return cleaned.Length > 260 ? cleaned[..260] : cleaned;
    }

    private static string NormalizeContentType(string? contentType)
    {
        if (string.IsNullOrWhiteSpace(contentType))
        {
            return string.Empty;
        }

        var semi = contentType.IndexOf(';');
        return (semi >= 0 ? contentType[..semi] : contentType).Trim();
    }

    private static bool MatchesSignature(string extension, ReadOnlySpan<byte> header)
    {
        return extension switch
        {
            ".png" => header.Length >= 8 &&
                      header[0] == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47 &&
                      header[4] == 0x0D && header[5] == 0x0A && header[6] == 0x1A && header[7] == 0x0A,
            ".jpg" or ".jpeg" => header.Length >= 3 &&
                                 header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF,
            ".gif" => header.Length >= 6 &&
                      header[0] == 0x47 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x38 &&
                      (header[4] == 0x37 || header[4] == 0x39) && header[5] == 0x61,
            ".webp" => header.Length >= 12 &&
                       header[0] == 0x52 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x46 &&
                       header[8] == 0x57 && header[9] == 0x45 && header[10] == 0x42 && header[11] == 0x50,
            ".pdf" => header.Length >= 5 &&
                      header[0] == 0x25 && header[1] == 0x50 && header[2] == 0x44 && header[3] == 0x46 && header[4] == 0x2D,
            ".zip" or ".docx" or ".xlsx" => header.Length >= 4 &&
                                            header[0] == 0x50 && header[1] == 0x4B &&
                                            (header[2] == 0x03 || header[2] == 0x05 || header[2] == 0x07),
            ".doc" or ".xls" => header.Length >= 8 &&
                                header[0] == 0xD0 && header[1] == 0xCF && header[2] == 0x11 && header[3] == 0xE0 &&
                                header[4] == 0xA1 && header[5] == 0xB1 && header[6] == 0x1A && header[7] == 0xE1,
            ".txt" or ".csv" => !header.Contains((byte)0x00),
            _ => false,
        };
    }
}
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
 * @param {string} ns
 * @param {{ authEnabled?: boolean }} [options]
 */
function renderFilesController(ns, { authEnabled = false } = {}) {
  const authUsing = authEnabled ? 'using Microsoft.AspNetCore.Authorization;\n' : '';
  const authAttr = authEnabled ? '[Authorize]\n' : '';

  return `using MediatR;
${authUsing}using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Contracts;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Features.Files.Commands.Upload;

namespace ${ns}.API.Controllers;

${authAttr}[ApiController]
public sealed class FilesController : ApiControllerBase
{
    private readonly ISender _sender;

    public FilesController(ISender sender)
    {
        _sender = sender;
    }

    [HttpPost(Router.Files.Upload)]
    [RequestSizeLimit(FileUploadPolicy.MaxUploadBytes)]
    public async Task<IActionResult> Upload(
        IFormFile file,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0)
        {
            return BadRequest("A non-empty file is required.");
        }

        if (file.Length > FileUploadPolicy.MaxUploadBytes)
        {
            return BadRequest($"File exceeds the maximum allowed size of {FileUploadPolicy.MaxUploadBytes} bytes.");
        }

        await using var stream = file.OpenReadStream();
        var command = new UploadFileCommand(
            stream,
            file.FileName,
            file.ContentType,
            file.Length);

        var result = await _sender.Send(command, cancellationToken);
        return ToActionResult(result);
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

  return `using ${ns}.Application.Abstractions.Persistence;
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
}
`;
}

/**
 * @param {string} ns
 * @param {{ authEnabled?: boolean }} [options]
 */
function renderFilesServiceController(ns, { authEnabled = false } = {}) {
  const authUsing = authEnabled ? 'using Microsoft.AspNetCore.Authorization;\n' : '';
  const authAttr = authEnabled ? '[Authorize]\n' : '';

  return `${authUsing}using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using ${ns}.API.Contracts;
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Modules.Files.Interfaces;

namespace ${ns}.API.Controllers;

${authAttr}[ApiController]
public sealed class FilesController : ApiControllerBase
{
    private readonly IFilesService _service;

    public FilesController(IFilesService service)
    {
        _service = service;
    }

    [HttpPost(Router.Files.Upload)]
    [RequestSizeLimit(FileUploadPolicy.MaxUploadBytes)]
    public async Task<IActionResult> Upload(
        IFormFile file,
        CancellationToken cancellationToken)
    {
        if (file is null || file.Length == 0)
        {
            return BadRequest("A non-empty file is required.");
        }

        if (file.Length > FileUploadPolicy.MaxUploadBytes)
        {
            return BadRequest($"File exceeds the maximum allowed size of {FileUploadPolicy.MaxUploadBytes} bytes.");
        }

        await using var stream = file.OpenReadStream();
        var result = await _service.UploadAsync(
            stream,
            file.FileName,
            file.ContentType,
            file.Length,
            cancellationToken);
        return ToActionResult(result);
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
  ];

  if (servicesMode) {
    usings.push(`using ${ns}.Application.Modules.Files.Interfaces;`);
  } else {
    usings.push('using MediatR;');
    usings.push(`using ${ns}.Application.Features.Files.Commands.Upload;`);
  }

  const handlerParam = servicesMode ? 'IFilesService service' : 'ISender sender';
  const invokeBlock = servicesMode
    ? `            var result = await service.UploadAsync(
                stream,
                file.FileName,
                file.ContentType,
                file.Length,
                cancellationToken);`
    : `            var command = new UploadFileCommand(
                stream,
                file.FileName,
                file.ContentType,
                file.Length);
            var result = await sender.Send(command, cancellationToken);`;

  const authChain = authEnabled ? '\n            .RequireAuthorization()' : '';

  return `${usings.join('\n')}

namespace ${ns}.API.Endpoints.Files;

public static class FilesEndpoints
{
    public static IEndpointRouteBuilder MapFilesEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(Router.Files.Upload, async (
            IFormFile file,
            ${handlerParam},
            CancellationToken cancellationToken) =>
        {
            if (file is null || file.Length == 0)
            {
                return Results.BadRequest("A non-empty file is required.");
            }

            if (file.Length > FileUploadPolicy.MaxUploadBytes)
            {
                return Results.BadRequest($"File exceeds the maximum allowed size of {FileUploadPolicy.MaxUploadBytes} bytes.");
            }

            await using var stream = file.OpenReadStream();
${invokeBlock}
            return result.IsSuccess ? Results.Ok(result.Value) : Results.BadRequest(result.Error);
        })
            .DisableAntiforgery()
            .WithMetadata(new RequestSizeLimitAttribute(FileUploadPolicy.MaxUploadBytes))${authChain}
            .WithTags("Files")
            .WithName("UploadFile");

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
        cancellationToken.ThrowIfCancellationRequested();
        entity.CreatedAtUtc = DateTime.UtcNow;
        entity.IsDeleted = false;
        using var connection = _connections.CreateConnection();
        await connection.ExecuteAsync(
            $"INSERT INTO ${table} (${q('Id')}, ${q('CreatedAtUtc')}, ${q('IsDeleted')}, ${q('FileName')}, ${q('ContentType')}, ${q('Size')}, ${q('StoragePath')}) VALUES (@Id, @CreatedAtUtc, @IsDeleted, @FileName, @ContentType, @Size, @StoragePath)",
            entity);
    }
}
`;
}
