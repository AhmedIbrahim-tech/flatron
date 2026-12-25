import { groupFields } from '../fields/field-types.js';
import { arrangeFields } from '../frontend/react/field-view.js';
import { acceptedExtensions } from './file-policy.js';
import { allowsPublicRead } from '../feature-profile.js';
import { fieldLabel } from './web-forms.js';

const LONG_TEXT_LENGTH = 500;
const NUMBER_TYPES = new Set(['int', 'long', 'decimal', 'double']);
const DATE_TYPES = new Set(['DateTime', 'DateTimeOffset']);
const SIGNED_IN = '@if (User.Identity?.IsAuthenticated == true)';

const orDash = (expression) => `@(${expression} ?? "—")`;

function forSignedInUsers(config, markup, indent) {
  if (!markup || !allowsPublicRead(config)) {
    return markup;
  }
  const body = markup.replace(/^(?=.)/gm, '    ');
  return `${indent}${SIGNED_IN}\n${indent}{\n${body}${indent}}\n`;
}

function describeScalar(field, value) {
  const access = field.nullable ? '?' : '';
  const formatted = (format) => {
    const text = `${value}${access}.ToString("${format}")`;
    return field.nullable ? orDash(text) : `@${text}`;
  };
  if (field.type === 'boolean') {
    const text = `${value}${field.nullable ? ' == true' : ''} ? "Yes" : "No"`;
    return { display: 'boolean', value: `@(${field.nullable ? `${value} is null ? "—" : ` : ''}${text})` };
  }
  if (DATE_TYPES.has(field.type)) {
    return { display: 'date', cellClass: 'ui-nowrap', value: formatted('d MMM yyyy') };
  }
  if (NUMBER_TYPES.has(field.type)) {
    return { display: 'number', cellClass: 'ui-num', value: formatted('#,##0.######') };
  }
  if (field.type !== 'string') {
    return { display: 'id', value: `@${value}` };
  }
  return {
    display: field.richText ? 'richText' : 'text',
    value: field.richText ? `<div style="white-space: pre-line">${orDash(value)}</div>` : orDash(value),
  };
}

function describeFields(config, item) {
  const groups = groupFields(config.fields);
  const described = (field, name, view) => ({ name, label: fieldLabel(name), required: field.required, ...view });
  return [
    ...groups.scalar.map((field) =>
      described(field, field.name, describeScalar(field, `${item}.${field.name}`))),
    ...groups.enums.map((field) =>
      described(field, field.name, {
        display: 'enum',
        value: `<span class="ui-tag">${field.nullable ? orDash(`${item}.${field.name}?.ToString()`) : `@${item}.${field.name}`}</span>`,
      })),
    ...groups.toOne.map((field) =>
      described(field, field.name, { display: 'relation', value: orDash(`${item}.${field.displayName}`) })),
    ...groups.toMany.map((field) => {
      const related = `${item}.${field.collectionName}`;
      return described(field, field.collectionName, {
        display: 'relation',
        value: `@(${related}.Count > 0 ? string.Join(", ", ${related}.Select(related => related.DisplayName)) : "—")`,
      });
    }),
    ...groups.mediaSingle.map((field) => {
      const id = `${item}.${field.foreignKeyName}`;
      const optional = !(field.required && !field.nullable);
      return described(field, field.name, {
        display: field.kind,
        value: optional
          ? `@if (${id} is null)
{
    <text>—</text>
}
else
{
    ${preview(field, id)}
}`
          : preview(field, id),
      });
    }),
    ...groups.mediaMultiple.map((field) => {
      const ids = `${item}.${field.commandIdsName}`;
      return described(field, field.collectionName, {
        display: field.kind,
        value: `@if (!${ids}.Any())
{
    <text>—</text>
}
<div class="ui-choices">
    @foreach (var fileId in ${ids})
    {
        ${preview(field, 'fileId')}
    }
</div>`,
      });
    }),
  ];
}

function preview(field, id) {
  return field.kind === 'image'
    ? `<a href="~/Files/@${id}" class="ui-thumb"><img src="~/Files/@${id}" alt="${fieldLabel(field.name)}" loading="lazy" /></a>`
    : `<a href="~/Files/@${id}" class="ui-link">Download</a>`;
}

