import { getBackendFilePath } from '../../utils/project-paths.js';
import { authorizationUsings, pageAuthorizationAttribute } from './authorization.js';
import { formHasDependencies, formLimitAttributes, formSteps, webNames } from './web-forms.js';
import {
  renderDeleteBody,
  renderDetailsBody,
  renderFormBody,
  renderFormPartial,
  renderIndexBody,
} from './web-views.js';

const PAGE_SIZE = 20;

/**
 * Razor Pages and their page models. Form models and mapping come from planWebFormFiles.
 *
 * @param {object} config
 * @returns {{ relativePath: string, contents: string }[]}
 */
export function planRazorPagesFiles(config) {
  const { ns, plural, singular, modelNamespace } = webNames(config);
  const ops = config.operations;
  const file = (name, contents) => ({
    relativePath: getBackendFilePath(config, 'Web', 'Pages', plural, name),
    contents,
  });
  const target = {
    link: (action, id) => `asp-page="./${action}"${id ? ` asp-route-id="@${id}"` : ''}`,
    form: 'method="post"',
  };
  const page = (name, body, route = '') => file(
    `${name}.cshtml`,
    `@page${route}\n@model ${ns}.Web.Pages.${plural}.${name}Model\n${body}`,
  );
  const idRoute = ' "{id:guid}"';

  const files = [
    page('Index', renderIndexBody(config, target, `Model.${plural}`, 'Model.SearchTerm')),
    file('Index.cshtml.cs', renderIndexPageModel(config)),
    page('Details', renderDetailsBody(config, target, 'Model.Item'), idRoute),
    file('Details.cshtml.cs', renderDetailsPageModel(config)),
  ];
  if (ops.create || ops.update) {
    files.push(file(`_${singular}Form.cshtml`, renderFormPartial(config, `${modelNamespace}.${singular}ViewModel`)));
  }
  if (ops.create) {
    files.push(
      page('Create', renderFormBody(config, target, 'Create', 'for="Input"', 'Input.')),
      file('Create.cshtml.cs', renderCreatePageModel(config)),
    );
  }
  if (ops.update) {
    files.push(
      page('Edit', renderFormBody(config, target, 'Edit', 'for="Input"', 'Input.'), idRoute),
      file('Edit.cshtml.cs', renderEditPageModel(config)),
    );
  }
  if (ops.delete) {
    files.push(
      page('Delete', renderDeleteBody(config, target, 'Model.Item'), idRoute),
      file('Delete.cshtml.cs', renderDeletePageModel(config)),
    );
  }
  return files;
}

/**
 * @param {object} config
 * @param {{ page: string, permission: string, operations: string[], form?: boolean, members: string[] }} options
 */
function renderPageModel(config, { page, permission, operations, form = false, members }) {
  const names = webNames(config);
  const { ns, plural, app } = names;
  const dependencies = [
    app,
    ...(form && formHasDependencies(config)
      ? [{ type: names.form, field: '_form', parameter: 'form' }]
      : []),
  ];
  const usings = new Set([
    'using Microsoft.AspNetCore.Mvc;',
    'using Microsoft.AspNetCore.Mvc.RazorPages;',
    ...authorizationUsings(config),
    ...names.applicationUsings(...operations),
    ...(page === 'Index' ? [`using ${ns}.Application.Common.Models;`] : []),
    ...(form
      ? [
          `using ${ns}.Application.Common.Exceptions;`,
          `using ${ns}.Web.Forms;`,
          `using ${names.modelNamespace};`,
        ]
      : []),
  ]);

  return `${[...usings].join('\n')}

namespace ${ns}.Web.Pages.${plural};

${pageAuthorizationAttribute(config, permission)}${form ? formLimitAttributes(config, '') : ''}public class ${page}Model : PageModel
{
${dependencies.map(({ type, field }) => `    private readonly ${type} ${field};`).join('\n')}

    public ${page}Model(${dependencies.map(({ type, parameter }) => `${type} ${parameter}`).join(', ')})
    {
${dependencies.map(({ field, parameter }) => `        ${field} = ${parameter};`).join('\n')}
    }

${members.join('\n\n')}
}
`;
}

/**
 * @param {object} config
 */
