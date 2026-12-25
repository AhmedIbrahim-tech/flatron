import { SCALAR_TYPES, toTypeScriptType } from '../../fields/field-types.js';
import { pluralizePascal, toCamelCase } from '../../utils/feature-naming.js';
import { toPascalCase } from '../../../utils/naming.js';

const GUID_SCHEMA = 'z.guid()';

const NUMERIC_TYPES = new Set(['int', 'long', 'decimal', 'double']);
const DATE_TYPES = new Set(['DateTime', 'DateTimeOffset']);

function classifyField(field) {
  const kind = field.kind;
  if (kind === 'enum') {
    return 'enum';
  }
  if (kind === 'relationship') {
    return 'relationship';
  }
  if (kind === 'image' || kind === 'file') {
    return 'media';
  }
  return 'scalar';
}

function resolveScalarType(field) {
  if (typeof field.type === 'string' && SCALAR_TYPES.includes(field.type)) {
    return field.type;
  }
  if (typeof field.kind === 'string' && SCALAR_TYPES.includes(field.kind)) {
    return field.kind;
  }
  return 'string';
}

export function toLabel(pascal) {
  return String(pascal)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .trim()
    .replace(/ [A-Z](?=[a-z]|$| )/g, (word) => word.toLowerCase());
}

function isRequired(field) {
  return field.required !== false;
}

function isNullable(field) {
  return field.nullable === true;
}

function requiredGuid(label) {
  return `z.guid("${label} is required.")`;
}

function scalarZod(view) {
  const { type } = view;
  let schema;

  switch (type) {
    case 'string': {
      schema = 'z.string()';
      if (view.required && !view.nullable) {
        schema += view.minLength > 1 ? `.min(${view.minLength})` : `.min(1, "${view.label} is required.")`;
      } else if (view.minLength != null) {
        schema += `.min(${view.minLength})`;
      }
      if (view.maxLength != null) {
        schema += `.max(${view.maxLength})`;
      }
      break;
    }
    case 'int':
    case 'long': {
      schema = 'z.number().int()';
      if (view.minimum != null) schema += `.min(${view.minimum})`;
      if (view.maximum != null) schema += `.max(${view.maximum})`;
      break;
    }
    case 'decimal':
    case 'double': {
      schema = 'z.number()';
      if (view.minimum != null) schema += `.min(${view.minimum})`;
      if (view.maximum != null) schema += `.max(${view.maximum})`;
      break;
    }
    case 'boolean':
      schema = 'z.boolean()';
      break;
    case 'Guid':
      schema = view.nullable ? GUID_SCHEMA : requiredGuid(view.label);
      break;
    case 'DateTime':
    case 'DateTimeOffset':
      schema = `z.string().min(1, "${view.label} is required.")`;
      break;
    default:
      schema = 'z.string()';
  }

  return view.nullable ? `${schema}.nullable()` : schema;
}

function scalarDefault(view) {
  if (view.type === 'boolean') {
    return 'false';
  }
  if (NUMERIC_TYPES.has(view.type)) {
    return view.nullable ? 'null' : '0';
  }
  return view.nullable ? 'null' : '""';
}

function registerOptions(view) {
  if (NUMERIC_TYPES.has(view.type)) {
    return view.nullable
      ? ', { setValueAs: (value) => (value === "" || value === null ? null : Number(value)) }'
      : ', { valueAsNumber: true }';
  }
  return view.nullable ? ', { setValueAs: (value) => value || null }' : '';
}

function plainBinding(view) {
  const { camel, nullable } = view;
  let next = 'event.target.value';
  if (NUMERIC_TYPES.has(view.type)) {
    next = 'event.target.value === "" ? null : Number(event.target.value)';
  } else if (nullable) {
    next = 'event.target.value || null';
  }
  const required = view.required && !nullable ? '\n          required' : '';
  return `value={values.${camel} ?? ""}
          onChange={(event) => onChange("${camel}", ${next})}${required}`;
}

function caption(view) {
  return view.required && !view.nullable ? view.label : `${view.label} <small>(optional)</small>`;
}

