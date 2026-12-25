import path from 'node:path';
import { toTypeScriptType } from '../../fields/field-types.js';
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
    contents: renderListPage(ctx),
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

  const fields = (config.fields ?? []).map((field) => normalizeNgField(field));
  const surface = config.surface ?? { dashboard: true, public: false };

  const enumMap = new Map();
  for (const field of fields) {
    if (field.kind === 'enum' && !enumMap.has(field.enumName)) {
      enumMap.set(field.enumName, {
        enumName: field.enumName,
        camelName: toCamelCase(field.enumName),
        values: field.enumValues,
      });
    }
  }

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
    enums: Array.from(enumMap.values()),
    enSingular: config.labels?.enSingular ?? Singular,
    enPlural: config.labels?.enPlural ?? Plural,
    listUrl: surface.dashboard ? `/dashboard/${kebabPlural}` : `/${kebabPlural}`,
    featureKey: camel,
    usesNgRx: config.frontend?.state !== 'none',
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

function toLabel(pascal) {
  return pascal
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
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

function renderNativeSelect(control, id, options) {
  return `        <select
          id="${id}"
          class="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          formControlName="${control}"
        >
          <option [ngValue]="null">Select...</option>
          @for (option of ${options}; track option.value) {
            <option [ngValue]="option.value">{{ option.label }}</option>
          }
        </select>`;
}

function renderFormControlBlock(field) {
  const control = field.control;
  const id = `field-${control}`;
  const errorBlock = `      @if (form.get("${control}")?.touched && form.get("${control}")?.invalid) {
        <p class="text-sm text-red-600" role="alert">${field.label} is required.</p>
      }`;

  if (field.kind === 'scalar' && field.type === 'boolean') {
    return `      <label class="flex items-center gap-2 text-sm text-zinc-800">
        <input
          type="checkbox"
          class="h-4 w-4 rounded border-zinc-300"
          formControlName="${control}"
        />
        ${field.label}
      </label>`;
  }

  let controlEl;

  if (field.kind === 'enum') {
    controlEl = renderNativeSelect(control, id, `${field.enumName}Options`);
  } else if (field.kind === 'relationship' && field.multiple) {
    controlEl = `        <app-multi-lookup-select role="group" aria-labelledby="${id}" formControlName="${control}" [options]="${field.optionsMember}()" />`;
  } else if (field.kind === 'relationship') {
    controlEl = renderNativeSelect(control, id, `${field.optionsMember}()`);
  } else if ((field.kind === 'file' || field.kind === 'image') && field.multiple) {
    const attributes = [
      field.kind === 'image' ? ' [images]="true"' : '',
      typeof field.maxFiles === 'number' ? ` [maxFiles]="${field.maxFiles}"` : '',
    ].join('');
    controlEl = `        <app-multi-file-upload-field inputId="${id}" formControlName="${control}"${attributes} />`;
  } else if (field.kind === 'file') {
    controlEl = `        <app-file-upload-field inputId="${id}" formControlName="${control}" />`;
  } else if (field.kind === 'image') {
    controlEl = `        <app-image-upload-field inputId="${id}" formControlName="${control}" />`;
  } else if (['int', 'long', 'decimal', 'double'].includes(field.type)) {
    const step = field.type === 'int' || field.type === 'long' ? '1' : 'any';
    controlEl = `        <input
          id="${id}"
          type="number"
          step="${step}"
          class="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          formControlName="${control}"
        />`;
  } else if (field.richText) {
    controlEl = `        <textarea
          id="${id}"
          rows="6"
          class="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          formControlName="${control}"
        ></textarea>`;
  } else if (isDateTime(field)) {
    controlEl = `        <input
          id="${id}"
          type="datetime-local"
          class="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          formControlName="${control}"
        />`;
  } else {
    controlEl = `        <input
          id="${id}"
          type="text"
          class="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          formControlName="${control}"
        />`;
  }

  const labelEl =
    field.kind === 'relationship' && field.multiple
      ? `        <span id="${id}" class="text-sm font-medium text-zinc-800">${field.label}</span>`
      : `        <label for="${id}" class="text-sm font-medium text-zinc-800">${field.label}</label>`;

  return `      <div class="flex flex-col gap-1">
${labelEl}
${controlEl}
${errorBlock}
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
    <form class="flex max-w-2xl flex-col gap-4" [formGroup]="form" (ngSubmit)="submit()">
${fieldBlocks}

      <div class="mt-2 flex gap-3">
        <button
          type="submit"
          class="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-60"
          [disabled]="submitting()"
        >
          {{ submitting() ? "Saving..." : submitLabel() }}
        </button>
        <button
          type="button"
          class="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-800"
          [disabled]="submitting()"
          (click)="cancelled.emit()"
        >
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

function tableCellExpression(field) {
  if (field.kind === 'scalar' && field.type === 'boolean') {
    return `{{ item.${field.control} ? "Yes" : "No" }}`;
  }
  if (field.kind === 'enum') {
    return `@for (option of ${field.enumName}Options; track option.value) {
                  @if (option.value === item.${field.control}) { {{ option.label }} }
                }`;
  }
  if (field.kind === 'relationship' && field.multiple) {
    return `@for (related of item.${field.displayProp}; track related.id) {
                  {{ related.displayName }}@if (!$last) {,}
                } @empty { — }`;
  }
  if (field.kind === 'relationship') {
    return `{{ item.${field.displayProp} || "—" }}`;
  }
  if (field.kind === 'image') {
    const id = `item.${field.control}${field.multiple ? '[0]' : ''}`;
    return `@if (${id}; as fileId) {
                  <app-stored-image class="block h-8 w-8" [fileId]="fileId" />
                } @else { — }`;
  }
  if (field.kind === 'file') {
    return field.multiple
      ? `@for (fileId of item.${field.control}; track fileId) {
                  <app-stored-file-link class="mr-2" [fileId]="fileId" [label]="'File ' + ($index + 1)" />
                } @empty { — }`
      : `@if (item.${field.control}; as fileId) {
                  <app-stored-file-link [fileId]="fileId" />
                } @else { — }`;
  }
  return field.readType.includes('null')
    ? `{{ item.${field.control} ?? "—" }}`
    : `{{ item.${field.control} }}`;
}

function displaySupport(ctx, fields) {
  const enumOptions = [
    ...new Set(fields.filter((field) => field.kind === 'enum').map((field) => `${field.enumName}Options`)),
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
      ...(enumOptions.length > 0
        ? [`import { ${enumOptions.join(', ')} } from "../../models/${ctx.kebab}.model";\n`]
        : []),
    ].join(''),
    members: enumOptions.map((name) => `  protected readonly ${name} = ${name};\n`).join(''),
  };
}

function renderTableComponent(ctx) {
  const columns = ctx.fields.slice(0, 4);
  const showActions = ctx.ops.update || ctx.ops.delete || ctx.ops.restore;

  const headerCells = columns
    .map(
      (field) =>
        `            <th scope="col" class="px-3 py-2 text-left font-medium">${field.label}</th>`,
    )
    .join('\n');

  const bodyCells = columns
    .map(
      (field) =>
        `              <td class="px-3 py-2">${tableCellExpression(field)}</td>`,
    )
    .join('\n');

  const actionButtons = [];
  if (ctx.ops.update) {
    actionButtons.push(`                <button
                  type="button"
                  class="text-sm text-zinc-900 underline"
                  (click)="edit.emit(item.id)"
                >
                  Edit
                </button>`);
  }
  if (ctx.ops.delete) {
    actionButtons.push(`                <button
                  type="button"
                  class="text-sm text-red-700 underline"
                  (click)="remove.emit(item.id)"
                >
                  Delete
                </button>`);
  }
  if (ctx.ops.restore) {
    actionButtons.push(`                <button
                  type="button"
                  class="text-sm text-zinc-700 underline"
                  (click)="restore.emit(item.id)"
                >
                  Restore
                </button>`);
  }

  const isPublic = ctx.surface.public;
  const actionsHeading = '<th scope="col" class="px-3 py-2 text-right font-medium">Actions</th>';
  const actionsHeader = showActions
    ? isPublic
      ? `              ${actionsHeading}`
      : `            @if (!readOnly()) {
              ${actionsHeading}
            }`
    : isPublic
      ? `            @if (readOnly()) {
              ${actionsHeading}
            }`
      : '';

  const detailsLink = isPublic
    ? `              @if (readOnly()) {
              <td class="px-3 py-2 text-right">
                <a class="text-sm text-zinc-900 underline" [routerLink]="['/${ctx.kebabPlural}', item.id]">
                  View details
                </a>
              </td>
              }`
    : '';
  const actionsCell = [
    detailsLink,
    showActions
      ? `              @if (!readOnly()) {
              <td class="px-3 py-2">
                <div class="flex justify-end gap-3">
${actionButtons.join('\n')}
                </div>
              </td>
              }`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const outputs = [];
  if (showActions || isPublic) outputs.push('  readonly readOnly = input(false);');
  if (ctx.ops.update) outputs.push('  readonly edit = output<string>();');
  if (ctx.ops.delete) outputs.push('  readonly remove = output<string>();');
  if (ctx.ops.restore) outputs.push('  readonly restore = output<string>();');

  const display = displaySupport(ctx, columns);
  const imports = [...(isPublic ? ['RouterLink'] : []), ...display.components];

  return `import { Component, input${showActions ? ', output' : ''} } from "@angular/core";
${isPublic ? 'import { RouterLink } from "@angular/router";\n' : ''}${display.imports}import type { ${ctx.Singular} } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-${ctx.kebab}-table",
  standalone: true,
${imports.length ? `  imports: [${imports.join(', ')}],\n` : ''}  template: \`
    @if (items().length === 0) {
      <p class="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
        No ${ctx.enPlural.toLowerCase()} found.
      </p>
    } @else {
      <div class="overflow-x-auto rounded-md border border-zinc-200">
        <table class="min-w-full divide-y divide-zinc-200 text-sm">
          <thead class="bg-zinc-50 text-zinc-700">
            <tr>
${headerCells}
${actionsHeader}
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-100 bg-white text-zinc-900">
            @for (item of items(); track item.id) {
              <tr>
${bodyCells}
${actionsCell}
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  \`,
})
export class ${ctx.Singular}TableComponent {
${display.members}  readonly items = input<${ctx.Singular}[]>([]);
${outputs.join('\n')}
}
`;
}

function renderFiltersComponent(ctx) {
  return `import { Component, output, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";

@Component({
  selector: "app-${ctx.kebab}-filters",
  standalone: true,
  imports: [FormsModule],
  template: \`
    <form
      class="flex flex-wrap items-end gap-3"
      (ngSubmit)="apply()"
    >
      <label class="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm text-zinc-800">
        Search
        <input
          type="search"
          class="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
          placeholder="Search ${ctx.enPlural.toLowerCase()}..."
          [ngModel]="term()"
          (ngModelChange)="term.set($event)"
          name="search"
        />
      </label>
      <button
        type="submit"
        class="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900"
      >
        Apply
      </button>
    </form>
  \`,
})
export class ${ctx.Singular}FiltersComponent {
  protected readonly term = signal("");
  readonly searched = output<string>();

  protected apply(): void {
    this.searched.emit(this.term().trim());
  }
}
`;
}

function renderListPage(ctx) {
  const tableBindings = ['[items]="items()"'];
  if (ctx.surface.public || ctx.ops.update || ctx.ops.delete || ctx.ops.restore) {
    tableBindings.push('[readOnly]="isPublic"');
  }
  if (ctx.ops.update) tableBindings.push('(edit)="edit($event)"');
  if (ctx.ops.delete) tableBindings.push('(remove)="remove($event)"');
  if (ctx.ops.restore) tableBindings.push('(restore)="restore($event)"');

  const createButton = ctx.ops.create
    ? `        @if (!isPublic) {
        <button
          type="button"
          class="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
          (click)="create()"
        >
          Create ${ctx.enSingular}
        </button>
        }`
    : '';

  const methods = [];
  methods.push(`  private load(): void {
    ${
      ctx.usesNgRx
        ? `this.store.dispatch(
      ${ctx.Singular}Actions.load${ctx.Plural}({
        query: {
          page: this.page,
          pageSize: this.pageSize,${
            ctx.ops.search ? '\n          search: this.search ?? undefined,' : ''
          }
        },
      }),
    );`
        : `this.store.load({
      page: this.page,
      pageSize: this.pageSize,${ctx.ops.search ? '\n      search: this.search ?? undefined,' : ''}
    });`
    }
  }`);
  if (ctx.ops.search) {
    methods.push(`  onSearch(term: string): void {
    this.search = term || null;
    this.page = 1;
    this.load();
  }`);
  }
  methods.push(`  previous(): void {
    if (this.page > 1) {
      this.page -= 1;
      this.load();
    }
  }`);
  methods.push(`  next(): void {
    this.page += 1;
    this.load();
  }`);
  if (ctx.ops.create) {
    methods.push(`  create(): void {
    void this.router.navigateByUrl("${ctx.listUrl}/create");
  }`);
  }
  if (ctx.ops.update) {
    methods.push(`  edit(id: string): void {
    void this.router.navigateByUrl(\`${ctx.listUrl}/\${id}/edit\`);
  }`);
  }
  if (ctx.ops.delete) {
    methods.push(`  remove(id: string): void {
    ${ctx.usesNgRx ? `this.store.dispatch(${ctx.Singular}Actions.delete${ctx.Singular}({ id }));` : 'this.store.delete(id);'}
  }`);
  }
  if (ctx.ops.restore) {
    methods.push(`  restore(id: string): void {
    ${ctx.usesNgRx ? `this.store.dispatch(${ctx.Singular}Actions.restore${ctx.Singular}({ id }));` : 'this.store.restore(id);'}
  }`);
  }

  const needsRouter = ctx.ops.create || ctx.ops.update;
  const routerImport = `import { ActivatedRoute${needsRouter ? ', Router' : ''} } from "@angular/router";\n`;
  const routerField = `  private readonly route = inject(ActivatedRoute);\n  readonly isPublic = this.route.snapshot.data["readonly"] === true;\n${
    needsRouter ? '  private readonly router = inject(Router);\n' : ''
  }`;

  const storeImports = renderStoreImports(ctx, [
    `select${ctx.Singular}Error`,
    `select${ctx.Singular}Items`,
    `select${ctx.Singular}Pagination`,
  ]);

  return `import { Component, OnInit, inject } from "@angular/core";
${routerImport}${storeImports.framework}${
    ctx.ops.search
      ? `import { ${ctx.Singular}FiltersComponent } from "../../components/${ctx.kebab}-filters/${ctx.kebab}-filters.component";\n`
      : ''
  }import { ${ctx.Singular}TableComponent } from "../../components/${ctx.kebab}-table/${ctx.kebab}-table.component";
${storeImports.local}

@Component({
  selector: "app-${ctx.kebabPlural}-page",
  standalone: true,
  imports: [${ctx.ops.search ? `${ctx.Singular}FiltersComponent, ` : ''}${ctx.Singular}TableComponent],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-6 py-10">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold text-zinc-900">${ctx.enPlural}</h1>
          <p class="mt-1 text-sm text-zinc-600">
            {{ isPublic ? "Browse" : "Manage" }} ${ctx.enPlural.toLowerCase()}.
          </p>
        </div>
${createButton}
      </header>

${ctx.ops.search ? `      <app-${ctx.kebab}-filters (searched)="onSearch($event)" />\n\n` : ''}      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }

      <app-${ctx.kebab}-table
        ${tableBindings.join('\n        ')}
      />

      @if (pagination(); as page) {
        <div class="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-700">
          <p>
            Page {{ page.currentPage }} of {{ page.totalPages }} · {{ page.totalCount }} total
          </p>
          <div class="flex gap-2">
            <button
              type="button"
              class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              [disabled]="!page.hasPreviousPage"
              (click)="previous()"
            >
              Previous
            </button>
            <button
              type="button"
              class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              [disabled]="!page.hasNextPage"
              (click)="next()"
            >
              Next
            </button>
          </div>
        </div>
      }
    </main>
  \`,
})
export class ${ctx.Plural}PageComponent implements OnInit {
  private readonly store = inject(${ctx.usesNgRx ? 'Store' : `${ctx.Singular}Store`});
${routerField}
  readonly items = ${readStore(ctx, 'items', `select${ctx.Singular}Items`)};
  readonly pagination = ${readStore(ctx, 'pagination', `select${ctx.Singular}Pagination`)};
  readonly error = ${readStore(ctx, 'error', `select${ctx.Singular}Error`)};

  private page = 1;
  private readonly pageSize = 10;
${ctx.ops.search ? '  private search: string | null = null;\n' : ''}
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
${storeImports.framework}import { ${ctx.Singular}FormComponent } from "../../components/${ctx.kebab}-form/${ctx.kebab}-form.component";
${storeImports.local}
import type { Create${ctx.Singular}Input } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-create-${ctx.kebab}-page",
  standalone: true,
  imports: [${ctx.Singular}FormComponent],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 class="text-3xl font-semibold text-zinc-900">Create ${ctx.enSingular}</h1>
        <p class="mt-1 text-sm text-zinc-600">
          Fill in the fields below to create a new ${ctx.enSingular.toLowerCase()}.
        </p>
      </header>

      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }

      <app-${ctx.kebab}-form
        submitLabel="Create ${ctx.enSingular}"
        [submitting]="submitting()"
        (formSubmit)="save($event)"
        (cancelled)="cancel()"
      />
    </main>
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
${storeImports.framework}import { ${ctx.Singular}FormComponent } from "../../components/${ctx.kebab}-form/${ctx.kebab}-form.component";
${storeImports.local}
import type { Create${ctx.Singular}Input } from "../../models/${ctx.kebab}.model";

@Component({
  selector: "app-edit-${ctx.kebab}-page",
  standalone: true,
  imports: [${ctx.Singular}FormComponent],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 class="text-3xl font-semibold text-zinc-900">Edit ${ctx.enSingular}</h1>
        <p class="mt-1 text-sm text-zinc-600">
          Update the ${ctx.enSingular.toLowerCase()} and save your changes.
        </p>
      </header>

      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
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
        <p class="text-sm text-zinc-600">Loading ${ctx.enSingular.toLowerCase()}...</p>
      }
    </main>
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
  const storeImports = renderStoreImports(ctx, [
    `select${ctx.Singular}Error`,
    `selectSelected${ctx.Singular}`,
  ]);
  const display = displaySupport(ctx, ctx.fields);
  const rows = ctx.fields
    .map(
      (field) => `          <div>
            <dt class="text-xs uppercase tracking-wide text-zinc-500">${field.label}</dt>
            <dd class="mt-1 text-sm text-zinc-900">${tableCellExpression(field)}</dd>
          </div>`,
    )
    .join('\n');

  return `import { DatePipe } from "@angular/common";
import { Component, OnInit, computed, inject } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
${storeImports.framework}${display.imports}${storeImports.local}

@Component({
  selector: "app-${ctx.kebab}-details-page",
  standalone: true,
  imports: [${['DatePipe', 'RouterLink', ...display.components].join(', ')}],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header>
        <p class="text-sm text-zinc-500">
          <a routerLink="/${ctx.kebabPlural}" class="underline">${ctx.enPlural}</a>
        </p>
        <h1 class="mt-4 text-3xl font-semibold text-zinc-900">${ctx.enSingular}</h1>
      </header>

      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }

      @if (selected(); as item) {
        <dl class="flex flex-col gap-4">
${rows}
          <div>
            <dt class="text-xs uppercase tracking-wide text-zinc-500">Created</dt>
            <dd class="mt-1 text-sm text-zinc-900">{{ item.createdAtUtc | date: "medium" }}</dd>
          </div>
        </dl>
      } @else if (!error()) {
        <p class="text-sm text-zinc-600">Loading ${ctx.enSingular.toLowerCase()}...</p>
      }
    </main>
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
    `import { ${ctx.Plural}PageComponent } from "./pages/${ctx.kebabPlural}-page/${ctx.kebabPlural}-page.component";`,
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
      ? `      { path: "", component: ${ctx.Plural}PageComponent, data: { readonly: true } },`
      : `      { path: "", component: ${ctx.Plural}PageComponent },`,
  ];
  if (publicOnly) {
    children.push(`      { path: ":id", component: ${ctx.Singular}DetailsPageComponent },`);
  }
  if (!publicOnly && ctx.ops.create) {
    children.push(
      `      { path: "create", component: Create${ctx.Singular}PageComponent },`,
    );
  }
  if (!publicOnly && ctx.ops.update) {
    children.push(
      `      { path: ":id/edit", component: Edit${ctx.Singular}PageComponent },`,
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
