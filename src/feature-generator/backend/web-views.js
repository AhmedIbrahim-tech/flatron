import { groupFields } from '../fields/field-types.js';
import { acceptedExtensions } from './file-policy.js';
import { allowsPublicRead } from '../feature-profile.js';
import { fieldLabel } from './web-forms.js';

/**
 * Razor markup shared by the MVC views and the Razor Pages of a feature.
 *
 * @typedef {object} ViewTarget
 * @property {(action: string, id?: string) => string} link - tag helper attributes that open an action
 * @property {string} form - attributes of the form element that posts to the current action
 */

const LONG_TEXT_LENGTH = 500;

/** Rich text is HTML from users: it is always shown encoded, never rendered. */
const richText = (expression) => `<div style="white-space: pre-wrap">${expression}</div>`;

/**
 * Visitors can open the page of a public feature but cannot use its management links.
 * @param {object} config
 * @param {string} markup
 * @param {string} indent
 */
function forSignedInUsers(config, markup, indent) {
  if (!markup || !allowsPublicRead(config)) {
    return markup;
  }
  const body = markup.replace(/^(?=.)/gm, '    ');
  return `${indent}@if (User.Identity?.IsAuthenticated == true)\n${indent}{\n${body}${indent}}\n`;
}

/**
 * @param {object} config
 * @param {ViewTarget} target
 * @param {string} model - expression of the PaginationResult
 * @param {string} searchTerm - expression of the current search term
 */
export function renderIndexBody(config, target, model, searchTerm) {
  const { pluralName } = config.feature;
  const ops = config.operations;
  const groups = groupFields(config.fields);
  const columns = [
    ...[...groups.scalar.filter((field) => !field.richText), ...groups.enums].map((field) => [field.name, `item.${field.name}`]),
    ...groups.toOne.map((field) => [field.name, `item.${field.displayName}`]),
  ];
  const rowLink = (action) => `<a ${target.link(action, 'item.Id')}>${action}</a>`;
  const manageLinks = [...(ops.update ? ['Edit'] : []), ...(ops.delete ? ['Delete'] : [])];
  const rowLinks =
    allowsPublicRead(config) && manageLinks.length > 0
      ? `                    ${rowLink('Details')}
                    @if (User.Identity?.IsAuthenticated == true)
                    {
                        <text>| ${manageLinks.map(rowLink).join(' | ')}</text>
                    }`
      : ['Details', ...manageLinks].map((action) => `                    ${rowLink(action)}`).join(' |\n');
  const searchable = groups.scalar.some((field) => field.type === 'string' && field.searchable);
  const pageLink = (offset, label) =>
    `<a ${target.link('Index')} asp-route-pageNumber="@(${model}.CurrentPage ${offset})" asp-route-searchTerm="@${searchTerm}" class="btn btn-outline-secondary">${label}</a>`;

  return `@{
    ViewData["Title"] = "${fieldLabel(pluralName)}";
}

<h1>${fieldLabel(pluralName)}</h1>
${ops.create ? `
${forSignedInUsers(config, `<p>
    <a ${target.link('Create')} class="btn btn-primary">Create New</a>
</p>
`, '')}` : ''}${searchable ? `
<form method="get" class="row g-2 mb-3">
    <div class="col-auto">
        <input type="search" name="searchTerm" value="@${searchTerm}" class="form-control" placeholder="Search" aria-label="Search" />
    </div>
    <div class="col-auto">
        <button type="submit" class="btn btn-outline-primary">Search</button>
    </div>
</form>
` : ''}
<table class="table">
    <thead>
        <tr>
${columns.map(([name]) => `            <th>${fieldLabel(name)}</th>`).join('\n')}
            <th></th>
        </tr>
    </thead>
    <tbody>
        @foreach (var item in ${model}.Data)
        {
            <tr>
${columns.map(([, value]) => `                <td>@${value}</td>`).join('\n')}
                <td>
${rowLinks}
                </td>
            </tr>
        }
    </tbody>
</table>

<nav class="d-flex gap-2 align-items-center" aria-label="Pages">
    @if (${model}.HasPreviousPage)
    {
        ${pageLink('- 1', 'Previous')}
    }
    <span>Page @${model}.CurrentPage of @Math.Max(1, ${model}.TotalPages) (@${model}.TotalCount total)</span>
    @if (${model}.HasNextPage)
    {
        ${pageLink('+ 1', 'Next')}
    }
</nav>
`;
}

