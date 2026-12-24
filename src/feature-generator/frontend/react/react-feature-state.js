/**
 * Zustand and local-state controllers for generated React features.
 */

/**
 * @param {object} ctx
 */
export function renderZustandStore(ctx) {
  const hasList = ctx.ops.search || ctx.ops.list;
  const paginationType = hasList
    ? `
  pagination: PaginationResult<${ctx.Singular}> | null;`
    : '';
  const paginationInit = hasList
    ? `
  pagination: null,`
    : '';
  const paginationArg = hasList
    ? `, pagination?: PaginationResult<${ctx.Singular}> | null`
    : '';
  const paginationAssign = hasList
    ? `
      pagination: pagination === undefined ? state.pagination : pagination,`
    : '';
  const paginationImport = hasList
    ? `import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
`
    : '';

  return `${paginationImport}import { create } from "zustand";
import type { ${ctx.Singular} } from "../types/${ctx.camel}.types";

type ${ctx.Singular}Store = {
  items: ${ctx.Singular}[];
  selected: ${ctx.Singular} | null;${paginationType}
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  setItems: (items: ${ctx.Singular}[]${paginationArg}) => void;
  setSelected: (selected: ${ctx.Singular} | null) => void;
  setLoading: (isLoading: boolean) => void;
  setSubmitting: (isSubmitting: boolean) => void;
  setError: (error: string | null) => void;
  removeItem: (id: string) => void;
  upsertItem: (item: ${ctx.Singular}) => void;
};

export const use${ctx.Plural}Store = create<${ctx.Singular}Store>((set) => ({
  items: [],
  selected: null,${paginationInit}
  isLoading: false,
  isSubmitting: false,
  error: null,
  setItems: (items${hasList ? ', pagination' : ''}) =>
    set((state) => ({
      items,${paginationAssign}
      isLoading: false,
      error: null,
    })),
  setSelected: (selected) => set({ selected, isLoading: false, error: null }),
  setLoading: (isLoading) =>
    set(isLoading ? { isLoading, error: null } : { isLoading }),
  setSubmitting: (isSubmitting) =>
    set(isSubmitting ? { isSubmitting, error: null } : { isSubmitting }),
  setError: (error) => set({ error, isLoading: false, isSubmitting: false }),
  removeItem: (id) =>
    set((state) => ({
      items: state.items.filter((item) => item.id !== id),
      selected: state.selected?.id === id ? null : state.selected,
      isSubmitting: false,
    })),
  upsertItem: (item) =>
    set((state) => ({
      selected: item,
      isSubmitting: false,
      items: state.items.some((entry) => entry.id === item.id)
        ? state.items.map((entry) => (entry.id === item.id ? item : entry))
        : [item, ...state.items],
    })),
}));
`;
}

/**
 * @param {object} ctx
 */
export function renderZustandController(ctx) {
  return renderServiceController(ctx, 'zustand');
}

/**
 * @param {object} ctx
 */
export function renderLocalController(ctx) {
  return renderServiceController(ctx, 'local');
}

/**
 * The service controller only declares the state and actions that the selected
 * operations use, so any operation subset compiles without unused symbols.
 *
 * @param {object} ctx
 * @param {'zustand' | 'local'} mode
 */
