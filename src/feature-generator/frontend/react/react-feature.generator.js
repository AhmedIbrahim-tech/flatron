import path from 'node:path';
import { describeField, storedMediaImports } from './field-view.js';
import { getFrontendFilePath } from '../../../utils/project-paths.js';
import { frontendSourceName } from '../emit-language.js';
import {
  isNoneState,
  isZustandState,
  usesFetchClient,
  usesReactHookForm,
} from '../../feature-profile.js';
import {
  deleteMessage,
  renderLocalController,
  renderZustandController,
  renderZustandStore,
} from './react-feature-state.js';

/**
 * Plan every file that makes up a React feature module under Frontend/ (or root).
 * @param {object} config
 * @returns {{ relativePath: string, contents: string }[]}
 */
export function planReactModuleFiles(config) {
  const ctx = buildContext(config);
  const base = getFrontendFilePath(config, 'src', 'modules', ctx.kebabPlural);
  const src = (name) => frontendSourceName(config, name);
  /** @type {{ relativePath: string, contents: string }[]} */
  const files = [];

  const hasForm = Boolean(ctx.ops.create || ctx.ops.update);

  files.push({
    relativePath: path.join(base, 'types', src(`${ctx.camel}.types.ts`)),
    contents: renderTypes(ctx),
  });
  if (ctx.forms === 'rhf' && hasForm) {
    files.push({
      relativePath: path.join(base, 'schemas', src(`${ctx.camel}.schema.ts`)),
      contents: renderSchema(ctx),
    });
  }
  files.push({
    relativePath: path.join(base, 'services', src(`${ctx.camel}.routes.ts`)),
    contents: renderRoutes(ctx),
  });
  files.push({
    relativePath: path.join(base, 'services', src(`${ctx.camel}.service.ts`)),
    contents: renderService(ctx),
  });

  if (ctx.state === 'redux') {
    if (ctx.ops.search || ctx.ops.list) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`get${ctx.Plural}.thunk.ts`)),
        contents: renderGetListThunk(ctx),
      });
    }
    if (ctx.ops.getById) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`get${ctx.Singular}ById.thunk.ts`)),
        contents: renderGetByIdThunk(ctx),
      });
    }
    if (ctx.ops.create) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`create${ctx.Singular}.thunk.ts`)),
        contents: renderCreateThunk(ctx),
      });
    }
    if (ctx.ops.update) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`update${ctx.Singular}.thunk.ts`)),
        contents: renderUpdateThunk(ctx),
      });
    }
    if (ctx.ops.delete) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`delete${ctx.Singular}.thunk.ts`)),
        contents: renderDeleteThunk(ctx),
      });
    }
    if (ctx.ops.restore) {
      files.push({
        relativePath: path.join(base, 'slices', 'thunks', src(`restore${ctx.Singular}.thunk.ts`)),
        contents: renderRestoreThunk(ctx),
      });
    }
    files.push({
      relativePath: path.join(base, 'slices', src(`${ctx.camelPlural}.slice.ts`)),
      contents: renderSlice(ctx),
    });
  }

  if (ctx.state === 'zustand') {
    files.push({
      relativePath: path.join(base, 'store', src(`use${ctx.Plural}Store.ts`)),
      contents: renderZustandStore(ctx),
    });
  }

  if (hasForm) {
    files.push({
      relativePath: path.join(base, 'hooks', src(`use${ctx.Singular}Form.ts`)),
      contents: renderFormHook(ctx),
    });
    files.push({
      relativePath: path.join(base, 'components', src(`${ctx.Singular}Form.tsx`)),
      contents: renderFormComponent(ctx),
    });
  }
  files.push({
    relativePath: path.join(base, 'hooks', src(`use${ctx.Plural}Controller.ts`)),
    contents:
      ctx.state === 'zustand'
        ? renderZustandController(ctx)
        : ctx.state === 'none'
          ? renderLocalController(ctx)
          : renderControllerHook(ctx),
  });
  files.push({
    relativePath: path.join(base, 'components', src(`${ctx.Singular}Table.tsx`)),
    contents: renderTableComponent(ctx),
  });
  if (ctx.ops.search) {
    files.push({
      relativePath: path.join(base, 'components', src(`${ctx.Singular}Filters.tsx`)),
      contents: renderFiltersComponent(ctx),
    });
  }
  files.push({
    relativePath: path.join(base, 'pages', src(`${ctx.Plural}Page.tsx`)),
    contents: renderListPage(ctx),
  });
  if (ctx.ops.create) {
    files.push({
      relativePath: path.join(base, 'pages', src(`Create${ctx.Singular}Page.tsx`)),
      contents: renderCreatePage(ctx),
    });
  }
  if (ctx.ops.update) {
    files.push({
      relativePath: path.join(base, 'pages', src(`Edit${ctx.Singular}Page.tsx`)),
      contents: renderEditPage(ctx),
    });
  }
  files.push({
    relativePath: path.join(base, 'pages', src(`${ctx.Plural}PublicPage.tsx`)),
    contents: renderPublicListPage(ctx),
  });
  files.push({
    relativePath: path.join(base, src('index.ts')),
    contents: renderIndex(ctx),
  });

  return files;
}

/**
 * @param {object} config
 */
