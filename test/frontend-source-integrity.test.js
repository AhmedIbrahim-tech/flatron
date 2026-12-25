import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transform } from 'sucrase';

import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import { planBackendFeature } from '../src/feature-generator/backend/backend-feature.generator.js';
import { planFrontendFeature } from '../src/feature-generator/frontend/frontend-feature.generator.js';
import {
  mergeAngularMessages,
  mergeJsonMessages,
  featureMessages,
} from '../src/feature-generator/frontend/feature-localization.js';
import { convertTypeScriptToJavaScript } from '../src/generators/frontend/react/javascript.js';
import {
  finalizeReactLanguage,
  overlayReactCommon,
  writeReactProviders,
} from '../src/generators/frontend/react/react-common.generator.js';
import { addMissingUiStyles, readUiStylesheet } from '../src/generators/frontend/ui-styles.js';
import { renderComponentsJson, setupShadcn } from '../src/generators/frontend/react/shadcn.js';
import { ANGULAR_SIGNALR_SERVICE } from '../src/generators/frontend/angular/signalr.js';
import { applyFrontendLanguage } from '../src/module-generator/frontend-language.js';
import { planAuthReactModule } from '../src/module-generator/auth/auth-react.generator.js';
import { planAuthAngularModule } from '../src/module-generator/auth/auth-angular.generator.js';
import { planAuditModule } from '../src/module-generator/audit/audit.generator.js';
import { planDashboardModule } from '../src/module-generator/dashboard/dashboard.generator.js';
import { planLocalizationModule } from '../src/module-generator/localization/localization.generator.js';
import { planNotificationsModule } from '../src/module-generator/notifications/notifications.generator.js';
import { planRichTextModule } from '../src/module-generator/rich-text/rich-text.generator.js';
import { planUsersModule } from '../src/module-generator/users/users.generator.js';
import { copyTemplate, templatesRoot } from '../src/utils/filesystem.js';

const KITCHEN_FIELDS = [
  { name: 'Title', type: 'string', required: true, minLength: 2, maxLength: 80 },
  { name: 'Note', type: 'string', required: false },
  { name: 'Count', type: 'int', required: true },
  { name: 'OptCount', type: 'int', required: false },
  { name: 'Price', type: 'decimal', required: true },
  { name: 'OptPrice', type: 'decimal', required: false },
  { name: 'Active', type: 'boolean', required: true },
  { name: 'OptActive', type: 'boolean', required: false },
  { name: 'Key', type: 'Guid', required: true },
  { name: 'OptKey', type: 'Guid', required: false },
  { name: 'Starts', type: 'DateTime', required: true },
  { name: 'Ends', type: 'DateTimeOffset', required: false },
  { name: 'Body', type: 'string', richText: true, required: true },
  { name: 'OptBody', type: 'string', richText: true, required: false },
  { name: 'Level', kind: 'enum', enumName: 'Level', enumValues: ['Low', 'High'], required: true },
  { name: 'OptLevel', kind: 'enum', enumName: 'OptLevel', enumValues: ['One'], required: false },
  { name: 'Owner', kind: 'relationship', target: 'Tag', relationshipType: 'many-to-one', required: true },
  { name: 'Parent', kind: 'relationship', target: 'Group', relationshipType: 'many-to-one', required: false },
  { name: 'Labels', kind: 'relationship', target: 'Label', relationshipType: 'many-to-many', required: false },
  { name: 'Cover', kind: 'image', cardinality: 'single', required: true },
  { name: 'OptCover', kind: 'image', cardinality: 'single', required: false },
  { name: 'Gallery', kind: 'image', cardinality: 'multiple', required: false },
  { name: 'Contract', kind: 'file', cardinality: 'single', required: true },
  { name: 'OptContract', kind: 'file', cardinality: 'single', required: false },
  { name: 'Attachments', kind: 'file', cardinality: 'multiple', required: false },
];

const PLAIN_FIELDS = [{ name: 'Name', type: 'string', required: false }];

const FEATURES = [
  { singularName: 'Kitchen', fields: KITCHEN_FIELDS },
  { singularName: 'Lean', fields: PLAIN_FIELDS, operations: { search: false, pagination: false } },
  { singularName: 'Fixed', fields: PLAIN_FIELDS, operations: { create: false, restore: false } },
  { singularName: 'Log', fields: PLAIN_FIELDS, operations: { update: false, delete: false } },
  { singularName: 'Report', fields: PLAIN_FIELDS, featureType: 'readonly' },
  {
    singularName: 'Sealed',
    fields: PLAIN_FIELDS,
    operations: { create: false, update: false, restore: false, pagination: false },
  },
];