/**
 * @param {object} config
 * @param {ViewTarget} target
 * @param {'Create' | 'Edit'} action
 * @param {string} partial - attribute that passes the form model to the partial
 * @param {string} hiddenPrefix - `` or `Input.`
 */
export function renderFormBody(config, target, action, partial, hiddenPrefix) {
  const { singularName } = config.feature;
  const title = `${action} ${fieldLabel(singularName)}`;
  const hasFiles = groupFields(config.fields).media.length > 0;
  const hidden = action === 'Edit'
    ? `            <input type="hidden" asp-for="${hiddenPrefix}Id" />
            <input type="hidden" asp-for="${hiddenPrefix}RowVersion" />\n`
    : '';

  return `@{
    ViewData["Title"] = "${title}";
}

<h1>${title}</h1>
<hr />
<div class="row">
    <div class="col-md-6">
        <form ${target.form}${hasFiles ? ' enctype="multipart/form-data"' : ''}>
            <div asp-validation-summary="ModelOnly" class="text-danger mb-3"></div>
${hidden}            <partial name="_${singularName}Form" ${partial} />
            <div class="mt-3">
                <button type="submit" class="btn btn-primary">${action === 'Create' ? 'Create' : 'Save'}</button>
                <a ${target.link('Index')} class="btn btn-secondary ms-2">Back to List</a>
            </div>
        </form>
    </div>
</div>

@section Scripts {
    <partial name="_ValidationScriptsPartial" />
}
`;
}

/**
 * Inputs shared by the create and edit forms.
 * @param {object} config
 * @param {string} modelType
 */
export function renderFormPartial(config, modelType) {
  const groups = groupFields(config.fields);
  const inputs = [
    ...groups.scalar.map(scalarInput),
    ...groups.enums.map((field) =>
      selectInput(field.name, `Html.GetEnumSelectList<${field.enumName}>()`, true)),
    ...groups.toOne.map((field) =>
      selectInput(field.foreignKeyName, `Model.${field.name}Options`, true)),
    ...groups.toMany.map((field) =>
      selectInput(field.commandIdsName, `Model.${field.collectionName}Options`, false)),
    ...groups.mediaSingle.map(singleFileInput),
    ...groups.mediaMultiple.map(multipleFileInput),
  ];
  const usings = groups.enums.length > 0 ? `@using ${config.projectName}.Domain.Enums\n` : '';
  return `${usings}@model ${modelType}\n\n${inputs.join('\n')}\n`;
}

function scalarInput(field) {
  if (field.type === 'boolean') {
    return `<div class="form-check mb-3">
    <input asp-for="${field.name}" class="form-check-input" />
    <label asp-for="${field.name}" class="form-check-label"></label>
    <span asp-validation-for="${field.name}" class="text-danger"></span>
</div>`;
  }
  const isLongText = field.richText || (field.type === 'string' && field.maxLength > LONG_TEXT_LENGTH);
  const format = field.type === 'DateTimeOffset' ? ' asp-format="{0:yyyy-MM-ddTHH:mm:sszzz}"' : '';
  return inputGroup(
    field.name,
    isLongText
      ? `<textarea asp-for="${field.name}" class="form-control" rows="${field.richText ? 8 : 4}"></textarea>`
      : `<input asp-for="${field.name}"${format} class="form-control" />`,
  );
}

function selectInput(name, items, hasEmptyOption) {
  return inputGroup(
    name,
    hasEmptyOption
      ? `<select asp-for="${name}" asp-items="${items}" class="form-select">
        <option value=""></option>
    </select>`
      : `<select asp-for="${name}" asp-items="${items}" class="form-select"></select>`,
  );
}

function inputGroup(name, control) {
  return `<div class="mb-3">
    <label asp-for="${name}" class="form-label"></label>
    ${control}
    <span asp-validation-for="${name}" class="text-danger"></span>
</div>`;
}

function preview(field, id) {
  return field.kind === 'image'
    ? `<a href="~/Files/@${id}" target="_blank"><img src="~/Files/@${id}" alt="${fieldLabel(field.name)}" class="img-thumbnail" style="max-height: 80px" /></a>`
    : `<a href="~/Files/@${id}">Download ${fieldLabel(field.name)}</a>`;
}

