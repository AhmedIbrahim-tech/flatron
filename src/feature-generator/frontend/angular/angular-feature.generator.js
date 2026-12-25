import path from 'node:path';
import { toTypeScriptType } from '../../fields/field-types.js';
import { arrangeFields, recordFields, toLabel } from '../react/field-view.js';
import { deleteMessage } from '../react/react-feature-state.js';
import { pluralizePascal, toCamelCase } from '../../utils/feature-naming.js';
import { getFrontendFilePath } from '../../../utils/project-paths.js';
import { renderSignalStore } from './signal-store.js';

export function planAngularFeatureFiles(config) {
  const ctx = buildContext(config);
  const base = getFrontendFilePath(config, 'src', 'app', 'features', ctx.kebabPlural);

  const files = [];

  files.push({
    relativePath: path.join(base, 'models', `${ctx.kebab}.model.ts`),
    contents: renderModel(ctx),
  });
  files.push({
    relativePath: path.join(base, 'services', `${ctx.kebab}.service.ts`),
    contents: renderService(ctx),
  });
  const storeFiles = ctx.usesNgRx
    ? [
        ['state', renderState],
        ['actions', renderActions],
        ['reducer', renderReducer],
        ['effects', renderEffects],
        ['selectors', renderSelectors],
      ]
    : [['store', renderSignalStore]];
  for (const [name, render] of storeFiles) {
    files.push({
      relativePath: path.join(base, 'store', `${ctx.kebab}.${name}.ts`),
      contents: render(ctx),
    });
  }

  files.push({
    relativePath: path.join(
      base,
      'components',
      `${ctx.kebab}-form`,
      `${ctx.kebab}-form.component.ts`,
    ),
    contents: renderFormComponent(ctx),
  });
  files.push({
    relativePath: path.join(
      base,
      'components',
      `${ctx.kebab}-table`,
      `${ctx.kebab}-table.component.ts`,
    ),
    contents: renderTableComponent(ctx),
  });
  if (ctx.ops.search) {
    files.push({
      relativePath: path.join(
        base,
        'components',
        `${ctx.kebab}-filters`,
        `${ctx.kebab}-filters.component.ts`,
      ),
      contents: renderFiltersComponent(ctx),
    });
  }

  files.push({
    relativePath: path.join(
      base,
      'pages',
      `${ctx.kebabPlural}-page`,
      `${ctx.kebabPlural}-page.component.ts`,
    ),
    contents: renderListPage(ctx, { isPublic: false }),
  });
  if (ctx.ops.create) {
    files.push({
      relativePath: path.join(
        base,
        'pages',
        `create-${ctx.kebab}-page`,
        `create-${ctx.kebab}-page.component.ts`,
      ),
      contents: renderCreatePage(ctx),
    });
  }
  if (ctx.ops.update) {
    files.push({
      relativePath: path.join(
        base,
        'pages',
        `edit-${ctx.kebab}-page`,
        `edit-${ctx.kebab}-page.component.ts`,
      ),
      contents: renderEditPage(ctx),
    });
  }

  files.push({
    relativePath: path.join(base, `${ctx.kebab}.routes.ts`),
    contents: renderRoutes(ctx, { publicOnly: false }),
  });
  if (ctx.surface.public) {
    files.push({
      relativePath: path.join(
        base,
        'pages',
        `public-${ctx.kebabPlural}-page`,
        `public-${ctx.kebabPlural}-page.component.ts`,
      ),
      contents: renderListPage(ctx, { isPublic: true }),
    });
    files.push({
      relativePath: path.join(
        base,
        'pages',
        `${ctx.kebab}-details-page`,
        `${ctx.kebab}-details-page.component.ts`,
      ),
      contents: renderDetailsPage(ctx),
    });
    files.push({
      relativePath: path.join(base, `${ctx.kebab}.public.routes.ts`),
      contents: renderRoutes(ctx, { publicOnly: true }),
    });
  }

  return files;
}

function buildContext(config) {
  const {
    singularName: Singular,
    pluralName: Plural,
    camelName: camel,
    camelPluralName: camelPlural,
    kebabName: kebab,
    kebabPluralName: kebabPlural,
  } = config.feature;

  const ops = config.operations;

  const normalized = (config.fields ?? []).map((field) => normalizeNgField(field));
  const surface = config.surface ?? { dashboard: true, public: false };

  const enumMap = new Map();
  for (const field of normalized) {
    if (field.kind === 'enum' && !enumMap.has(field.enumName)) {
      enumMap.set(field.enumName, {
        enumName: field.enumName,
        labelName: `${toCamelCase(field.enumName)}Label`,
        values: field.enumValues,
      });
    }
  }

  const enums = Array.from(enumMap.values());
  const optionLabels = Object.fromEntries(enums.map(({ enumName, labelName }) => [enumName, labelName]));
  const fields = normalized.map((field) => ({ ...field, ...describeDisplay(field, optionLabels) }));

  return {
    Singular,
    Plural,
    camel,
    camelPlural,
    kebab,
    kebabPlural,
    ops,
    fields,
    surface,
    enums,
    optionLabels,
    enSingular: config.labels?.enSingular ?? Singular,
    enPlural: config.labels?.enPlural ?? Plural,
    listUrl: surface.dashboard ? `/dashboard/${kebabPlural}` : `/${kebabPlural}`,
    featureKey: camel,
    usesNgRx: config.frontend?.state !== 'none',
  };
}

function describeDisplay(field, optionLabels) {
  const value = `item.${field.control}`;
  if (field.kind === 'enum') {
    return {
      display: 'enum',
      value: `<span class="ui-tag">{{ ${optionLabels[field.enumName]}(${value}) }}</span>`,
    };
  }
  if (field.kind === 'relationship') {
    return {
      display: 'relation',
      value: field.multiple
        ? `@for (related of item.${field.displayProp}; track related.id) {
{{ related.displayName }}@if (!$last) {, }
} @empty { — }`
        : `{{ item.${field.displayProp} || "—" }}`,
    };
  }
  if (field.kind === 'image') {
    return {
      display: 'image',
      imageId: field.multiple ? `${value}[0]` : value,
      value: field.multiple
        ? `<span class="ui-choices">
  @for (fileId of ${value}; track fileId) {
    <app-stored-image class="ui-thumb" [fileId]="fileId" />
  } @empty { — }
</span>`
        : `@if (${value}; as fileId) {
  <app-stored-image class="ui-thumb" [fileId]="fileId" />
} @else { — }`,
    };
  }
  if (field.kind === 'file') {
    return {
      display: 'file',
      value: field.multiple
        ? `<span class="ui-choices">
  @for (fileId of ${value}; track fileId) {
    <app-stored-file-link [fileId]="fileId" [label]="'File ' + ($index + 1)" />
  } @empty { — }
</span>`
        : `@if (${value}; as fileId) {
  <app-stored-file-link [fileId]="fileId" />
} @else { — }`,
    };
  }
  if (field.type === 'boolean') {
    return { display: 'boolean', value: `{{ ${value} ? "Yes" : "No" }}` };
  }
  if (isDateTime(field)) {
    return { display: 'date', cellClass: 'ui-nowrap', value: `{{ formatDate(${value}) }}` };
  }
  if (isNumber(field)) {
    return { display: 'number', cellClass: 'ui-num', value: `{{ formatNumber(${value}) }}` };
  }
  return {
    display: field.richText ? 'richText' : field.type === 'string' ? 'text' : 'id',
    value: `{{ ${value} || "—" }}`,
  };
}

function renderStoreImports(ctx, selectors, options = {}) {
  if (!ctx.usesNgRx) {
    return { framework: '', local: `import { ${ctx.Singular}Store } from "../../store/${ctx.kebab}.store";` };
  }
  return {
    framework: `${options.actions$ ? 'import { Actions, ofType } from "@ngrx/effects";\n' : ''}import { Store } from "@ngrx/store";\n`,
    local: `import { ${ctx.Singular}Actions } from "../../store/${ctx.kebab}.actions";
import {
${selectors.map((selector) => `  ${selector},`).join('\n')}
} from "../../store/${ctx.kebab}.selectors";`,
  };
}

function readStore(ctx, member, selector) {
  return ctx.usesNgRx ? `this.store.selectSignal(${selector})` : `this.store.${member}`;
}

