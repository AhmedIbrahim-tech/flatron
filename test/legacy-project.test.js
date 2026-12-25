import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { applyLegacyRepairs, isLegacyProject, planLegacyRepairs } from '../src/module-generator/legacy-project.js';
import { repairGeneratedJavaScript } from '../src/module-generator/legacy-javascript.js';
import {
  mergeAngularAuthPage,
  mergeAppPermissions,
  mergeReactAuthPage,
  mergeReactDashboardLayout,
  mergeReactProviders,
} from '../src/module-generator/auth/auth-existing-files.js';
import { preserveSourceFormat } from '../src/feature-generator/backend/source-text.js';
import { addNextIntlPlugin, removeCacheComponents } from '../src/generators/frontend/react/next/next.generator.js';
import { generateModule } from '../src/module-generator/module.generator.js';

const items = {
  entity: 'Item',
  plural: 'Items',
  surface: ['dashboard', 'public'],
  fields: [
    { name: 'Name', kind: 'string', required: true },
    { name: 'Price', kind: 'decimal', required: false },
    { name: 'Status', kind: 'enum', enumName: 'ItemStatus', required: true },
  ],
};

const manifestFor = (frontend = {}, backend = {}) => ({
  projectName: 'Shop',
  generatorVersion: '4.0.0',
  mode: 'fullstack',
  backend: {
    enabled: true,
    presentation: 'controllers',
    architecture: 'cqrs-mediatr',
    orm: 'efcore',
    database: 'sqlite',
    authentication: 'identity-jwt',
    ...backend,
  },
  frontend: {
    enabled: true,
    library: 'react',
    framework: 'vite',
    language: 'typescript',
    state: 'zustand',
    httpClient: 'axios',
    forms: 'react-hook-form-zod',
    ...frontend,
  },
  modules: {},
  features: { items },
});

function project(t, manifest, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flatron-legacy-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, contents] of Object.entries({ '.fullstack-app.json': JSON.stringify(manifest), ...files })) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), contents);
  }
  return root;
}

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

test('only projects without a generated file index are treated as legacy', async (t) => {
  const root = project(t, manifestFor(), {});
  assert.equal(await isLegacyProject(root, { generatorVersion: '1.1.0' }), true);
  fs.mkdirSync(path.join(root, '.flatron'));
  fs.writeFileSync(path.join(root, '.flatron/generated-files.json'), '{}');
  assert.equal(await isLegacyProject(root, { generatorVersion: '1.1.0' }), false);
  assert.equal(await isLegacyProject(root, { generatorVersion: '4.0.0' }), true);
});

test('repairs keep developer edits and line endings, and run once', async (t) => {
  const permissions = 'Backend/Application/Common/Authorization/AppPermissions.cs';
  const schema = 'Frontend/src/modules/items/schemas/item.schema.ts';
  const form = 'Frontend/src/modules/items/components/ItemForm.tsx';
  const root = project(t, manifestFor(), {
    [permissions]: 'public const string Mine = "Mine";\r\npublic static readonly string[] All = new[]\r\n{\r\n};\r\n',
    [schema]: 'export const createItemSchema = z.object({\n  price: z.number().min(0).nullable().optional(),\n});\n',
    [form]: '<input data-mine {...form.register("price", { valueAsNumber: true })} />\n',
  });
  const manifest = manifestFor();
  await applyLegacyRepairs(root, manifest, '1.1.0');

  assert.equal(
    read(root, permissions),
    'public const string Mine = "Mine";\r\npublic static readonly string[] All = new string[]\r\n{\r\n};\r\n',
  );
  assert.match(read(root, schema), /price: z\.number\(\)\.min\(0\)\.nullable\(\),/);
  assert.match(read(root, form), /data-mine .*setValueAs/);
  assert.equal(manifest.generatorVersion, '1.1.0');
  assert.deepEqual((await planLegacyRepairs(root, manifest)).repairs, []);
});