function singleFileInput(field) {
  const removable = !(field.required && !field.nullable);
  return `<div class="mb-3">
    <label asp-for="${field.name}Upload" class="form-label"></label>
    <input type="hidden" asp-for="${field.foreignKeyName}" />
    @if (Model.${field.foreignKeyName} is not null)
    {
        <div class="mb-2">
            ${preview(field, `Model.${field.foreignKeyName}`)}
        </div>${removable ? `
        <div class="form-check mb-2">
            <input asp-for="Remove${field.name}" class="form-check-input" />
            <label asp-for="Remove${field.name}" class="form-check-label"></label>
        </div>` : ''}
    }
    <input asp-for="${field.name}Upload" class="form-control" accept="${acceptedExtensions(field)}" />
    <span asp-validation-for="${field.name}Upload" class="text-danger"></span>
    <span asp-validation-for="${field.foreignKeyName}" class="text-danger"></span>
</div>`;
}

function multipleFileInput(field) {
  const name = field.collectionName;
  return `<div class="mb-3">
    <label asp-for="${name}Uploads" class="form-label"></label>
    @foreach (var fileId in Model.${field.commandIdsName})
    {
        <div class="form-check mb-2">
            <label class="form-check-label">
                <input type="checkbox" class="form-check-input" name="@Html.NameFor(model => model.${field.commandIdsName})" value="@fileId" checked />
                Keep
            </label>
            ${preview(field, 'fileId')}
        </div>
    }
    <input asp-for="${name}Uploads" class="form-control" accept="${acceptedExtensions(field)}" />
    <span asp-validation-for="${name}Uploads" class="text-danger"></span>
    <span asp-validation-for="${field.commandIdsName}" class="text-danger"></span>
</div>`;
}

/**
 * Definition list used by the details and delete pages.
 * @param {object} config
 * @param {string} item - expression of the DTO
 */
function definitionList(config, item) {
  const groups = groupFields(config.fields);
  const rows = [
    ...[...groups.scalar, ...groups.enums].map((field) => {
      const value = `@${item}.${field.name}`;
      return [field.name, field.richText ? richText(value) : value];
    }),
    ...groups.toOne.map((field) => [field.name, `@${item}.${field.displayName}`]),
    ...groups.toMany.map((field) => [
      field.collectionName,
      `@string.Join(", ", ${item}.${field.collectionName}.Select(related => related.DisplayName))`,
    ]),
    ...groups.mediaSingle.map((field) => {
      const id = `${item}.${field.foreignKeyName}`;
      return [
        field.name,
        field.required && !field.nullable
          ? preview(field, id)
          : `@if (${id} is not null)
            {
                ${preview(field, id)}
            }`,
      ];
    }),
    ...groups.mediaMultiple.map((field) => [
      field.collectionName,
      `@foreach (var fileId in ${item}.${field.commandIdsName})
            {
                ${preview(field, 'fileId')}
            }`,
    ]),
  ];
  return `    <dl class="row">
${rows.map(([name, value]) => `        <dt class="col-sm-3">${fieldLabel(name)}</dt>
        <dd class="col-sm-9">
            ${value}
        </dd>`).join('\n')}
    </dl>`;
}

/**
 * @param {object} config
 * @param {ViewTarget} target
 * @param {string} item
 */
export function renderDetailsBody(config, target, item) {
  const title = fieldLabel(config.feature.singularName);
  return `@{
    ViewData["Title"] = "${title} Details";
}

<h1>${title} Details</h1>
<hr />
<div>
${definitionList(config, item)}
</div>
<div>
${forSignedInUsers(config, config.operations.update ? `    <a ${target.link('Edit', `${item}.Id`)} class="btn btn-primary">Edit</a>\n` : '', '    ')}    <a ${target.link('Index')} class="btn btn-secondary ms-2">Back to List</a>
</div>
`;
}

/**
 * @param {object} config
 * @param {ViewTarget} target
 * @param {string} item
 */
export function renderDeleteBody(config, target, item) {
  const title = `Delete ${fieldLabel(config.feature.singularName)}`;
  return `@{
    ViewData["Title"] = "${title}";
}

<h1>${title}</h1>
<h3>Are you sure you want to delete this?</h3>
<hr />
<div>
${definitionList(config, item)}

    <form ${target.form}>
        <button type="submit" class="btn btn-danger">Delete</button>
        <a ${target.link('Index')} class="btn btn-secondary ms-2">Cancel</a>
    </form>
</div>
`;
}