const APPS = [];
for (const framework of ['vite', 'next']) {
  for (const state of ['redux', 'zustand', 'none']) {
    for (const language of ['typescript', 'javascript']) {
      const alternate = (state === 'zustand') === (framework === 'vite');
      APPS.push({
        framework,
        state,
        language,
        httpClient: alternate ? 'axios' : 'fetch',
        forms: 'react-hook-form-zod',
        realtime: 'signalr',
      });
      if (language === 'javascript' && !alternate) {
        continue;
      }
      APPS.push({
        framework,
        state,
        language,
        httpClient: alternate ? 'fetch' : 'axios',
        forms: 'none',
        realtime: 'none',
      });
    }
  }
}

function buildManifest(app) {
  return {
    projectName: 'AcmeApp',
    mode: 'fullstack',
    paths: { backend: 'Backend', frontend: 'Frontend' },
    backend: {
      enabled: true,
      architecture: 'cqrs-mediatr',
      presentation: 'controllers',
      orm: 'efcore',
      database: 'sqlite',
      mapping: 'manual',
      authentication: 'identity-jwt',
      realtime: app.realtime ?? 'none',
    },
    frontend: {
      enabled: true,
      library: 'react',
      styling: 'tailwind',
      componentSystem: 'shadcn',
      localization: true,
      ...app,
    },
    modules: {},
  };
}

async function assembleReactApp(app) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flatron-fe-'));
  const clientDir = path.join(root, 'Frontend');
  const manifest = buildManifest(app);
  const isJavaScript = app.language === 'javascript';
  const frontend = manifest.frontend;

  await overlayReactCommon({ clientDir, packageManager: 'npm', replacements: {}, frontend });
  await copyTemplate(
    path.join(templatesRoot(), 'frontend', 'react', app.framework),
    clientDir,
    {},
  );
  await writeReactProviders(clientDir, frontend);
  await setupShadcn(clientDir, { framework: app.framework, isTs: !isJavaScript });
  await finalizeReactLanguage(clientDir, frontend);

  const isFrontend = (file) => file.relativePath.replaceAll('\\', '/').startsWith('Frontend/');

  const apply = (plan) => {
    for (const file of plan.files.filter(isFrontend)) {
      const target = path.join(root, file.relativePath);
      if (file.writeMode === 'ifMissing' && fs.existsSync(target)) {
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.contents);
    }
    for (const entry of (plan.registryUpdates ?? []).filter(isFrontend)) {
      const target = path.join(root, entry.relativePath);
      const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
      const merged = entry.update(existing);
      assert.equal(entry.update(merged), merged, `${entry.relativePath} is idempotent`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, merged);
    }
  };

  const moduleConfig = {
    projectName: 'AcmeApp',
    projectRoot: root,
    manifest,
    frontendStrategy: { library: 'react', framework: app.framework },
    frontend,
  };
  const applyModule = (plan) => apply(applyFrontendLanguage(plan, manifest));
  applyModule(planAuthReactModule(moduleConfig));
  for (const plan of [
    planUsersModule,
    planNotificationsModule,
    planAuditModule,
    planLocalizationModule,
    planRichTextModule,
    planDashboardModule,
  ]) {
    applyModule(await plan(moduleConfig));
  }

  for (const feature of FEATURES) {
    apply(
      await planFrontendFeature(
        buildFeatureConfig({
          surface: 'both',
          ...feature,
          mode: 'frontend',
          manifest,
          projectRoot: root,
          projectName: 'AcmeApp',
          frontendStrategy: { library: 'react', framework: app.framework },
        }),
      ),
    );
  }

  return { root, src: path.join(clientDir, 'src') };
}

function listSources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

const IMPORT = /^(import|export)\s+(type\s+)?([\w$]+)?\s*,?\s*(\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)?\s*(?:from\s+)?["']([^"']+)["'];?/gm;

function parseModule(source) {
  const imports = [];
  const exports = new Set();

  for (const [, kind, , defaultName, clause = '', specifier] of source.matchAll(IMPORT)) {
    const names = clause.startsWith('{')
      ? clause
          .slice(1, -1)
          .split(',')
          .map((part) => part.trim().replace(/^type\s+/, ''))
          .filter(Boolean)
          .map((part) => part.split(/\s+as\s+/))
          .map(([imported, local = imported]) => ({ imported, local }))
      : [];
    if (defaultName) {
      names.push({ imported: 'default', local: defaultName });
    }
    imports.push({ kind, names, specifier });
    if (kind === 'export') {
      names.forEach(({ local }) => exports.add(local));
    }
  }

  for (const [, name] of source.matchAll(
    /^export\s+(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([\w$]+)/gm,
  )) {
    exports.add(name);
  }
  for (const [, destructured] of source.matchAll(/^export\s+const\s+\{([^}]*)\}\s*=/gm)) {
    destructured.split(',').map((part) => part.trim()).filter(Boolean).forEach((name) => exports.add(name));
  }
  if (/^export\s+default\b/m.test(source)) {
    exports.add('default');
  }

  return { imports, exports };
}

