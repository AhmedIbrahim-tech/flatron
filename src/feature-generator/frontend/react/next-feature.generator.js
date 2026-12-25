import {
  PUBLIC_SUMMARY_FIELDS,
  describeField,
  renderDefinitions,
  storedMediaImports,
} from './field-view.js';
import { getFrontendFilePath } from '../../../utils/project-paths.js';
import { frontendSourceName } from '../emit-language.js';

const SAMPLE_PUBLIC_PAGE = 'export { default } from "@/modules/category/pages/CategoriesPage";';

export function planNextFeatureFiles(config) {
  const {
    singularName: Singular,
    pluralName: Plural,
    camelName: camel,
    kebabPluralName: kebabPlural,
  } = config.feature;
  const ops = config.operations;
  const surface = config.surface ?? { dashboard: true, public: false };
  const src = (name) => frontendSourceName(config, name);

  const files = [];

  if (surface.dashboard) {
    const dashBase = (...segments) =>
      getFrontendFilePath(config, 'src', 'app', '(dashboard)', 'dashboard', kebabPlural, ...segments);

    files.push({
      relativePath: dashBase(src('page.tsx')),
      contents: `export { default } from "@/modules/${kebabPlural}/pages/${Plural}Page";
`,
    });

    if (ops.create) {
      files.push({
        relativePath: dashBase('create', src('page.tsx')),
        contents: `export { default } from "@/modules/${kebabPlural}/pages/Create${Singular}Page";
`,
      });
    }

    if (ops.update) {
      files.push({
        relativePath: dashBase('[id]', 'edit', src('page.tsx')),
        contents: `export { default } from "@/modules/${kebabPlural}/pages/Edit${Singular}Page";
`,
      });
    }
  }

  if (surface.public) {
    const publicBase = (...segments) =>
      getFrontendFilePath(config, 'src', 'app', '(website)', kebabPlural, ...segments);
    const moduleBase = (...segments) =>
      getFrontendFilePath(config, 'src', 'modules', kebabPlural, ...segments);

    files.push({
      relativePath: moduleBase('services', src(`${camel}.server.service.ts`)),
      contents: renderServerService(config),
    });

    files.push({
      relativePath: publicBase(src('page.tsx')),
      contents: renderPublicListPage(config),
      replacesSample: SAMPLE_PUBLIC_PAGE,
    });

    files.push({
      relativePath: publicBase('[id]', src('page.tsx')),
      contents: renderPublicDetailPage(config),
    });
  }

  return files;
}

function renderServerService(config) {
  const {
    singularName: Singular,
    camelName: camel,
  } = config.feature;
  const ops = config.operations;

  const typeImports = [Singular];
  if (ops.search || ops.list) {
    typeImports.push(`${Singular}SearchRequest`);
  }

  const methods = [];

  if (ops.search || ops.list) {
    methods.push(`  async search(
    request: ${Singular}SearchRequest,
  ): Promise<PaginationResult<${Singular}>> {
    const result = await serverApi<PaginationResult<${Singular}>>(
      ${camel}ApiRoutes.search,
      {
        method: "POST",
        body: JSON.stringify(request),
      },
    );
    return normalizePagination(result);
  },`);
  }

  if (ops.getById) {
    methods.push(`  async getById(id: string): Promise<${Singular}> {
    return serverApi<${Singular}>(${camel}ApiRoutes.byId(id), {
      method: "GET",
    });
  },`);
  }

  const paginationImport =
    ops.search || ops.list
      ? `import {
  normalizePagination,
  type PaginationResult,
} from "@/shared/state/pagination/pagination.types";
`
      : '';

  return `import { serverApi } from "@/lib/api/server-api";
${paginationImport}import { ${camel}ApiRoutes } from "./${camel}.routes";
import type {
  ${typeImports.join(',\n  ')},
} from "../types/${camel}.types";

export const ${camel}ServerService = {
${methods.join('\n\n')}
};
`;
}

function optionsImport(config, fields) {
  const constants = [...new Set(fields.map((field) => field.publicNeedsOptions).filter(Boolean))];
  const { kebabPluralName, camelName } = config.feature;
  return constants.length > 0
    ? `import { ${constants.join(', ')} } from "@/modules/${kebabPluralName}/types/${camelName}.types";\n`
    : '';
}