test('a fetch client the developer changed is not replaced', async (t) => {
  const root = project(t, manifestFor({ httpClient: 'fetch' }), {
    'Frontend/src/lib/api/api-client.ts': 'const mine = 1;\nexport const apiClient = createFetchClient({ baseURL: "" });\n',
  });
  assert.deepEqual((await planLegacyRepairs(root, manifestFor({ httpClient: 'fetch' }))).repairs, []);
});

test('an older sign-in frame accepts pages without a description', async (t) => {
  const file = 'Frontend/src/shared/components/auth/AuthFrame.tsx';
  const root = project(t, manifestFor(), {
    [file]: 'type AuthFrameProps = {\n  title: string;\n  description: string;\n};\n<section data-mine>\n  <p>{description}</p>\n</section>\n',
  });
  await applyLegacyRepairs(root, manifestFor(), '1.1.0');
  assert.match(read(root, file), /description\?: string;[\s\S]*data-mine[\s\S]*\{description \? <p>\{description\}<\/p> : null\}/);
  assert.deepEqual((await planLegacyRepairs(root, manifestFor())).repairs, []);
});

test('local state controllers of an older project leave the loading state', async (t) => {
  const file = 'Frontend/src/modules/items/hooks/useItemsController.ts';
  const root = project(t, manifestFor({ state: 'none' }), {
    [file]: `const [isLoading, setLoading] = useState(false);
      void itemService
        .search(request)
        .catch((cause) => {
          setError(getErrorMessage(cause));
        });
      } catch (cause) {
        setError(getErrorMessage(cause));
        notify.error("Unable to create item");
      }
`,
  });
  const [{ contents }] = (await planLegacyRepairs(root, manifestFor({ state: 'none' }))).repairs;
  assert.match(contents, /\}\)\n {8}\.finally\(\(\) => setLoading\(false\)\);/);
  assert.match(contents, /setSubmitting\(false\);\n {8}notify\.error/);
});

