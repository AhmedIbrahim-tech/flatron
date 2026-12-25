import { getBackendFilePath } from '../../utils/project-paths.js';
import {
  authorizationUsings,
  controllerAuthorizationAttribute,
  methodPermissionAttribute,
  publicReadAttribute,
} from './authorization.js';
import { fieldLabel, formHasDependencies, formLimitAttributes, formSteps, webNames } from './web-forms.js';
import {
  renderDeleteBody,
  renderDetailsBody,
  renderFormBody,
  renderFormPartial,
  renderIndexBody,
} from './web-views.js';

const PAGE_SIZE = 20;

export function planMvcFiles(config) {
  const { ns, plural, singular, dtoNamespace, modelNamespace } = webNames(config);
  const ops = config.operations;
  const view = (name, contents) => ({
    relativePath: getBackendFilePath(config, 'Web', 'Views', plural, `${name}.cshtml`),
    contents,
  });
  const target = (form) => ({
    link: (action, id) => `asp-action="${action}"${id ? ` asp-route-id="@${id}"` : ''}`,
    form: `asp-action="${form}"`,
  });
  const dto = `@model ${dtoNamespace}.${singular}Dto\n\n`;

  const files = [
    {
      relativePath: getBackendFilePath(config, 'Web', 'Controllers', `${plural}Controller.cs`),
      contents: renderMvcController(config),
    },
    view(
      'Index',
      `@model ${ns}.Application.Common.Models.PaginationResult<${dtoNamespace}.${singular}Dto>\n\n${renderIndexBody(config, target('Index'), 'Model', 'ViewData["SearchTerm"]')}`,
    ),
    view('Details', dto + renderDetailsBody(config, target('Details'), 'Model')),
  ];

  if (ops.create || ops.update) {
    files.push(view(`_${singular}Form`, renderFormPartial(config, `${modelNamespace}.${singular}ViewModel`)));
  }
  if (ops.create) {
    files.push(view(
      'Create',
      `@model ${modelNamespace}.Create${singular}ViewModel\n\n${renderFormBody(config, target('Create'), 'Create', 'model="Model"', '')}`,
    ));
  }
  if (ops.update) {
    files.push(view(
      'Edit',
      `@model ${modelNamespace}.Update${singular}ViewModel\n\n${renderFormBody(config, target('Edit'), 'Edit', 'model="Model"', '')}`,
    ));
  }
  if (ops.delete) {
    files.push(view('Delete', dto + renderDeleteBody(config, target('Delete'), 'Model')));
  }
  return files;
}

function renderMvcController(config) {
  const names = webNames(config);
  const { ns, plural, singular, form, app } = names;
  const ops = config.operations;
  const savesForms = ops.create || ops.update;
  const injectsForm = savesForms && formHasDependencies(config);
  const steps = formSteps(config, 'model', 'string.Empty');
  const limits = formLimitAttributes(config, '    ');
  const permission = (action) => methodPermissionAttribute(config, action);

  const usings = new Set([
    'using Microsoft.AspNetCore.Mvc;',
    ...authorizationUsings(config),
    ...names.applicationUsings(
      'search',
      'get',
      ...(ops.create ? ['create'] : []),
      ...(ops.update ? ['update'] : []),
      ...(ops.delete ? ['delete'] : []),
    ),
    ...(savesForms
      ? [
          `using ${ns}.Application.Common.Exceptions;`,
          `using ${ns}.Web.Forms;`,
          `using ${names.modelNamespace};`,
        ]
      : []),
  ]);

  const dependencies = [app, ...(injectsForm ? [{ type: form, field: '_form', parameter: 'form' }] : [])];

  const save = (operation, argument) => `        if (${steps.condition})
        {
            try
            {
                var result = await ${names.call(operation, argument)};
                if (result.IsSuccess)
                {
                    TempData["Notice"] = "${fieldLabel(singular)} ${operation === 'create' ? 'added' : 'updated'}.";
                    return RedirectToAction(nameof(Index));
                }

                ModelState.AddModelError(string.Empty, result.Error.Message);
            }
            catch (ApplicationValidationException exception)
            {
                ModelState.AddValidationErrors(exception);
            }
        }

${steps.loadOptions('        ', 'model', 'null, ')}        return View(model);`;

  const actions = [
    `${publicReadAttribute(config)}    public async Task<IActionResult> Index(
        string? searchTerm,
        int pageNumber = 1,
        CancellationToken cancellationToken = default)
    {
        var result = await ${names.call('search', `new ${names.searchRequest}
        {
            SearchTerm = searchTerm,
            Page = Math.Max(1, pageNumber),
            PageSize = ${PAGE_SIZE},
        }`)};
        ViewData["SearchTerm"] = searchTerm;
        return View(result.Value);
    }`,
    `${publicReadAttribute(config)}    public async Task<IActionResult> Details(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('get', 'id')};
        return result.IsSuccess ? View(result.Value) : NotFound();
    }`,
  ];

  if (ops.create) {
    actions.push(
      steps.loads
        ? `${permission('Create')}    public async Task<IActionResult> Create(CancellationToken cancellationToken)
    {
        var model = new Create${singular}ViewModel();
${steps.loadOptions('        ', 'model', 'null, ')}        return View(model);
    }`
        : `${permission('Create')}    public IActionResult Create()
    {
        return View(new Create${singular}ViewModel());
    }`,
      `    [HttpPost]
    [ValidateAntiForgeryToken]
${limits}${permission('Create')}    public async Task<IActionResult> Create(
        Create${singular}ViewModel model,
        CancellationToken cancellationToken)
    {
${save('create', `${form}.ToCreate(model)`)}
    }`,
    );
  }

  if (ops.update) {
    actions.push(
      `${permission('Update')}    public async Task<IActionResult> Edit(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('get', 'id')};
        if (result.IsFailure)
        {
            return NotFound();
        }

        var model = ${form}.FromDto(result.Value);
${steps.loadOptions('        ', 'model', 'result.Value, ')}        return View(model);
    }`,
      `    [HttpPost]
    [ValidateAntiForgeryToken]
${limits}${permission('Update')}    public async Task<IActionResult> Edit(
        Guid id,
        Update${singular}ViewModel model,
        CancellationToken cancellationToken)
    {
        if (id != model.Id)
        {
            return BadRequest();
        }

${save('update', `${form}.ToUpdate(model)`)}
    }`,
    );
  }

  if (ops.delete) {
    actions.push(
      `${permission('Delete')}    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('get', 'id')};
        return result.IsSuccess ? View(result.Value) : NotFound();
    }`,
      `    [HttpPost, ActionName("Delete")]
    [ValidateAntiForgeryToken]
${permission('Delete')}    public async Task<IActionResult> DeleteConfirmed(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('delete', 'id')};
        if (result.IsFailure)
        {
            return NotFound();
        }

        TempData["Notice"] = "${fieldLabel(singular)} deleted.";
        return RedirectToAction(nameof(Index));
    }`,
    );
  }

  return `${[...usings].join('\n')}

namespace ${ns}.Web.Controllers;

${controllerAuthorizationAttribute(config)}public class ${plural}Controller : Controller
{
${dependencies.map(({ type, field }) => `    private readonly ${type} ${field};`).join('\n')}

    public ${plural}Controller(${dependencies.map(({ type, parameter }) => `${type} ${parameter}`).join(', ')})
    {
${dependencies.map(({ field, parameter }) => `        ${field} = ${parameter};`).join('\n')}
    }

${actions.join('\n\n')}
}
`;
}