function renderIndexPageModel(config) {
  const names = webNames(config);
  const { plural, singular } = names;
  return renderPageModel(config, {
    page: 'Index',
    permission: 'View',
    operations: ['search'],
    members: [
      `    public PaginationResult<${singular}Dto> ${plural} { get; private set; } = null!;`,
      `    [BindProperty(SupportsGet = true)]
    public string? SearchTerm { get; set; }`,
      `    [BindProperty(SupportsGet = true)]
    public int PageNumber { get; set; } = 1;`,
      `    public async Task OnGetAsync(CancellationToken cancellationToken)
    {
        var result = await ${names.call('search', `new ${names.searchRequest}
        {
            SearchTerm = SearchTerm,
            Page = Math.Max(1, PageNumber),
            PageSize = ${PAGE_SIZE},
        }`)};
        ${plural} = result.Value;
    }`,
    ],
  });
}

/** Read-only pages load one record or return 404. */
function itemMembers(names) {
  return [
    `    public ${names.singular}Dto Item { get; private set; } = null!;`,
    `    public async Task<IActionResult> OnGetAsync(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('get', 'id')};
        if (result.IsFailure)
        {
            return NotFound();
        }

        Item = result.Value;
        return Page();
    }`,
  ];
}

/**
 * @param {object} config
 */
function renderDetailsPageModel(config) {
  return renderPageModel(config, {
    page: 'Details',
    permission: 'View',
    operations: ['get'],
    members: itemMembers(webNames(config)),
  });
}

/**
 * @param {object} config
 */
function renderDeletePageModel(config) {
  const names = webNames(config);
  return renderPageModel(config, {
    page: 'Delete',
    permission: 'Delete',
    operations: ['get', 'delete'],
    members: [
      ...itemMembers(names),
      `    public async Task<IActionResult> OnPostAsync(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('delete', 'id')};
        return result.IsSuccess ? RedirectToPage("./Index") : NotFound();
    }`,
    ],
  });
}

/**
 * Body of the save handlers after any route checks.
 */
function saveBody(config, operation, argument) {
  const names = webNames(config);
  const prefix = 'nameof(Input) + "."';
  const steps = formSteps(config, 'Input', prefix);
  return `        if (${steps.condition})
        {
            try
            {
                var result = await ${names.call(operation, argument)};
                if (result.IsSuccess)
                {
                    return RedirectToPage("./Index");
                }

                ModelState.AddModelError(string.Empty, result.Error.Message);
            }
            catch (ApplicationValidationException exception)
            {
                ModelState.AddValidationErrors(exception, ${prefix});
            }
        }

${steps.loadOptions('        ', 'Input', 'null, ')}        return Page();`;
}

/**
 * @param {object} config
 */
function renderCreatePageModel(config) {
  const names = webNames(config);
  const steps = formSteps(config, 'Input', '');
  return renderPageModel(config, {
    page: 'Create',
    permission: 'Create',
    operations: ['create'],
    form: true,
    members: [
      `    [BindProperty]
    public Create${names.singular}ViewModel Input { get; set; } = new();`,
      steps.loads
        ? `    public async Task OnGetAsync(CancellationToken cancellationToken)
    {
${steps.loadOptions('        ', 'Input', 'null, ')}    }`
        : `    public void OnGet()
    {
    }`,
      `    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken)
    {
${saveBody(config, 'create', `${names.form}.ToCreate(Input)`)}
    }`,
    ],
  });
}

/**
 * @param {object} config
 */
function renderEditPageModel(config) {
  const names = webNames(config);
  const steps = formSteps(config, 'Input', '');
  return renderPageModel(config, {
    page: 'Edit',
    permission: 'Update',
    operations: ['update', 'get'],
    form: true,
    members: [
      `    [BindProperty]
    public Update${names.singular}ViewModel Input { get; set; } = new();`,
      `    public async Task<IActionResult> OnGetAsync(Guid id, CancellationToken cancellationToken)
    {
        var result = await ${names.call('get', 'id')};
        if (result.IsFailure)
        {
            return NotFound();
        }

        Input = ${names.form}.FromDto(result.Value);
${steps.loadOptions('        ', 'Input', 'result.Value, ')}        return Page();
    }`,
      `    public async Task<IActionResult> OnPostAsync(Guid id, CancellationToken cancellationToken)
    {
        if (id != Input.Id)
        {
            return BadRequest();
        }

${saveBody(config, 'update', `${names.form}.ToUpdate(Input)`)}
    }`,
    ],
  });
}
