import {
  arrangeFields,
  describeField,
  detailImports,
  displayImports,
  recordFields,
  renderDetails,
  renderRecord,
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

function typesModule({ kebabPluralName, camelName }) {
  return `@/modules/${kebabPluralName}/types/${camelName}.types`;
}

function renderPublicListPage(config) {
  const { pluralName: Plural, camelName: camel, kebabPluralName: kebabPlural } = config.feature;
  const enPlural = config.labels?.enPlural ?? Plural;
  const plural = enPlural.toLowerCase();
  const view = arrangeFields((config.fields ?? []).map((field) => describeField(field)));
  const enSingular = config.labels?.enSingular ?? config.feature.singularName;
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
      <form action="/${kebabPlural}" className="ui-toolbar" role="search">
        <div className="ui-searchbox">
          <input
            key={searchTerm}
            type="search"
            name="search"
            aria-label="Search ${plural}"
            placeholder="Search ${plural}"
            defaultValue={searchTerm}
            className="ui-input"
          />
          <button type="submit" className="ui-btn ui-btn-ghost">
            Search
          </button>
        </div>
      </form>`
    : '';
  const pageLink = (flag, target, label) => `          {result.${flag} ? (
            <Link href={pageHref(page ${target} 1)} className="ui-btn ui-btn-ghost">
              ${label}
            </Link>
          ) : null}`;
  const pager = hasPager
    ? `
      {result ? (
        <PagerFrame pagination={result}>
${pageLink('hasPreviousPage', '-', 'Previous')}
${pageLink('hasNextPage', '+', 'Next')}
        </PagerFrame>
      ) : null}`
    : '';
  const noMatches = hasSearch
    ? `searchTerm ? (
        <EmptyState
          title="No matches"
          description={\`No ${plural} match “\${searchTerm}”.\`}
          action={
            <Link href="/${kebabPlural}" className="ui-btn ui-btn-ghost">
              Clear search
            </Link>
          }
        />
      ) : `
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
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
${hasPager ? 'import { PagerFrame } from "@/shared/components/Pager";\n' : ''}${displayImports(recordFields(view), typesModule(config.feature))}
export default async function ${Plural}PublicPage(${props}) {
${setup.join('\n')}

  return (
    <div className="ui-public">
      <header className="ui-public-header">
        <h1>${enPlural}</h1>
      </header>${searchForm}
      {!result ? (
        <p className="ui-alert" role="alert">
          ${enPlural} could not be loaded. Reload the page to try again.
        </p>
      ) : items.length > 0 ? (
        <ul className="ui-records">
          {items.map((item) => (
${renderRecord(view, {
  link: (text) => `<Link href={\`/${kebabPlural}/\${item.id}\`}>${text}</Link>`,
  singular: enSingular,
})}
          ))}
        </ul>
      ) : ${noMatches}(
        <EmptyState title="No ${plural} yet" description="Published ${plural} will appear here." />
      )}${pager}
    </div>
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
${detailImports(fields, typesModule(config.feature))}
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
    <div className="ui-public">
      <Link href="/${kebabPlural}" className="ui-back">
        All ${enPlural.toLowerCase()}
      </Link>
      {item ? (
${renderDetails(arrangeFields(fields), enSingular)}
      ) : (
        <p className="ui-alert" role="alert">
          This ${enSingular.toLowerCase()} could not be loaded. Reload the page to try again.
        </p>
      )}
    </div>
  );
}
`;
}
