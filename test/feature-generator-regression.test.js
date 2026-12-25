import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import { planBackendFeature } from '../src/feature-generator/backend/backend-feature.generator.js';
import { planFrontendFeature } from '../src/feature-generator/frontend/frontend-feature.generator.js';
import { buildAngularPublicNav } from '../src/feature-generator/frontend/angular/angular-registries.js';
import { reactPublicNavUpdate } from '../src/feature-generator/frontend/react/react-registries.js';
import { renderApiClient } from '../src/generators/frontend/react/react-variants.js';

function backendConfig(overrides = {}) {
  const backend = {
    enabled: true,
    architecture: 'cqrs-mediatr',
    orm: 'efcore',
    database: 'sqlserver',
    authentication: 'none',
    mapping: 'manual',
    ...overrides.backend,
  };
  return buildFeatureConfig({
    singularName: 'Product',
    fields: [{ name: 'Name', type: 'string' }],
    generatePermissions: Boolean(overrides.permissions),
    permissions: Boolean(overrides.permissions),
    architecture: backend.architecture,
    orm: backend.orm,
    database: backend.database,
    authentication: backend.authentication,
    mapping: backend.mapping,
    manifest: {
      projectName: 'TestApp',
      backend,
      frontend: { enabled: false },
      modules: {
        permissions: { enabled: Boolean(overrides.permissions) },
      },
      paths: { backend: 'Backend', frontend: null },
    },
    projectRoot: '/test',
    projectName: 'TestApp',
    frontendStrategy: { library: null },
    mode: 'backend',
  });
}

function frontendConfig(frontendOverrides = {}, surface = 'dashboard') {
  const frontend = {
    enabled: true,
    library: 'react',
    framework: 'next',
    language: 'typescript',
    styling: 'tailwind',
    state: 'redux',
    httpClient: 'axios',
    forms: 'react-hook-form-zod',
    componentSystem: 'none',
    ...frontendOverrides,
  };
  return buildFeatureConfig({
    singularName: 'Product',
    fields: [{ name: 'Name', type: 'string' }],
    surface,
    manifest: {
      projectName: 'TestApp',
      backend: { enabled: false, authentication: 'none' },
      frontend,
      paths: { backend: null, frontend: 'Frontend' },
    },
    projectRoot: '/test',
    projectName: 'TestApp',
    frontendStrategy: { library: frontend.library, framework: frontend.framework },
    mode: 'frontend',
  });
}

function joined(files) {
  return files.map((file) => file.contents).join('\n');
}

function paths(files) {
  return files.map((file) => file.relativePath.replaceAll('\\', '/'));
}

test('CQRS + EF Core + Identity JWT protects controllers and uses EF types', () => {
  const config = backendConfig({
    backend: { architecture: 'cqrs-mediatr', orm: 'efcore', authentication: 'identity-jwt' },
    permissions: true,
  });
  const files = planBackendFeature(config);
  const source = joined(files);
  assert.match(source, /IRequest/);
  assert.match(source, /namespace TestApp\./);
  assert.match(source, /IApplicationDbContext/);
  assert.match(source, /IEntityTypeConfiguration/);
  assert.match(source, /\[Authorize\]/);
  assert.match(source, /HasPermission\(PermissionConstants\.ProductsView\)/);
  assert.doesNotMatch(source, /IProductsRepository/);
});

test('CQRS + Dapper + no auth has no EF types and no Authorize', () => {
  const config = backendConfig({
    backend: { architecture: 'cqrs-mediatr', orm: 'dapper', authentication: 'none' },
  });
  const files = planBackendFeature(config);
  const source = joined(files);
  for (const file of files) {
    assert.doesNotMatch(
      file.contents,
      /Microsoft\.EntityFrameworkCore|IApplicationDbContext|IEntityTypeConfiguration/,
      `Unexpected EF Core usage in ${file.relativePath}`,
    );
    assert.doesNotMatch(file.contents, /\[Authorize\]|HasPermission/);
  }
  assert.match(source, /IProductsRepository/);
  assert.match(source, /IDbConnectionFactory/);
});

