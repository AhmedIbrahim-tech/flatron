import { getBackendFilePath } from '../../utils/project-paths.js';
import { groupFields, toCSharpType } from '../fields/field-types.js';
import { isRazorPages, isServicesArchitecture } from './architecture.js';
import { canBeLookupTarget, WEB_LOOKUP_MAX_TAKE } from './lookup.generator.js';
import { fieldMaxUploadBytes, fileFieldKey } from './file-policy.js';
import { ensureTrailingNewline, upsertUsing } from '../../utils/csharp-source.js';
import { resolveTarget } from './schema-naming.js';

/**
 * Form models and form handling shared by the MVC and Razor Pages generators.
 */

/** Files counted per multiple-media field when it declares no max-files. */
const DEFAULT_FILES_PER_FORM = 10;
const FORM_OVERHEAD_BYTES = 1048576;

/**
 * Names used by the generated web code of one feature.
 * @param {object} config
 */
export function webNames(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;
  const services = isServicesArchitecture(config.architecture);
  const application = services
    ? `${ns}.Application.Modules.${pluralName}`
    : `${ns}.Application.Features.${singularName}`;
  const modelFolder = isRazorPages(config.presentation) ? 'Models' : 'ViewModels';
  return {
    ns,
    singular: singularName,
    plural: pluralName,
    services,
    application,
    dtoNamespace: `${application}.DTOs`,
    modelFolder,
    modelNamespace: `${ns}.Web.${modelFolder}.${pluralName}`,
    form: `${singularName}Form`,
    createRequest: services ? `Create${singularName}Dto` : `Create${singularName}Command`,
    updateRequest: services ? `Update${singularName}Dto` : `Update${singularName}Command`,
    searchRequest: services ? `Search${pluralName}Dto` : `Search${pluralName}Query`,
    /** Constructor dependency that reaches the application layer. */
    app: services
      ? { type: `I${singularName}Service`, field: '_service', parameter: 'service' }
      : { type: 'ISender', field: '_sender', parameter: 'sender' },
    /** @param {'search' | 'get' | 'create' | 'update' | 'delete'} operation */
    call: (operation, argument) => {
      const calls = services
        ? {
            search: `_service.SearchAsync(${argument}, cancellationToken)`,
            get: `_service.GetByIdAsync(${argument}, cancellationToken)`,
            create: `_service.CreateAsync(${argument}, cancellationToken)`,
            update: `_service.UpdateAsync(id, ${argument}, cancellationToken)`,
            delete: `_service.DeleteAsync(${argument}, cancellationToken)`,
          }
        : {
            search: `_sender.Send(${argument}, cancellationToken)`,
            get: `_sender.Send(new Get${singularName}ByIdQuery(${argument}), cancellationToken)`,
            create: `_sender.Send(${argument}, cancellationToken)`,
            update: `_sender.Send(${argument}, cancellationToken)`,
            delete: `_sender.Send(new Delete${singularName}Command(${argument}), cancellationToken)`,
          };
      return calls[operation];
    },
    /** @param {('search' | 'get' | 'create' | 'update' | 'delete')[]} operations */
    applicationUsings: (...operations) => {
      if (services) {
        return [`using ${application}.DTOs;`, `using ${application}.Interfaces;`];
      }
      const segments = {
        search: 'Queries.Search',
        get: 'Queries.GetById',
        create: 'Commands.Create',
        update: 'Commands.Update',
        delete: 'Commands.Delete',
      };
      return [
        'using MediatR;',
        `using ${application}.DTOs;`,
        ...operations.map((operation) => `using ${application}.${segments[operation]};`),
      ];
    },
  };
}

/**
 * Whether forms need select options or uploads, which come from injected services.
 * @param {object} config
 */
export function formHasDependencies(config) {
  const groups = groupFields(config.fields);
  return hasOptions(groups) || groups.media.length > 0;
}