function scalarFormNode(view) {
  if (DATE_TYPES.has(view.type)) {
    return controllerNode({
      ...view,
      name: view.camel,
      control: `            <DateTimeField value={field.value} onChange={field.onChange} />`,
    });
  }

  const { camel } = view;
  const isPlain = view.forms === 'none';
  const error = isPlain
    ? ''
    : `
        {form.formState.errors.${camel}?.message ? (
          <p id="${camel}-error" className="ui-error-text" role="alert">
            {form.formState.errors.${camel}.message}
          </p>
        ) : null}`;

  if (view.type === 'boolean') {
    const binding = isPlain
      ? `checked={Boolean(values.${camel})}
            onChange={(event) => onChange("${camel}", event.target.checked)}`
      : `{...form.register("${camel}")}`;
    return `      <div>
        <label className="ui-check">
          <input
            type="checkbox"
            ${binding}
          />
          ${view.label}
        </label>${error}
      </div>`;
  }

  const binding = isPlain
    ? plainBinding(view)
    : `aria-invalid={Boolean(form.formState.errors.${camel})}
          aria-describedby="${camel}-error"
          {...form.register("${camel}"${registerOptions(view)})}`;

  let openTag;
  let className = 'ui-input';
  if (NUMERIC_TYPES.has(view.type)) {
    const step = view.type === 'int' || view.type === 'long' ? '1' : 'any';
    className = 'ui-input ui-input-short';
    openTag = `<input
          id="${camel}"
          type="number"
          step="${step}"`;
  } else if (view.richText) {
    openTag = `<textarea
          id="${camel}"
          rows={8}`;
  } else {
    openTag = `<input
          id="${camel}"
          type="text"`;
  }

  return `      <div className="ui-field">
        <label htmlFor="${camel}">${caption(view)}</label>
        ${openTag}
          className="${className}"
          ${binding}
        />${error}
      </div>`;
}

function controllerNode({ name, control, forms, isGroup = false, ...field }) {
  const wrapper = isGroup ? ` role="group" aria-label="${field.label}"` : '';
  const heading = isGroup
    ? `<span>${caption(field)}</span>`
    : `<label htmlFor="${name}">${caption(field)}</label>`;
  const labelled = isGroup ? control : control.replace(/<(\w+)(\s+)/, `<$1$2id="${name}"$2`);

  if (forms === 'none') {
    const bound = labelled
      .replaceAll('field.value', `values.${name}`)
      .replaceAll('field.onChange', `(value) => onChange(${JSON.stringify(name)}, value)`);
    return `      <div${wrapper} className="ui-field">
        ${heading}
${bound}
      </div>`;
  }

  return `      <Controller
        control={form.control}
        name="${name}"
        render={({ field, fieldState }) => (
          <div${wrapper} className="ui-field">
            ${heading}
${labelled}
            {fieldState.error ? (
              <p className="ui-error-text" role="alert">
                {fieldState.error.message}
              </p>
            ) : null}
          </div>
        )}
      />`;
}