test('Services + EF Core still has no MediatR types', () => {
  const config = backendConfig({
    backend: { architecture: 'services', orm: 'efcore', authentication: 'none' },
  });
  const files = planBackendFeature(config);
  for (const file of files) {
    assert.doesNotMatch(file.contents, /MediatR|IRequest\b|IRequestHandler|ISender/);
  }
  assert.ok(paths(files).some((item) => item.endsWith('Interfaces/IProductService.cs')));
});

test('EF Core + Dapper hybrid uses EF writes and Dapper query repository', () => {
  const config = backendConfig({
    backend: { architecture: 'cqrs-mediatr', orm: 'efcore-dapper', authentication: 'none' },
  });
  const files = planBackendFeature(config);
  const source = joined(files);
  assert.match(source, /IApplicationDbContext/);
  assert.match(source, /IEntityTypeConfiguration/);
  assert.match(source, /IProductsQueryRepository/);
  const searchHandler = files.find((file) =>
    file.relativePath.replaceAll('\\', '/').endsWith('SearchProductsQueryHandler.cs'),
  );
  assert.ok(searchHandler);
  assert.match(searchHandler.contents, /IProductsQueryRepository/);
  assert.doesNotMatch(searchHandler.contents, /IApplicationDbContext/);
  const createHandler = files.find((file) =>
    file.relativePath.replaceAll('\\', '/').endsWith('CreateProductCommandHandler.cs'),
  );
  assert.ok(createHandler);
  assert.match(createHandler.contents, /IApplicationDbContext/);
});

test('React Redux Axios TypeScript keeps slices and response.data', async () => {
  const config = frontendConfig();
  const { files, registryUpdates } = await planFrontendFeature(config);
  const source = joined(files);
  assert.ok(paths(files).some((item) => item.includes('/slices/')));
  assert.match(source, /@reduxjs\/toolkit/);
  assert.match(source, /response\.data/);
  assert.match(source, /react-hook-form/);
  assert.ok(registryUpdates.some((entry) => entry.relativePath.replaceAll('\\', '/').includes('generated-reducers.ts')));
  assert.ok(paths(files).every((item) => !item.endsWith('.js') && !item.endsWith('.jsx')));
});