function renderLeaveAfterSave(ctx, operation) {
  return ctx.usesNgRx
    ? `    inject(Actions)
      .pipe(ofType(${ctx.Singular}Actions.${operation}${ctx.Singular}Success), takeUntilDestroyed())
      .subscribe(() => this.cancel());`
    : '    this.store.saved$.pipe(takeUntilDestroyed()).subscribe(() => this.cancel());';
}

function normalizeNgField(field) {
  const name = field.name;
  const camel = toCamelCase(name);
  const label = toLabel(name);
  const kind = resolveKind(field);
  const required = field.required !== false;
  const nullable = field.nullable === true || (!required && field.nullable !== false);

  if (kind === 'enum') {
    const enumName = field.enum?.name ?? field.enumName ?? name;
    const values = (field.enum?.values ?? field.enumValues ?? []).map((option, index) =>
      typeof option === 'string'
        ? { name: option, value: index + 1 }
        : { name: option.name ?? String(option.value), value: option.value ?? index + 1 },
    );
    const tsType = enumName;
    return {
      ...field,
      name,
      camel,
      label,
      kind,
      required,
      nullable,
      enumName,
      enumValues: values,
      control: camel,
      readType: required ? tsType : `${tsType} | null`,
      inputType: required ? tsType : `${tsType} | null`,
      initial: 'null',
    };
  }

  if (kind === 'relationship') {
    const relationshipType =
      field.relationshipType ?? field.relationship?.type ?? null;
    const multiple =
      relationshipType === 'many-to-many' ||
      relationshipType === 'one-to-many' ||
      field.relationship?.multiple === true ||
      field.multiple === true;
    const target = toPascal(
      field.target ?? field.relationship?.target ?? (multiple ? singularize(name) : name),
    );
    const targetCamel = toCamelCase(target);
    const control = multiple
      ? toCamelCase(field.commandIdsName ?? `${target}Ids`)
      : toCamelCase(field.foreignKeyName ?? field.commandIdName ?? `${targetCamel}Id`);
    const optionsMember = `${targetCamel}Options`;
    return {
      ...field,
      name,
      camel,
      label,
      kind,
      required,
      nullable,
      multiple,
      target,
      targetCamel,
      control,
      optionsMember,
      displayProp: multiple
        ? toCamelCase(field.collectionName ?? name)
        : toCamelCase(field.displayName ?? `${target}DisplayName`),
      lookupEndpoint: `/api/v1/${pluralizePascal(target)}/Lookup`,
      readType: multiple ? 'string[]' : nullable ? 'string | null' : 'string',
      inputType: multiple ? 'string[]' : nullable ? 'string | null' : 'string',
      initial: multiple ? '[]' : 'null',
    };
  }

  if (kind === 'file' || kind === 'image') {
    const multiple =
      field.cardinality === 'multiple' || field.media?.multiple === true;
    const control = multiple
      ? toCamelCase(field.commandIdsName ?? `${name}FileIds`)
      : toCamelCase(field.foreignKeyName ?? field.commandIdName ?? `${name}Id`);
    return {
      ...field,
      name,
      camel,
      label,
      kind,
      required,
      nullable,
      multiple,
      control,
      readType: multiple ? 'string[]' : nullable ? 'string | null' : 'string',
      inputType: multiple ? 'string[]' : nullable ? 'string | null' : 'string',
      initial: multiple ? '[]' : 'null',
    };
  }

  const type = field.type ?? 'string';
  const scalarField = { ...field, type, nullable };
  const tsType = toTypeScriptType(scalarField);
  return {
    ...field,
    name,
    camel,
    label,
    kind: 'scalar',
    type,
    required,
    nullable,
    control: camel,
    readType: tsType,
    inputType: tsType,
    initial: type === 'boolean' ? 'false' : 'null',
  };
}

function resolveKind(field) {
  const kind = field.kind;
  if (kind) {
    if (kind === 'string' || kind === 'scalar') {
      return 'scalar';
    }
    if (['enum', 'relationship', 'file', 'image'].includes(kind)) {
      return kind;
    }
  }
  if (field.relationship || field.target) {
    return 'relationship';
  }
  if (field.enum || field.enumValues) {
    return 'enum';
  }
  return 'scalar';
}