const indentBy = (text, spaces) => text.replace(/^(?=.)/gm, ' '.repeat(spaces));

export function renderIndexBody(config, target, model, searchTerm) {
  const { pluralName, singularName } = config.feature;
  const ops = config.operations;
  const plural = fieldLabel(pluralName);
  const singular = fieldLabel(singularName).toLowerCase();
  const { title, columns } = arrangeFields(describeFields(config, 'item'));
  const searchable = groupFields(config.fields).scalar.some((field) => field.type === 'string' && field.searchable);
  const detailsLink = (text) => `<a ${target.link('Details', 'item.Id')} class="ui-link">${text}</a>`;
  const manage = [
    ...(ops.update ? [`<a ${target.link('Edit', 'item.Id')} class="ui-link">Edit</a>`] : []),
    ...(ops.delete ? [`<a ${target.link('Delete', 'item.Id')} class="ui-link-danger">Delete</a>`] : []),
  ];
  const rowActions = [...(title ? [] : [detailsLink('Details')]), ...manage];
  const cells = columns.map((field) => {
    const value = field === title ? detailsLink(field.value) : field.value;
    const cellClass = field.cellClass ? ` class="${field.cellClass}"` : '';
    return `                    <td data-label="${field.label}"${cellClass}>\n${indentBy(value, 24)}\n                    </td>\n`;
  });
  const actionsHeader = '                <th><span class="ui-sr-only">Actions</span></th>\n';
  const actionsCell = `                    <td class="ui-cell-actions">
                        <div class="ui-row-actions">
${rowActions.map((link) => `                            ${link}`).join('\n')}
                        </div>
                    </td>
`;
  const onlyForSignedIn = (markup, indent) => (title ? forSignedInUsers(config, markup, indent) : markup);
  const createLink = (indent, label) =>
    forSignedInUsers(config, `${indent}<a ${target.link('Create')} class="ui-btn ui-btn-primary">${label}</a>\n`, indent);
  const pageLink = (offset, label, isAvailable) => `            @if (${model}.${isAvailable})
            {
                <a ${target.link('Index')} asp-route-pageNumber="@(${model}.CurrentPage ${offset})" asp-route-searchTerm="@${searchTerm}" class="ui-btn ui-btn-ghost">${label}</a>
            }
            else
            {
                <span class="ui-btn ui-btn-ghost" aria-disabled="true">${label}</span>
            }`;
  const emptyState = `        <h2>No ${plural.toLowerCase()} yet</h2>
${ops.create ? createLink('        ', `Add ${singular}`) : ''}`;

  return `@{
    ViewData["Title"] = "${plural}";
${searchable ? `    var isSearching = !string.IsNullOrWhiteSpace(${searchTerm} as string);\n` : ''}    var first = (${model}.CurrentPage - 1) * ${model}.PageSize + 1;
    var last = Math.Min(${model}.CurrentPage * ${model}.PageSize, ${model}.TotalCount);
}

<div class="ui-page-header">
    <h1>${plural}</h1>
${ops.create ? createLink('    ', `Add ${singular}`) : ''}</div>
${ops.create || ops.update || ops.delete ? `
@if (TempData["Notice"] is string notice)
{
    <p class="ui-alert-ok" role="status">@notice</p>
}
` : ''}${searchable ? `
<form method="get" role="search" class="ui-toolbar">
    <div class="ui-searchbox">
        <input type="search" name="searchTerm" value="@${searchTerm}" class="ui-input" aria-label="Search ${plural.toLowerCase()}" />
        <button type="submit" class="ui-btn ui-btn-ghost">Search</button>
    </div>
    @if (isSearching)
    {
        <a ${target.link('Index')} asp-route-searchTerm="" class="ui-link">Clear search</a>
    }
</form>
` : ''}
@if (${model}.TotalCount == 0)
{
    <div class="ui-empty">
${searchable ? `        @if (isSearching)
        {
            <h2>Nothing matches “@${searchTerm}”</h2>
            <p>Check the spelling or search for something shorter.</p>
        }
        else
        {
${indentBy(emptyState, 4)}        }
` : emptyState}    </div>
}
else
{
    <div class="ui-table-wrap">
        <table class="ui-table">
            <thead>
            <tr>
${columns.map(({ label, cellClass }) => `                <th scope="col"${cellClass === 'ui-num' ? ' class="ui-num"' : ''}>${label}</th>`).join('\n')}
${rowActions.length > 0 ? onlyForSignedIn(actionsHeader, '                ') : ''}            </tr>
            </thead>
            <tbody>
            @foreach (var item in ${model}.Data)
            {
                <tr>
${cells.join('')}${rowActions.length > 0 ? onlyForSignedIn(actionsCell, '                    ') : ''}                </tr>
            }
            </tbody>
        </table>
    </div>

    <nav class="ui-pager" aria-label="Pages">
        @if (${model}.TotalPages > 1)
        {
            <p>@first–@last of @${model}.TotalCount</p>
            <svg class="ui-range" viewBox="0 0 @${model}.TotalCount 1" preserveAspectRatio="none" aria-hidden="true">
                <rect x="@(first - 1)" width="@(last - first + 1)" height="1" />
            </svg>
            <div class="ui-pager-actions">
${pageLink('- 1', 'Previous', 'HasPreviousPage')}
${pageLink('+ 1', 'Next', 'HasNextPage')}
            </div>
        }
        else
        {
            <p>@${model}.TotalCount total</p>
        }
    </nav>
}
`;
}