function resolveSpecifier(specifier, fromFile, src, modules) {
  const base = specifier.startsWith('@/')
    ? path.join(src, specifier.slice(2))
    : specifier.startsWith('.')
      ? path.resolve(path.dirname(fromFile), specifier)
      : null;
  if (base === null) {
    return { external: true };
  }
  const candidates = [
    ...['.ts', '.tsx', '.js', '.jsx'].map((ext) => `${base}${ext}`),
    ...['ts', 'tsx', 'js', 'jsx'].map((ext) => path.join(base, `index.${ext}`)),
    ...(path.extname(base) ? [base] : []),
  ];
  return { external: false, file: candidates.find((name) => modules.has(name) || fs.existsSync(name)) };
}

function collectProblems(src, { language, state, realtime }) {
  const isJavaScript = language === 'javascript';
  const problems = [];
  const files = listSources(src);
  const modules = new Map(
    files.map((file) => [file, parseModule(fs.readFileSync(file, 'utf8'))]),
  );

  for (const file of files) {
    const name = path.relative(src, file).replaceAll('\\', '/');
    const source = fs.readFileSync(file, 'utf8');
    const report = (message) => problems.push(`${name}: ${message}`);

    if (isJavaScript && /\.tsx?$/.test(name)) {
      report('TypeScript file in a JavaScript project');
    }
    try {
      transform(source, {
        transforms: isJavaScript ? ['jsx'] : ['typescript', 'jsx'],
        jsxRuntime: 'preserve',
        disableESTransforms: true,
      });
    } catch (error) {
      report(`does not parse: ${error.message}`);
      continue;
    }

    if (source.includes('eslint-disable')) {
      report('suppresses a lint rule');
    }
    if (/\blocalStorage\b|\bsessionStorage\b/.test(source)) {
      report('uses web storage');
    }
    if (state !== 'redux' && /@reduxjs|react-redux/.test(source)) {
      report('imports redux');
    }
    if (realtime !== 'signalr' && source.includes('@microsoft/signalr')) {
      report('imports the SignalR client');
    }

    const body = source.replace(IMPORT, '').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    for (const { kind, names, specifier } of modules.get(file).imports) {
      const target = resolveSpecifier(specifier, file, src, modules);
      if (!target.external && !target.file) {
        report(`cannot resolve "${specifier}"`);
        continue;
      }
      for (const { imported, local } of names) {
        if (kind === 'import' && !new RegExp(`(?<![\\w$])${local}(?![\\w$])`).test(body)) {
          report(`unused import ${local}`);
        }
        if (target.file && modules.has(target.file) && !modules.get(target.file).exports.has(imported)) {
          report(`"${specifier}" has no export ${imported}`);
        }
      }
    }
  }
  return problems;
}