function buildContext(config) {
  const {
    singularName: Singular,
    pluralName: Plural,
    camelName: camel,
    camelPluralName: camelPlural,
    kebabName: kebab,
    kebabPluralName: kebabPlural,
  } = config.feature;

  const framework = config.frontend?.framework === 'vite' || config.frontendStrategy?.framework === 'vite'
    ? 'vite'
    : 'next';
  const ops = config.operations;
  const forms = usesReactHookForm(config) ? 'rhf' : 'none';
  const fields = (config.fields ?? []).map((field) => describeField(field, { forms }));
  const state = isZustandState(config) ? 'zustand' : isNoneState(config) ? 'none' : 'redux';
  const httpClient = usesFetchClient(config) ? 'fetch' : 'axios';

  const needsLookupType = fields.some((field) => field.needsLookupType);
  const enumDecls = fields
    .filter((field) => field.enumDecl)
    .map((field) => field.enumDecl);
  const enumOptionConsts = fields
    .filter((field) => field.optionsConst)
    .map((field) => field.optionsConst);

  return {
    Singular,
    Plural,
    camel,
    camelPlural,
    kebab,
    kebabPlural,
    ops,
    fields,
    framework,
    state,
    httpClient,
    forms,
    needsLookupType,
    enumDecls,
    enumOptionConsts,
    enSingular: config.labels?.enSingular ?? Singular,
    enPlural: config.labels?.enPlural ?? Plural,
    surface: config.surface ?? { dashboard: true, public: false },
  };
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 * @param {{ needParams?: boolean }} [options]
 */
function navHelpers(ctx, options = {}) {
  const needParams = options.needParams === true;

  if (ctx.framework === 'next') {
    const navImports = ['useRouter'];
    if (needParams) {
      navImports.unshift('useParams');
    }

    return {
      imports: `import { ${navImports.join(', ')} } from "next/navigation";`,
      linkProp: 'href',
      useNavSetup: needParams
        ? `const router = useRouter();
  const params = useParams<{ id: string }>();`
        : 'const router = useRouter();',
      push: (expr) => `router.push(${expr})`,
      idExpr: 'String(params?.id ?? "")',
    };
  }

  /** @type {string[]} */
  const rrImports = ['useNavigate'];
  if (needParams) {
    rrImports.push('useParams');
  }

  return {
    imports: `import { ${rrImports.join(', ')} } from "react-router-dom";`,
    linkProp: 'to',
    useNavSetup: needParams
      ? `const navigate = useNavigate();
  const params = useParams<{ id: string }>();`
      : 'const navigate = useNavigate();',
    push: (expr) => `navigate(${expr})`,
    idExpr: 'String(params?.id ?? "")',
  };
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderTypes(ctx) {
  const fieldLines = ctx.fields.flatMap((field) => field.readLines).join('\n');
  const createFields = ctx.fields.flatMap((field) => field.requestLines).join('\n');
  const updateFields = [
    '  id: string;',
    '  rowVersion: string;',
    ...ctx.fields.flatMap((field) => field.requestLines),
  ].join('\n');

  /** @type {string[]} */
  const parts = [];

  if (ctx.needsLookupType) {
    parts.push(
      'import type { LookupOption } from "@/shared/types/lookup.types";\n',
    );
  }

  if (ctx.enumDecls.length > 0) {
    parts.push(ctx.enumDecls.join('\n\n'));
  }

  parts.push(`export type ${ctx.Singular} = {
  id: string;
${fieldLines}
  createdAtUtc: string;
  updatedAtUtc: string | null;
  rowVersion: string;
};`);

  if (ctx.ops.search || ctx.ops.list || ctx.ops.pagination) {
    parts.push(`export type ${ctx.Singular}SearchRequest = {
  page: number;
  pageSize: number;
  searchTerm?: string | null;
  sortBy?: string | null;
  sortDirection?: string | null;
};`);
  }

  if (ctx.ops.create) {
    parts.push(`export type Create${ctx.Singular}Request = {
${createFields}
};`);
  }

  if (ctx.ops.update) {
    parts.push(`export type Update${ctx.Singular}Request = {
${updateFields}
};`);
  }

  if (ctx.forms === 'none' && (ctx.ops.create || ctx.ops.update)) {
    parts.push(
      ctx.ops.create
        ? `export type ${ctx.Singular}FormValues = Create${ctx.Singular}Request;`
        : `export type ${ctx.Singular}FormValues = Omit<
  Update${ctx.Singular}Request,
  "id" | "rowVersion"
>;`,
    );
  }

  return `${parts.join('\n\n')}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderSchema(ctx) {
  const createFields = ctx.fields.flatMap((field) => field.schemaLines).join('\n');

  return `import { z } from "zod";

/** Form values; the page adds the id and row version when updating. */
export const ${ctx.camel}FormSchema = z.object({
${createFields}
});

export type ${ctx.Singular}FormValues = z.infer<typeof ${ctx.camel}FormSchema>;
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderRoutes(ctx) {
  /** @type {string[]} */
  const apiLines = [`  root: "/api/v1/${ctx.Plural}",`];
  if (ctx.ops.search || ctx.ops.list) {
    apiLines.push(`  search: "/api/v1/${ctx.Plural}/Search",`);
  }
  apiLines.push(`  byId: (id: string) => \`/api/v1/${ctx.Plural}/\${id}\`,`);
  if (ctx.ops.restore) {
    apiLines.push(`  restore: (id: string) => \`/api/v1/${ctx.Plural}/\${id}/Restore\`,`);
  }

  return `export const ${ctx.camel}ApiRoutes = {
${apiLines.join('\n')}
} as const;

export const ${ctx.camel}AppRoutes = {
  dashboard: {
    list: "/dashboard/${ctx.kebabPlural}",
    create: "/dashboard/${ctx.kebabPlural}/create",
    edit: (id: string) => \`/dashboard/${ctx.kebabPlural}/\${id}/edit\`,
  },
  public: {
    list: "/${ctx.kebabPlural}",
    detail: (id: string) => \`/${ctx.kebabPlural}/\${id}\`,
  },
} as const;
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderService(ctx) {
  /** @type {string[]} */
  const typeImports = [ctx.Singular];
  if (ctx.ops.search || ctx.ops.list) typeImports.push(`${ctx.Singular}SearchRequest`);
  if (ctx.ops.create) typeImports.push(`Create${ctx.Singular}Request`);
  if (ctx.ops.update) typeImports.push(`Update${ctx.Singular}Request`);

  /** @type {string[]} */
  const methods = [];

  if (ctx.ops.search || ctx.ops.list) {
    methods.push(
      ctx.httpClient === 'fetch'
        ? `  async search(
    request: ${ctx.Singular}SearchRequest,
  ): Promise<PaginationResult<${ctx.Singular}>> {
    const { data } = await apiClient.post<PaginationResult<${ctx.Singular}>>(
      ${ctx.camel}ApiRoutes.search,
      request,
    );
    return normalizePagination(data);
  },`
        : `  async search(
    request: ${ctx.Singular}SearchRequest,
  ): Promise<PaginationResult<${ctx.Singular}>> {
    const response = await apiClient.post<PaginationResult<${ctx.Singular}>>(
      ${ctx.camel}ApiRoutes.search,
      request,
    );
    return normalizePagination(response.data);
  },`,
    );
  }

  if (ctx.ops.getById) {
    methods.push(
      ctx.httpClient === 'fetch'
        ? `  async getById(id: string): Promise<${ctx.Singular}> {
    const { data } = await apiClient.get<${ctx.Singular}>(${ctx.camel}ApiRoutes.byId(id));
    return data;
  },`
        : `  async getById(id: string): Promise<${ctx.Singular}> {
    const response = await apiClient.get<${ctx.Singular}>(${ctx.camel}ApiRoutes.byId(id));
    return response.data;
  },`,
    );
  }

  if (ctx.ops.create) {
    methods.push(
      ctx.httpClient === 'fetch'
        ? `  async create(input: Create${ctx.Singular}Request): Promise<${ctx.Singular}> {
    const { data } = await apiClient.post<${ctx.Singular}>(${ctx.camel}ApiRoutes.root, input);
    return data;
  },`
        : `  async create(input: Create${ctx.Singular}Request): Promise<${ctx.Singular}> {
    const response = await apiClient.post<${ctx.Singular}>(${ctx.camel}ApiRoutes.root, input);
    return response.data;
  },`,
    );
  }

  if (ctx.ops.update) {
    methods.push(
      ctx.httpClient === 'fetch'
        ? `  async update(input: Update${ctx.Singular}Request): Promise<${ctx.Singular}> {
    const { data } = await apiClient.put<${ctx.Singular}>(
      ${ctx.camel}ApiRoutes.byId(input.id),
      input,
    );
    return data;
  },`
        : `  async update(input: Update${ctx.Singular}Request): Promise<${ctx.Singular}> {
    const response = await apiClient.put<${ctx.Singular}>(
      ${ctx.camel}ApiRoutes.byId(input.id),
      input,
    );
    return response.data;
  },`,
    );
  }

  if (ctx.ops.delete) {
    methods.push(`  async delete(id: string): Promise<void> {
    await apiClient.delete(${ctx.camel}ApiRoutes.byId(id));
  },`);
  }

  if (ctx.ops.restore) {
    methods.push(
      ctx.httpClient === 'fetch'
        ? `  async restore(id: string): Promise<${ctx.Singular}> {
    const { data } = await apiClient.post<${ctx.Singular}>(${ctx.camel}ApiRoutes.restore(id));
    return data;
  },`
        : `  async restore(id: string): Promise<${ctx.Singular}> {
    const response = await apiClient.post<${ctx.Singular}>(${ctx.camel}ApiRoutes.restore(id));
    return response.data;
  },`,
    );
  }

  const paginationImport =
    ctx.ops.search || ctx.ops.list
      ? `import {
  normalizePagination,
  type PaginationResult,
} from "@/shared/state/pagination/pagination.types";
`
      : '';

  return `import { apiClient } from "@/lib/api/api-client";
${paginationImport}import { ${ctx.camel}ApiRoutes } from "./${ctx.camel}.routes";
import type {
  ${typeImports.join(',\n  ')},
} from "../types/${ctx.camel}.types";

export const ${ctx.camel}Service = {
${methods.join('\n\n')}
};
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderGetListThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";
import type {
  ${ctx.Singular},
  ${ctx.Singular}SearchRequest,
} from "../../types/${ctx.camel}.types";

export const get${ctx.Plural} = createAsyncThunk<
  PaginationResult<${ctx.Singular}>,
  ${ctx.Singular}SearchRequest,
  { rejectValue: string }
>("${ctx.camelPlural}/get${ctx.Plural}", async (request, { rejectWithValue }) => {
  try {
    return await ${ctx.camel}Service.search(request);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderGetByIdThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";
import type { ${ctx.Singular} } from "../../types/${ctx.camel}.types";

export const get${ctx.Singular}ById = createAsyncThunk<
  ${ctx.Singular},
  string,
  { rejectValue: string }
>("${ctx.camelPlural}/get${ctx.Singular}ById", async (id, { rejectWithValue }) => {
  try {
    return await ${ctx.camel}Service.getById(id);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderCreateThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";
import type {
  Create${ctx.Singular}Request,
  ${ctx.Singular},
} from "../../types/${ctx.camel}.types";

export const create${ctx.Singular} = createAsyncThunk<
  ${ctx.Singular},
  Create${ctx.Singular}Request,
  { rejectValue: string }
>("${ctx.camelPlural}/create${ctx.Singular}", async (input, { rejectWithValue }) => {
  try {
    return await ${ctx.camel}Service.create(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderUpdateThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";
import type {
  ${ctx.Singular},
  Update${ctx.Singular}Request,
} from "../../types/${ctx.camel}.types";

export const update${ctx.Singular} = createAsyncThunk<
  ${ctx.Singular},
  Update${ctx.Singular}Request,
  { rejectValue: string }
>("${ctx.camelPlural}/update${ctx.Singular}", async (input, { rejectWithValue }) => {
  try {
    return await ${ctx.camel}Service.update(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderDeleteThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";

export const delete${ctx.Singular} = createAsyncThunk<
  string,
  string,
  { rejectValue: string }
>("${ctx.camelPlural}/delete${ctx.Singular}", async (id, { rejectWithValue }) => {
  try {
    await ${ctx.camel}Service.delete(id);
    return id;
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderRestoreThunk(ctx) {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { ${ctx.camel}Service } from "../../services/${ctx.camel}.service";
import type { ${ctx.Singular} } from "../../types/${ctx.camel}.types";

export const restore${ctx.Singular} = createAsyncThunk<
  ${ctx.Singular},
  string,
  { rejectValue: string }
>("${ctx.camelPlural}/restore${ctx.Singular}", async (id, { rejectWithValue }) => {
  try {
    return await ${ctx.camel}Service.restore(id);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderSlice(ctx) {
  /** @type {string[]} */
  const thunkImports = [];
  if (ctx.ops.search || ctx.ops.list) {
    thunkImports.push(`import { get${ctx.Plural} } from "./thunks/get${ctx.Plural}.thunk";`);
  }
  if (ctx.ops.getById) {
    thunkImports.push(`import { get${ctx.Singular}ById } from "./thunks/get${ctx.Singular}ById.thunk";`);
  }
  if (ctx.ops.create) {
    thunkImports.push(`import { create${ctx.Singular} } from "./thunks/create${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.update) {
    thunkImports.push(`import { update${ctx.Singular} } from "./thunks/update${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.delete) {
    thunkImports.push(`import { delete${ctx.Singular} } from "./thunks/delete${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.restore) {
    thunkImports.push(`import { restore${ctx.Singular} } from "./thunks/restore${ctx.Singular}.thunk";`);
  }

  /** @type {string[]} */
  const cases = [];

  if (ctx.ops.search || ctx.ops.list) {
    cases.push(`      .addCase(get${ctx.Plural}.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(get${ctx.Plural}.fulfilled, (state, action) => {
        state.isLoading = false;
        state.items = action.payload.data;
        state.pagination = action.payload;
      })
      .addCase(get${ctx.Plural}.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load ${ctx.enPlural.toLowerCase()}";
      })`);
  }

  if (ctx.ops.getById) {
    cases.push(`      .addCase(get${ctx.Singular}ById.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(get${ctx.Singular}ById.fulfilled, (state, action) => {
        state.isLoading = false;
        state.selected = action.payload;
      })
      .addCase(get${ctx.Singular}ById.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load ${ctx.enSingular.toLowerCase()}";
      })`);
  }

  if (ctx.ops.create) {
    cases.push(`      .addCase(create${ctx.Singular}.pending, (state) => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(create${ctx.Singular}.fulfilled, (state, action) => {
        state.isSubmitting = false;
        state.items = [action.payload, ...state.items];
        state.selected = action.payload;
      })
      .addCase(create${ctx.Singular}.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = action.payload ?? "Unable to create ${ctx.enSingular.toLowerCase()}";
      })`);
  }

  if (ctx.ops.update) {
    cases.push(`      .addCase(update${ctx.Singular}.pending, (state) => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(update${ctx.Singular}.fulfilled, (state, action) => {
        state.isSubmitting = false;
        state.selected = action.payload;
        state.items = state.items.map((item) =>
          item.id === action.payload.id ? action.payload : item,
        );
      })
      .addCase(update${ctx.Singular}.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = action.payload ?? "Unable to update ${ctx.enSingular.toLowerCase()}";
      })`);
  }

  if (ctx.ops.delete) {
    cases.push(`      .addCase(delete${ctx.Singular}.pending, (state) => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(delete${ctx.Singular}.fulfilled, (state, action) => {
        state.isSubmitting = false;
        state.items = state.items.filter((item) => item.id !== action.payload);
        if (state.selected?.id === action.payload) {
          state.selected = null;
        }
      })
      .addCase(delete${ctx.Singular}.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = action.payload ?? "Unable to delete ${ctx.enSingular.toLowerCase()}";
      })`);
  }

  if (ctx.ops.restore) {
    cases.push(`      .addCase(restore${ctx.Singular}.pending, (state) => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(restore${ctx.Singular}.fulfilled, (state, action) => {
        state.isSubmitting = false;
        state.selected = action.payload;
        const exists = state.items.some((item) => item.id === action.payload.id);
        state.items = exists
          ? state.items.map((item) =>
              item.id === action.payload.id ? action.payload : item,
            )
          : [action.payload, ...state.items];
      })
      .addCase(restore${ctx.Singular}.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = action.payload ?? "Unable to restore ${ctx.enSingular.toLowerCase()}";
      })`);
  }

  const paginationImport =
    ctx.ops.search || ctx.ops.list
      ? `import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
`
      : '';

  const paginationField =
    ctx.ops.search || ctx.ops.list
      ? `  pagination: PaginationResult<${ctx.Singular}> | null;
`
      : '';

  const paginationInitial =
    ctx.ops.search || ctx.ops.list
      ? `  pagination: null,
`
      : '';

  return `import { createSlice } from "@reduxjs/toolkit";
${paginationImport}import type { ${ctx.Singular} } from "../types/${ctx.camel}.types";
${thunkImports.join('\n')}

type ${ctx.Singular}State = {
  items: ${ctx.Singular}[];
  selected: ${ctx.Singular} | null;
${paginationField}  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
};

const initialState: ${ctx.Singular}State = {
  items: [],
  selected: null,
${paginationInitial}  isLoading: false,
  isSubmitting: false,
  error: null,
};

const ${ctx.camelPlural}Slice = createSlice({
  name: "${ctx.camelPlural}",
  initialState,
  reducers: {
    clear${ctx.Singular}Error(state) {
      state.error = null;
    },
    clearSelected${ctx.Singular}(state) {
      state.selected = null;
    },
  },
  extraReducers: (builder) => {
    builder
${cases.join('\n')};
  },
});

export const { clear${ctx.Singular}Error, clearSelected${ctx.Singular} } = ${ctx.camelPlural}Slice.actions;
export default ${ctx.camelPlural}Slice.reducer;
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderFormHook(ctx) {
  const { Singular, camel } = ctx;
  const defaults = ctx.fields.flatMap((field) => field.defaultLines).join('\n');
  const defaultValues = `const defaultValues: ${Singular}FormValues = {
${defaults}
};`;

  if (ctx.forms === 'none') {
    return `"use client";

import { useState } from "react";
import type { ${Singular}FormValues } from "../types/${camel}.types";

${defaultValues}

export function use${Singular}Form(initialValues?: ${Singular}FormValues) {
  const [values, setValues] = useState(initialValues ?? defaultValues);

  // A required input reports null while it is empty; the form blocks submitting then.
  const onChange = (name: keyof ${Singular}FormValues, value: unknown) => {
    setValues((current) => ({ ...current, [name]: value }) as ${Singular}FormValues);
  };

  return { values, onChange };
}
`;
  }

  return `"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ${camel}FormSchema, type ${Singular}FormValues } from "../schemas/${camel}.schema";

${defaultValues}

export function use${Singular}Form(initialValues?: ${Singular}FormValues) {
  return useForm<${Singular}FormValues>({
    resolver: zodResolver(${camel}FormSchema),
    defaultValues: initialValues ?? defaultValues,
  });
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderControllerHook(ctx) {
  /** @type {string[]} */
  const thunkImports = [];
  if (ctx.ops.search || ctx.ops.list) {
    thunkImports.push(`import { get${ctx.Plural} } from "../slices/thunks/get${ctx.Plural}.thunk";`);
  }
  if (ctx.ops.getById) {
    thunkImports.push(`import { get${ctx.Singular}ById } from "../slices/thunks/get${ctx.Singular}ById.thunk";`);
  }
  if (ctx.ops.create) {
    thunkImports.push(`import { create${ctx.Singular} } from "../slices/thunks/create${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.update) {
    thunkImports.push(`import { update${ctx.Singular} } from "../slices/thunks/update${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.delete) {
    thunkImports.push(`import { delete${ctx.Singular} } from "../slices/thunks/delete${ctx.Singular}.thunk";`);
  }
  if (ctx.ops.restore) {
    thunkImports.push(`import { restore${ctx.Singular} } from "../slices/thunks/restore${ctx.Singular}.thunk";`);
  }

  /** @type {string[]} */
  const typeImports = [];
  if (ctx.ops.search || ctx.ops.list) typeImports.push(`${ctx.Singular}SearchRequest`);
  if (ctx.ops.create) typeImports.push(`Create${ctx.Singular}Request`);
  if (ctx.ops.update) typeImports.push(`Update${ctx.Singular}Request`);

  /** @type {string[]} */
  const callbacks = [];
  /** @type {string[]} */
  const returns = [
    '    items',
    '    selected',
    ...(ctx.ops.search || ctx.ops.list ? ['    pagination'] : []),
    '    isLoading',
    '    isSubmitting',
    '    error',
  ];

  if (ctx.ops.search || ctx.ops.list) {
    callbacks.push(`  const load = useCallback(
    (request: ${ctx.Singular}SearchRequest) => {
      void dispatch(get${ctx.Plural}(request));
    },
    [dispatch],
  );`);
    returns.push('    load');
  }

  if (ctx.ops.getById) {
    callbacks.push(`  const loadById = useCallback(
    (id: string) => {
      void dispatch(get${ctx.Singular}ById(id));
    },
    [dispatch],
  );`);
    returns.push('    loadById');
  }

  if (ctx.ops.create) {
    callbacks.push(`  const create = useCallback(
    async (input: Create${ctx.Singular}Request) => {
      const result = await dispatch(create${ctx.Singular}(input));
      if (create${ctx.Singular}.fulfilled.match(result)) {
        notify.success("${ctx.enSingular} created");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to create ${ctx.enSingular.toLowerCase()}");
      return null;
    },
    [dispatch],
  );`);
    returns.push('    create');
  }

  if (ctx.ops.update) {
    callbacks.push(`  const update = useCallback(
    async (input: Update${ctx.Singular}Request) => {
      const result = await dispatch(update${ctx.Singular}(input));
      if (update${ctx.Singular}.fulfilled.match(result)) {
        notify.success("${ctx.enSingular} updated");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to update ${ctx.enSingular.toLowerCase()}");
      return null;
    },
    [dispatch],
  );`);
    returns.push('    update');
  }

  if (ctx.ops.delete) {
    callbacks.push(`  const remove = useCallback(
    async (id: string) => {
      const confirmed = await confirm(
        "Delete ${ctx.enSingular}",
        ${JSON.stringify(deleteMessage(ctx))},
      );
      if (!confirmed) {
        return false;
      }

      const result = await dispatch(delete${ctx.Singular}(id));
      if (delete${ctx.Singular}.fulfilled.match(result)) {
        notify.success("${ctx.enSingular} deleted");
        return true;
      }
      notify.error(result.payload ?? "Unable to delete ${ctx.enSingular.toLowerCase()}");
      return false;
    },
    [confirm, dispatch],
  );`);
    returns.push('    remove', '    dialog');
  }

  if (ctx.ops.restore) {
    callbacks.push(`  const restore = useCallback(
    async (id: string) => {
      const result = await dispatch(restore${ctx.Singular}(id));
      if (restore${ctx.Singular}.fulfilled.match(result)) {
        notify.success("${ctx.enSingular} restored");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to restore ${ctx.enSingular.toLowerCase()}");
      return null;
    },
    [dispatch],
  );`);
    returns.push('    restore');
  }

  const notifyImport =
    ctx.ops.create || ctx.ops.update || ctx.ops.delete || ctx.ops.restore
      ? 'import { notify } from "@/shared/utils/toast";\n'
      : '';

  const confirmImport = ctx.ops.delete
    ? `import { useConfirmDialog } from "@/shared/hooks/use-confirm-dialog";
`
    : '';

  const confirmSetup = ctx.ops.delete
    ? `  const { confirm, dialog } = useConfirmDialog();
`
    : '';

  const typeImportBlock =
    typeImports.length > 0
      ? `import type {
  ${typeImports.join(',\n  ')},
} from "../types/${ctx.camel}.types";
`
      : '';

  const stateSelect = [
    'items',
    'selected',
    ...(ctx.ops.search || ctx.ops.list ? ['pagination'] : []),
    'isLoading',
    'isSubmitting',
    'error',
  ].join(', ');

  return `"use client";

import { useCallback } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
${notifyImport}${confirmImport}${thunkImports.join('\n')}
${typeImportBlock}
export function use${ctx.Plural}Controller() {
  const dispatch = useAppDispatch();
${confirmSetup}  const { ${stateSelect} } = useAppSelector(
    (state) => state.${ctx.camelPlural},
  );

${callbacks.join('\n\n')}

  return {
${returns.join(',\n')},
  };
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderFormComponent(ctx) {
  const fields = ctx.fields.map((field) => field.formNode).join('\n\n');

  const needsController = ctx.fields.some((field) => field.controls.controller);
  const needsLookup = ctx.fields.some((field) => field.controls.lookupSelect);
  const needsMultiLookup = ctx.fields.some((field) => field.controls.multiLookupSelect);
  const needsEnum = ctx.fields.some((field) => field.controls.enumSelect);
  const needsImage = ctx.fields.some((field) => field.controls.imageUpload);
  const needsFile = ctx.fields.some((field) => field.controls.fileUpload);
  const needsDateTime = ctx.fields.some((field) => field.controls.dateTime);

  /** @type {string[]} */
  const controlImports = [];
  if (needsDateTime) {
    controlImports.push(
      'import { DateTimeField } from "@/shared/components/forms/DateTimeField";',
    );
  }
  if (needsLookup) {
    controlImports.push(
      'import { LookupSelect } from "@/shared/components/forms/LookupSelect";',
    );
  }
  if (needsMultiLookup) {
    controlImports.push(
      'import { MultiLookupSelect } from "@/shared/components/forms/MultiLookupSelect";',
    );
  }
  if (needsEnum) {
    controlImports.push(
      'import { EnumSelect } from "@/shared/components/forms/EnumSelect";',
    );
  }
  if (needsImage) {
    controlImports.push(
      'import { ImageUploadField } from "@/shared/components/forms/ImageUploadField";',
    );
  }
  if (needsFile) {
    controlImports.push(
      'import { FileUploadField } from "@/shared/components/forms/FileUploadField";',
    );
  }

  const enumOptionImport =
    ctx.enumOptionConsts.length > 0
      ? `import { ${ctx.enumOptionConsts.join(', ')} } from "../types/${ctx.camel}.types";\n`
      : '';

  const controlImportBlock =
    controlImports.length > 0 ? `${controlImports.join('\n')}\n` : '';

  if (ctx.forms === 'none') {
    return `"use client";

${controlImportBlock}${enumOptionImport}import type { ${ctx.Singular}FormValues } from "../types/${ctx.camel}.types";

type ${ctx.Singular}FormProps = {
  values: ${ctx.Singular}FormValues;
  onChange: (name: keyof ${ctx.Singular}FormValues, value: unknown) => void;
  onSubmit: (values: ${ctx.Singular}FormValues) => void | Promise<void>;
  submitLabel: string;
  isSubmitting?: boolean;
  onCancel?: () => void;
};

export function ${ctx.Singular}Form({
  values,
  onChange,
  onSubmit,
  submitLabel,
  isSubmitting = false,
  onCancel,
}: ${ctx.Singular}FormProps) {
  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(values);
      }}
    >
${fields}

      <div className="mt-2 flex gap-3">
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-60"
        >
          {isSubmitting ? "Saving..." : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-800"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
`;
  }

  const rhfImport = needsController
    ? `import { Controller, type UseFormReturn } from "react-hook-form";`
    : `import type { UseFormReturn } from "react-hook-form";`;

  return `"use client";

${rhfImport}
${controlImportBlock}${enumOptionImport}import type { ${ctx.Singular}FormValues } from "../schemas/${ctx.camel}.schema";

type ${ctx.Singular}FormProps = {
  form: UseFormReturn<${ctx.Singular}FormValues>;
  onSubmit: (values: ${ctx.Singular}FormValues) => void | Promise<void>;
  submitLabel: string;
  isSubmitting?: boolean;
  onCancel?: () => void;
};

export function ${ctx.Singular}Form({
  form,
  onSubmit,
  submitLabel,
  isSubmitting = false,
  onCancel,
}: ${ctx.Singular}FormProps) {
  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      onSubmit={form.handleSubmit((values) => {
        void onSubmit(values);
      })}
      noValidate
    >
${fields}

      <div className="mt-2 flex gap-3">
        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white disabled:opacity-60"
        >
          {isSubmitting ? "Saving..." : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-800"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderTableComponent(ctx) {
  const nav = navHelpers(ctx);
  const columns = ctx.fields.slice(0, 4);

  const headerCells = columns
    .map(
      (field) =>
        `          <th scope="col" className="px-3 py-2 text-left font-medium">
            ${field.tableLabel}
          </th>`,
    )
    .join('\n');

  const bodyCells = columns
    .map(
      (field) =>
        `            <td className="px-3 py-2">${field.tableCell}</td>`,
    )
    .join('\n');

  const enumOptionConsts = Array.from(
    new Set(columns.map((field) => field.tableNeedsOptions).filter(Boolean)),
  );

  /** @type {string[]} */
  const actionBits = [];
  if (ctx.ops.update) {
    actionBits.push(`                <Link
                  ${nav.linkProp}={${ctx.camel}AppRoutes.dashboard.edit(item.id)}
                  className="text-sm text-zinc-900 underline"
                >
                  Edit
                </Link>`);
  }
  if (ctx.ops.delete) {
    actionBits.push(`                <button
                  type="button"
                  className="text-sm text-red-700 underline"
                  onClick={() => {
                    void onDelete(item.id);
                  }}
                >
                  Delete
                </button>`);
  }
  if (ctx.ops.restore) {
    actionBits.push(`                <button
                  type="button"
                  className="text-sm text-zinc-700 underline"
                  onClick={() => {
                    void onRestore(item.id);
                  }}
                >
                  Restore
                </button>`);
  }

  const actionsHeader =
    actionBits.length > 0
      ? `          <th scope="col" className="px-3 py-2 text-right font-medium">
            Actions
          </th>`
      : '';

  const actionsCell =
    actionBits.length > 0
      ? `            <td className="px-3 py-2">
              <div className="flex justify-end gap-3">
${actionBits.join('\n')}
              </div>
            </td>`
      : '';

  const tableProps = [
    'items',
    ...(ctx.ops.delete ? ['onDelete'] : []),
    ...(ctx.ops.restore ? ['onRestore'] : []),
  ].join(', ');

  const linkImport = ctx.ops.update
    ? ctx.framework === 'next'
      ? 'import Link from "next/link";\n'
      : 'import { Link } from "react-router-dom";\n'
    : '';

  const routesImport = ctx.ops.update
    ? `import { ${ctx.camel}AppRoutes } from "../services/${ctx.camel}.routes";
`
    : '';

  const enumOptionImport =
    enumOptionConsts.length > 0
      ? `import { ${enumOptionConsts.join(', ')} } from "../types/${ctx.camel}.types";\n`
      : '';

  return `"use client";

${linkImport}${storedMediaImports(columns)}${routesImport}${enumOptionImport}import type { ${ctx.Singular} } from "../types/${ctx.camel}.types";

type ${ctx.Singular}TableProps = {
  items: ${ctx.Singular}[];
${ctx.ops.delete ? '  onDelete: (id: string) => unknown;\n' : ''}${ctx.ops.restore ? '  onRestore: (id: string) => unknown;\n' : ''}};

export function ${ctx.Singular}Table({ ${tableProps} }: ${ctx.Singular}TableProps) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
        No ${ctx.enPlural.toLowerCase()} found.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border border-zinc-200">
      <table className="min-w-full divide-y divide-zinc-200 text-sm">
        <thead className="bg-zinc-50 text-zinc-700">
          <tr>
${[headerCells, actionsHeader].filter(Boolean).join('\n')}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 bg-white text-zinc-900">
          {items.map((item) => (
            <tr key={item.id}>
${[bodyCells, actionsCell].filter(Boolean).join('\n')}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderFiltersComponent(ctx) {
  return `"use client";

type ${ctx.Singular}FiltersProps = {
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  onSubmit: () => void;
};

export function ${ctx.Singular}Filters({
  searchTerm,
  onSearchTermChange,
  onSubmit,
}: ${ctx.Singular}FiltersProps) {
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm text-zinc-800">
        Search
        <input
          type="search"
          value={searchTerm}
          onChange={(event) => onSearchTermChange(event.target.value)}
          placeholder="Search ${ctx.enPlural.toLowerCase()}..."
          className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
        />
      </label>
      <button
        type="submit"
        className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900"
      >
        Apply
      </button>
    </form>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderListPage(ctx) {
  const { Singular, Plural, camel, ops } = ctx;
  const nav = navHelpers(ctx);
  const plural = ctx.enPlural.toLowerCase();
  const hasList = Boolean(ops.search || ops.list);
  const hasSearch = Boolean(ops.search);
  const hasPager = Boolean(ops.pagination && hasList);
  const needsQueryState = hasSearch || hasPager;

  const reactImports = [
    ...(hasList ? ['useEffect'] : []),
    ...(needsQueryState ? ['useState'] : []),
  ];
  const imports = [
    ...(reactImports.length > 0 ? [`import { ${reactImports.join(', ')} } from "react";`] : []),
    ...(ops.create
      ? [
          ctx.framework === 'next'
            ? 'import Link from "next/link";'
            : 'import { Link } from "react-router-dom";',
          `import { ${camel}AppRoutes } from "../services/${camel}.routes";`,
        ]
      : []),
    ...(hasSearch
      ? [`import { ${Singular}Filters } from "../components/${Singular}Filters";`]
      : []),
    `import { ${Singular}Table } from "../components/${Singular}Table";`,
    `import { use${Plural}Controller } from "../hooks/use${Plural}Controller";`,
  ];

  const controller = [
    'items',
    ...(hasPager ? ['pagination'] : []),
    ...(hasList ? ['load'] : []),
    'isLoading',
    'error',
    ...(ops.delete ? ['remove', 'dialog'] : []),
    ...(ops.restore ? ['restore'] : []),
  ];

  /** @type {string[]} */
  const setup = [`  const { ${controller.join(', ')} } = use${Plural}Controller();`];
  if (hasSearch) {
    setup.push('  const [searchTerm, setSearchTerm] = useState("");');
  }
  if (needsQueryState) {
    setup.push(
      `  const [query, setQuery] = useState({ page: 1${hasSearch ? ', searchTerm: ""' : ''} });`,
    );
  }
  if (hasList) {
    const request = [
      `page: ${needsQueryState ? 'query.page' : '1'},`,
      'pageSize: PAGE_SIZE,',
      ...(hasSearch ? ['searchTerm: query.searchTerm || null,'] : []),
    ].join('\n      ');
    setup.push(`
  useEffect(() => {
    load({
      ${request}
    });
  }, [load${needsQueryState ? ', query' : ''}]);`);
  }

  const goTo = (page) =>
    `setQuery(${hasSearch ? `(current) => ({ ...current, page: ${page} })` : `{ page: ${page} }`})`;

  const features = [
    ...(hasSearch ? ['search'] : []),
    ...(hasPager ? ['pagination'] : []),
    ...(ops.create || ops.update || ops.delete ? ['editing'] : []),
  ];
  const summary = features.length
    ? `Manage ${plural} with ${new Intl.ListFormat('en').format(features)}.`
    : `Browse ${plural}.`;

  const headerAction = ops.create
    ? `
        <Link
          ${nav.linkProp}={${camel}AppRoutes.dashboard.create}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
        >
          Create ${ctx.enSingular}
        </Link>`
    : '';

  const tableProps = [
    'items={items}',
    ...(ops.delete ? ['onDelete={remove}'] : []),
    ...(ops.restore ? ['onRestore={restore}'] : []),
  ].join(' ');

  const sections = [
    ...(hasSearch
      ? [
          `      <${Singular}Filters
        searchTerm={searchTerm}
        onSearchTermChange={setSearchTerm}
        onSubmit={() => setQuery({ page: 1, searchTerm: searchTerm.trim() })}
      />`,
        ]
      : []),
    `      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}`,
    `      {isLoading ? (
        <p className="text-sm text-zinc-600">Loading ${plural}...</p>
      ) : (
        <${Singular}Table ${tableProps} />
      )}`,
    ...(hasPager
      ? [
          `      {pagination ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-700">
          <p>
            Page {pagination.currentPage} of {pagination.totalPages} ·{" "}
            {pagination.totalCount} total
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasPreviousPage || isLoading}
              onClick={() => ${goTo('Math.max(1, query.page - 1)')}}
            >
              Previous
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasNextPage || isLoading}
              onClick={() => ${goTo('query.page + 1')}}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}`,
        ]
      : []),
    ...(ops.delete ? ['      {dialog}'] : []),
  ];

  // Without a pager the page has to show everything the API returns at once.
  const pageSize = hasList ? `\nconst PAGE_SIZE = ${hasPager ? 10 : 100};\n` : '';

  return `"use client";

${imports.join('\n')}
${pageSize}
export default function ${Plural}Page() {
${setup.join('\n')}

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-zinc-900">${ctx.enPlural}</h1>
          <p className="mt-1 text-sm text-zinc-600">${summary}</p>
        </div>${headerAction}
      </header>

${sections.join('\n\n')}
    </main>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderCreatePage(ctx) {
  const nav = navHelpers(ctx);

  return `"use client";

${nav.imports}
import { ${ctx.Singular}Form } from "../components/${ctx.Singular}Form";
import { use${ctx.Plural}Controller } from "../hooks/use${ctx.Plural}Controller";
import { use${ctx.Singular}Form } from "../hooks/use${ctx.Singular}Form";
import { ${ctx.camel}AppRoutes } from "../services/${ctx.camel}.routes";

export default function Create${ctx.Singular}Page() {
  ${nav.useNavSetup}
  const { create, isSubmitting } = use${ctx.Plural}Controller();
  const form = use${ctx.Singular}Form();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 className="text-3xl font-semibold text-zinc-900">Create ${ctx.enSingular}</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Fill in the fields below to create a new ${ctx.enSingular.toLowerCase()}.
        </p>
      </header>

      <${ctx.Singular}Form
        ${ctx.forms === 'none' ? 'values={form.values}\n        onChange={form.onChange}' : 'form={form}'}
        submitLabel="Create ${ctx.enSingular}"
        isSubmitting={isSubmitting}
        onCancel={() => {
          ${nav.push(`${ctx.camel}AppRoutes.dashboard.list`)};
        }}
        onSubmit={async (values) => {
          const created = await create(values);
          if (created) {
            ${nav.push(`${ctx.camel}AppRoutes.dashboard.list`)};
          }
        }}
      />
    </main>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderEditPage(ctx) {
  const { Singular, Plural, camel } = ctx;
  const nav = navHelpers(ctx, { needParams: true });
  const initialFields = ctx.fields.flatMap((field) => field.initialLines).join('\n');
  const singular = ctx.enSingular.toLowerCase();
  const backToList = nav.push(`${camel}AppRoutes.dashboard.list`);

  return `"use client";

import { useEffect } from "react";
${nav.imports}
import { ${Singular}Form } from "../components/${Singular}Form";
import { use${Plural}Controller } from "../hooks/use${Plural}Controller";
import { use${Singular}Form } from "../hooks/use${Singular}Form";
import { ${camel}AppRoutes } from "../services/${camel}.routes";
import type { ${Singular}, Update${Singular}Request } from "../types/${camel}.types";

export default function Edit${Singular}Page() {
  ${nav.useNavSetup}
  const id = ${nav.idExpr};
  const { selected, loadById, update, isSubmitting, error } = use${Plural}Controller();
  const item = selected?.id === id ? selected : null;

  useEffect(() => {
    if (id) {
      loadById(id);
    }
  }, [id, loadById]);

  const backToList = () => {
    ${backToList};
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 className="text-3xl font-semibold text-zinc-900">Edit ${ctx.enSingular}</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Update the ${singular} and save your changes.
        </p>
      </header>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {item ? (
        <Edit${Singular}Form
          key={\`\${item.id}:\${item.rowVersion}\`}
          item={item}
          isSubmitting={isSubmitting}
          onCancel={backToList}
          onSave={async (input) => {
            if (await update(input)) {
              backToList();
            }
          }}
        />
      ) : error ? null : (
        <p className="text-sm text-zinc-600">Loading ${singular}...</p>
      )}
    </main>
  );
}

type Edit${Singular}FormProps = {
  item: ${Singular};
  isSubmitting: boolean;
  onCancel: () => void;
  onSave: (input: Update${Singular}Request) => Promise<void>;
};

/** Keyed by row version, so the form always starts from the loaded record. */
function Edit${Singular}Form({ item, isSubmitting, onCancel, onSave }: Edit${Singular}FormProps) {
  const form = use${Singular}Form({
${initialFields.replace(/^ {8}/gm, '    ')}
  });

  return (
    <${Singular}Form
      ${ctx.forms === 'none' ? 'values={form.values}\n      onChange={form.onChange}' : 'form={form}'}
      submitLabel="Save changes"
      isSubmitting={isSubmitting}
      onCancel={onCancel}
      onSubmit={(values) => onSave({ ...values, id: item.id, rowVersion: item.rowVersion })}
    />
  );
}
`;
}

/**
 * Public, read-only list used by website routes (Vite and shared module pages).
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderPublicListPage(ctx) {
  const fields = ctx.fields.slice(0, 3);

  const cells = fields
    .map(
      (field) =>
        `            <div>
              <dt className="text-xs uppercase tracking-wide text-zinc-500">${field.publicLabel}</dt>
              <dd className="mt-1 text-sm text-zinc-900">
                ${field.publicValue}
              </dd>
            </div>`,
    )
    .join('\n');

  const enumOptionConsts = Array.from(
    new Set(fields.map((field) => field.publicNeedsOptions).filter(Boolean)),
  );
  const enumOptionImport =
    enumOptionConsts.length > 0
      ? `import { ${enumOptionConsts.join(', ')} } from "../types/${ctx.camel}.types";\n`
      : '';

  const hasList = Boolean(ctx.ops.search || ctx.ops.list);
  const loadEffect = hasList
    ? `
  useEffect(() => {
    load({ page: 1, pageSize: 20 });
  }, [load]);
`
    : '';

  return `"use client";

${hasList ? 'import { useEffect } from "react";\n' : ''}import { use${ctx.Plural}Controller } from "../hooks/use${ctx.Plural}Controller";
${storedMediaImports(fields)}${enumOptionImport}
export default function ${ctx.Plural}PublicPage() {
  const { items${hasList ? ', load' : ''}, isLoading, error } = use${ctx.Plural}Controller();
${loadEffect}
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 px-6 py-16">
      <header>
        <h1 className="text-4xl font-semibold text-zinc-900">${ctx.enPlural}</h1>
        <p className="mt-2 text-zinc-600">
          Browse published ${ctx.enPlural.toLowerCase()}.
        </p>
      </header>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-zinc-600">Loading ${ctx.enPlural.toLowerCase()}...</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-600">No ${ctx.enPlural.toLowerCase()} available.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.id} className="rounded-md border border-zinc-200 p-4">
              <dl className="grid gap-3 sm:grid-cols-3">
${cells}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
`;
}

/**
 * @param {ReturnType<typeof buildContext>} ctx
 */
function renderIndex(ctx) {
  /** @type {string[]} */
  const lines = [];
  if (ctx.state === 'redux') {
    lines.push(
      `export { default as ${ctx.camelPlural}Reducer } from "./slices/${ctx.camelPlural}.slice";`,
    );
  }
  if (ctx.state === 'zustand') {
    lines.push(`export { use${ctx.Plural}Store } from "./store/use${ctx.Plural}Store";`);
  }
  lines.push(`export { default as ${ctx.Plural}Page } from "./pages/${ctx.Plural}Page";`);
  lines.push(
    `export { default as ${ctx.Plural}PublicPage } from "./pages/${ctx.Plural}PublicPage";`,
  );

  if (ctx.ops.create) {
    lines.push(
      `export { default as Create${ctx.Singular}Page } from "./pages/Create${ctx.Singular}Page";`,
    );
  }
  if (ctx.ops.update) {
    lines.push(
      `export { default as Edit${ctx.Singular}Page } from "./pages/Edit${ctx.Singular}Page";`,
    );
  }

  lines.push(`export { use${ctx.Plural}Controller } from "./hooks/use${ctx.Plural}Controller";`);
  lines.push(`export { ${ctx.camel}Service } from "./services/${ctx.camel}.service";`);
  lines.push(`export { ${ctx.camel}ApiRoutes, ${ctx.camel}AppRoutes } from "./services/${ctx.camel}.routes";`);

  if (ctx.state === 'redux') {
    if (ctx.ops.search || ctx.ops.list) {
      lines.push(
        `export { get${ctx.Plural} } from "./slices/thunks/get${ctx.Plural}.thunk";`,
      );
    }
    if (ctx.ops.getById) {
      lines.push(
        `export { get${ctx.Singular}ById } from "./slices/thunks/get${ctx.Singular}ById.thunk";`,
      );
    }
    if (ctx.ops.create) {
      lines.push(
        `export { create${ctx.Singular} } from "./slices/thunks/create${ctx.Singular}.thunk";`,
      );
    }
    if (ctx.ops.update) {
      lines.push(
        `export { update${ctx.Singular} } from "./slices/thunks/update${ctx.Singular}.thunk";`,
      );
    }
    if (ctx.ops.delete) {
      lines.push(
        `export { delete${ctx.Singular} } from "./slices/thunks/delete${ctx.Singular}.thunk";`,
      );
    }
    if (ctx.ops.restore) {
      lines.push(
        `export { restore${ctx.Singular} } from "./slices/thunks/restore${ctx.Singular}.thunk";`,
      );
    }
  }

  lines.push(`export type { ${ctx.Singular} } from "./types/${ctx.camel}.types";`);

  return `${lines.join('\n')}
`;
}