test('React Zustand Fetch TypeScript does not generate Redux or axios', async () => {
  const config = frontendConfig({ state: 'zustand', httpClient: 'fetch' });
  const { files, registryUpdates } = await planFrontendFeature(config);
  const source = joined(files);
  assert.doesNotMatch(source, /@reduxjs\/toolkit|useAppDispatch|useAppSelector|createAsyncThunk/);
  assert.doesNotMatch(source, /from ["']axios["']/);
  assert.match(source, /from "zustand"/);
  assert.match(source, /const \{ data \} = await apiClient/);
  assert.ok(paths(files).some((item) => item.includes('/store/useProductsStore.ts')));
  assert.ok(!paths(files).some((item) => item.includes('/slices/')));
  assert.ok(!registryUpdates.some((entry) => entry.relativePath.includes('generated-reducers')));
});

test('React none + JavaScript emits js/jsx and no store libraries', async () => {
  const config = frontendConfig({ state: 'none', language: 'javascript' });
  const { files, registryUpdates } = await planFrontendFeature(config);
  const source = joined(files);
  for (const file of files) {
    const normalized = file.relativePath.replaceAll('\\', '/');
    assert.ok(
      !normalized.endsWith('.ts') && !normalized.endsWith('.tsx'),
      `Unexpected TypeScript path ${file.relativePath}`,
    );
  }
  assert.doesNotMatch(source, /@reduxjs\/toolkit|from "zustand"|useAppDispatch/);
  assert.ok(!registryUpdates.some((entry) => entry.relativePath.includes('generated-reducers')));
});

test('React forms none does not generate Zod or react-hook-form', async () => {
  const config = frontendConfig({ forms: 'none' });
  const { files } = await planFrontendFeature(config);
  const source = joined(files);
  assert.doesNotMatch(source, /from "zod"|react-hook-form|zodResolver/);
  assert.ok(!paths(files).some((item) => item.includes('/schemas/')));
  assert.match(source, /onChange/);
});

test('Website surface does not register create/edit Vite routes', async () => {
  const config = frontendConfig({ framework: 'vite' }, 'both');
  const { files, registryUpdates } = await planFrontendFeature(config);
  const routeUpdate = registryUpdates.find((entry) =>
    entry.relativePath.replaceAll('\\', '/').includes('generated-routes'),
  );
  assert.ok(routeUpdate);
  const contents = routeUpdate.update('');
  assert.match(contents, /ProductsPublicPage/);
  const websiteBlock = contents.match(
    /export const generatedWebsiteRoutes: RouteObject\[\] = \[([\s\S]*?)\];/,
  );
  assert.ok(websiteBlock);
  assert.match(websiteBlock[1], /ProductsPublicPage/);
  assert.doesNotMatch(websiteBlock[1], /CreateProductPage|EditProductPage|ProductsPage/);
  const dashboardBlock = contents.match(
    /export const generatedDashboardRoutes: RouteObject\[\] = \[([\s\S]*?)\];/,
  );
  assert.ok(dashboardBlock);
  assert.match(dashboardBlock[1], /CreateProductPage/);
  assert.ok(paths(files).some((item) => item.endsWith('ProductsPublicPage.tsx')));
});

test('A public surface generates readable list and details pages for every frontend', async () => {
  const stacks = {
    vite: [{ framework: 'vite' }, ['pages/ProductsPublicPage.tsx', 'pages/ProductDetailsPage.tsx']],
    viteJavaScript: [
      { framework: 'vite', language: 'javascript' },
      ['pages/ProductsPublicPage.jsx', 'pages/ProductDetailsPage.jsx'],
    ],
    next: [{ framework: 'next' }, ['(website)/products/page.tsx', '(website)/products/[id]/page.tsx']],
    angular: [
      { library: 'angular', framework: null, state: 'ngrx' },
      ['products.public.routes.ts', 'product-details-page/product-details-page.component.ts'],
    ],
    angularSignals: [
      { library: 'angular', framework: null, state: 'none' },
      ['products.public.routes.ts', 'product-details-page/product-details-page.component.ts'],
    ],
  };

  for (const [name, [frontend, expected]] of Object.entries(stacks)) {
    const open = await planFrontendFeature(frontendConfig(frontend, 'both'));
    const closed = await planFrontendFeature(frontendConfig(frontend, 'dashboard'));
    for (const suffix of expected.map((file) => file.replace(/^products\.public/, 'product.public'))) {
      const page = open.files.find((file) => file.relativePath.replaceAll('\\', '/').endsWith(suffix));
      assert.ok(page, `${name} generates ${suffix}`);
      assert.doesNotMatch(page.contents, /Create(?!d)|Edit|Delete(?!d)|Restore/, `${name} ${suffix} only reads`);
      assert.ok(!paths(closed.files).some((file) => file.endsWith(suffix)), `${name} dashboard has no ${suffix}`);
    }
  }
});

test('Vite and Angular route visitors to the details page and link to it from the list', async () => {
  const vite = await planFrontendFeature(frontendConfig({ framework: 'vite' }, 'both'));
  const routes = vite.registryUpdates
    .find((entry) => entry.relativePath.includes('generated-routes'))
    .update('');
  const website = routes.match(/generatedWebsiteRoutes: RouteObject\[\] = \[([\s\S]*?)\];/)[1];
  assert.match(website, /path: "\/products\/:id", element: <ProductDetailsPage \/>/);
  assert.match(joined(vite.files), /PublicPage[\s\S]*to=\{productAppRoutes\.public\.detail\w*\(item\.id\)\}/);

  const angular = await planFrontendFeature(
    frontendConfig({ library: 'angular', framework: null, state: 'ngrx' }, 'both'),
  );
  assert.match(joined(angular.files), /path: ":id", title: "Product", component: ProductDetailsPageComponent/);
  assert.match(joined(angular.files), /\[routerLink\]="\['\/products', item\.id\]"/);
});

test('A public feature is added to the site navigation once and keeps the links that are there', () => {
  const older = (key) => `export const generatedPublicNav: PublicNavItem[] = [\n  {\n    label: "Mine",\n    ${key}: "/mine",\n  },\n];\n`;
  const angularConfig = { feature: { kebabPluralName: 'products', pluralName: 'Products' } };
  const updates = {
    href: reactPublicNavUpdate({ label: 'Products', href: '/products' }),
    path: (existing) => buildAngularPublicNav(angularConfig, existing),
  };
  for (const [key, update] of Object.entries(updates)) {
    const once = update(older(key));
    assert.match(once, new RegExp(`${key}: "/mine"[\\s\\S]*${key}: "/products"`));
    assert.equal(update(once), once);
  }
});

test('Next.js public lists read search and page from the address', async () => {
  const { files } = await planFrontendFeature(frontendConfig({ framework: 'next' }, 'public'));
  const list = files.find((file) => file.relativePath.replaceAll('\\', '/').endsWith('(website)/products/page.tsx')).contents;
  assert.match(list, /searchParams: Promise<\{ page\?: string \| string\[\]; search\?: string \| string\[\] \}>/);
  assert.match(list, /name="search"/);
  assert.match(list, /href=\{pageHref\(page \+ 1\)\}/);
  assert.match(list, /href=\{`\/products\/\$\{item\.id\}`\}/);
});

test('Fetch api client supports generics, FormData, and interceptors', () => {
  const source = renderApiClient('fetch');
  assert.doesNotMatch(source, /axios/);
  assert.match(source, /instanceof FormData/);
  assert.match(source, /send<T>/);
  assert.match(source, /interceptors/);
  assert.match(source, /headers\.set/);
  assert.match(source, /headers\.set\("Content-Type", "application\/json"\)/);
});

test('AutoMapper mapping generates a profile instead of a manual ToDto class', () => {
  const config = backendConfig({
    backend: { mapping: 'automapper', authentication: 'none' },
  });
  const files = planBackendFeature(config);
  assert.ok(paths(files).some((item) => item.endsWith('ProductMappingProfile.cs')));
  assert.ok(!paths(files).some((item) => item.endsWith('ProductMappings.cs')));
  const source = joined(files);
  assert.match(source, /: Profile/);
  assert.match(source, /_mapper\.Map<ProductDto>/);
});

test('hasBackend is false when backend.enabled is false', () => {
  const config = frontendConfig();
  assert.equal(config.backend.enabled, false);
  assert.equal(config.authentication, 'none');
});

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'templates', 'frontend');

async function categoryRoutes(frontend, template) {
  const base = frontendConfig(frontend, 'both');
  const config = buildFeatureConfig({
    singularName: 'Category',
    pluralName: 'Categories',
    fields: [{ name: 'Name', type: 'string' }],
    surface: 'both',
    manifest: {
      projectName: 'TestApp',
      backend: { enabled: false, authentication: 'none' },
      frontend: base.frontend,
      paths: { backend: null, frontend: 'Frontend' },
    },
    projectRoot: '/test',
    projectName: 'TestApp',
    frontendStrategy: { library: base.frontend.library, framework: base.frontend.framework },
    mode: 'frontend',
  });
  const { registryUpdates } = await planFrontendFeature(config);
  const entry = registryUpdates.find((update) => update.relativePath.includes('generated-routes'));
  const sample = fs.readFileSync(path.join(TEMPLATES, ...template), 'utf8').replaceAll('\r\n', '\n');
  const routes = entry.update(sample);
  assert.equal(entry.update(routes), routes, 'the update is idempotent');
  return routes;
}

test('A Category feature takes over the sample route in Vite without duplicate imports', async () => {
  const routes = await categoryRoutes(
    { framework: 'vite' },
    ['react', 'vite', 'src', 'app', 'router', 'generated-routes.tsx'],
  );
  const names = [...routes.matchAll(/^import (\w+) from/gm)].map((match) => match[1]);
  assert.equal(new Set(names).size, names.length, `duplicate import in\n${routes}`);
  assert.equal(routes.match(/path: "\/categories"/g).length, 1);
  assert.match(routes, /path: "\/categories", element: <CategoriesPublicPage \/>/);
  assert.match(routes, /path: "\/dashboard\/categories", element: <FeatureCategoriesPage \/>/);
  assert.match(routes, /path: "\/dashboard\/category", element: <CategoriesPage \/>/);
});

test('A Category feature takes over the sample route in Angular', async () => {
  const routes = await categoryRoutes(
    { library: 'angular', framework: null, state: 'ngrx' },
    ['angular', 'src', 'app', 'router', 'generated-routes.ts'],
  );
  const [website, dashboard] = routes.split('export const generatedDashboardRoutes');
  assert.equal(website.match(/path: "categories"/g).length, 1);
  assert.match(website, /categoryPublicRoutes/);
  assert.match(dashboard, /path: "category",/);
  assert.match(dashboard, /path: "categories",/);
});

test('A Category feature replaces the untouched sample page in Next.js, but not an edited one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flatron-sample-'));
  const cli = path.join(TEMPLATES, '..', '..', '..', 'bin', 'flatron.js');
  const page = path.join(root, 'Frontend', 'src', 'app', '(website)', 'categories', 'page.tsx');
  const sample = fs.readFileSync(
    path.join(TEMPLATES, 'react', 'next', 'src', 'app', '(website)', 'categories', 'page.tsx'),
    'utf8',
  );
  const create = () =>
    spawnSync(
      process.execPath,
      [cli, 'create', 'feature', 'Category', '--plural', 'Categories', '--field', 'Name:string:required', '--surface', 'both', '--yes'],
      { cwd: root, encoding: 'utf8' },
    );
  try {
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.fullstack-app.json'),
      JSON.stringify({
        projectName: 'TestApp',
        mode: 'frontend-only',
        backend: { enabled: false },
        frontend: frontendConfig().frontend,
        paths: { backend: null, frontend: 'Frontend' },
        modules: {},
        features: {},
      }),
    );

    fs.writeFileSync(page, `${sample}// edited\n`);
    const refused = create();
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout + refused.stderr, /conflicts with/);
    assert.match(fs.readFileSync(page, 'utf8'), /\/\/ edited/);

    fs.writeFileSync(page, sample);
    const created = create();
    assert.equal(created.status, 0, created.stdout + created.stderr);
    assert.doesNotMatch(fs.readFileSync(page, 'utf8'), /modules\/category\//);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Angular features use NgRx only when the project does', async () => {
  const plan = async (state) =>
    (await planFrontendFeature(frontendConfig({ library: 'angular', framework: null, state }, 'both'))).files;

  const plain = await plan('none');
  assert.doesNotMatch(joined(plain), /@ngrx|store\/product\.(state|actions|reducer|effects|selectors)/);
  assert.deepEqual(paths(plain).filter((item) => item.includes('/store/')).map((item) => item.split('/').pop()), [
    'product.store.ts',
  ]);

  const ngrx = await plan('ngrx');
  assert.match(joined(ngrx), /from "@ngrx\/store"/);
  assert.ok(!paths(ngrx).some((item) => item.endsWith('product.store.ts')));
});