test('JavaScript written by 1.1.0 gets its lost values back', () => {
  const repair = (file, source, files) => repairGeneratedJavaScript(source, { file, manifest: manifestFor(), files });

  assert.match(
    repair('modules/items/hooks/useItemForm.js', 'const defaultValues= {\n  name: "", price,\n  status: 1,\n};\n'),
    /name: "",\n {2}price: null,\n {2}status: 1,/,
  );
  assert.match(
    repair('modules/items/pages/EditItemPage.jsx', 'update({\n  id: selected.id, rowVersion,\n  ...values,\n});\n'),
    /rowVersion: selected\.rowVersion,/,
  );
  assert.equal(
    repair('modules/items/index.js', 'export { default} from "./pages/ItemsPage";\n'),
    'export { default as ItemsPage } from "./pages/ItemsPage";\n',
  );
  assert.match(
    repair(
      'modules/items/services/item.routes.js',
      'export const itemAppRoutes = {\n  dashboard: {\n    list: "/dashboard/items",\n  }, public,\n};\n',
    ),
    /public: \{\n {4}list: "\/items",\n {4}detail: \(id\) => `\/items\/\$\{id\}`,/,
  );
  const routes = repair(
    'app/router/generated-routes.jsx',
    'export const generatedWebsiteRoutes= [\n  { path: "/mine", element: <Mine /> },\n];\n\nexport const generatedDashboardRoutes= [\n];\n',
    ['modules/items/pages/ItemsPage.jsx', 'modules/items/pages/ItemsPublicPage.jsx'],
  );
  assert.match(routes, /path: "\/mine"[\s\S]*path: "\/items", element: <ItemsPublicPage \/>/);
  assert.match(routes, /path: "\/dashboard\/items", element: <ItemsPage \/>/);
  assert.doesNotMatch(routes, /CreateItemPage/);
  const valid = 'export const value = { a: 1, b };\n';
  assert.equal(repair('lib/mine.js', valid), valid);
});

test('authentication merges into edited pages instead of replacing them', () => {
  const providers = '<QueryProvider theme="acme">\r\n  {children}\r\n</QueryProvider>\r\n';
  const merged = preserveSourceFormat(mergeReactProviders)(providers);
  assert.match(merged, /theme="acme"[\s\S]*<AuthInitializer>\{children\}<\/AuthInitializer>/);
  assert.doesNotMatch(merged, /[^\r]\n/);
  assert.equal(mergeReactProviders(merged), merged);
  assert.equal(mergeReactProviders('<A>{children}{children}</A>'), null);

  const page = mergeReactAuthPage('LoginPreviewForm', 'LoginForm')(
    'import { LoginPreviewForm } from "@/shared/LoginPreviewForm";\n<AuthFrame title="Acme"><LoginPreviewForm /></AuthFrame>\n',
  );
  assert.match(page, /title="Acme"><LoginForm \/>/);
  assert.match(page, /from "@\/modules\/auth\/components\/LoginForm"/);
  assert.equal(mergeReactAuthPage('LoginPreviewForm', 'LoginForm')('<MyLogin />'), null);

  const layout = mergeReactDashboardLayout(true)(
    '  <DashboardShell\n    productName="Acme"\n  >\n    {children}\n  </DashboardShell>\n',
  );
  assert.match(layout, /<AuthGate>[\s\S]*account=\{<AccountMenu \/>\}[\s\S]*productName="Acme"/);
  assert.equal(mergeReactDashboardLayout(true)('<MyShell />'), null);
  assert.equal(mergeAngularAuthPage('AuthActions.login()')('class MyPage {}'), null);
  assert.equal(mergeAppPermissions({ projectName: 'Shop' })('class Mine {}'), null);
});

test('an unrecognised page stops the installation with the manual step and changes nothing', async (t) => {
  const page = 'Frontend/src/app/pages/LoginPage.tsx';
  const root = project(t, manifestFor(), {
    [page]: 'export default function LoginPage() {\n  return <MyLogin />;\n}\n',
    'Backend/Application/Application.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n',
  });
  await assert.rejects(
    generateModule({ projectRoot: root, moduleName: 'auth', yes: true }),
    (error) => /LoginPage\.tsx: /.test(error.message) && /Nothing was changed/.test(error.message),
  );
  assert.match(read(root, page), /<MyLogin \/>/);
  assert.equal(fs.existsSync(path.join(root, 'Frontend/src/modules/auth')), false);
});

test('a Next.js project keeps the Tailwind loader when next-intl is added', () => {
  const config = `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
`;
  const updated = addNextIntlPlugin(removeCacheComponents(config), './src/i18n/request.ts');
  assert.match(updated, /@tailwindcss\/turbopack/);
  assert.match(updated, /export default withNextIntl\(nextConfig\);/);
  assert.doesNotMatch(updated, /cacheComponents|config options here/);
  assert.throws(() => addNextIntlPlugin('module.exports = {};', 'x'), /next-intl/);
});

test('an older Next.js project gets the missing Tailwind loader', async (t) => {
  const files = {
    'Frontend/package.json': '{ "devDependencies": { "@tailwindcss/turbopack": "4.3.3" } }',
    'Frontend/next.config.ts': 'const nextConfig: NextConfig = {};\n\nexport default withNextIntl(nextConfig);\n',
  };
  const manifest = manifestFor({ framework: 'next' });
  const [{ contents }] = (await planLegacyRepairs(project(t, manifest, files), manifest)).repairs;
  assert.match(contents, /turbopack: \{[\s\S]*@tailwindcss\/turbopack[\s\S]*\};\n\nexport default withNextIntl/);
  assert.deepEqual(
    (await planLegacyRepairs(project(t, manifest, { ...files, 'Frontend/package.json': '{}' }), manifest)).repairs,
    [],
  );
});