export function renderFormBody(config, target, action, partial, hiddenPrefix) {
  const { singularName, pluralName } = config.feature;
  const isCreate = action === 'Create';
  const title = `${isCreate ? 'Add' : 'Edit'} ${fieldLabel(singularName).toLowerCase()}`;
  const hasFiles = groupFields(config.fields).media.length > 0;
  const hidden = isCreate
    ? ''
    : `    <input type="hidden" asp-for="${hiddenPrefix}Id" />
    <input type="hidden" asp-for="${hiddenPrefix}RowVersion" />\n`;

  return `@{
    ViewData["Title"] = "${title}";
}

${backLink(target, pluralName)}
<div class="ui-page-header">
    <h1>${title}</h1>
</div>
<form ${target.form}${hasFiles ? ' enctype="multipart/form-data"' : ''} class="ui-form">
    <div asp-validation-summary="ModelOnly" class="ui-alert" role="alert"></div>
${hidden}    <partial name="_${singularName}Form" ${partial} />
    <div class="ui-form-actions">
        <button type="submit" class="ui-btn ui-btn-primary">${isCreate ? title : 'Save changes'}</button>
        <a ${target.link('Index')} class="ui-btn ui-btn-ghost">Cancel</a>
    </div>
</form>

@section Scripts {
    <partial name="_ValidationScriptsPartial" />
}
`;
}

function backLink(target, pluralName) {
  return `<a ${target.link('Index')} class="ui-back">Back to ${fieldLabel(pluralName).toLowerCase()}</a>`;
}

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
    return `<div class="ui-field">
    <div class="ui-check">
        <input asp-for="${field.name}" />
        <label asp-for="${field.name}"></label>
    </div>
    <span asp-validation-for="${field.name}" class="ui-error-text"></span>
</div>`;
  }
  const isLongText = field.richText || (field.type === 'string' && field.maxLength > LONG_TEXT_LENGTH);
  const format = field.type === 'DateTimeOffset' ? ' asp-format="{0:yyyy-MM-ddTHH:mm:sszzz}"' : '';
  return inputGroup(
    field.name,
    isLongText
      ? `<textarea asp-for="${field.name}" class="ui-input" rows="${field.richText ? 8 : 4}"></textarea>`
      : `<input asp-for="${field.name}"${format} class="ui-input" />`,
  );
}

function selectInput(name, items, hasEmptyOption) {
  return inputGroup(
    name,
    hasEmptyOption
      ? `<select asp-for="${name}" asp-items="${items}" class="ui-input">
        <option value=""></option>
    </select>`
      : `<select asp-for="${name}" asp-items="${items}" data-val="false" class="ui-input"></select>`,
  );
}

function inputGroup(name, control) {
  return `<div class="ui-field">
    <label asp-for="${name}"></label>
    ${control}
    <span asp-validation-for="${name}" class="ui-error-text"></span>
</div>`;
}