function enumValueLiteral(value) {
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

export function describeField(field, options = {}) {
  const kind = classifyField(field);
  const name = field.name;
  const camel = toCamelCase(name);
  const label = toLabel(name);
  const required = isRequired(field);
  const nullable = isNullable(field);
  const forms = options.forms === 'none' ? 'none' : 'rhf';

  const descriptor = baseDescriptor({ kind, name, camel, label, required, nullable, forms });

  if (kind === 'scalar') {
    return scalarDescriptor(descriptor, field);
  }
  if (kind === 'enum') {
    return enumDescriptor(descriptor, field);
  }
  if (kind === 'relationship') {
    return relationshipDescriptor(descriptor, field);
  }
  return mediaDescriptor(descriptor, field);
}

function baseDescriptor(base) {
  return {
    ...base,
    readLines: [],
    requestLines: [],
    schemaLines: [],
    defaultLines: [],
    initialLines: [],
    enumDecl: null,
    optionsConst: null,
    needsLookupType: false,
    storedMedia: null,
    controls: {
      controller: false,
      lookupSelect: false,
      multiLookupSelect: false,
      enumSelect: false,
      imageUpload: false,
      fileUpload: false,
      dateTime: false,
    },
    formNode: '',
    display: 'text',
    value: '',
    cellClass: '',
    needsOptions: null,
  };
}

function scalarDescriptor(descriptor, field) {
  const type = resolveScalarType(field);
  const view = {
    type,
    camel: descriptor.camel,
    label: descriptor.label,
    required: descriptor.required,
    nullable: descriptor.nullable,
    forms: descriptor.forms,
    richText: field.richText === true,
    minLength: field.minLength ?? null,
    maxLength: field.maxLength ?? null,
    minimum: field.minimum ?? null,
    maximum: field.maximum ?? null,
  };

  const tsType = toTypeScriptType({ type, nullable: descriptor.nullable });

  descriptor.readLines.push(`  ${descriptor.camel}: ${tsType};`);
  descriptor.requestLines.push(`  ${descriptor.camel}: ${tsType};`);
  descriptor.schemaLines.push(`  ${descriptor.camel}: ${scalarZod(view)},`);
  descriptor.defaultLines.push(`  ${descriptor.camel}: ${scalarDefault(view)},`);
  descriptor.initialLines.push(`        ${descriptor.camel}: item.${descriptor.camel},`);
  descriptor.formNode = scalarFormNode(view);
  if (DATE_TYPES.has(type)) {
    descriptor.controls.controller = true;
    descriptor.controls.dateTime = true;
  }

  const path = `item.${descriptor.camel}`;
  if (type === 'boolean') {
    descriptor.display = 'boolean';
    descriptor.value = `{${path} ? "Yes" : "No"}`;
  } else if (DATE_TYPES.has(type)) {
    descriptor.display = 'date';
    descriptor.cellClass = 'ui-nowrap';
    descriptor.value = `{formatDate(${path})}`;
  } else if (NUMERIC_TYPES.has(type)) {
    descriptor.display = 'number';
    descriptor.cellClass = 'ui-num';
    descriptor.value = `{formatNumber(${path})}`;
  } else {
    descriptor.display = view.richText ? 'richText' : type === 'string' ? 'text' : 'id';
    descriptor.value = `{${path} || "—"}`;
  }

  return descriptor;
}

function enumDescriptor(descriptor, field) {
  const enumName = toPascalCase(field.enumName ?? field.enum?.name ?? `${descriptor.name}Enum`);
  const optionsConst = `${toCamelCase(enumName)}Options`;
  const rawValues = Array.isArray(field.enumValues)
    ? field.enumValues
    : Array.isArray(field.enum?.values)
      ? field.enum.values
      : [];
  const values = rawValues.map((option, index) => {
    if (typeof option === 'string') {
      return { name: option, value: index + 1 };
    }
    return {
      name: option.name ?? String(option.value ?? option),
      value: option.value ?? index + 1,
    };
  });
  const { camel, nullable, required } = descriptor;

  const optionRows = values
    .map(
      (option) =>
        `  { value: ${enumValueLiteral(option.value)}, label: ${JSON.stringify(
          option.name,
        )} },`,
    )
    .join('\n');

  descriptor.enumDecl = `export const ${optionsConst} = [
${optionRows}
] as const;

export type ${enumName} = (typeof ${optionsConst})[number]["value"];`;
  descriptor.optionsConst = optionsConst;

  const tsType = nullable ? `${enumName} | null` : enumName;
  descriptor.readLines.push(`  ${camel}: ${tsType};`);
  descriptor.requestLines.push(`  ${camel}: ${tsType};`);

  const literals = values.map((option) => `z.literal(${enumValueLiteral(option.value)})`);
  let zod;
  if (literals.length > 1) {
    zod = `z.union([${literals.join(', ')}])`;
  } else if (literals.length === 1) {
    zod = literals[0];
  } else {
    zod = 'z.number().int()';
  }
  if (nullable) {
    zod += '.nullable()';
  }
  descriptor.schemaLines.push(`  ${camel}: ${zod},`);

  const firstValue = values.length > 0 ? enumValueLiteral(values[0].value) : '0';
  descriptor.defaultLines.push(
    `  ${camel}: ${nullable || !required ? 'null' : firstValue},`,
  );
  descriptor.initialLines.push(`        ${camel}: item.${camel},`);

  descriptor.controls.controller = true;
  descriptor.controls.enumSelect = true;
  descriptor.formNode = controllerNode({
    ...descriptor,
    name: camel,
    control: `            <EnumSelect
              value={field.value}
              onChange={field.onChange}
              options={${optionsConst}}
              placeholder="Select ${descriptor.label.toLowerCase()}"
            />`,
  });

  const optionLabel = `{${optionsConst}.find((option) => option.value === item.${camel})?.label ?? "—"}`;
  descriptor.display = 'enum';
  descriptor.value = `<span className="ui-tag">${optionLabel}</span>`;
  descriptor.needsOptions = optionsConst;

  return descriptor;
}

function relationshipDescriptor(descriptor, field) {
  const rel = field.relationship ?? {};
  const relType = field.relationshipType ?? rel.type ?? 'many-to-one';
  const isCollection = relType === 'many-to-many' || relType === 'one-to-many';
  const targetPascal = toPascalCase(
    field.target ?? rel.targetEntity ?? rel.targetFeature ?? descriptor.name,
  );
  const targetPlural = pluralizePascal(targetPascal);
  const endpoint = `/api/v1/${targetPlural}/Lookup`;
  const { nullable, label } = descriptor;

  if (isCollection) {
    const idsCamel = toCamelCase(field.commandIdsName ?? `${targetPascal}Ids`);
    const collectionCamel = toCamelCase(field.collectionName ?? descriptor.name);
    descriptor.needsLookupType = true;

    descriptor.readLines.push(`  ${idsCamel}: string[];`);
    descriptor.readLines.push(`  ${collectionCamel}: LookupOption[];`);
    descriptor.requestLines.push(`  ${idsCamel}: string[];`);
    descriptor.schemaLines.push(`  ${idsCamel}: z.array(${GUID_SCHEMA}),`);
    descriptor.defaultLines.push(`  ${idsCamel}: [],`);
    descriptor.initialLines.push(`        ${idsCamel}: item.${idsCamel},`);

    descriptor.controls.controller = true;
    descriptor.controls.multiLookupSelect = true;
    descriptor.formNode = controllerNode({
      ...descriptor,
      name: idsCamel,
      isGroup: true,
      control: `            <MultiLookupSelect
              value={field.value}
              onChange={field.onChange}
              endpoint="${endpoint}"
            />`,
    });

    descriptor.display = 'relation';
    descriptor.value = `{item.${collectionCamel}.map((related) => related.displayName).join(", ") || "—"}`;
    return descriptor;
  }

  const idPascal = field.foreignKeyName
    ? toPascalCase(field.foreignKeyName)
    : rel.foreignKey
      ? toPascalCase(rel.foreignKey)
      : `${targetPascal}Id`;
  const idCamel = toCamelCase(idPascal);
  const displayCamel = toCamelCase(field.displayName ?? `${targetPascal}DisplayName`);
  const idType = nullable ? 'string | null' : 'string';

  descriptor.readLines.push(`  ${idCamel}: ${idType};`);
  descriptor.readLines.push(`  ${displayCamel}: string | null;`);
  descriptor.requestLines.push(`  ${idCamel}: ${idType};`);
  descriptor.schemaLines.push(
    `  ${idCamel}: ${nullable ? `${GUID_SCHEMA}.nullable()` : requiredGuid(label)},`,
  );
  descriptor.defaultLines.push(`  ${idCamel}: ${nullable ? 'null' : '""'},`);
  descriptor.initialLines.push(`        ${idCamel}: item.${idCamel},`);

  descriptor.controls.controller = true;
  descriptor.controls.lookupSelect = true;
  descriptor.formNode = controllerNode({
    ...descriptor,
    name: idCamel,
    control: `            <LookupSelect
              value={field.value}
              onChange={field.onChange}
              endpoint="${endpoint}"
              placeholder="Select ${label.toLowerCase()}"
            />`,
  });

  descriptor.display = 'relation';
  descriptor.value = `{item.${displayCamel} ?? "—"}`;
  return descriptor;
}

function mediaDescriptor(descriptor, field) {
  const media = field.media ?? {};
  const multiple =
    field.cardinality === 'multiple' || media.multiple === true;
  const isImage = field.kind === 'image';
  const { nullable, label } = descriptor;

  descriptor.storedMedia = isImage ? 'StoredImage' : 'StoredFileLink';
  descriptor.display = isImage ? 'image' : 'file';
  descriptor.controls.controller = true;
  if (isImage) {
    descriptor.controls.imageUpload = true;
  } else {
    descriptor.controls.fileUpload = true;
  }

  const componentName = isImage ? 'ImageUploadField' : 'FileUploadField';

  const extraProps = [];
  if (isImage) {
    extraProps.push('accept="image/*"');
  } else if (Array.isArray(media.allowedMimeTypes) && media.allowedMimeTypes.length > 0) {
    extraProps.push(`accept=${JSON.stringify(media.allowedMimeTypes.join(","))}`);
  }
  if (typeof field.maxFiles === 'number') {
    extraProps.push(`maxFiles={${field.maxFiles}}`);
  } else if (typeof media.maxFiles === 'number') {
    extraProps.push(`maxFiles={${media.maxFiles}}`);
  }
  const maxSizeBytes = field.maxSize ?? media.maxSizeBytes;
  if (typeof maxSizeBytes === 'number') {
    extraProps.push(`maxSizeBytes={${maxSizeBytes}}`);
  }
  const extraPropsText = extraProps.length
    ? `\n              ${extraProps.join('\n              ')}`
    : '';

  if (multiple) {
    const idsCamel = toCamelCase(field.commandIdsName ?? `${descriptor.name}FileIds`);
    descriptor.readLines.push(`  ${idsCamel}: string[];`);
    descriptor.requestLines.push(`  ${idsCamel}: string[];`);
    descriptor.schemaLines.push(`  ${idsCamel}: z.array(${GUID_SCHEMA}),`);
    descriptor.defaultLines.push(`  ${idsCamel}: [],`);
    descriptor.initialLines.push(`        ${idsCamel}: item.${idsCamel},`);

    descriptor.formNode = controllerNode({
      ...descriptor,
      name: idsCamel,
      isGroup: true,
      control: `            <${componentName}
              value={field.value}
              onChange={field.onChange}
              multiple${extraPropsText}
            />`,
    });

    descriptor.value = isImage
      ? `{item.${idsCamel}.length ? (
                  <span className="ui-choices">
                    {item.${idsCamel}.map((id) => (
                      <StoredImage key={id} fileId={id} className="ui-thumb" />
                    ))}
                  </span>
                ) : "—"}`
      : `{item.${idsCamel}.length ? (
                  <span className="ui-choices">
                    {item.${idsCamel}.map((id, index) => (
                      <StoredFileLink key={id} fileId={id} label={\`File \${index + 1}\`} />
                    ))}
                  </span>
                ) : "—"}`;
    descriptor.imageId = isImage ? `item.${idsCamel}[0]` : null;
    return descriptor;
  }

  const idCamel = toCamelCase(field.foreignKeyName ?? field.commandIdName ?? `${descriptor.name}Id`);
  const idType = nullable ? 'string | null' : 'string';
  descriptor.readLines.push(`  ${idCamel}: ${idType};`);
  descriptor.requestLines.push(`  ${idCamel}: ${idType};`);
  descriptor.schemaLines.push(
    `  ${idCamel}: ${nullable ? `${GUID_SCHEMA}.nullable()` : requiredGuid(label)},`,
  );
  descriptor.defaultLines.push(`  ${idCamel}: ${nullable ? 'null' : '""'},`);
  descriptor.initialLines.push(`        ${idCamel}: item.${idCamel},`);

  descriptor.formNode = controllerNode({
    ...descriptor,
    name: idCamel,
    isGroup: true,
    control: `            <${componentName}
              value={field.value}
              onChange={field.onChange}${extraPropsText}
            />`,
  });

  descriptor.value = isImage
    ? `{item.${idCamel} ? <StoredImage fileId={item.${idCamel}} className="ui-thumb" /> : "—"}`
    : `{item.${idCamel} ? <StoredFileLink fileId={item.${idCamel}} /> : "—"}`;
  descriptor.imageId = isImage ? `item.${idCamel}` : null;
  return descriptor;
}

const TABLE_COLUMNS = 6;
const SUMMARY_FACTS = 3;
const COLUMN_ORDER = ['enum', 'relation', 'image', 'number', 'date', 'boolean', 'text', 'id'];

function mostUseful(fields, limit) {
  const chosen = fields
    .filter((field) => COLUMN_ORDER.includes(field.display))
    .sort((left, right) => COLUMN_ORDER.indexOf(left.display) - COLUMN_ORDER.indexOf(right.display))
    .slice(0, limit);
  return fields.filter((field) => chosen.includes(field));
}

export function arrangeFields(fields) {
  const title = fields.find((field) => field.display === 'text') ?? null;
  const rest = fields.filter((field) => field !== title);
  const image = rest.find((field) => field.display === 'image') ?? null;
  const columns = [...(title ? [title] : []), ...mostUseful(rest, TABLE_COLUMNS - 1)];
  return {
    title,
    image,
    columns: columns.length > 0 ? columns : fields.slice(0, TABLE_COLUMNS),
    summary: mostUseful(
      rest.filter((field) => field.display !== 'image'),
      SUMMARY_FACTS,
    ),
    details: rest.filter((field) => field !== image),
  };
}

export function renderFacts(fields, indent) {
  return fields
    .map((field) =>
      ['<div>', `  <dt>${field.label}</dt>`, `  <dd>${field.value}</dd>`, '</div>']
        .map((line) => `${indent}${line}`)
        .join('\n'),
    )
    .join('\n');
}

export function displayImports(fields, typesModule) {
  const constants = [...new Set(fields.map((field) => field.needsOptions).filter(Boolean))];
  const formatters = [
    ...(fields.some((field) => field.display === 'date') ? ['formatDate'] : []),
    ...(fields.some((field) => field.display === 'number') ? ['formatNumber'] : []),
  ];
  return [
    ...['StoredFileLink', 'StoredImage']
      .filter((name) => fields.some((field) => field.storedMedia === name))
      .map((name) => `import { ${name} } from "@/shared/components/${name}";\n`),
    ...(formatters.length > 0
      ? [`import { ${formatters.join(', ')} } from "@/shared/utils/format";\n`]
      : []),
    ...(constants.length > 0 ? [`import { ${constants.join(', ')} } from "${typesModule}";\n`] : []),
  ].join('');
}

export function recordFields({ title, image, summary }) {
  return [title, image, ...summary].filter(Boolean);
}

function titleText(title, singular) {
  return title ? `{item.${title.camel} || "Untitled ${singular.toLowerCase()}"}` : singular;
}

export function renderRecord(view, { link, singular }) {
  const { title, image, summary } = view;
  const thumbnail = image
    ? `
              {${image.imageId} ? <StoredImage fileId={${image.imageId}} className="ui-thumb" /> : null}`
    : '';
  const facts = summary.length > 0
    ? `
                <dl className="ui-record-facts">
${renderFacts(summary, '                  ')}
                </dl>`
    : '';
  return `            <li key={item.id}>${thumbnail}
              <div>
                <h2>
                  ${link(titleText(title, singular))}
                </h2>${facts}
              </div>
            </li>`;
}

export function detailImports(fields, typesModule) {
  return displayImports([...fields, { display: 'date' }], typesModule);
}

export function renderDetails({ title, image, details }, singular) {
  const picture = image
    ? `
            {${image.imageId} ? (
              <div>
                <dt>${image.label}</dt>
                <dd>
                  <StoredImage fileId={${image.imageId}} alt=${title ? `{item.${title.camel} ?? ""}` : '""'} />
                </dd>
              </div>
            ) : null}`
    : '';
  const facts = details.length > 0 ? `\n${renderFacts(details, '            ')}` : '';
  return `        <article>
          <header className="ui-public-header">
            <h1>${titleText(title, singular)}</h1>
          </header>
          <dl className="ui-facts">${picture}${facts}
            <div>
              <dt>Added</dt>
              <dd>{formatDate(item.createdAtUtc)}</dd>
            </div>
          </dl>
        </article>`;
}
