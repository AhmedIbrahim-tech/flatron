import { getBackendFilePath } from '../../utils/project-paths.js';
import { usesIdentityAuth } from '../feature-profile.js';
import { isRazorPages, isServicesArchitecture } from './architecture.js';
import { renderFileResponseHeaders } from './file-storage.generator.js';
import { planWebServiceRegistration } from './web-forms.js';

/**
 * File support for server-rendered projects: forms post files directly, so there is no
 * upload endpoint, only the uploader used by form handlers and a download route.
 *
 * @param {string} ns
 * @param {object} config
 * @returns {{ relativePath: string, contents: string, isEndpoint?: boolean }[]}
 */
export function planWebFileFiles(ns, config) {
  const options = {
    servicesMode: isServicesArchitecture(config.architecture),
    authEnabled: usesIdentityAuth(config),
  };
  const web = (...segments) => getBackendFilePath(config, 'Web', ...segments);

  const files = [
    { relativePath: web('Files', 'FormFileUploader.cs'), contents: renderFormFileUploader(ns, options) },
  ];

  if (isRazorPages(config.presentation)) {
    files.push(
      {
        relativePath: web('Pages', 'Files', 'Download.cshtml'),
        contents: `@page "/Files/{id:guid}"\n@model ${ns}.Web.Pages.Files.DownloadModel\n`,
      },
      {
        relativePath: web('Pages', 'Files', 'Download.cshtml.cs'),
        contents: renderDownload(ns, { ...options, isRazor: true }),
        isEndpoint: true,
      },
    );
  } else {
    files.push({
      relativePath: web('Controllers', 'FilesController.cs'),
      contents: renderDownload(ns, { ...options, isRazor: false }),
      isEndpoint: true,
    });
  }

  return files;
}

/**
 * @param {object} config
 */
export function planWebFileRegistryUpdates(config) {
  return [
    planWebServiceRegistration(
      config,
      `using ${config.projectName}.Web.Files;`,
      'services.AddScoped<FormFileUploader>();',
    ),
  ];
}

/**
 * @param {string} ns
 * @param {{ servicesMode: boolean }} options
 */
function renderFormFileUploader(ns, { servicesMode }) {
  const usings = servicesMode
    ? [`using ${ns}.Application.Modules.Files.Interfaces;`]
    : ['using MediatR;', `using ${ns}.Application.Features.Files.Commands.Upload;`];
  const type = servicesMode ? 'IFilesService' : 'ISender';
  const name = servicesMode ? 'files' : 'sender';
  const upload = servicesMode
    ? `_files.UploadAsync(
            stream,
            file.FileName,
            file.ContentType,
            file.Length,
            cancellationToken)`
    : `_sender.Send(
            new UploadFileCommand(stream, file.FileName, file.ContentType, file.Length),
            cancellationToken)`;

  return `${usings.join('\n')}
using ${ns}.Application.Abstractions.Storage;
using ${ns}.Application.Common.Results;

namespace ${ns}.Web.Files;

/// <summary>Stores files posted by HTML forms after checking the limits of the target field.</summary>
public sealed class FormFileUploader
{
    private readonly ${type} _${name};

    public FormFileUploader(${type} ${name})
    {
        _${name} = ${name};
    }

    /// <param name="field">Key in FileFieldRules, e.g. "Product.Cover".</param>
    public async Task<Result<Guid>> UploadAsync(
        string field,
        IFormFile file,
        CancellationToken cancellationToken)
    {
        var ruleError = FileFieldRules.ValidateUpload(field, file.FileName, file.Length);
        if (ruleError is not null)
        {
            return Result.Failure<Guid>(ruleError);
        }

        await using var stream = file.OpenReadStream();
        var result = await ${upload};
        return result.IsSuccess
            ? Result.Success(result.Value.Id)
            : Result.Failure<Guid>(result.Error);
    }
}
`;
}

/**
 * @param {string} ns
 * @param {{ servicesMode: boolean, authEnabled: boolean, isRazor: boolean }} options
 */
function renderDownload(ns, { servicesMode, authEnabled, isRazor }) {
  const usings = [
    'using Microsoft.AspNetCore.Mvc;',
    ...(isRazor ? ['using Microsoft.AspNetCore.Mvc.RazorPages;'] : []),
    ...(authEnabled ? ['using Microsoft.AspNetCore.Authorization;'] : []),
    ...(servicesMode
      ? [`using ${ns}.Application.Modules.Files.Interfaces;`]
      : ['using MediatR;', `using ${ns}.Application.Features.Files.Queries.Download;`]),
  ];
  const type = servicesMode ? 'IFilesService' : 'ISender';
  const name = servicesMode ? 'files' : 'sender';
  const className = isRazor ? 'DownloadModel' : 'FilesController';
  const download = servicesMode
    ? '_files.DownloadAsync(id, cancellationToken)'
    : '_sender.Send(new DownloadFileQuery(id), cancellationToken)';

  // PageModel.File, unlike Controller.File, has no range processing overload.
  const range = isRazor ? '' : ', enableRangeProcessing: true';

  return `${usings.join('\n')}

namespace ${ns}.Web.${isRazor ? 'Pages.Files' : 'Controllers'};

${authEnabled ? '[Authorize]\n' : ''}public sealed class ${className} : ${isRazor ? 'PageModel' : 'Controller'}
{
    private readonly ${type} _${name};

    public ${className}(${type} ${name})
    {
        _${name} = ${name};
    }

${isRazor ? '' : '    [HttpGet("/Files/{id:guid}")]\n'}    public async Task<IActionResult> ${isRazor ? 'OnGetAsync' : 'Download'}(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${download};
        if (result.IsFailure)
        {
            return NotFound();
        }

        var file = result.Value;
${renderFileResponseHeaders('Response.Headers', '        ')}
        return file.ContentType.StartsWith("image/", StringComparison.Ordinal)
            ? File(file.Content, file.ContentType${range})
            : File(file.Content, file.ContentType, file.FileName${range});
    }
}
`;
}