function singleFileInput(field) {
  const removable = !(field.required && !field.nullable);
  return `<div class="ui-field">
    <label asp-for="${field.name}Upload"></label>
    <input type="hidden" asp-for="${field.foreignKeyName}" />
    @if (Model.${field.foreignKeyName} is not null)
    {
        ${preview(field, `Model.${field.foreignKeyName}`)}${removable ? `
        <div class="ui-check">
            <input asp-for="Remove${field.name}" />
            <label asp-for="Remove${field.name}"></label>
        </div>` : ''}
    }
    <input asp-for="${field.name}Upload" class="ui-input" accept="${acceptedExtensions(field)}" />
    <span asp-validation-for="${field.name}Upload" class="ui-error-text"></span>
    <span asp-validation-for="${field.foreignKeyName}" class="ui-error-text"></span>
</div>`;
}

function multipleFileInput(field) {
  const name = field.collectionName;
  return `<div class="ui-field">
    <label asp-for="${name}Uploads"></label>
    @foreach (var fileId in Model.${field.commandIdsName})
    {
        <div class="ui-check">
            <label class="ui-check">
                <input type="checkbox" name="@Html.NameFor(model => model.${field.commandIdsName})" value="@fileId" checked />
                Keep
            </label>
            ${preview(field, 'fileId')}
        </div>
    }
    <input asp-for="${name}Uploads" data-val="false" class="ui-input" accept="${acceptedExtensions(field)}" />
    <span asp-validation-for="${name}Uploads" class="ui-error-text"></span>
    <span asp-validation-for="${field.commandIdsName}" class="ui-error-text"></span>
</div>`;
}

function definitionList(config, item) {
  const { title, details, image } = arrangeFields(describeFields(config, item));
  const fact = (label, value) => `    <div>
        <dt>${label}</dt>
        <dd>
${indentBy(value, 12)}
        </dd>
    </div>`;
  const rows = [...(image ? [image] : []), ...details].map((field) =>
    fact(field.label, field.value.replaceAll('class="ui-thumb"', 'class="ui-thumb ui-thumb-lg"')));
  return {
    heading: title ? `@(${item}.${title.name} ?? "${fieldLabel(config.feature.singularName)}")` : fieldLabel(config.feature.singularName),
    facts: `<dl class="ui-facts">
${rows.join('\n')}
    <div>
        <dt>Added</dt>
        <dd>@${item}.CreatedAtUtc.ToLocalTime().ToString("d MMM yyyy")</dd>
    </div>
</dl>`,
  };
}

export function renderDetailsBody(config, target, item) {
  const { heading, facts } = definitionList(config, item);
  const ops = config.operations;
  const links = [
    ...(ops.update ? [`        <a ${target.link('Edit', `${item}.Id`)} class="ui-btn ui-btn-ghost">Edit</a>\n`] : []),
    ...(ops.delete ? [`        <a ${target.link('Delete', `${item}.Id`)} class="ui-btn ui-btn-ghost">Delete</a>\n`] : []),
  ].join('');
  const actions = links ? `    <div class="ui-pager-actions">\n${links}    </div>\n` : '';
  return `@{
    ViewData["Title"] = "${fieldLabel(config.feature.singularName)}";
}

${backLink(target, config.feature.pluralName)}
<div class="ui-page-header">
    <h1>${heading}</h1>
${forSignedInUsers(config, actions, '    ')}</div>
${facts}
`;
}

export function renderDeleteBody(config, target, item) {
  const { heading, facts } = definitionList(config, item);
  const singular = fieldLabel(config.feature.singularName).toLowerCase();
  return `@{
    ViewData["Title"] = "Delete ${singular}";
}

${backLink(target, config.feature.pluralName)}
<div class="ui-page-header">
    <div>
        <h1>Delete ${heading}?</h1>
        <p>It will no longer appear in the list.</p>
    </div>
</div>
${facts}
<form ${target.form} class="ui-actions">
    <button type="submit" class="ui-btn ui-btn-danger">Delete ${singular}</button>
    <a ${target.link('Index')} class="ui-btn ui-btn-ghost">Cancel</a>
</form>
`;
}