function toPascal(value) {
  if (!value) {
    return value;
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function singularize(word) {
  if (/ies$/i.test(word)) {
    return word.replace(/ies$/i, 'y');
  }
  if (/ses$/i.test(word)) {
    return word.replace(/es$/i, '');
  }
  if (/s$/i.test(word) && !/ss$/i.test(word)) {
    return word.replace(/s$/i, '');
  }
  return word;
}

function scalarValidators(field) {
  const validators = [];
  if (field.kind === 'scalar') {
    if (field.required && field.type !== 'boolean') {
      validators.push('Validators.required');
    }
    if (field.type === 'string') {
      if (field.minLength != null) {
        validators.push(`Validators.minLength(${field.minLength})`);
      }
      if (field.maxLength != null) {
        validators.push(`Validators.maxLength(${field.maxLength})`);
      }
    }
    if (['int', 'long', 'decimal', 'double'].includes(field.type)) {
      if (field.minimum != null) {
        validators.push(`Validators.min(${field.minimum})`);
      }
      if (field.maximum != null) {
        validators.push(`Validators.max(${field.maximum})`);
      }
    }
    return validators;
  }

  if (field.required && !(field.kind === 'relationship' && field.multiple)) {
    validators.push('Validators.required');
  }
  return validators;
}

function formControlShape(field) {
  if (field.kind === 'scalar' && field.type === 'boolean') {
    return { type: 'boolean', initial: 'false', nonNullable: true };
  }
  if (field.kind === 'relationship' && field.multiple) {
    return { type: 'string[]', initial: '[]', nonNullable: true };
  }
  if ((field.kind === 'file' || field.kind === 'image') && field.multiple) {
    return { type: 'string[]', initial: '[]', nonNullable: true };
  }
  if (field.kind === 'enum') {
    return { type: `${field.enumName} | null`, initial: 'null', nonNullable: false };
  }
  if (
    field.kind === 'scalar' &&
    ['int', 'long', 'decimal', 'double'].includes(field.type)
  ) {
    return { type: 'number | null', initial: 'null', nonNullable: false };
  }
  return { type: 'string | null', initial: 'null', nonNullable: false };
}

function renderModel(ctx) {
  const hasEnums = ctx.enums.length > 0;

  const parts = [];

  if (hasEnums) {
    for (const meta of ctx.enums) {
      const options = meta.values
        .map(({ name, value }) => `  { value: ${value}, label: ${JSON.stringify(name)} },\n`)
        .join('');
      parts.push(`export const ${meta.enumName}Options = [
${options}] as const;`);
      parts.push(
        `export type ${meta.enumName} = (typeof ${meta.enumName}Options)[number]["value"];`,
      );
      parts.push('');
      parts.push(`export function ${meta.labelName}(value: ${meta.enumName} | null): string {
  return ${meta.enumName}Options.find((option) => option.value === value)?.label ?? "—";
}`);
      parts.push('');
    }
  }

  const readLines = ['  id: string;'];
  for (const field of ctx.fields) {
    readLines.push(`  ${field.control}: ${field.readType};`);
    if (field.kind === 'relationship') {
      readLines.push(
        field.multiple
          ? `  ${field.displayProp}: { id: string; displayName: string }[];`
          : `  ${field.displayProp}: string | null;`,
      );
    }
  }
  readLines.push('  createdAtUtc: string;');
  readLines.push('  updatedAtUtc: string | null;');
  readLines.push('  rowVersion: string;');

  const inputLines = ctx.fields.map(
    (field) => `  ${field.control}: ${field.inputType};`,
  );

  parts.push(`export interface ${ctx.Singular} {
${readLines.join('\n')}
}`);

  parts.push('');
  parts.push(`export interface ${ctx.Singular}Query {
  page: number;
  pageSize: number;
  search?: string;
}`);

  parts.push('');
  parts.push(`export interface Create${ctx.Singular}Input {
${inputLines.join('\n')}
}`);

  if (ctx.ops.update) {
    parts.push('');
    parts.push(`export interface Update${ctx.Singular}Input extends Create${ctx.Singular}Input {
  id: string;
  rowVersion: string;
}`);
  }

  return `${parts.join('\n')}\n`;
}

function renderService(ctx) {
  const typeImports = [`${ctx.Singular}`, `${ctx.Singular}Query`];
  if (ctx.ops.create) typeImports.push(`Create${ctx.Singular}Input`);
  if (ctx.ops.update) typeImports.push(`Update${ctx.Singular}Input`);

  const methods = [];

  methods.push(`  search(query: ${ctx.Singular}Query): Observable<PaginationResult<${ctx.Singular}>> {
    return this.http.post<PaginationResult<${ctx.Singular}>>(\`\${basePath}/Search\`, {
      page: query.page,
      pageSize: query.pageSize,
      searchTerm: query.search ?? null,
    });
  }`);

  if (ctx.ops.getById) {
    methods.push(`  getById(id: string): Observable<${ctx.Singular}> {
    return this.http.get<${ctx.Singular}>(\`\${basePath}/\${id}\`);
  }`);
  }

  if (ctx.ops.create) {
    methods.push(`  create(input: Create${ctx.Singular}Input): Observable<${ctx.Singular}> {
    return this.http.post<${ctx.Singular}>(basePath, input);
  }`);
  }

  if (ctx.ops.update) {
    methods.push(`  update(input: Update${ctx.Singular}Input): Observable<${ctx.Singular}> {
    return this.http.put<${ctx.Singular}>(\`\${basePath}/\${input.id}\`, input);
  }`);
  }

  if (ctx.ops.delete) {
    methods.push(`  delete(id: string): Observable<void> {
    return this.http.delete<void>(\`\${basePath}/\${id}\`);
  }`);
  }

  if (ctx.ops.restore) {
    methods.push(`  restore(id: string): Observable<${ctx.Singular}> {
    return this.http.post<${ctx.Singular}>(\`\${basePath}/\${id}/Restore\`, {});
  }`);
  }

  return `import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  ${typeImports.join(',\n  ')},
} from "../models/${ctx.kebab}.model";

const basePath = "/api/v1/${ctx.Plural}";

@Injectable({ providedIn: "root" })
export class ${ctx.Singular}Service {
  private readonly http = inject(HttpClient);

${methods.join('\n\n')}
}
`;
}

function renderState(ctx) {
  return `import type { PaginationResult } from "../../../shared/models/pagination";
import type { ${ctx.Singular} } from "../models/${ctx.kebab}.model";

export const ${ctx.featureKey}FeatureKey = "${ctx.featureKey}";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

export interface ${ctx.Singular}State {
  items: ${ctx.Singular}[];
  selected: ${ctx.Singular} | null;
  pagination: PaginationResult<${ctx.Singular}> | null;
  status: RequestStatus;
  error: string | null;
}

export const initial${ctx.Singular}State: ${ctx.Singular}State = {
  items: [],
  selected: null,
  pagination: null,
  status: "idle",
  error: null,
};
`;
}

function renderActions(ctx) {
  const typeImports = [`${ctx.Singular}`, `${ctx.Singular}Query`];
  if (ctx.ops.create) typeImports.push(`Create${ctx.Singular}Input`);
  if (ctx.ops.update) typeImports.push(`Update${ctx.Singular}Input`);

  const events = [];
  events.push(`    "Load ${ctx.Plural}": props<{ query: ${ctx.Singular}Query }>(),`);
  events.push(`    "Load ${ctx.Plural} Success": props<{ result: PaginationResult<${ctx.Singular}> }>(),`);
  events.push(`    "Load ${ctx.Plural} Failure": props<{ error: string }>(),`);

  if (ctx.ops.getById) {
    events.push(`    "Load ${ctx.Singular} By Id": props<{ id: string }>(),`);
    events.push(`    "Load ${ctx.Singular} By Id Success": props<{ ${ctx.camel}: ${ctx.Singular} }>(),`);
    events.push(`    "Load ${ctx.Singular} By Id Failure": props<{ error: string }>(),`);
  }
  if (ctx.ops.create) {
    events.push(`    "Create ${ctx.Singular}": props<{ input: Create${ctx.Singular}Input }>(),`);
    events.push(`    "Create ${ctx.Singular} Success": props<{ ${ctx.camel}: ${ctx.Singular} }>(),`);
    events.push(`    "Create ${ctx.Singular} Failure": props<{ error: string }>(),`);
  }
  if (ctx.ops.update) {
    events.push(`    "Update ${ctx.Singular}": props<{ input: Update${ctx.Singular}Input }>(),`);
    events.push(`    "Update ${ctx.Singular} Success": props<{ ${ctx.camel}: ${ctx.Singular} }>(),`);
    events.push(`    "Update ${ctx.Singular} Failure": props<{ error: string }>(),`);
  }
  if (ctx.ops.delete) {
    events.push(`    "Delete ${ctx.Singular}": props<{ id: string }>(),`);
    events.push(`    "Delete ${ctx.Singular} Success": props<{ id: string }>(),`);
    events.push(`    "Delete ${ctx.Singular} Failure": props<{ error: string }>(),`);
  }
  if (ctx.ops.restore) {
    events.push(`    "Restore ${ctx.Singular}": props<{ id: string }>(),`);
    events.push(`    "Restore ${ctx.Singular} Success": props<{ ${ctx.camel}: ${ctx.Singular} }>(),`);
    events.push(`    "Restore ${ctx.Singular} Failure": props<{ error: string }>(),`);
  }
  events.push(`    "Clear Error": emptyProps(),`);

  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  ${typeImports.join(',\n  ')},
} from "../models/${ctx.kebab}.model";

export const ${ctx.Singular}Actions = createActionGroup({
  source: "${ctx.Singular}",
  events: {
${events.join('\n')}
  },
});
`;
}

function renderReducer(ctx) {
  const handlers = [];

  handlers.push(`  on(${ctx.Singular}Actions.load${ctx.Plural}, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.load${ctx.Plural}Success, (state, { result }) => ({
    ...state,
    status: "succeeded" as const,
    items: result.data,
    pagination: result,
  })),
  on(${ctx.Singular}Actions.load${ctx.Plural}Failure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);

  if (ctx.ops.getById) {
    handlers.push(`  on(${ctx.Singular}Actions.load${ctx.Singular}ById, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.load${ctx.Singular}ByIdSuccess, (state, { ${ctx.camel} }) => ({
    ...state,
    status: "succeeded" as const,
    selected: ${ctx.camel},
  })),
  on(${ctx.Singular}Actions.load${ctx.Singular}ByIdFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);
  }

  if (ctx.ops.create) {
    handlers.push(`  on(${ctx.Singular}Actions.create${ctx.Singular}, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.create${ctx.Singular}Success, (state, { ${ctx.camel} }) => ({
    ...state,
    status: "succeeded" as const,
    selected: ${ctx.camel},
    items: [${ctx.camel}, ...state.items],
  })),
  on(${ctx.Singular}Actions.create${ctx.Singular}Failure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);
  }

  if (ctx.ops.update) {
    handlers.push(`  on(${ctx.Singular}Actions.update${ctx.Singular}, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.update${ctx.Singular}Success, (state, { ${ctx.camel} }) => ({
    ...state,
    status: "succeeded" as const,
    selected: ${ctx.camel},
    items: state.items.map((item) => (item.id === ${ctx.camel}.id ? ${ctx.camel} : item)),
  })),
  on(${ctx.Singular}Actions.update${ctx.Singular}Failure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);
  }

  if (ctx.ops.delete) {
    handlers.push(`  on(${ctx.Singular}Actions.delete${ctx.Singular}, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.delete${ctx.Singular}Success, (state, { id }) => ({
    ...state,
    status: "succeeded" as const,
    items: state.items.filter((item) => item.id !== id),
    selected: state.selected?.id === id ? null : state.selected,
  })),
  on(${ctx.Singular}Actions.delete${ctx.Singular}Failure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);
  }

  if (ctx.ops.restore) {
    handlers.push(`  on(${ctx.Singular}Actions.restore${ctx.Singular}, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(${ctx.Singular}Actions.restore${ctx.Singular}Success, (state, { ${ctx.camel} }) => ({
    ...state,
    status: "succeeded" as const,
    selected: ${ctx.camel},
    items: state.items.some((item) => item.id === ${ctx.camel}.id)
      ? state.items.map((item) => (item.id === ${ctx.camel}.id ? ${ctx.camel} : item))
      : [${ctx.camel}, ...state.items],
  })),
  on(${ctx.Singular}Actions.restore${ctx.Singular}Failure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  }))`);
  }

  handlers.push(`  on(${ctx.Singular}Actions.clearError, (state) => ({
    ...state,
    error: null,
  }))`);

  return `import { createReducer, on } from "@ngrx/store";
import { ${ctx.Singular}Actions } from "./${ctx.kebab}.actions";
import { initial${ctx.Singular}State } from "./${ctx.kebab}.state";

export const ${ctx.featureKey}Reducer = createReducer(
  initial${ctx.Singular}State,
${handlers.join(',\n')},
);
`;
}

function renderEffects(ctx) {
  const effects = [];

  effects.push(`  load${ctx.Plural}$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.load${ctx.Plural}),
      switchMap(({ query }) =>
        this.${ctx.camel}Service.search(query).pipe(
          map((result) => ${ctx.Singular}Actions.load${ctx.Plural}Success({ result })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.load${ctx.Plural}Failure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);

  if (ctx.ops.getById) {
    effects.push(`  load${ctx.Singular}ById$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.load${ctx.Singular}ById),
      switchMap(({ id }) =>
        this.${ctx.camel}Service.getById(id).pipe(
          map((${ctx.camel}) => ${ctx.Singular}Actions.load${ctx.Singular}ByIdSuccess({ ${ctx.camel} })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.load${ctx.Singular}ByIdFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);
  }

  if (ctx.ops.create) {
    effects.push(`  create${ctx.Singular}$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.create${ctx.Singular}),
      switchMap(({ input }) =>
        this.${ctx.camel}Service.create(input).pipe(
          map((${ctx.camel}) => ${ctx.Singular}Actions.create${ctx.Singular}Success({ ${ctx.camel} })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.create${ctx.Singular}Failure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);
  }

  if (ctx.ops.update) {
    effects.push(`  update${ctx.Singular}$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.update${ctx.Singular}),
      switchMap(({ input }) =>
        this.${ctx.camel}Service.update(input).pipe(
          map((${ctx.camel}) => ${ctx.Singular}Actions.update${ctx.Singular}Success({ ${ctx.camel} })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.update${ctx.Singular}Failure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);
  }

  if (ctx.ops.delete) {
    effects.push(`  delete${ctx.Singular}$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.delete${ctx.Singular}),
      switchMap(({ id }) =>
        this.${ctx.camel}Service.delete(id).pipe(
          map(() => ${ctx.Singular}Actions.delete${ctx.Singular}Success({ id })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.delete${ctx.Singular}Failure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);
  }

  if (ctx.ops.restore) {
    effects.push(`  restore${ctx.Singular}$ = createEffect(() =>
    this.actions$.pipe(
      ofType(${ctx.Singular}Actions.restore${ctx.Singular}),
      switchMap(({ id }) =>
        this.${ctx.camel}Service.restore(id).pipe(
          map((${ctx.camel}) => ${ctx.Singular}Actions.restore${ctx.Singular}Success({ ${ctx.camel} })),
          catchError((error: unknown) =>
            of(${ctx.Singular}Actions.restore${ctx.Singular}Failure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );`);
  }

  return `import { Injectable, inject } from "@angular/core";
import { Actions, createEffect, ofType } from "@ngrx/effects";
import { catchError, map, of, switchMap } from "rxjs";
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import { ${ctx.Singular}Service } from "../services/${ctx.kebab}.service";
import { ${ctx.Singular}Actions } from "./${ctx.kebab}.actions";

@Injectable()
export class ${ctx.Singular}Effects {
  private readonly actions$ = inject(Actions);
  private readonly ${ctx.camel}Service = inject(${ctx.Singular}Service);

${effects.join('\n\n')}
}
`;
}

function renderSelectors(ctx) {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { ${ctx.featureKey}FeatureKey, type ${ctx.Singular}State } from "./${ctx.kebab}.state";

export const select${ctx.Singular}State =
  createFeatureSelector<${ctx.Singular}State>(${ctx.featureKey}FeatureKey);

export const select${ctx.Singular}Items = createSelector(
  select${ctx.Singular}State,
  (state) => state.items,
);
export const selectSelected${ctx.Singular} = createSelector(
  select${ctx.Singular}State,
  (state) => state.selected,
);
export const select${ctx.Singular}Status = createSelector(
  select${ctx.Singular}State,
  (state) => state.status,
);
export const select${ctx.Singular}Error = createSelector(
  select${ctx.Singular}State,
  (state) => state.error,
);
export const select${ctx.Singular}Pagination = createSelector(
  select${ctx.Singular}State,
  (state) => state.pagination,
);
`;
}

function isDateTime(field) {
  return field.kind === 'scalar' && ['DateTime', 'DateTimeOffset'].includes(field.type);
}

function isNumber(field) {
  return field.kind === 'scalar' && ['int', 'long', 'decimal', 'double'].includes(field.type);
}

function indentLines(source, indent) {
  return source
    .split('\n')
    .map((line) => (line ? `${indent}${line}` : line))
    .join('\n');
}

function renderNativeSelect(field, attributes, options) {
  return `<select
  ${attributes}
>
  <option [ngValue]="null">Select ${field.label.toLowerCase()}</option>
  @for (option of ${options}; track option.value) {
    <option [ngValue]="option.value">{{ option.label }}</option>
  }
</select>`;
}

function limitMessage(field) {
  const [low, high] = isNumber(field) ? [field.minimum, field.maximum] : [field.minLength, field.maxLength];
  if (isNumber(field)) {
    if (low != null && high != null) return `Enter a number from ${low} to ${high}.`;
    return low != null ? `Enter ${low} or more.` : high != null ? `Enter ${high} or less.` : null;
  }
  if (low != null && high != null) return `Use ${low} to ${high} characters.`;
  return low != null ? `Use at least ${low} characters.` : high != null ? `Use ${high} characters or fewer.` : null;
}

function renderFormControlBlock(field) {
  const { control } = field;
  const id = `field-${control}`;
  const validators = scalarValidators(field);
  const isInvalid = `form.controls.${control}.touched && form.controls.${control}.invalid`;
  const required = `${field.label} is required.`;
  const limit = validators.some((validator) => validator !== 'Validators.required') ? limitMessage(field) : null;
  const message = !limit
    ? required
    : validators.includes('Validators.required')
      ? `{{ form.controls.${control}.hasError("required") ? "${required}" : "${limit}" }}`
      : limit;
  const error = validators.length > 0
    ? `
        @if (${isInvalid}) {
          <p id="${id}-error" class="ui-error-text" role="alert">${message}</p>
        }`
    : '';

  if (field.kind === 'scalar' && field.type === 'boolean') {
    return `      <label class="ui-check">
        <input type="checkbox" formControlName="${control}" />
        ${field.label}
      </label>`;
  }

  const invalid = error
    ? `\n  [attr.aria-invalid]="${isInvalid}"\n  aria-describedby="${id}-error"`
    : '';
  const attributes = (className = 'ui-input') =>
    `id="${id}"\n  class="${className}"\n  formControlName="${control}"${invalid}`;
  const isMedia = field.kind === 'file' || field.kind === 'image';

  let element;
  if (field.kind === 'enum') {
    element = renderNativeSelect(field, attributes(), `${field.enumName}Options`);
  } else if (field.kind === 'relationship' && field.multiple) {
    element = `<app-multi-lookup-select role="group" aria-labelledby="${id}" formControlName="${control}" [options]="${field.optionsMember}()" />`;
  } else if (field.kind === 'relationship') {
    element = renderNativeSelect(field, attributes(), `${field.optionsMember}()`);
  } else if (isMedia && field.multiple) {
    const options = [
      field.kind === 'image' ? ' [images]="true"' : '',
      typeof field.maxFiles === 'number' ? ` [maxFiles]="${field.maxFiles}"` : '',
    ].join('');
    element = `<app-multi-file-upload-field inputId="${id}" formControlName="${control}"${options} />`;
  } else if (isMedia) {
    element = `<app-${field.kind}-upload-field inputId="${id}" formControlName="${control}" />`;
  } else if (isNumber(field)) {
    const step = field.type === 'int' || field.type === 'long' ? '1' : 'any';
    element = `<input
  type="number"
  step="${step}"
  ${attributes('ui-input ui-input-short')}
/>`;
  } else if (field.richText) {
    element = `<textarea
  rows="8"
  ${attributes()}
></textarea>`;
  } else if (isDateTime(field)) {
    element = `<input
  type="datetime-local"
  ${attributes('ui-input ui-input-short')}
/>`;
  } else {
    element = `<input
  type="text"
  ${attributes()}
/>`;
  }

  const caption = field.required && !field.nullable ? field.label : `${field.label} <small>(optional)</small>`;
  const label =
    field.kind === 'relationship' && field.multiple
      ? `<span id="${id}">${caption}</span>`
      : `<label for="${id}">${caption}</label>`;

  return `      <div class="ui-field">
        ${label}
${indentLines(element, '        ')}${error}
      </div>`;
}

function renderFormComponent(ctx) {
  const lookups = Array.from(
    new Map(
      ctx.fields
        .filter((field) => field.kind === 'relationship')
        .map((field) => [field.optionsMember, field]),
    ).values(),
  );
  const dateFields = ctx.fields.filter((field) => isDateTime(field));
  const usesMultiLookup = ctx.fields.some(
    (field) => field.kind === 'relationship' && field.multiple,
  );
  const isMedia = (field) => field.kind === 'file' || field.kind === 'image';
  const usesFile = ctx.fields.some((field) => field.kind === 'file' && !field.multiple);
  const usesImage = ctx.fields.some((field) => field.kind === 'image' && !field.multiple);
  const usesMultiFile = ctx.fields.some((field) => isMedia(field) && field.multiple);

  const componentImports = ['ReactiveFormsModule'];
  const controlImportLines = [];

  if (usesMultiLookup) {
    componentImports.push('MultiLookupSelectComponent');
    controlImportLines.push(
      `import { MultiLookupSelectComponent } from "../../../../shared/components/forms/multi-lookup-select.component";`,
    );
  }
  if (usesMultiFile) {
    componentImports.push('MultiFileUploadFieldComponent');
    controlImportLines.push(
      `import { MultiFileUploadFieldComponent } from "../../../../shared/components/forms/multi-file-upload-field.component";`,
    );
  }
  if (usesFile) {
    componentImports.push('FileUploadFieldComponent');
    controlImportLines.push(
      `import { FileUploadFieldComponent } from "../../../../shared/components/forms/file-upload-field.component";`,
    );
  }
  if (usesImage) {
    componentImports.push('ImageUploadFieldComponent');
    controlImportLines.push(
      `import { ImageUploadFieldComponent } from "../../../../shared/components/forms/image-upload-field.component";`,
    );
  }

  let usesValidators = false;
  const groupEntries = ctx.fields
    .map((field) => {
      const { type, initial, nonNullable } = formControlShape(field);
      const validators = scalarValidators(field);
      if (validators.length) {
        usesValidators = true;
      }
      const optionParts = [];
      if (nonNullable) {
        optionParts.push('nonNullable: true');
      }
      if (validators.length) {
        optionParts.push(`validators: [${validators.join(', ')}]`);
      }
      const optionsPart = optionParts.length
        ? `, { ${optionParts.join(', ')} }`
        : '';
      return `    ${field.control}: new FormControl<${type}>(${initial}${optionsPart}),`;
    })
    .join('\n');

  const angularFormsImports = ['FormBuilder', 'FormControl', 'ReactiveFormsModule'];
  if (usesValidators) {
    angularFormsImports.push('Validators');
  }

  const optionMembers = lookups
    .map(
      (field) =>
        `  protected readonly ${field.optionsMember} = this.lookups.options("${field.lookupEndpoint}");`,
    )
    .join('\n');
  if (lookups.length) {
    controlImportLines.push(
      `import { LookupService } from "../../../../shared/services/lookup.service";`,
    );
  }
  if (dateFields.length) {
    controlImportLines.push(
      `import { fromDateTimeInput, toDateTimeInput } from "../../../../shared/utils/date-time-input";`,
    );
  }

  const emptyToNull = ctx.fields.filter(
    (field) =>
      field.kind === 'scalar' && field.nullable && ['string', 'Guid'].includes(field.type),
  );
  const patchLines = dateFields.map(
    (field) => `          ${field.control}: toDateTimeInput(current.${field.control}),\n`,
  );
  const patchValue = patchLines.length
    ? `{\n          ...current,\n${patchLines.join('')}        }`
    : 'current';
  const submitLines = [
    ...dateFields.map(
      (field) => `      ${field.control}: fromDateTimeInput(value.${field.control}),\n`,
    ),
    ...emptyToNull.map((field) => `      ${field.control}: value.${field.control} || null,\n`),
  ];
  const submitValue = submitLines.length
    ? `{\n      ...value,\n${submitLines.join('')}    }`
    : 'value';

  const enumMembers = ctx.enums
    .map((meta) => `  protected readonly ${meta.enumName}Options = ${meta.enumName}Options;`)
    .join('\n');

  const fieldBlocks = ctx.fields
    .map((field) => renderFormControlBlock(field))
    .join('\n\n');

  const modelImports = [`${ctx.Singular}`, `Create${ctx.Singular}Input`];
  const enumTypeImports = ctx.enums.map((meta) => meta.enumName);
  const enumValueImports = ctx.enums.map((meta) => `${meta.enumName}Options`);

  const typeImportLine = `import type {\n  ${[...modelImports, ...enumTypeImports].join(',\n  ')},\n} from "../../models/${ctx.kebab}.model";`;
  const valueImportLine = enumValueImports.length
    ? `import { ${enumValueImports.join(', ')} } from "../../models/${ctx.kebab}.model";\n`
    : '';

  return `import { Component, effect, inject, input, output } from "@angular/core";
import { ${angularFormsImports.join(', ')} } from "@angular/forms";
${controlImportLines.length ? `${controlImportLines.join('\n')}\n` : ''}${valueImportLine}${typeImportLine}

@Component({
  selector: "app-${ctx.kebab}-form",
  standalone: true,
  imports: [${componentImports.join(', ')}],
  template: \`
    <form class="ui-form" [formGroup]="form" (ngSubmit)="submit()">
${fieldBlocks}

      <div class="ui-form-actions">
        <button type="submit" class="ui-btn ui-btn-primary" [disabled]="submitting()">
          {{ submitting() ? "Saving…" : submitLabel() }}
        </button>
        <button type="button" class="ui-btn ui-btn-ghost" [disabled]="submitting()" (click)="cancelled.emit()">
          Cancel
        </button>
      </div>
    </form>
  \`,
})
export class ${ctx.Singular}FormComponent {
  private readonly fb = inject(FormBuilder);
${lookups.length ? '  private readonly lookups = inject(LookupService);\n' : ''}
  readonly model = input<${ctx.Singular} | null>(null);
  readonly submitting = input(false);
  readonly submitLabel = input("Save");

  readonly formSubmit = output<Create${ctx.Singular}Input>();
  readonly cancelled = output<void>();
${optionMembers ? `\n${optionMembers}\n` : ''}${enumMembers ? `\n${enumMembers}\n` : ''}
  readonly form = this.fb.group({
${groupEntries}
  });

  constructor() {
    effect(() => {
      const current = this.model();
      if (current) {
        this.form.patchValue(${patchValue});
      }
    });
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.formSubmit.emit(${submitValue} as Create${ctx.Singular}Input);
  }
}
`;
}

function displaySupport(ctx, fields) {
  const labels = [
    ...new Set(fields.filter((field) => field.kind === 'enum').map((field) => ctx.optionLabels[field.enumName])),
  ];
  const formatters = [
    ...(fields.some((field) => field.display === 'date') ? ['formatDate'] : []),
    ...(fields.some((field) => field.display === 'number') ? ['formatNumber'] : []),
  ];
  const storedMedia = [
    { kind: 'file', component: 'StoredFileLinkComponent', file: 'stored-file-link' },
    { kind: 'image', component: 'StoredImageComponent', file: 'stored-image' },
  ].filter(({ kind }) => fields.some((field) => field.kind === kind));
  return {
    components: storedMedia.map(({ component }) => component),
    imports: [
      ...storedMedia.map(
        ({ component, file }) => `import { ${component} } from "../../../../shared/components/${file}.component";\n`,
      ),
      ...(formatters.length > 0
        ? [`import { ${formatters.join(', ')} } from "../../../../shared/utils/format";\n`]
        : []),
      ...(labels.length > 0
        ? [`import { ${labels.join(', ')} } from "../../models/${ctx.kebab}.model";\n`]
        : []),
    ].join(''),
    members: [...formatters, ...labels].map((name) => `  protected readonly ${name} = ${name};\n`).join(''),
  };
}

function renderFacts(fields, indent) {
  return fields
    .map((field) =>
      indentLines(
        `<div>
  <dt>${field.label}</dt>
  <dd>
${indentLines(field.value, '    ')}
  </dd>
</div>`,
        indent,
      ),
    )
    .join('\n');
}

function titleText({ title }, ctx) {
  return title
    ? `{{ item.${title.control} || "Untitled ${ctx.enSingular.toLowerCase()}" }}`
    : ctx.enSingular;
}

function renderTableComponent(ctx) {
  const { columns } = arrangeFields(ctx.fields);
  const cellClass = (field) => (field.cellClass ? ` class="${field.cellClass}"` : '');

  const headerCells = columns
    .map((field) => `            <th scope="col"${cellClass(field)}>${field.label}</th>`)
    .join('\n');
  const bodyCells = columns
    .map((field) => {
      const cell = `<td data-label="${field.label}"${cellClass(field)}>`;
      return field.value.includes('\n')
        ? `              ${cell}\n${indentLines(field.value, '                ')}\n              </td>`
        : `              ${cell}${field.value}</td>`;
    })
    .join('\n');

  const actions = [
    ...(ctx.ops.update
      ? [`                  <a [routerLink]="['${ctx.listUrl}', item.id, 'edit']" class="ui-link">Edit</a>`]
      : []),
    ...(ctx.ops.delete
      ? ['                  <button type="button" class="ui-link-danger" (click)="remove.emit(item.id)">Delete</button>']
      : []),
  ];
  const actionsHeader = actions.length > 0
    ? '\n            <th scope="col"><span class="ui-sr-only">Actions</span></th>'
    : '';
  const actionsCell = actions.length > 0
    ? `
              <td class="ui-cell-actions">
                <div class="ui-row-actions">
${actions.join('\n')}
                </div>
              </td>`
    : '';

  const display = displaySupport(ctx, columns);
  const imports = [...(ctx.ops.update ? ['RouterLink'] : []), ...display.components];

  return `import { Component, input${ctx.ops.delete ? ', output' : ''} } from "@angular/core";
${ctx.ops.update ? 'import { RouterLink } from "@angular/router";\n' : ''}${display.imports}import type { ${ctx.Singular} } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-${ctx.kebab}-table",
  standalone: true,
${imports.length ? `  imports: [${imports.join(', ')}],\n` : ''}  template: \`
    <div class="ui-table-wrap" [attr.aria-busy]="loading()">
      <table class="ui-table">
        <thead>
          <tr>
${headerCells}${actionsHeader}
          </tr>
        </thead>
        <tbody>
          @for (item of items(); track item.id) {
            <tr>
${bodyCells}${actionsCell}
            </tr>
          }
        </tbody>
      </table>
    </div>
  \`,
})
export class ${ctx.Singular}TableComponent {
${display.members}  readonly items = input.required<${ctx.Singular}[]>();
  readonly loading = input(false);
${ctx.ops.delete ? '  readonly remove = output<string>();\n' : ''}}
`;
}

function renderFiltersComponent(ctx) {
  const label = `Search ${ctx.enPlural.toLowerCase()}`;
  return `import { Component, input, linkedSignal, output } from "@angular/core";
import { FormsModule } from "@angular/forms";

@Component({
  selector: "app-${ctx.kebab}-filters",
  standalone: true,
  imports: [FormsModule],
  template: \`
    <form class="ui-toolbar" role="search" (ngSubmit)="searched.emit(term().trim())">
      <div class="ui-searchbox">
        <input
          type="search"
          name="search"
          class="ui-input"
          aria-label="${label}"
          placeholder="${label}"
          [ngModel]="term()"
          (ngModelChange)="term.set($event)"
        />
        <button type="submit" class="ui-btn ui-btn-ghost">Search</button>
      </div>
    </form>
  \`,
})
export class ${ctx.Singular}FiltersComponent {
  readonly value = input("");
  readonly searched = output<string>();

  protected readonly term = linkedSignal(() => this.value());
}
`;
}

function renderListPage(ctx, { isPublic }) {
  const { Singular, Plural, kebab, ops, usesNgRx } = ctx;
  const plural = ctx.enPlural.toLowerCase();
  const singular = ctx.enSingular.toLowerCase();
  const canCreate = ops.create && !isPublic;
  const canDelete = ops.delete && !isPublic;
  const canRestore = ops.restore && canDelete;
  const view = arrangeFields(ctx.fields);
  const display = isPublic ? displaySupport(ctx, recordFields(view)) : { components: [], imports: '', members: '' };
  const shared = (name, file) => `import { ${name} } from "../../../../shared/components/${file}.component";`;

  const storeImports = renderStoreImports(
    ctx,
    ['Error', 'Items', 'Pagination', 'Status'].map((name) => `select${Singular}${name}`),
    { actions$: canDelete },
  );
  const componentImports = [
    ...(canCreate || isPublic ? ['RouterLink'] : []),
    'EmptyStateComponent',
    ...(canDelete ? ['ModalComponent'] : []),
    ...(isPublic ? display.components : ['PageHeaderComponent']),
    'PagerComponent',
    ...(ops.search ? [`${Singular}FiltersComponent`] : []),
    ...(isPublic ? [] : [`${Singular}TableComponent`]),
  ];

  const thumbnail = view.image
    ? `
              @if (${view.image.imageId}; as fileId) {
                <app-stored-image class="ui-thumb" [fileId]="fileId" />
              }`
    : '';
  const facts = view.summary.length > 0
    ? `
                <dl class="ui-record-facts">
${renderFacts(view.summary, '                  ')}
                </dl>`
    : '';
  const results = isPublic
    ? `        <ul class="ui-records" [attr.aria-busy]="loading()">
          @for (item of items(); track item.id) {
            <li>${thumbnail}
              <div>
                <h2><a [routerLink]="['/${ctx.kebabPlural}', item.id]">${titleText(view, ctx)}</a></h2>${facts}
              </div>
            </li>
          }
        </ul>`
    : `        <app-${kebab}-table [items]="items()" [loading]="loading()"${canDelete ? ' (remove)="pendingId.set($event)"' : ''} />`;

  const header = isPublic
    ? `      <header class="ui-public-header">
        <h1>${ctx.enPlural}</h1>
      </header>`
    : canCreate
      ? `      <app-page-header title="${ctx.enPlural}">
        <a routerLink="${ctx.listUrl}/create" class="ui-btn ui-btn-primary">Create ${singular}</a>
      </app-page-header>`
      : `      <app-page-header title="${ctx.enPlural}" />`;

  const sections = [
    header,
    ...(ops.search ? [`      <app-${kebab}-filters (searched)="onSearch($event)" [value]="term()" />`] : []),
    `      @if (error(); as message) {
        <p class="ui-alert" role="alert">
          {{ message }}
          <button type="button" class="ui-link-danger" (click)="load()">Try again</button>
        </p>
      }`,
    ...(canRestore
      ? [
          `      @if (deletedId(); as id) {
        <p class="ui-alert-ok" role="status">
          ${ctx.enSingular} deleted.
          <button type="button" class="ui-link" (click)="restore(id)">Undo</button>
        </p>
      }`,
        ]
      : []),
    `      @if (items().length > 0) {
${results}
      } @else if (loading() || (!pagination() && !error())) {
        <p class="ui-loading" role="status">Loading ${plural}…</p>
      }${
        ops.search
          ? ` @else if (term() && !error()) {
        <app-empty-state title="No matches" [description]="'Nothing matches “' + term() + '”.'">
          <button type="button" class="ui-btn ui-btn-ghost" (click)="onSearch('')">Clear search</button>
        </app-empty-state>
      }`
          : ''
      } @else if (!error()) {
        <app-empty-state
          title="No ${plural} yet"
          description="${
            isPublic
              ? 'Published records will appear here.'
              : canCreate
                ? `Create the first ${singular} to start this list.`
                : `${ctx.enPlural} will appear here.`
          }"
        />
      }`,
    '      <app-pager [pagination]="pagination()" [disabled]="loading()" (pageChange)="goTo($event)" />',
    ...(canDelete
      ? [
          `      @if (pendingId(); as id) {
        <app-modal labelledBy="delete-${kebab}" (closed)="pendingId.set(null)">
          <h2 id="delete-${kebab}">Delete ${singular}</h2>
          <p>${deleteMessage(ctx)}</p>
          <div class="ui-modal-actions">
            <button type="button" class="ui-btn ui-btn-ghost" (click)="pendingId.set(null)">Cancel</button>
            <button type="button" class="ui-btn ui-btn-danger" (click)="remove(id)">Delete</button>
          </div>
        </app-modal>
      }`,
        ]
      : []),
  ];

  const dispatch = (name, payload) =>
    usesNgRx ? `this.store.dispatch(${Singular}Actions.${name}${Singular}({ ${payload} }));` : `this.store.${name}(${payload});`;
  const after = (operation, handler) =>
    usesNgRx
      ? `    actions$
      .pipe(ofType(${Singular}Actions.${operation}${Singular}Success), takeUntilDestroyed())
      .subscribe(${handler});`
      : `    this.store.${operation === 'delete' ? 'removed$' : 'restored$'}.pipe(takeUntilDestroyed()).subscribe(${handler});`;

  const constructorBody = canDelete
    ? `
  constructor() {
${usesNgRx ? '    const actions$ = inject(Actions);\n' : ''}${after(
        'delete',
        `(${canRestore ? (usesNgRx ? '{ id }' : 'id') : ''}) => {
${canRestore ? '      this.deletedId.set(id);\n' : ''}      if (this.items().length === 0 && this.page > 1) {
        this.page -= 1;
      }
      this.load();
    }`,
      )}${
        canRestore
          ? `\n${after(
              'restore',
              `() => {
      this.deletedId.set(null);
      this.load();
    }`,
            )}`
          : ''
      }
  }
`
    : '';

  const query = `page: this.page, pageSize: PAGE_SIZE${ops.search ? ', search: this.term() || undefined' : ''}`;
  const methods = [
    `  load(): void {
    ${
      usesNgRx
        ? `this.store.dispatch(
      ${Singular}Actions.load${Plural}({
        query: { ${query} },
      }),
    );`
        : `this.store.load({ ${query} });`
    }
  }`,
    `  goTo(page: number): void {
    this.page = page;
    this.load();
  }`,
    ...(ops.search
      ? [
          `  onSearch(term: string): void {
    this.term.set(term);
    this.goTo(1);
  }`,
        ]
      : []),
    ...(canDelete
      ? [
          `  remove(id: string): void {
    this.pendingId.set(null);
    ${dispatch('delete', 'id')}
  }`,
        ]
      : []),
    ...(canRestore
      ? [
          `  restore(id: string): void {
    ${dispatch('restore', 'id')}
  }`,
        ]
      : []),
  ];

  const signals = [
    ...(ops.search ? ['  readonly term = signal("");'] : []),
    ...(canDelete ? ['  readonly pendingId = signal<string | null>(null);'] : []),
    ...(canRestore ? ['  readonly deletedId = signal<string | null>(null);'] : []),
  ];
  const className = isPublic ? `Public${Plural}PageComponent` : `${Plural}PageComponent`;
  const member = (name, selector) => `  readonly ${name} = ${readStore(ctx, name, `select${Singular}${selector}`)};`;

  return `import { Component, OnInit, computed, inject${signals.length > 0 ? ', signal' : ''} } from "@angular/core";
${canDelete ? 'import { takeUntilDestroyed } from "@angular/core/rxjs-interop";\n' : ''}${
    canCreate || isPublic ? 'import { RouterLink } from "@angular/router";\n' : ''
  }${storeImports.framework}${shared('EmptyStateComponent', 'empty-state')}
${canDelete ? `${shared('ModalComponent', 'modal')}\n` : ''}${
    isPublic ? '' : `${shared('PageHeaderComponent', 'page-header')}\n`
  }${shared('PagerComponent', 'pager')}
${display.imports}${
    ops.search
      ? `import { ${Singular}FiltersComponent } from "../../components/${kebab}-filters/${kebab}-filters.component";\n`
      : ''
  }${
    isPublic
      ? ''
      : `import { ${Singular}TableComponent } from "../../components/${kebab}-table/${kebab}-table.component";\n`
  }${storeImports.local}

const PAGE_SIZE = 10;

@Component({
  selector: "app-${isPublic ? 'public-' : ''}${ctx.kebabPlural}-page",
  standalone: true,
  imports: [
${componentImports.map((name) => `    ${name},`).join('\n')}
  ],
  template: \`
    <div class="${isPublic ? 'ui-public' : 'ui-page'}">
${sections.join('\n')}
    </div>
  \`,
})
export class ${className} implements OnInit {
  private readonly store = inject(${usesNgRx ? 'Store' : `${Singular}Store`});

${display.members}${member('items', 'Items')}
${member('pagination', 'Pagination')}
${member('error', 'Error')}
  private readonly status = ${readStore(ctx, 'status', `select${Singular}Status`)};
  readonly loading = computed(() => this.status() === "loading");
${signals.length > 0 ? `${signals.join('\n')}\n` : ''}
  private page = 1;
${constructorBody}
  ngOnInit(): void {
    this.load();
  }

${methods.join('\n\n')}
}
`;
}

function renderCreatePage(ctx) {
  const storeImports = renderStoreImports(
    ctx,
    [`select${ctx.Singular}Error`, `select${ctx.Singular}Status`],
    { actions$: true },
  );

  return `import { Component, computed, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
${storeImports.framework}import { PageHeaderComponent } from "../../../../shared/components/page-header.component";
import { ${ctx.Singular}FormComponent } from "../../components/${ctx.kebab}-form/${ctx.kebab}-form.component";
${storeImports.local}
import type { Create${ctx.Singular}Input } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-create-${ctx.kebab}-page",
  standalone: true,
  imports: [PageHeaderComponent, ${ctx.Singular}FormComponent],
  template: \`
    <div class="ui-page">
      <app-page-header title="Create ${ctx.enSingular.toLowerCase()}" />
      @if (error(); as message) {
        <p class="ui-alert" role="alert">{{ message }}</p>
      }

      <app-${ctx.kebab}-form
        submitLabel="Create ${ctx.enSingular.toLowerCase()}"
        [submitting]="submitting()"
        (formSubmit)="save($event)"
        (cancelled)="cancel()"
      />
    </div>
  \`,
})
export class Create${ctx.Singular}PageComponent {
  private readonly store = inject(${ctx.usesNgRx ? 'Store' : `${ctx.Singular}Store`});
  private readonly router = inject(Router);

  private readonly status = ${readStore(ctx, 'status', `select${ctx.Singular}Status`)};
  readonly submitting = computed(() => this.status() === "loading");
  readonly error = ${readStore(ctx, 'error', `select${ctx.Singular}Error`)};

  constructor() {
    ${ctx.usesNgRx ? `this.store.dispatch(${ctx.Singular}Actions.clearError());` : 'this.store.clearError();'}
${renderLeaveAfterSave(ctx, 'create')}
  }

  save(input: Create${ctx.Singular}Input): void {
    ${ctx.usesNgRx ? `this.store.dispatch(${ctx.Singular}Actions.create${ctx.Singular}({ input }));` : 'this.store.create(input);'}
  }

  cancel(): void {
    void this.router.navigateByUrl("${ctx.listUrl}");
  }
}
`;
}

function renderEditPage(ctx) {
  const storeImports = renderStoreImports(
    ctx,
    [`select${ctx.Singular}Error`, `select${ctx.Singular}Status`, `selectSelected${ctx.Singular}`],
    { actions$: true },
  );

  return `import { Component, OnInit, computed, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router } from "@angular/router";
${storeImports.framework}import { PageHeaderComponent } from "../../../../shared/components/page-header.component";
import { ${ctx.Singular}FormComponent } from "../../components/${ctx.kebab}-form/${ctx.kebab}-form.component";
${storeImports.local}
import type { Create${ctx.Singular}Input } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-edit-${ctx.kebab}-page",
  standalone: true,
  imports: [PageHeaderComponent, ${ctx.Singular}FormComponent],
  template: \`
    <div class="ui-page">
      <app-page-header title="Edit ${ctx.enSingular.toLowerCase()}" />
      @if (error(); as message) {
        <p class="ui-alert" role="alert">{{ message }}</p>
      }
      @if (selected(); as current) {
        <app-${ctx.kebab}-form
          [model]="current"
          submitLabel="Save changes"
          [submitting]="submitting()"
          (formSubmit)="save($event)"
          (cancelled)="cancel()"
        />
      } @else if (!error()) {
        <p class="ui-loading" role="status">Loading ${ctx.enSingular.toLowerCase()}…</p>
      }
    </div>
  \`,
})
export class Edit${ctx.Singular}PageComponent implements OnInit {
  private readonly store = inject(${ctx.usesNgRx ? 'Store' : `${ctx.Singular}Store`});
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly id = this.route.snapshot.paramMap.get("id") ?? "";
  private readonly status = ${readStore(ctx, 'status', `select${ctx.Singular}Status`)};

  private readonly stored = ${readStore(ctx, 'selected', `selectSelected${ctx.Singular}`)};

  readonly selected = computed(() => {
    const current = this.stored();
    return current?.id === this.id ? current : null;
  });
  readonly submitting = computed(() => this.status() === "loading");
  readonly error = ${readStore(ctx, 'error', `select${ctx.Singular}Error`)};

  constructor() {
${renderLeaveAfterSave(ctx, 'update')}
  }

  ngOnInit(): void {
    if (this.id) {
      ${
        ctx.usesNgRx
          ? `this.store.dispatch(${ctx.Singular}Actions.load${ctx.Singular}ById({ id: this.id }));`
          : 'this.store.loadById(this.id);'
      }
    }
  }

  save(input: Create${ctx.Singular}Input): void {
    const current = this.selected();
    if (!current) {
      return;
    }

    ${
      ctx.usesNgRx
        ? `this.store.dispatch(
      ${ctx.Singular}Actions.update${ctx.Singular}({
        input: { ...input, id: current.id, rowVersion: current.rowVersion },
      }),
    );`
        : 'this.store.update({ ...input, id: current.id, rowVersion: current.rowVersion });'
    }
  }

  cancel(): void {
    void this.router.navigateByUrl("${ctx.listUrl}");
  }
}
`;
}

function renderDetailsPage(ctx) {
  const singular = ctx.enSingular.toLowerCase();
  const view = arrangeFields(ctx.fields);
  const { title, image, details } = view;
  const storeImports = renderStoreImports(ctx, [
    `select${ctx.Singular}Error`,
    `selectSelected${ctx.Singular}`,
  ]);
  const display = displaySupport(ctx, [...ctx.fields, { display: 'date' }]);
  const picture = image
    ? `
            @if (${image.imageId}; as fileId) {
              <div>
                <dt>${image.label}</dt>
                <dd><app-stored-image [fileId]="fileId" ${title ? `[alt]="item.${title.control}${title.nullable ? " ?? ''" : ''}"` : 'alt=""'} /></dd>
              </div>
            }`
    : '';
  const facts = details.length > 0 ? `\n${renderFacts(details, '            ')}` : '';

  return `import { Component, OnInit, computed, inject } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
${storeImports.framework}${display.imports}${storeImports.local}

@Component({
  selector: "app-${ctx.kebab}-details-page",
  standalone: true,
  imports: [${['RouterLink', ...display.components].join(', ')}],
  template: \`
    <div class="ui-public">
      <a routerLink="/${ctx.kebabPlural}" class="ui-back">All ${ctx.enPlural.toLowerCase()}</a>
      @if (selected(); as item) {
        <article>
          <header class="ui-public-header">
            <h1>${titleText(view, ctx)}</h1>
          </header>
          <dl class="ui-facts">${picture}${facts}
            <div>
              <dt>Added</dt>
              <dd>{{ formatDate(item.createdAtUtc) }}</dd>
            </div>
          </dl>
        </article>
      } @else if (error()) {
        <p class="ui-alert" role="alert">{{ error() }}</p>
      } @else {
        <p class="ui-loading" role="status">Loading ${singular}…</p>
      }
    </div>
  \`,
})
export class ${ctx.Singular}DetailsPageComponent implements OnInit {
  private readonly store = inject(${ctx.usesNgRx ? 'Store' : `${ctx.Singular}Store`});
  private readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";
  private readonly stored = ${readStore(ctx, 'selected', `selectSelected${ctx.Singular}`)};

${display.members}  readonly selected = computed(() => {
    const current = this.stored();
    return current?.id === this.id ? current : null;
  });
  readonly error = ${readStore(ctx, 'error', `select${ctx.Singular}Error`)};

  ngOnInit(): void {
    ${
      ctx.usesNgRx
        ? `this.store.dispatch(${ctx.Singular}Actions.load${ctx.Singular}ById({ id: this.id }));`
        : 'this.store.loadById(this.id);'
    }
  }
}
`;
}

function renderRoutes(ctx, options = {}) {
  const publicOnly = options.publicOnly === true;
  const exportName = publicOnly ? `${ctx.featureKey}PublicRoutes` : `${ctx.featureKey}Routes`;

  const imports = [
    `import { Routes } from "@angular/router";`,
    ...(ctx.usesNgRx
      ? [`import { provideEffects } from "@ngrx/effects";`, `import { provideState } from "@ngrx/store";`]
      : []),
    publicOnly
      ? `import { Public${ctx.Plural}PageComponent } from "./pages/public-${ctx.kebabPlural}-page/public-${ctx.kebabPlural}-page.component";`
      : `import { ${ctx.Plural}PageComponent } from "./pages/${ctx.kebabPlural}-page/${ctx.kebabPlural}-page.component";`,
  ];
  if (publicOnly) {
    imports.push(
      `import { ${ctx.Singular}DetailsPageComponent } from "./pages/${ctx.kebab}-details-page/${ctx.kebab}-details-page.component";`,
    );
  }
  if (!publicOnly && ctx.ops.create) {
    imports.push(
      `import { Create${ctx.Singular}PageComponent } from "./pages/create-${ctx.kebab}-page/create-${ctx.kebab}-page.component";`,
    );
  }
  if (!publicOnly && ctx.ops.update) {
    imports.push(
      `import { Edit${ctx.Singular}PageComponent } from "./pages/edit-${ctx.kebab}-page/edit-${ctx.kebab}-page.component";`,
    );
  }
  imports.push(
    ...(ctx.usesNgRx
      ? [
          `import { ${ctx.Singular}Effects } from "./store/${ctx.kebab}.effects";`,
          `import { ${ctx.featureKey}Reducer } from "./store/${ctx.kebab}.reducer";`,
          `import { ${ctx.featureKey}FeatureKey } from "./store/${ctx.kebab}.state";`,
        ]
      : [`import { ${ctx.Singular}Store } from "./store/${ctx.kebab}.store";`]),
  );
  const providers = ctx.usesNgRx
    ? [`provideState(${ctx.featureKey}FeatureKey, ${ctx.featureKey}Reducer)`, `provideEffects(${ctx.Singular}Effects)`]
    : [`${ctx.Singular}Store`];

  const children = [
    publicOnly
      ? `      { path: "", title: "${ctx.enPlural}", component: Public${ctx.Plural}PageComponent },`
      : `      { path: "", title: "${ctx.enPlural}", component: ${ctx.Plural}PageComponent },`,
  ];
  if (publicOnly) {
    children.push(`      { path: ":id", title: "${ctx.enSingular}", component: ${ctx.Singular}DetailsPageComponent },`);
  }
  if (!publicOnly && ctx.ops.create) {
    children.push(
      `      { path: "create", title: "Create ${ctx.enSingular.toLowerCase()}", component: Create${ctx.Singular}PageComponent },`,
    );
  }
  if (!publicOnly && ctx.ops.update) {
    children.push(
      `      { path: ":id/edit", title: "Edit ${ctx.enSingular.toLowerCase()}", component: Edit${ctx.Singular}PageComponent },`,
    );
  }

  return `${imports.join('\n')}

export const ${exportName}: Routes = [
  {
    path: "",
    providers: [
${providers.map((provider) => `      ${provider},`).join('\n')}
    ],
    children: [
${children.join('\n')}
    ],
  },
];
`;
}