function renderPublicListPage(config) {
  const { pluralName: Plural, camelName: camel, kebabPluralName: kebabPlural } = config.feature;
  const enPlural = config.labels?.enPlural ?? Plural;
  const plural = enPlural.toLowerCase();
  const fields = (config.fields ?? []).slice(0, PUBLIC_SUMMARY_FIELDS).map((field) => describeField(field));
  const { search: hasSearch, pagination: hasPager } = config.operations;
  const params = [...(hasPager ? ['page'] : []), ...(hasSearch ? ['search'] : [])];
  const readParam = {
    page: '  const page = Math.max(1, Math.trunc(Number(query.page)) || 1);',
    search: '  const searchTerm = String(query.search ?? "").trim();',
  };
  const setup = [
    ...(params.length > 0 ? ['  const query = await searchParams;', ...params.map((name) => readParam[name])] : []),
    `  const result = await ${camel}ServerService
    .search({ page: ${hasPager ? 'page' : '1'}, pageSize: ${hasPager ? 10 : 100}${hasSearch ? ', searchTerm: searchTerm || null' : ''} })
    .catch(() => null);
  const items = result?.data ?? [];`,
    ...(hasPager
      ? [
          `  const pageHref = (target: number) => ({
    pathname: "/${kebabPlural}",
    query: { page: target${hasSearch ? ', ...(searchTerm ? { search: searchTerm } : {})' : ''} },
  });`,
        ]
      : []),
  ];

  const searchForm = hasSearch
    ? `
      <form action="/${kebabPlural}" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm text-zinc-800">
          Search
          <input
            type="search"
            name="search"
            defaultValue={searchTerm}
            placeholder="Search ${plural}..."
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
`
    : '';
  const pageLink = (flag, target, label) => `            {result.${flag} ? (
              <Link
                href={pageHref(page ${target} 1)}
                className="rounded-md border border-zinc-300 px-3 py-1.5"
              >
                ${label}
              </Link>
            ) : null}`;
  const pager = hasPager
    ? `
      {result ? (
        <nav
          aria-label="Pages"
          className="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-700"
        >
          <p>
            Page {result.currentPage} of {Math.max(1, result.totalPages)} · {result.totalCount} total
          </p>
          <div className="flex gap-2">
${pageLink('hasPreviousPage', '-', 'Previous')}
${pageLink('hasNextPage', '+', 'Next')}
          </div>
        </nav>
      ) : null}`
    : '';
  const props = params.length > 0
    ? `{
  searchParams,
}: {
  searchParams: Promise<{ ${params.map((name) => `${name}?: string | string[]`).join('; ')} }>;
}`
    : '';

  return `import Link from "next/link";
import { ${camel}ServerService } from "@/modules/${kebabPlural}/services/${camel}.server.service";
${storedMediaImports(fields)}${optionsImport(config, fields)}
export default async function ${Plural}PublicPage(${props}) {
${setup.join('\n')}

  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-8 px-6 py-16">
      <header>
        <h1 className="text-4xl font-semibold text-zinc-900">${enPlural}</h1>
        <p className="mt-2 text-zinc-600">Browse published ${plural}.</p>
      </header>
${searchForm}
      {!result ? (
        <p className="text-sm text-red-600" role="alert">
          ${enPlural} could not be loaded.
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-600">No ${plural} available.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.id} className="rounded-md border border-zinc-200 p-4">
              <dl className="grid gap-3 sm:grid-cols-2">
${renderDefinitions(fields, '                ')}
              </dl>
              <Link
                href={\`/${kebabPlural}/\${item.id}\`}
                className="mt-4 inline-block text-sm text-zinc-900 underline"
              >
                View details
              </Link>
            </li>
          ))}
        </ul>
      )}
${pager}
    </main>
  );
}
`;
}

function renderPublicDetailPage(config) {
  const {
    singularName: Singular,
    camelName: camel,
    kebabPluralName: kebabPlural,
  } = config.feature;
  const enSingular = config.labels?.enSingular ?? Singular;
  const enPlural = config.labels?.enPlural ?? config.feature.pluralName;
  const fields = (config.fields ?? []).map((field) => describeField(field));

  return `import Link from "next/link";
import { notFound } from "next/navigation";
import { ${camel}ServerService } from "@/modules/${kebabPlural}/services/${camel}.server.service";
${storedMediaImports(fields)}${optionsImport(config, fields)}
type ${Singular}DetailPageProps = {
  params: Promise<{ id: string }>;
};

async function load${Singular}(id: string) {
  try {
    return await ${camel}ServerService.getById(id);
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 404) {
      notFound();
    }
    return null;
  }
}

export default async function ${Singular}PublicDetailPage({
  params,
}: ${Singular}DetailPageProps) {
  const { id } = await params;
  const item = await load${Singular}(id);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-16">
      <header>
        <p className="text-sm text-zinc-500">
          <Link href="/${kebabPlural}" className="underline">
            ${enPlural}
          </Link>
        </p>
        <h1 className="mt-4 text-4xl font-semibold text-zinc-900">${enSingular}</h1>
      </header>

      {item ? (
        <dl className="flex flex-col gap-4">
${renderDefinitions(fields, '          ')}
          <div>
            <dt className="text-xs uppercase tracking-wide text-zinc-500">Created</dt>
            <dd className="mt-1 text-sm text-zinc-900">
              {new Date(item.createdAtUtc).toLocaleString()}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm text-red-600" role="alert">
          This ${enSingular.toLowerCase()} could not be loaded.
        </p>
      )}
    </main>
  );
}
`;
}