function renderServiceController(ctx, mode) {
  const { Singular, Plural, camel, ops } = ctx;
  const isLocal = mode === 'local';
  const hasList = Boolean(ops.search || ops.list);
  const hasUpsert = Boolean(ops.create || ops.update || ops.restore);
  const hasMutation = hasUpsert || Boolean(ops.delete);
  const label = ctx.enSingular;
  const lowerLabel = label.toLowerCase();

  const values = [
    'items',
    'selected',
    ...(hasList ? ['pagination'] : []),
    'isLoading',
    'isSubmitting',
    'error',
  ];

  const typeImports = [
    ...(isLocal ? [Singular] : []),
    ...(hasList ? [`${Singular}SearchRequest`] : []),
    ...(ops.create ? [`Create${Singular}Request`] : []),
    ...(ops.update ? [`Update${Singular}Request`] : []),
  ];

  const imports = [
    `import { ${isLocal ? 'useCallback, useState' : 'useCallback'} } from "react";`,
    ...(hasMutation ? ['import { notify } from "@/shared/utils/toast";'] : []),
    'import { getErrorMessage } from "@/shared/utils/get-error-message";',
    ...(ops.delete
      ? ['import { useConfirmDialog } from "@/shared/hooks/use-confirm-dialog";']
      : []),
    ...(isLocal && hasList
      ? ['import type { PaginationResult } from "@/shared/state/pagination/pagination.types";']
      : []),
    `import { ${camel}Service } from "../services/${camel}.service";`,
    ...(isLocal ? [] : [`import { use${Plural}Store } from "../store/use${Plural}Store";`]),
    ...(typeImports.length > 0
      ? [`import type {\n  ${typeImports.join(',\n  ')},\n} from "../types/${camel}.types";`]
      : []),
  ];

  const state = isLocal
    ? renderLocalState(ctx, { hasList, hasUpsert, hasMutation })
    : [
        ...values,
        ...(hasList ? ['setItems'] : []),
        ...(ops.getById ? ['setSelected'] : []),
        ...(hasList || ops.getById ? ['setLoading'] : []),
        ...(hasMutation ? ['setSubmitting'] : []),
        'setError',
        ...(ops.delete ? ['removeItem'] : []),
        ...(hasUpsert ? ['upsertItem'] : []),
      ]
        .map((name) => `  const ${name} = use${Plural}Store((state) => state.${name});`)
        .join('\n');

  /** @type {string[]} */
  const callbacks = [];
  /** @type {string[]} */
  const returns = [...values];

  if (hasList) {
    callbacks.push(`  const load = useCallback(
    (request: ${Singular}SearchRequest) => {
      setLoading(true);${isLocal ? '\n      setError(null);' : ''}
      void ${camel}Service
        .search(request)
        .then((result) => {
          ${isLocal ? 'setItems(result.data);\n          setPagination(result);' : 'setItems(result.data, result);'}
        })
        .catch((cause: unknown) => {
          setError(getErrorMessage(cause));
        })${isLocal ? '\n        .finally(() => setLoading(false))' : ''};
    },
    [${isLocal ? '' : 'setError, setItems, setLoading'}],
  );`);
    returns.push('load');
  }

  if (ops.getById) {
    callbacks.push(`  const loadById = useCallback(
    (id: string) => {
      setLoading(true);${isLocal ? '\n      setError(null);' : ''}
      void ${camel}Service
        .getById(id)
        .then((item) => {
          setSelected(item);
        })
        .catch((cause: unknown) => {
          setError(getErrorMessage(cause));
        })${isLocal ? '\n        .finally(() => setLoading(false))' : ''};
    },
    [${isLocal ? '' : 'setError, setLoading, setSelected'}],
  );`);
    returns.push('loadById');
  }

  /**
   * @param {{ name: string, input: string, action: string, verb: string, before?: string, body: string, result: string, failure: string, deps: string[] }} options
   */
  const mutation = ({ name, input, action, verb, before = '', body, result, failure, deps }) =>
    `  const ${name} = useCallback(
    async (${input}) => {
${before}      setSubmitting(true);${isLocal ? '\n      setError(null);' : ''}
      try {
${body}
        notify.success(${JSON.stringify(`${label} ${verb}`)});
        return ${result};
      } catch (cause) {
        setError(getErrorMessage(cause));
        notify.error(${JSON.stringify(`Unable to ${action} ${lowerLabel}`)});
        return ${failure};
      }${isLocal ? ' finally {\n        setSubmitting(false);\n      }' : ''}
    },
    [${deps.join(', ')}],
  );`;
  const upsertDeps = isLocal ? ['upsertItem'] : ['setError', 'setSubmitting', 'upsertItem'];

  if (ops.create) {
    callbacks.push(
      mutation({
        name: 'create',
        input: `input: Create${Singular}Request`,
        action: 'create',
        verb: 'created',
        body: `        const created = await ${camel}Service.create(input);
        upsertItem(created);`,
        result: 'created',
        failure: 'null',
        deps: upsertDeps,
      }),
    );
    returns.push('create');
  }

  if (ops.update) {
    callbacks.push(
      mutation({
        name: 'update',
        input: `input: Update${Singular}Request`,
        action: 'update',
        verb: 'updated',
        body: `        const updated = await ${camel}Service.update(input);
        upsertItem(updated);`,
        result: 'updated',
        failure: 'null',
        deps: upsertDeps,
      }),
    );
    returns.push('update');
  }

  if (ops.delete) {
    callbacks.push(
      mutation({
        name: 'remove',
        input: 'id: string',
        action: 'delete',
        verb: 'deleted',
        before: `      const confirmed = await confirm(
        ${JSON.stringify(`Delete ${label}`)},
        ${JSON.stringify(deleteMessage(ctx))},
      );
      if (!confirmed) {
        return false;
      }

`,
        body: `        await ${camel}Service.delete(id);
        removeItem(id);`,
        result: 'true',
        failure: 'false',
        deps: isLocal
          ? ['confirm', 'removeItem']
          : ['confirm', 'removeItem', 'setError', 'setSubmitting'],
      }),
    );
    returns.push('remove', 'dialog');
  }

  if (ops.restore) {
    callbacks.push(
      mutation({
        name: 'restore',
        input: 'id: string',
        action: 'restore',
        verb: 'restored',
        body: `        const restored = await ${camel}Service.restore(id);
        upsertItem(restored);`,
        result: 'restored',
        failure: 'null',
        deps: upsertDeps,
      }),
    );
    returns.push('restore');
  }

  return `"use client";

${imports.join('\n')}

export function use${Plural}Controller() {
${ops.delete ? '  const { confirm, dialog } = useConfirmDialog();\n' : ''}${state}

${callbacks.join('\n\n')}

  return {
${returns.map((name) => `    ${name},`).join('\n')}
  };
}
`;
}

