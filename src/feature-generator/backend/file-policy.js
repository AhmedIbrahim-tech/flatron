import { getBackendFilePath } from '../../utils/project-paths.js';
import { logger } from '../../utils/logger.js';
import { groupFields } from '../fields/field-mappers.js';
import { MAX_ALLOWED_UPLOAD_BYTES } from '../fields/field-types.js';

export { MAX_ALLOWED_UPLOAD_BYTES };

export const DEFAULT_MAX_UPLOAD_BYTES = 10485760; // 10 MB safe default

const IMAGE_TYPES = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
});

const DOCUMENT_TYPES = Object.freeze({
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
});

const RULES_START = '            // <flatron:file-fields> maintained by the feature generator';
const RULES_END = '            // </flatron:file-fields>';

/**
 * Size limit enforced for one media field.
 * @param {object} field
 */
export function fieldMaxUploadBytes(field) {
  const declared = Number(field.maxSize);
  return Number.isFinite(declared) && declared > 0
    ? Math.min(declared, MAX_ALLOWED_UPLOAD_BYTES)
    : DEFAULT_MAX_UPLOAD_BYTES;
}

/**
 * Largest upload any media field of the feature accepts.
 *
 * @param {object} [config]
 * @returns {number}
 */
export function resolveMaxUploadBytes(config = {}) {
  const media = groupFields(config.fields).media;
  return media.length === 0
    ? DEFAULT_MAX_UPLOAD_BYTES
    : Math.max(...media.map(fieldMaxUploadBytes));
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
 * File input `accept` attribute for a media field.
 * @param {object} field
 */
export function acceptedExtensions(field) {
  const types = field.kind === 'image' ? IMAGE_TYPES : { ...IMAGE_TYPES, ...DOCUMENT_TYPES };
  return Object.keys(types).join(',');
}

/**
 * Key of a media field in FileFieldRules, e.g. `Product.Cover`.
 * @param {object} config
 * @param {object} field
 */
export function fileFieldKey(config, field) {
  return `${config.feature.singularName}.${field.name}`;
}

/**
 * Extend the project-wide upload policy with this feature's media fields. Emitted for
 * every feature with media, so the order in which features are added does not matter.
 *
 * - FileUploadPolicy is the gate at upload time: the union of what all fields accept.
 * - FileFieldRules holds each field's own limits, checked when a record references a file.
 *
 * @param {object} config
 * @returns {{ relativePath: string, update: (existing: string) => string }[]}
 */
export function planFilePolicyUpdates(config) {
  const ns = config.projectName;
  const limits = {
    maxUploadBytes: resolveMaxUploadBytes(config),
    imageOnly: isImageOnlyMediaConfig(config),
  };
  const storage = (name) =>
    getBackendFilePath(config, 'Application', 'Abstractions', 'Storage', name);

  return [
    {
      relativePath: storage('FileUploadPolicy.cs'),
      update: (existing) =>
        existing?.trim()
          ? extendFileUploadPolicy(existing, limits)
          : renderFileUploadPolicy(ns, limits),
    },
    {
      relativePath: storage('FileFieldRules.cs'),
      update: (existing) =>
        upsertFileFieldRules(existing?.trim() ? existing : renderFileFieldRules(ns), config),
    },
  ];
}

/**
 * Raise the shared limit and add missing file types. Never lowers or removes anything.
 *
 * @param {string} source
 * @param {{ maxUploadBytes: number, imageOnly: boolean }} limits
 */
export function extendFileUploadPolicy(source, { maxUploadBytes, imageOnly }) {
  const limit = /(\bMaxUploadBytes\s*=\s*)([\d_]+)([lL]?\s*;)/;
  const table = /(\bAllowedExtensions\s*=[\s\S]*?\{)([\s\S]*?)(\r?\n[ \t]*\};)/;
  if (!limit.test(source) || !table.test(source)) {
    logger.warn(
      `FileUploadPolicy.cs was customized and could not be extended. Make sure MaxUploadBytes is at least ${maxUploadBytes} and AllowedExtensions contains the types your fields need.`,
    );
    return source;
  }

  const required = imageOnly ? IMAGE_TYPES : { ...IMAGE_TYPES, ...DOCUMENT_TYPES };
  return source
    .replace(limit, (match, prefix, current, suffix) => {
      const value = Number(current.replaceAll('_', ''));
      return value >= maxUploadBytes ? match : `${prefix}${maxUploadBytes}${suffix}`;
    })
    .replace(table, (match, open, entries, close) => {
      const missing = Object.entries(required).filter(
        ([extension]) => !entries.toLowerCase().includes(`"${extension}"`),
      );
      if (missing.length === 0) {
        return match;
      }
      const separator = /[^\s,{]\s*$/.test(entries) ? ',' : '';
      return `${open}${entries}${separator}\n${renderExtensionEntries(missing)}${close}`;
    });
}

/**
 * Replace this feature's rules and keep those of every other feature.
 *
 * @param {string} source
 * @param {object} config
 */
export function upsertFileFieldRules(source, config) {
  const text = source.replaceAll('\r\n', '\n');
  const start = text.indexOf(RULES_START.trim());
  const end = text.indexOf(RULES_END.trim());
  if (start < 0 || end < start) {
    throw new Error(
      'FileFieldRules.cs no longer contains the flatron:file-fields markers. Restore them so the generator can register the limits of new image and file fields.',
    );
  }

  const bodyStart = text.indexOf('\n', start) + 1;
  const bodyEnd = text.lastIndexOf('\n', end) + 1;
  const prefix = `["${config.feature.singularName}.`;
  const kept = text
    .slice(bodyStart, bodyEnd)
    .split('\n')
    .filter((line) => line.trim() && !line.trim().startsWith(prefix));
  const own = groupFields(config.fields).media.map(
    (field) =>
      `            ["${fileFieldKey(config, field)}"] = new(ImagesOnly: ${field.kind === 'image'}, MaxBytes: ${fieldMaxUploadBytes(field)}L),`,
  );

  return `${text.slice(0, bodyStart)}${[...kept, ...own].map((line) => `${line}\n`).join('')}${text.slice(bodyEnd)}`;
}

/**
 * @param {[string, string][]} entries
 */
function renderExtensionEntries(entries) {
  return entries
    .map(([extension, contentType]) => `            ["${extension}"] = "${contentType}",`)
    .join('\n');
}

/**
 * @param {string} ns
 */
export function renderFileFieldRules(ns) {
  return `using ${ns}.Application.Common.Results;
using ${ns}.Domain.Entities;

namespace ${ns}.Application.Abstractions.Storage;

public sealed record FileFieldRule(bool ImagesOnly, long MaxBytes);

/// <summary>
/// Limits of each image and file field, keyed by "Entity.Field". FileUploadPolicy accepts
/// anything some field allows; these rules decide what a specific field may reference.
/// </summary>
public static class FileFieldRules
{
    private static readonly IReadOnlyDictionary<string, FileFieldRule> Rules =
        new Dictionary<string, FileFieldRule>(StringComparer.Ordinal)
        {
${RULES_START}
${RULES_END}
        };

    /// <summary>Checks a stored file before a record references it.</summary>
    public static Error? Validate(string field, StoredFile file) =>
        Check(field, file.ContentType, file.Size);

    /// <summary>Checks a file before it is stored, when the target field is already known.</summary>
    public static Error? ValidateUpload(string field, string? fileName, long length)
    {
        var extension = Path.GetExtension(FileUploadPolicy.SanitizeFileName(fileName));
        return FileUploadPolicy.AllowedExtensions.TryGetValue(extension, out var contentType)
            ? Check(field, contentType, length)
            : Error.Validation(
                "Files.UnsupportedType",
                $"File extension '{extension}' is not allowed.");
    }

    private static Error? Check(string field, string contentType, long size)
    {
        if (!Rules.TryGetValue(field, out var rule))
        {
            return Error.Validation("Files.UnknownField", $"'{field}' does not accept files.");
        }

        if (rule.ImagesOnly && !contentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
        {
            return Error.Validation("Files.ImageRequired", $"'{field}' only accepts images.");
        }

        if (size > rule.MaxBytes)
        {
            return Error.Validation(
                "Files.TooLarge",
                $"'{field}' accepts files of up to {rule.MaxBytes} bytes.");
        }

        return null;
    }
}
`;
}

/**
 * @param {string} ns
 * @param {{ maxUploadBytes: number, imageOnly: boolean }} options
 */
export function renderFileUploadPolicy(ns, { maxUploadBytes, imageOnly }) {
  const allowedTypes = imageOnly ? IMAGE_TYPES : { ...IMAGE_TYPES, ...DOCUMENT_TYPES };

  return `using ${ns}.Application.Common.Results;

namespace ${ns}.Application.Abstractions.Storage;

public sealed record ValidatedUpload(
    string SafeFileName,
    string Extension,
    string CanonicalContentType);

public static class FileUploadPolicy
{
    /// <summary>Largest file any field accepts. FileFieldRules holds the limit of each field.</summary>
    public const long MaxUploadBytes = ${maxUploadBytes}L;

    /// <summary>Request limit: the file plus room for the multipart envelope.</summary>
    public const long MaxRequestBytes = MaxUploadBytes + 1048576L;

    public static readonly IReadOnlyDictionary<string, string> AllowedExtensions =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
${renderExtensionEntries(Object.entries(allowedTypes))}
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

        if (!content.CanSeek)
        {
            return Result.Failure<ValidatedUpload>(
                Error.Validation("Files.InvalidSignature", "File content could not be verified."));
        }

        var originalPosition = content.Position;
        var header = new byte[16];
        var bytesRead = await content.ReadAtLeastAsync(
            header,
            header.Length,
            throwOnEndOfStream: false,
            cancellationToken);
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