/** @param {ReturnType<typeof groupFields>} groups */
function hasOptions(groups) {
  return groups.toOne.length + groups.toMany.length > 0;
}

/**
 * Pieces of the save action that depend on whether the form has options or uploads.
 *
 * @param {object} config
 * @param {string} model - C# expression of the posted form model
 * @param {string} prefix - C# expression of the ModelState key prefix
 */
export function formSteps(config, model, prefix) {
  const groups = groupFields(config.fields);
  const loads = hasOptions(groups);
  return {
    condition: groups.media.length > 0
      ? `ModelState.IsValid && await _form.SaveUploadsAsync(${model}, ModelState, ${prefix}, cancellationToken)`
      : 'ModelState.IsValid',
    /** @param {string} indent */
    loadOptions: (indent, target = model, current = '') =>
      loads ? `${indent}await _form.LoadOptionsAsync(${target}, ${current}cancellationToken);\n` : '',
    loads,
  };
}

/**
 * @param {object} config
 */
export function planWebFormFiles(config) {
  if (!config.operations.create && !config.operations.update) {
    return [];
  }
  const names = webNames(config);
  const web = (...segments) => getBackendFilePath(config, 'Web', ...segments);
  const files = [
    {
      relativePath: web(names.modelFolder, names.plural, `${names.singular}ViewModel.cs`),
      contents: renderFormModel(config),
    },
    {
      relativePath: web('Forms', `${names.form}.cs`),
      contents: renderForm(config),
    },
    {
      relativePath: web('Forms', 'ModelStateExtensions.cs'),
      contents: renderModelStateExtensions(names.ns),
      writeMode: 'ifMissing',
    },
  ];
  if (config.operations.create) {
    files.push({
      relativePath: web(names.modelFolder, names.plural, `Create${names.singular}ViewModel.cs`),
      contents: `namespace ${names.modelNamespace};

public class Create${names.singular}ViewModel : ${names.singular}ViewModel
{
}
`,
    });
  }
  if (config.operations.update) {
    files.push({
      relativePath: web(names.modelFolder, names.plural, `Update${names.singular}ViewModel.cs`),
      contents: `namespace ${names.modelNamespace};

public class Update${names.singular}ViewModel : ${names.singular}ViewModel
{
    public Guid Id { get; set; }

    /// <summary>Version read with the record, so a concurrent change is detected on save.</summary>
    public string RowVersion { get; set; } = string.Empty;
}
`,
    });
  }
  return files;
}

/**
 * @param {object} config
 */
export function planWebFormRegistryUpdates(config) {
  const { ns, form } = webNames(config);
  const usesForm = config.operations.create || config.operations.update;
  if (!usesForm || !formHasDependencies(config)) {
    return [];
  }
  return [planWebServiceRegistration(config, `using ${ns}.Web.Forms;`, `services.AddScoped<${form}>();`)];
}

/**
 * Register a service in AddWebServices.
 *
 * @param {object} config
 * @param {string} usingLine
 * @param {string} statement
 */
export function planWebServiceRegistration(config, usingLine, statement) {
  return {
    relativePath: getBackendFilePath(config, 'Web', 'DependencyInjection', 'WebServiceExtensions.cs'),
    update: (existing) => {
      if (existing.includes(statement)) {
        return existing;
      }
      const anchor = /^([ \t]*)return\s+services\s*;/m;
      if (!anchor.test(existing)) {
        throw new Error(`Could not find AddWebServices in WebServiceExtensions.cs to add "${statement}".`);
      }
      return ensureTrailingNewline(
        upsertUsing(existing, usingLine).replace(anchor, `$1${statement}\n\n$&`),
      );
    },
  };
}