for (const app of APPS) {
  test(`generated React sources are consistent: ${Object.values(app).join(' + ')}`, async () => {
    const { root, src } = await assembleReactApp(app);
    try {
      assert.deepEqual(collectProblems(src, app), []);

      const ext = app.language === 'javascript' ? 'js' : 'ts';
      const read = (...segments) => fs.readFileSync(path.join(src, ...segments), 'utf8');
      const nav = read('navigation', `generated-dashboard-nav.${ext}`);
      for (const feature of ['kitchens', 'leans', 'reports']) {
        assert.ok(nav.includes(`/dashboard/${feature}`), `${feature} is in the navigation`);
      }
      const layout =
        app.framework === 'next'
          ? read('app', '(dashboard)', `layout.${ext}x`)
          : read('app', 'layouts', `DashboardLayout.${ext}x`);
      assert.match(layout, /notifications=\{<NotificationBell \/>\}/);
      assert.match(layout, /account=\{<AccountMenu \/>\}/);
      const usesHub = read('modules', 'notifications', 'hooks', `useNotifications.${ext}`).includes(
        'subscribeToNotifications',
      );
      assert.equal(usesHub, app.realtime === 'signalr');

      if (app.state === 'redux') {
        assert.match(read('store', `generated-reducers.${ext}`), /kitchens: kitchensReducer/);
      }
      if (app.framework === 'vite') {
        const routes = read('app', 'router', `generated-routes.${ext}x`);
        for (const route of ['kitchens', 'kitchens/:id/edit', 'users', 'audit', 'notifications', 'languages']) {
          assert.ok(routes.includes(`path: "/dashboard/${route}"`), `${route} is routed`);
        }
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test('the converter removes types without touching runtime code', () => {
  const source = `import { useState, type ReactNode } from "react";
import type { Item } from "./item";

type Props<T extends object> = { item: T; children?: ReactNode };

export const label = "a: string as const";

export function View<T extends Item>({ item, children }: Props<T>) {
  const [open, setOpen] = useState<boolean>(false);
  const pick = (value: unknown): value is Item => typeof value === "object";
  return <button onClick={() => setOpen(!open)}>{pick(item) ? item!.name : children}</button>;
}
`;
  const output = convertTypeScriptToJavaScript(source);
  assert.doesNotThrow(() => transform(output, { transforms: ['jsx'], jsxRuntime: 'preserve' }));
  assert.ok(output.includes('"a: string as const"'));
  assert.ok(output.includes('import { useState'));
  assert.ok(!output.includes('Props'));
  assert.equal(convertTypeScriptToJavaScript(output), output);

  const call = convertTypeScriptToJavaScript('export const a = make<\n  string,\n  number\n>("x");\n');
  assert.equal(call, 'export const a = make("x");\n');
});

test('components.json matches the selected framework and language', () => {
  const vite = JSON.parse(renderComponentsJson({ framework: 'vite', isTs: false }));
  assert.equal(vite.tsx, false);
  assert.equal(vite.rsc, false);
  assert.equal(vite.tailwind.css, 'src/index.css');
  const next = JSON.parse(renderComponentsJson({ framework: 'next', isTs: true }));
  assert.equal(next.tsx, true);
  assert.equal(next.rsc, true);
  assert.equal(next.tailwind.css, 'src/app/globals.css');
});

function members(source, pattern, line) {
  const start = source.search(pattern);
  assert.notEqual(start, -1, `${pattern} not found`);
  const body = source.slice(source.indexOf('{', start), source.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(line)].map((match) => [match.groups.name, match.groups.type]));
}

const TS_MEMBER = /^ {2}(?<name>\w+)\??: (?<type>.+);$/gm;
const CS_MEMBER = /^ {4}public (?:required )?(?<type>\S+) (?<name>\w+) \{ get;/gm;

const camelKeys = (record) =>
  Object.fromEntries(Object.entries(record).map(([name, type]) => [name[0].toLowerCase() + name.slice(1), type]));

test('generated client types and routes match the generated API contract', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flatron-contract-'));
  try {
    for (const library of ['react', 'angular']) {
      const manifest = buildManifest({ framework: 'vite', state: 'zustand', language: 'typescript', httpClient: 'axios' });
      if (library === 'angular') {
        manifest.frontend = { enabled: true, library, state: 'ngrx' };
      }
      const config = buildFeatureConfig({
        singularName: 'Kitchen',
        fields: KITCHEN_FIELDS,
        surface: 'both',
        manifest,
        projectRoot: root,
        projectName: 'AcmeApp',
        frontendStrategy: { library, framework: library === 'react' ? 'vite' : 'angular' },
      });
      const named = (files, suffix) =>
        files.find((file) => file.relativePath.replaceAll('\\', '/').endsWith(suffix)).contents;
      const backend = planBackendFeature(config);
      const { files: frontend } = await planFrontendFeature(config);

      const types = named(frontend, library === 'react' ? 'types/kitchen.types.ts' : 'models/kitchen.model.ts');
      const read = members(types, /export (type|interface) Kitchen (= )?\{/, TS_MEMBER);
      const dto = camelKeys(members(named(backend, '/KitchenDto.cs'), /record KitchenDto/, CS_MEMBER));
      assert.deepEqual(Object.keys(read).sort(), Object.keys(dto).sort(), library);

      const request = members(types, /export (type|interface) CreateKitchen\w+ (= )?\{/, TS_MEMBER);
      const command = camelKeys(
        members(named(backend, '/CreateKitchenCommand.cs'), /record CreateKitchenCommand/, CS_MEMBER),
      );
      assert.deepEqual(Object.keys(request).sort(), Object.keys(command).sort(), library);

      for (const [name, type] of Object.entries(command)) {
        if (type !== 'string') {
          assert.equal(request[name].includes('null'), type.endsWith('?'), `${library} ${name}: ${request[name]} / ${type}`);
        }
      }

      assert.match(types, /\{ value: 1, label: "Low" \}/);

      const sources = frontend.map((file) => file.contents).join('\n');
      assert.match(sources, /\/Search[`"]/);
      const file = named(frontend, library === 'react' ? 'stored-file.types.ts' : 'stored-file.model.ts');
      const fileDto = named(backend, '/StoredFileDto.cs');
      assert.deepEqual(
        Object.keys(members(file, /export (type|interface) StoredFile/, TS_MEMBER)).sort(),
        Object.keys(camelKeys(members(fileDto, /record StoredFileDto/, CS_MEMBER))).sort(),
      );
      assert.match(sources, /responseType: "blob"/);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Angular form controls match the shape of their field', async () => {
  const manifest = buildManifest({});
  manifest.frontend = { enabled: true, library: 'angular', state: 'ngrx' };
  const { files } = await planFrontendFeature(
    buildFeatureConfig({
      singularName: 'Kitchen',
      fields: KITCHEN_FIELDS,
      manifest,
      projectRoot: path.join(os.tmpdir(), 'flatron-no-such-project'),
      projectName: 'AcmeApp',
      frontendStrategy: { library: 'angular', framework: 'angular' },
    }),
  );
  for (const file of files.filter((entry) => entry.relativePath.endsWith('.ts'))) {
    assert.doesNotThrow(() => transform(file.contents, { transforms: ['typescript'] }), file.relativePath);
  }
  const form = files.find((file) => file.relativePath.endsWith('kitchen-form.component.ts')).contents;
  assert.match(form, /<app-multi-file-upload-field inputId="field-galleryFileIds" formControlName="galleryFileIds" \[images\]="true"/);
  assert.match(form, /<app-multi-file-upload-field inputId="field-attachmentsFileIds" formControlName="attachmentsFileIds"/);
  assert.match(form, /tagOptions = this\.lookups\.options\("\/api\/v1\/Tags\/Lookup"\)/);
  assert.match(form, /starts: toDateTimeInput\(current\.starts\)/);
  assert.match(form, /starts: fromDateTimeInput\(value\.starts\)/);
  assert.match(form, /optKey: value\.optKey \|\| null/);

  const targets = [...form.matchAll(/<label for="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(targets.length > 0);
  for (const target of targets) {
    assert.ok(form.includes(`\n          id="${target}"`) || form.includes(`inputId="${target}"`), target);
  }
  assert.match(form, /<span id="field-labelIds"[^>]*>/);
  assert.match(form, /role="group" aria-labelledby="field-labelIds"/);
});

test('marking an already read notification keeps the unread count', () => {
  for (const [library, state] of [['react', 'redux'], ['react', 'zustand'], ['react', 'none'], ['angular', 'ngrx']]) {
    const manifest = buildManifest({ state, framework: 'vite', language: 'typescript', httpClient: 'axios' });
    if (library === 'angular') {
      manifest.frontend = { enabled: true, library, state };
    }
    const plan = planNotificationsModule({
      projectName: 'AcmeApp',
      manifest,
      frontendStrategy: { library, framework: 'vite' },
    });
    const sources = plan.files.map((file) => file.contents).join('\n');
    const decrements = sources.match(/unreadCount - 1/g) ?? [];
    const guards = sources.match(/&& !item\.isRead/g) ?? [];
    assert.equal(decrements.length, state === 'none' ? 0 : 1, `${library}/${state}`);
    assert.equal(guards.length, decrements.length, `${library}/${state}`);
    assert.doesNotMatch(sources, /count - 1\)/);
  }
});

test('Angular sources never persist access tokens', () => {
  const manifest = buildManifest({});
  manifest.frontend = { enabled: true, library: 'angular', state: 'ngrx' };
  const plan = planAuthAngularModule({
    projectName: 'AcmeApp',
    manifest,
    frontendStrategy: { library: 'angular' },
  });
  const sources = [...plan.files.map((file) => file.contents), ANGULAR_SIGNALR_SERVICE];
  for (const source of sources) {
    assert.doesNotMatch(source, /localStorage|sessionStorage/);
    assert.doesNotThrow(() => transform(source, { transforms: ['typescript'] }));
  }
  assert.ok(sources.some((source) => source.includes('ACCESS_TOKEN_PROVIDER')));
});

test('auth clients follow the session contract of the authentication mode', () => {
  for (const library of ['react', 'angular']) {
    for (const authentication of ['identity-jwt', 'identity']) {
      const manifest = buildManifest({ framework: 'vite', state: 'zustand', httpClient: 'axios', forms: 'none' });
      manifest.backend.authentication = authentication;
      if (library === 'angular') {
        manifest.frontend = { enabled: true, library, state: 'ngrx' };
      }
      const plan = library === 'react' ? planAuthReactModule : planAuthAngularModule;
      const sources = plan({ projectName: 'AcmeApp', manifest, frontendStrategy: { library, framework: 'vite' } })
        .files.map((file) => file.contents);
      for (const source of sources) {
        assert.doesNotThrow(() => transform(source, { transforms: ['typescript', 'jsx'] }));
      }
      const text = sources.join('\n');
      assert.equal(text.includes('/api/v1/Auth/Refresh'), authentication === 'identity-jwt');
      assert.equal(/accessToken: null;/.test(text), authentication === 'identity');
      assert.match(text, /login\(\{ email: input\.email, password: input\.password \}\)/);
    }
  }
});

test('Angular notifications connect only when the project uses SignalR', () => {
  for (const realtime of ['signalr', 'none']) {
    const manifest = buildManifest({ realtime });
    manifest.frontend = { enabled: true, library: 'angular', state: 'ngrx', realtime };
    const plan = planNotificationsModule({
      projectName: 'AcmeApp',
      manifest,
      frontendStrategy: { library: 'angular' },
    });
    const frontend = plan.files.filter((file) => file.relativePath.endsWith('.ts'));
    for (const file of frontend) {
      assert.doesNotThrow(() => transform(file.contents, { transforms: ['typescript'] }), file.relativePath);
    }
    assert.equal(
      frontend.some((file) => file.contents.includes('@microsoft/signalr')),
      realtime === 'signalr',
    );

    const layoutPath = path.join(
      templatesRoot(),
      'frontend/angular/src/app/layouts/dashboard-layout/dashboard-layout.component.ts',
    );
    const { update } = plan.registryUpdates.find((entry) =>
      entry.relativePath.endsWith('dashboard-layout.component.ts'),
    );
    const layout = update(fs.readFileSync(layoutPath, 'utf8'));
    assert.match(layout, /<app-notification-bell \/>/);
    assert.match(layout, /imports: \[NotificationBellComponent, /);
    assert.doesNotMatch(layout, /notifyOpen/);
    assert.equal(update(layout), layout);
  }
});

test('feature labels are merged into the English and Arabic catalogs', () => {
  const messages = featureMessages({
    labels: { enSingular: 'Tag', enPlural: 'Tags', arSingular: null, arPlural: 'وسوم' },
  });
  assert.deepEqual(Object.keys(messages.en), Object.keys(messages.ar));

  const json = mergeJsonMessages('{"home":{"title":"x"}}', 'tags', messages.ar);
  assert.equal(JSON.parse(json).features.tags.title, 'وسوم');
  assert.equal(JSON.parse(json).home.title, 'x');

  const angular = mergeAngularMessages(
    'export const en = {\n  "home.title": "It\'s"\n};\n',
    'tags',
    messages.en,
  );
  assert.doesNotThrow(() => transform(angular, { transforms: ['typescript'] }));
  const catalog = new Function(`${angular.replace('export const en =', 'return')}`)();
  assert.equal(catalog['home.title'], "It's");
  assert.equal(catalog['features.tags.create'], 'Create Tag');
  assert.equal(mergeAngularMessages(angular, 'tags', messages.en), angular);
});

function classTokens(source) {
  const lists = [];
  for (const [, quoted] of source.matchAll(/(?:className|(?<![\w-])class)="([^"]*)"/g)) {
    lists.push(quoted);
  }
  for (const [, expression] of source.matchAll(/(?:className|\[class\])=(?:\{|")([^}>]*)/g)) {
    lists.push(...[...expression.replace(/\$\{[^"]*/g, ' ').matchAll(/["'`]([^"'`]*)["'`]/g)].map((match) => match[1]));
  }
  return new Set(lists.flatMap((list) => list.split(/\s+/)).filter(Boolean));
}

test('generated pages are styled only by the shared stylesheet', async () => {
  const stylesheet = readUiStylesheet();
  for (const library of ['react', 'angular']) {
    const manifest = buildManifest({ framework: 'vite', state: 'zustand', httpClient: 'axios', styling: 'bootstrap', componentSystem: 'none', language: 'typescript', forms: 'react-hook-form-zod', realtime: 'signalr' });
    if (library === 'angular') {
      manifest.frontend = { enabled: true, library, state: 'ngrx', styling: 'bootstrap', localization: true, realtime: 'signalr' };
    }
    const strategy = { library, framework: library === 'react' ? 'vite' : undefined };
    const moduleConfig = { projectName: 'AcmeApp', projectRoot: os.tmpdir(), manifest, frontendStrategy: strategy, frontend: manifest.frontend };
    const templates = path.join(templatesRoot(), 'frontend');
    const files = fs
      .readdirSync(templates, { recursive: true })
      .filter((file) => file.startsWith(library))
      .map((file) => path.join(templates, file))
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => ({ relativePath: file, contents: fs.readFileSync(file, 'utf8') }));
    const auth = library === 'react' ? planAuthReactModule : planAuthAngularModule;
    for (const plan of [auth, planUsersModule, planNotificationsModule, planAuditModule, planLocalizationModule, planRichTextModule, planDashboardModule]) {
      files.push(...applyFrontendLanguage(await plan(moduleConfig), manifest).files);
    }
    for (const feature of FEATURES) {
      const config = buildFeatureConfig({
        surface: 'both', ...feature, mode: 'frontend', manifest, projectRoot: os.tmpdir(), projectName: 'AcmeApp', frontendStrategy: strategy,
      });
      files.push(...(await planFrontendFeature(config)).files);
    }

    const unknown = new Set();
    for (const file of files.filter((entry) => /\.tsx?$/.test(entry.relativePath))) {
      for (const token of classTokens(file.contents)) {
        if (/^[a-z][\w-]*$/.test(token) && !new RegExp(`\\.${token}(?![\\w-])`).test(stylesheet)) {
          unknown.add(`${path.basename(file.relativePath)}: ${token}`);
        }
      }
    }
    assert.deepEqual([...unknown], [], library);
  }
});

test('an older stylesheet receives only the rules it lacks, once', () => {
  const older = ':root {\r\n  --ui-ink: #18181b;\r\n}\r\n\r\n.ui-btn {\r\n  color: rebeccapurple;\r\n}\r\n';
  const upgraded = addMissingUiStyles(older);
  assert.ok(upgraded.startsWith(older.trimEnd()));
  assert.match(upgraded, /\.ui-table-wrap \{/);
  assert.match(upgraded, /var\(--ui-ink\)/);
  assert.doesNotMatch(upgraded, /var\(--ui-accent\)/);
  assert.equal(upgraded.match(/^\.ui-btn \{/gm).length, 1);
  assert.doesNotMatch(upgraded, /[^\r]\n/);
  assert.equal(addMissingUiStyles(upgraded), upgraded);
  assert.equal(addMissingUiStyles(readUiStylesheet()), readUiStylesheet());
});

test('signing out ends the server session, clears the client and opens the login page', () => {
  for (const state of ['redux', 'zustand', 'none']) {
    const manifest = buildManifest({ framework: 'vite', state, language: 'typescript', httpClient: 'axios', forms: 'none' });
    const { files } = planAuthReactModule({ projectName: 'AcmeApp', manifest, frontendStrategy: { library: 'react', framework: 'vite' } });
    const source = (name) => files.find((file) => file.relativePath.endsWith(name)).contents;
    const signOut = /const signOut = [\s\S]*?\n {2}\}, \[/.exec(source('useAuthController.ts'))[0];
    assert.match(signOut, /window\.location\.assign\(authAppRoutes\.login\)/, state);
    assert.match(signOut, state === 'redux' ? /dispatch\(logout\(\)\)/ : /authService\.logout\(\)/, state);
    assert.match(signOut, /notify\.error\([\s\S]*?return;[\s\S]*?location\.assign/, state);
    assert.match(source('AccountMenu.tsx'), /onClick=\{\(\) => void handleSignOut\(\)\}/);
  }

  const manifest = buildManifest({});
  manifest.frontend = { enabled: true, library: 'angular', state: 'ngrx' };
  const plan = planAuthAngularModule({ manifest, frontendStrategy: { library: 'angular' } });
  const effects = plan.files.find((file) => file.relativePath.endsWith('auth.effects.ts')).contents;
  const logout = /logout\$ = [\s\S]*?\n {2}\);/.exec(effects)[0];
  assert.match(logout, /authService\.logout\(\)[\s\S]*location\.assign\("\/login"\)[\s\S]*sessionExpired\(\)/);
  assert.doesNotMatch(logout, /tokenStore\.clear/);

  const { update } = plan.registryUpdates.find((entry) =>
    entry.relativePath.endsWith('dashboard-layout.component.ts'),
  );
  const layout = update(
    fs.readFileSync(
      path.join(templatesRoot(), 'frontend/angular/src/app/layouts/dashboard-layout/dashboard-layout.component.ts'),
      'utf8',
    ),
  );
  assert.match(layout, /<app-account-menu \/>/);
  assert.match(layout, /imports: \[AccountMenuComponent, /);
  assert.equal(update(layout), layout);

  const bell = planNotificationsModule({ manifest, frontendStrategy: { library: 'angular' } })
    .registryUpdates.find((entry) => entry.relativePath.endsWith('dashboard-layout.component.ts')).update;
  const original = fs.readFileSync(
    path.join(templatesRoot(), 'frontend/angular/src/app/layouts/dashboard-layout/dashboard-layout.component.ts'),
    'utf8',
  );
  for (const patched of [bell(update(original)), update(bell(original))]) {
    const imports = /imports: \[([^\]]*)\]/.exec(patched)[1];
    for (const name of ['AccountMenuComponent', 'NotificationBellComponent']) {
      assert.ok(imports.includes(name), `${name} is imported by the layout`);
    }
  }
});

test('stored files are downloaded through the API client and lists work without search', async () => {
  for (const library of ['react', 'angular']) {
    const manifest = buildManifest({ framework: 'vite', state: 'zustand', language: 'typescript', httpClient: 'fetch', forms: 'none' });
    if (library === 'angular') {
      manifest.frontend = { enabled: true, library, state: 'ngrx' };
    }
    const plan = await planFrontendFeature(
      buildFeatureConfig({
        singularName: 'Paper',
        fields: KITCHEN_FIELDS.filter((field) => field.kind === 'file'),
        operations: { search: false },
        surface: 'both',
        mode: 'frontend',
        manifest,
        projectRoot: os.tmpdir(),
        projectName: 'AcmeApp',
        frontendStrategy: { library, framework: 'vite' },
      }),
    );
    const text = plan.files.map((file) => file.contents).join('\n');
    assert.match(text, library === 'react' ? /<StoredFileLink fileId=\{item\.contractId\} \/>/ : /<app-stored-file-link \[fileId\]="fileId" \/>/);
    assert.doesNotMatch(text, /"Attached"|file\(s\)/);
    assert.ok(!plan.files.some((file) => /filters/i.test(file.relativePath)), `${library} has no search box`);
    assert.match(text, /\/Search/, `${library} still loads the list`);
    assert.doesNotMatch(text, /onSearch|FiltersComponent/);
  }
});

test('the Angular search box does not reuse the name of a native event', async () => {
  const manifest = buildManifest({});
  manifest.frontend = { enabled: true, library: 'angular', state: 'ngrx' };
  const { files } = await planFrontendFeature(
    buildFeatureConfig({
      singularName: 'Kitchen',
      fields: KITCHEN_FIELDS,
      manifest,
      projectRoot: path.join(os.tmpdir(), 'flatron-no-such-project'),
      projectName: 'AcmeApp',
      frontendStrategy: { library: 'angular', framework: 'angular' },
    }),
  );
  const text = files.map((file) => file.contents).join('\n');
  assert.match(text, /<app-kitchen-filters \(searched\)="onSearch\(\$event\)"/);
  assert.doesNotMatch(text, /\(search\)=|readonly search = output/);
});

test('every control of a React form has an accessible name', async () => {
  for (const forms of ['react-hook-form-zod', 'none']) {
    const { files } = await planFrontendFeature(
      buildFeatureConfig({
        singularName: 'Kitchen',
        fields: KITCHEN_FIELDS,
        manifest: buildManifest({ framework: 'vite', state: 'zustand', language: 'typescript', httpClient: 'fetch', forms }),
        projectRoot: path.join(os.tmpdir(), 'flatron-no-such-project'),
        projectName: 'AcmeApp',
        frontendStrategy: { library: 'react', framework: 'vite' },
      }),
    );
    const form = files.find((file) => /KitchenForm\.tsx$/.test(file.relativePath)).contents;
    const ids = [...form.matchAll(/<(?:EnumSelect|LookupSelect|DateTimeField)\s+id="(\w+)"/g)].map((match) => match[1]);
    const controls = [...form.matchAll(/<(?:EnumSelect|LookupSelect|DateTimeField)\b/g)];

    assert.ok(controls.length > 0);
    assert.equal(ids.length, controls.length);
    for (const id of ids) {
      assert.match(form, new RegExp(`<label htmlFor="${id}">`));
    }
    assert.equal(
      [...form.matchAll(/<div role="group" aria-label="/g)].length,
      [...form.matchAll(/<(?:MultiLookupSelect|FileUploadField|ImageUploadField)\b/g)].length,
    );
  }
});