/**
 * @param {object} ctx
 * @param {{ hasList: boolean, hasUpsert: boolean, hasMutation: boolean }} usage
 */
function renderLocalState(ctx, { hasList, hasUpsert, hasMutation }) {
  const { Singular, ops } = ctx;
  const setsItems = hasList || hasMutation;
  const setsSelected = Boolean(ops.getById) || hasMutation;
  const setsLoading = hasList || Boolean(ops.getById);

  const lines = [
    `  const [items${setsItems ? ', setItems' : ''}] = useState<${Singular}[]>([]);`,
    `  const [selected${setsSelected ? ', setSelected' : ''}] = useState<${Singular} | null>(null);`,
    ...(hasList
      ? [
          `  const [pagination, setPagination] =
    useState<PaginationResult<${Singular}> | null>(null);`,
        ]
      : []),
    `  const [isLoading${setsLoading ? ', setLoading' : ''}] = useState(false);`,
    `  const [isSubmitting${hasMutation ? ', setSubmitting' : ''}] = useState(false);`,
    '  const [error, setError] = useState<string | null>(null);',
  ];

  if (hasUpsert) {
    lines.push(`
  const upsertItem = useCallback((item: ${Singular}) => {
    setSelected(item);
    setItems((current) =>
      current.some((entry) => entry.id === item.id)
        ? current.map((entry) => (entry.id === item.id ? item : entry))
        : [item, ...current],
    );
  }, []);`);
  }

  if (ops.delete) {
    lines.push(`
  const removeItem = useCallback((id: string) => {
    setSelected((current) => (current?.id === id ? null : current));
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);`);
  }

  return lines.join('\n');
}

/**
 * @param {object} ctx
 */
export function deleteMessage(ctx) {
  const question = `Are you sure you want to delete this ${ctx.enSingular.toLowerCase()}?`;
  return ctx.ops.restore ? `${question} You can restore it later.` : question;
}