/** `ReleasedAt` -> `Released At` */
export function fieldLabel(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

/**
 * Largest multipart body a form of this feature can post.
 * @param {object} config
 */
export function formRequestLimit(config) {
  const files = groupFields(config.fields).media.map(
    (field) =>
      fieldMaxUploadBytes(field)
      * (field.cardinality === 'multiple' ? (field.maxFiles ?? DEFAULT_FILES_PER_FORM) : 1),
  );
  return files.reduce((total, size) => total + size, FORM_OVERHEAD_BYTES);
}

/**
 * Request limit attributes for form posts with files.
 * @param {object} config
 * @param {string} indent
 */
export function formLimitAttributes(config, indent) {
  if (groupFields(config.fields).media.length === 0) {
    return '';
  }
  const { form } = webNames(config);
  return `${indent}[RequestSizeLimit(${form}.MaxRequestBytes)]
${indent}[RequestFormLimits(MultipartBodyLengthLimit = ${form}.MaxRequestBytes)]\n`;
}

const isUtcInput = (field) => field.type === 'DateTime';

/**
 * @param {object} config
 */
function renderFormModel(config) {
  const { ns, singular, modelNamespace } = webNames(config);
  const groups = groupFields(config.fields);
  const property = (attributes, declaration) =>
    `${attributes.map((attribute) => `    [${attribute}]\n`).join('')}    public ${declaration}`;
  const display = (name, suffix = '') => `Display(Name = "${fieldLabel(name)}${suffix}")`;
  /** @type {string[]} */
  const lines = [];

  for (const field of [...groups.scalar, ...groups.enums]) {
    const type = toCSharpType(field);
    const isText = field.type === 'string';
    const isRequiredText = isText && !field.nullable;
    lines.push(property(
      [
        display(field.name, isUtcInput(field) ? ' (UTC)' : ''),
        ...(isRequiredText && field.required ? ['Required'] : []),
        ...(isText ? [`StringLength(${field.maxLength}${field.minLength ? `, MinimumLength = ${field.minLength}` : ''})`] : []),
      ],
      `${type} ${field.name} { get; set; }${isRequiredText ? ' = string.Empty;' : ''}`,
    ));
  }

  for (const field of groups.toOne) {
    lines.push(property(
      [display(field.name), ...(field.nullable ? [] : ['Required'])],
      `Guid? ${field.foreignKeyName} { get; set; }`,
    ));
    lines.push(property(['BindNever', 'ValidateNever'], `List<SelectListItem> ${field.name}Options { get; set; } = [];`));
  }

  for (const field of groups.toMany) {
    lines.push(property([display(field.collectionName)], `List<Guid> ${field.commandIdsName} { get; set; } = [];`));
    lines.push(property(['BindNever', 'ValidateNever'], `List<SelectListItem> ${field.collectionName}Options { get; set; } = [];`));
  }

  for (const field of groups.mediaSingle) {
    lines.push(property([display(field.name)], `Guid? ${field.foreignKeyName} { get; set; }`));
    lines.push(property([display(field.name)], `IFormFile? ${field.name}Upload { get; set; }`));
    if (!isRequiredMedia(field)) {
      lines.push(property([`Display(Name = "Remove ${fieldLabel(field.name)}")`], `bool Remove${field.name} { get; set; }`));
    }
  }

  for (const field of groups.mediaMultiple) {
    lines.push(property([display(field.collectionName)], `List<Guid> ${field.commandIdsName} { get; set; } = [];`));
    lines.push(property([`Display(Name = "Add ${fieldLabel(field.collectionName)}")`], `List<IFormFile> ${field.collectionName}Uploads { get; set; } = [];`));
  }

  const usings = ['using System.ComponentModel.DataAnnotations;'];
  if (hasOptions(groups)) {
    usings.push(
      'using Microsoft.AspNetCore.Mvc.ModelBinding;',
      'using Microsoft.AspNetCore.Mvc.ModelBinding.Validation;',
      'using Microsoft.AspNetCore.Mvc.Rendering;',
    );
  }
  if (groups.enums.length > 0) {
    usings.push(`using ${ns}.Domain.Enums;`);
  }

  return `${usings.join('\n')}

namespace ${modelNamespace};

/// <summary>Form fields shared by the create and edit pages.</summary>
public class ${singular}ViewModel
{
${lines.join('\n\n')}
}
`;
}

const isRequiredMedia = (field) => field.required && !field.nullable;

/**
 * @param {object} config
 */
function renderForm(config) {
  const names = webNames(config);
  const { ns, singular, form, modelNamespace } = names;
  const ops = config.operations;
  const groups = groupFields(config.fields);
  const injected = formHasDependencies(config);
  const loads = hasOptions(groups);
  const uploads = groups.media.length > 0;

  const targets = new Map();
  for (const field of [...groups.toOne, ...groups.toMany]) {
    if (!targets.has(field.target)) {
      targets.set(field.target, targetLookup(config, names, field));
    }
  }

  const usings = new Set([`using ${modelNamespace};`, `using ${names.dtoNamespace};`]);
  const dependencies = [];
  if (!names.services) {
    if (ops.create) usings.add(`using ${names.application}.Commands.Create;`);
    if (ops.update) usings.add(`using ${names.application}.Commands.Update;`);
  }
  if (loads) {
    usings.add('using Microsoft.AspNetCore.Mvc.Rendering;');
    usings.add(`using ${ns}.Application.Common.Models;`);
    if (!names.services) {
      usings.add('using MediatR;');
      dependencies.push({ type: 'ISender', name: 'sender' });
    }
    for (const lookup of targets.values()) {
      usings.add(lookup.using);
      if (lookup.dependency) dependencies.push(lookup.dependency);
    }
  }
  if (uploads) {
    usings.add('using Microsoft.AspNetCore.Mvc.ModelBinding;');
    usings.add(`using ${ns}.Web.Files;`);
    dependencies.push({ type: 'FormFileUploader', name: 'uploader' });
  }

  const members = [];
  if (uploads) {
    members.push(`    /// <summary>Largest form post: every file field at its size limit.</summary>
    public const long MaxRequestBytes = ${formRequestLimit(config)};`);
  }
  if (injected) {
    members.push(`${dependencies.map(({ type, name }) => `    private readonly ${type} _${name};`).join('\n')}

    public ${form}(${dependencies.map(({ type, name }) => `${type} ${name}`).join(', ')})
    {
${dependencies.map(({ name }) => `        _${name} = ${name};`).join('\n')}
    }`);
  }
  if (loads) members.push(renderLoadOptions(names, groups, targets));
  if (uploads) members.push(renderSaveUploads(config, groups));
  if (ops.create) {
    members.push(`    public static ${names.createRequest} ToCreate(${singular}ViewModel model) => new()
    {
${requestLines(groups)}
    };`);
  }
  if (ops.update) {
    members.push(`    public static ${names.updateRequest} ToUpdate(Update${singular}ViewModel model) => new()
    {
        Id = model.Id,
        RowVersion = model.RowVersion,
${requestLines(groups)}
    };`);
    members.push(`    public static Update${singular}ViewModel FromDto(${singular}Dto item) => new()
    {
        Id = item.Id,
        RowVersion = item.RowVersion,
${dtoLines(groups)}
    };`);
  }
  if (loads) {
    members.push(`    /// <summary>Keep selected records that are not among the loaded options.</summary>
    private static List<SelectListItem> ToOptions(
        IEnumerable<LookupItemDto> items,
        IEnumerable<LookupItemDto> selected)
    {
        return items
            .UnionBy(selected, item => item.Id)
            .Select(item => new SelectListItem(item.DisplayName, item.Id.ToString()))
            .ToList();
    }`);
  }

  return `${[...usings].join('\n')}

namespace ${ns}.Web.Forms;

/// <summary>Maps the ${singular} form to application requests${loads ? ', loads its select options' : ''}${uploads ? ', and stores its uploads' : ''}.</summary>
public ${injected ? 'sealed' : 'static'} class ${form}
{
${members.join('\n\n')}
}
`;
}

/**
 * How to load the options of a relationship target.
 */
function targetLookup(config, names, field) {
  const target = resolveTarget(config, field);
  const isSelf = target.singular === config.feature.singularName;
  if (isSelf && !canBeLookupTarget(config)) {
    throw new Error(
      `Relationship "${field.name}" points at "${target.singular}", which has no string field to show in a select list. Add a string field to it.`,
    );
  }
  const variable = `${target.plural[0].toLowerCase()}${target.plural.slice(1)}`;
  if (names.services) {
    return {
      variable,
      using: `using ${names.ns}.Application.Modules.${target.plural}.Interfaces;`,
      dependency: { type: `I${target.singular}Service`, name: `${variable}Service` },
      call: `_${variable}Service.LookupAsync(null, ${WEB_LOOKUP_MAX_TAKE}, cancellationToken)`,
    };
  }
  return {
    variable,
    using: `using ${names.ns}.Application.Features.${target.singular}.Queries.Lookup;`,
    dependency: null,
    call: `_sender.Send(new Lookup${target.plural}Query(null, ${WEB_LOOKUP_MAX_TAKE}), cancellationToken)`,
  };
}

function renderLoadOptions({ singular }, groups, targets) {
  const queries = [...targets.values()].map(
    ({ variable, call }) => `        var ${variable} = (await ${call}).Value;`,
  );
  const selected = (id, label) => `new LookupItemDto { Id = ${id}, DisplayName = ${label} }`;
  const assignments = [
    ...groups.toOne.map((field) => {
      const id = `model.${field.foreignKeyName}`;
      const label = `current?.${field.foreignKeyName} == ${id} ? current?.${field.displayName} ?? ${id}.Value.ToString() : ${id}.Value.ToString()`;
      return `        model.${field.name}Options = ToOptions(
            ${targets.get(field.target).variable},
            ${id} is null
                ? []
                : [${selected(`${id}.Value`, label)}]);`;
    }),
    ...groups.toMany.map(
      (field) => `        model.${field.collectionName}Options = ToOptions(
            ${targets.get(field.target).variable},
            (current?.${field.collectionName} ?? [])
                .Where(item => model.${field.commandIdsName}.Contains(item.Id))
                .UnionBy(model.${field.commandIdsName}.Select(id => ${selected('id', 'id.ToString()')}), item => item.Id));`,
    ),
  ];

  return `    /// <param name="current">Saved record, used to label selected items missing from the options.</param>
    public async Task LoadOptionsAsync(
        ${singular}ViewModel model,
        ${singular}Dto? current,
        CancellationToken cancellationToken)
    {
${queries.join('\n')}

${assignments.join('\n')}
    }`;
}

function renderSaveUploads(config, groups) {
  const { singular } = webNames(config);
  const blocks = [];

  for (const field of groups.mediaMultiple) {
    const name = field.collectionName;
    const upload = `        foreach (var file in model.${name}Uploads)
        {
            var upload = await _uploader.UploadAsync("${fileFieldKey(config, field)}", file, cancellationToken);
            if (upload.IsSuccess)
            {
                model.${field.commandIdsName}.Add(upload.Value);
            }
            else
            {
                modelState.AddModelError(prefix + nameof(model.${name}Uploads), upload.Error.Message);
            }
        }

        // Render the stored ids, not the posted ones, when the form is shown again.
        modelState.Remove(prefix + nameof(model.${field.commandIdsName}));`;
    blocks.push(
      field.maxFiles == null
        ? upload
        : `        if (model.${field.commandIdsName}.Count + model.${name}Uploads.Count > ${field.maxFiles})
        {
            modelState.AddModelError(prefix + nameof(model.${name}Uploads), "Select at most ${field.maxFiles} files.");
            return false;
        }

${upload}`,
    );
  }

  for (const field of groups.mediaSingle) {
    const id = `model.${field.foreignKeyName}`;
    const uploadName = `model.${field.name}Upload`;
    const remove = isRequiredMedia(field)
      ? `        if (${id} is null && ${uploadName} is null)
        {
            modelState.AddModelError(prefix + nameof(${uploadName}), "Select a file.");
        }`
      : `        else if (model.Remove${field.name})
        {
            ${id} = null;
        }`;
    blocks.push(`        if (${uploadName} is not null)
        {
            var upload = await _uploader.UploadAsync("${fileFieldKey(config, field)}", ${uploadName}, cancellationToken);
            if (upload.IsSuccess)
            {
                ${id} = upload.Value;
            }
            else
            {
                modelState.AddModelError(prefix + nameof(${uploadName}), upload.Error.Message);
            }
        }
${isRequiredMedia(field) ? '\n' : ''}${remove}

        modelState.Remove(prefix + nameof(${id}));${isRequiredMedia(field) ? '' : `
        modelState.Remove(prefix + nameof(model.Remove${field.name}));
        model.Remove${field.name} = false;`}`);
  }

  return `    /// <summary>
    /// Stores the posted files and puts their ids in the model, so they survive a failed save.
    /// Returns false, with ModelState errors, when a file is rejected.
    /// </summary>
    public async Task<bool> SaveUploadsAsync(
        ${singular}ViewModel model,
        ModelStateDictionary modelState,
        string prefix,
        CancellationToken cancellationToken)
    {
${blocks.join('\n\n')}

        return modelState.IsValid;
    }`;
}

/** @param {ReturnType<typeof groupFields>} groups */
function requestLines(groups) {
  const lines = [
    ...[...groups.scalar, ...groups.enums].map((field) => {
      const value = `model.${field.name}`;
      if (!isUtcInput(field)) return [field.name, value];
      return [
        field.name,
        field.nullable
          ? `${value} is null ? null : DateTime.SpecifyKind(${value}.Value, DateTimeKind.Utc)`
          : `DateTime.SpecifyKind(${value}, DateTimeKind.Utc)`,
      ];
    }),
    ...groups.toOne.map((field) => [
      field.foreignKeyName,
      `model.${field.foreignKeyName}${field.nullable ? '' : '.GetValueOrDefault()'}`,
    ]),
    ...groups.toMany.map((field) => [field.commandIdsName, `model.${field.commandIdsName}`]),
    ...groups.mediaSingle.map((field) => [
      field.foreignKeyName,
      `model.${field.foreignKeyName}${isRequiredMedia(field) ? '.GetValueOrDefault()' : ''}`,
    ]),
    ...groups.mediaMultiple.map((field) => [field.commandIdsName, `model.${field.commandIdsName}`]),
  ];
  return lines.map(([name, value]) => `        ${name} = ${value},`).join('\n');
}

/** @param {ReturnType<typeof groupFields>} groups */
function dtoLines(groups) {
  return [
    ...[...groups.scalar, ...groups.enums].map((field) => [field.name, `item.${field.name}`]),
    ...[...groups.toOne, ...groups.mediaSingle].map((field) => [field.foreignKeyName, `item.${field.foreignKeyName}`]),
    ...[...groups.toMany, ...groups.mediaMultiple].map((field) => [field.commandIdsName, `item.${field.commandIdsName}.ToList()`]),
  ].map(([name, value]) => `        ${name} = ${value},`).join('\n');
}

/**
 * @param {string} ns
 */
function renderModelStateExtensions(ns) {
  return `using Microsoft.AspNetCore.Mvc.ModelBinding;
using ${ns}.Application.Common.Exceptions;

namespace ${ns}.Web.Forms;

public static class ModelStateExtensions
{
    /// <summary>Show application validation errors next to the form fields they belong to.</summary>
    public static void AddValidationErrors(
        this ModelStateDictionary modelState,
        ApplicationValidationException exception,
        string prefix = "")
    {
        foreach (var (property, messages) in exception.Errors)
        {
            foreach (var message in messages)
            {
                modelState.AddModelError(prefix + property, message);
            }
        }
    }
}
`;
}
