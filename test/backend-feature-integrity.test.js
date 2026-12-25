import test from 'node:test';
import assert from 'node:assert/strict';
import { connectWebLayout, planWebNavigation } from '../src/feature-generator/backend/web-navigation.js';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import {
  planBackendFeature,
  planBackendRegistryUpdates,
} from '../src/feature-generator/backend/backend-feature.generator.js';
import { requireAuthorizationInSource, requireAuthorizationOnGeneratedEndpoints } from '../src/feature-generator/backend/authorization.js';
import { allowPublicFilesInSource, planPublicFileAccess } from '../src/feature-generator/backend/public-access.js';
import { extendFileUploadPolicy, renderFileUploadPolicy } from '../src/feature-generator/backend/file-policy.js';
import { preserveSourceFormat } from '../src/feature-generator/backend/source-text.js';
import {
  renderHangfireDashboardEndpoint,
  renderHangfireDashboardFilter,
  renderPostgreSqlTypeHandlers,
} from '../src/generators/backend.generator.js';

const FIELDS = [
  { name: 'Name', type: 'string', required: true, searchable: true },
  { name: 'Price', type: 'decimal', required: true },
  { name: 'ReleasedAt', type: 'DateTime', required: false },
  { name: 'Body', type: 'string', richText: true, required: false },
  { name: 'Status', kind: 'enum', enumName: 'ProductStatus', enumValues: ['Draft', 'Active'] },
  { name: 'Category', kind: 'relationship', relationshipType: 'many-to-one', target: 'Category' },
  { name: 'Alt', kind: 'relationship', relationshipType: 'many-to-one', target: 'Category', required: false },
  { name: 'Tags', kind: 'relationship', relationshipType: 'many-to-many', target: 'Tag' },
  { name: 'Cover', kind: 'image', cardinality: 'single' },
  { name: 'Photos', kind: 'image', cardinality: 'multiple', maxFiles: 4 },
];

const PROJECT_FEATURES = {
  Category: { entity: 'Category', plural: 'Categories', fields: [{ name: 'Name', kind: 'string' }] },
  Tag: { entity: 'Tag', plural: 'Tags', fields: [{ name: 'Name', kind: 'string' }, { name: 'Weight', kind: 'int' }] },
};

function makeConfig({
  presentation = 'controllers',
  architecture = 'cqrs-mediatr',
  orm = 'efcore',
  database = 'sqlite',
  authentication = 'none',
  fields = FIELDS,
  features = PROJECT_FEATURES,
  ...rest
} = {}) {
  const config = buildFeatureConfig({
    singularName: 'Product',
    fields,
    manifest: {
      paths: { backend: '.' },
      backend: { enabled: true, presentation, architecture, orm, database, authentication },
      frontend: { enabled: false },
    },
    projectRoot: path.join(os.tmpdir(), 'flatron-no-such-project'),
    projectName: 'Acme',
    ...rest,
  });
  return { ...config, projectFeatures: features };
}

const normalize = (file) => file.relativePath.replaceAll('\\', '/');
const find = (files, suffix) => {
  const file = files.find((candidate) => normalize(candidate).endsWith(suffix));
  assert.ok(file, `Expected ${suffix} in\n${files.map(normalize).join('\n')}`);
  return file.contents;
};

test('MVC and Razor Pages forms bind every field kind and only use existing application types', () => {
  for (const presentation of ['mvc', 'razor-pages']) {
    for (const architecture of ['cqrs-mediatr', 'services']) {
      const files = planBackendFeature(makeConfig({ presentation, architecture }));
      const web = files.filter((file) => normalize(file).includes('Web/'));
      const all = web.map((file) => file.contents).join('\n');

      assert.doesNotMatch(all, /\.Value\.Items/, 'PaginationResult has Data, not Items');
      assert.doesNotMatch(all, /byte\[\]/, 'RowVersion is a base64 string in DTOs');
      if (architecture === 'cqrs-mediatr') {
        assert.doesNotMatch(all, /\b(?:Create|Update)ProductDto\b/, 'CQRS has commands, not DTOs');
      } else {
        assert.doesNotMatch(all, /MediatR|ISender/);
      }

      const partial = find(web, 'Products/_ProductForm.cshtml');
      assert.match(partial, /<select asp-for="Status" asp-items="Html\.GetEnumSelectList<ProductStatus>\(\)"/);
      assert.match(partial, /<select asp-for="CategoryId" asp-items="Model\.CategoryOptions"/);
      assert.match(partial, /<select asp-for="TagIds" asp-items="Model\.TagsOptions" data-val="false"/);
      assert.match(partial, /<textarea asp-for="Body"/);
      assert.match(partial, /<input asp-for="CoverUpload"/);
      assert.match(partial, /<input asp-for="PhotosUploads" data-val="false"/);

      const form = find(web, 'Web/Forms/ProductForm.cs');
      assert.match(form, /_uploader\.UploadAsync\("Product\.Cover"/);
      assert.match(form, /Count > 4\)/);
      for (const name of ['CategoryId', 'AltId', 'TagIds', 'CoverId', 'PhotosFileIds', 'ReleasedAt']) {
        assert.equal(
          (form.match(new RegExp(`^        ${name} = `, 'gm')) ?? []).length,
          3,
          `${name} must be mapped to create, to update, and from the DTO`,
        );
      }

      for (const page of ['Create.cshtml', 'Edit.cshtml']) {
        assert.match(find(web, `Products/${page}`), /enctype="multipart\/form-data"/);
      }
      assert.doesNotMatch(all, /Html\.Raw/, 'Rich text must stay encoded');
    }
  }
});

test('MVC and Razor Pages require authentication and permissions when the project has them', () => {
  const mvc = planBackendFeature(makeConfig({ presentation: 'mvc', authentication: 'identity', permissions: true }));
  const controller = find(mvc, 'Web/Controllers/ProductsController.cs');
  assert.match(controller, /\[Authorize\]\npublic class ProductsController/);
  assert.match(controller, /\[HasPermission\(PermissionConstants\.ProductsDelete\)\]/);

  const razor = planBackendFeature(makeConfig({ presentation: 'razor-pages', authentication: 'identity' }));
  for (const page of ['Index', 'Details', 'Create', 'Edit', 'Delete']) {
    assert.match(find(razor, `Pages/Products/${page}.cshtml.cs`), /\[Authorize\]/, page);
  }
});

test('Read-only web features have no write actions or pages', () => {
  for (const presentation of ['mvc', 'razor-pages']) {
    const files = planBackendFeature(makeConfig({ presentation, featureType: 'readonly' }));
    const paths = files.map(normalize);
    assert.ok(!paths.some((item) => /(Create|Edit|Delete)\.cshtml|Web\/Forms\//.test(item)), presentation);
    assert.doesNotMatch(find(files, 'Products/Index.cshtml'), />(?:Create New|Edit|Delete)</);
  }
});

test('Dapper persists links in a transaction, hydrates them, and checks RowVersion', () => {
  for (const architecture of ['cqrs-mediatr', 'services']) {
    const files = planBackendFeature(makeConfig({ orm: 'dapper', architecture }));
    const repository = find(files, 'Repositories/ProductsRepository.cs');
    assert.match(repository, /INSERT INTO \\"ProductTags\\" \(\\"ProductId\\", \\"TagId\\"\)/);
    assert.match(repository, /INSERT INTO \\"ProductPhotos\\" \(\\"ProductId\\", \\"StoredFileId\\"\)/);
    assert.match(repository, /BeginTransaction\(\)/);
    assert.match(repository, /LEFT JOIN \\"Categories\\" r0 ON r0\.\\"Id\\" = t\.\\"CategoryId\\"/);
    assert.match(repository, /AND \\"RowVersion\\" = @ExpectedRowVersion/);
    assert.match(repository, /FileFieldRules\.Validate\(field, file\)/);

    const application = files.filter((file) => normalize(file).includes('Application/'))
      .map((file) => file.contents).join('\n');
    assert.match(application, /Tags = request\.TagIds/);
    assert.match(application, /Photos = request\.PhotosFileIds/);
    assert.match(application, /Error\.Conflict\(/);
  }

  const postgres = find(
    planBackendFeature(makeConfig({ orm: 'dapper', database: 'postgresql' })),
    'Repositories/ProductsRepository.cs',
  );
  assert.match(postgres, /= ANY\(@OwnerIds\)/);
  assert.doesNotMatch(postgres, / IN @/);
});

test('Dapper schema scripts run twice on SQLite, in order, with the names the repository uses', async (t) => {
  const sqlite = await import('node:sqlite').catch(() => null);
  if (!sqlite) {
    t.skip('node:sqlite needs Node.js 22.5 or later');
    return;
  }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flatron-schema-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const planFeature = async (singularName, pluralName, fields, features) => {
    const config = {
      ...makeConfig({ orm: 'dapper', fields, singularName, pluralName, projectRoot: root }),
      projectFeatures: features,
    };
    const scripts = planBackendFeature(config).filter((file) => normalize(file).includes('/Schema/'));
    for (const script of scripts) {
      const target = path.join(root, script.relativePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, script.contents);
    }
    return scripts;
  };
  const name = [{ name: 'Name', type: 'string', required: true }];
  await planFeature('Category', 'Categories', name, {});
  await planFeature('Tag', 'Tags', name, {});
  const scripts = await planFeature('Product', 'Products', FIELDS, PROJECT_FEATURES);
  const again = await planFeature('Tag', 'Tags', name, PROJECT_FEATURES);
  assert.ok(again.some((file) => normalize(file).endsWith('/0002_Tags.sql')), 'regenerating keeps the number');

  const directory = path.dirname(path.join(root, scripts[0].relativePath));
  const ordered = (await fs.readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  assert.deepEqual(ordered, ['0000_Files.sql', '0001_Categories.sql', '0002_Tags.sql', '0003_Products.sql']);

  const database = new sqlite.DatabaseSync(':memory:');
  for (let run = 0; run < 2; run += 1) {
    for (const file of ordered) {
      database.exec(await fs.readFile(path.join(directory, file), 'utf8'));
    }
  }
  const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(
    tables.map((row) => row.name),
    ['Categories', 'Files', 'ProductPhotos', 'ProductTags', 'Products', 'Tags'],
  );
  database.close();

  for (const target of ['sqlserver', 'postgresql']) {
    const script = find(planBackendFeature(makeConfig({ orm: 'dapper', database: target })), '_Products.sql');
    assert.match(script, target === 'sqlserver' ? /IF OBJECT_ID\(N'\[ProductTags\]', N'U'\) IS NULL/ : /CREATE TABLE IF NOT EXISTS "ProductTags"/);
  }
});

test('EF Core names link tables explicitly and avoids SQL Server cascade cycles', () => {
  const fields = [
    { name: 'Name', type: 'string', required: true },
    { name: 'First', kind: 'relationship', relationshipType: 'many-to-one', target: 'Category', deleteBehavior: 'cascade' },
    { name: 'Second', kind: 'relationship', relationshipType: 'many-to-one', target: 'Category', deleteBehavior: 'cascade' },
    { name: 'Tags', kind: 'relationship', relationshipType: 'many-to-many', target: 'Tag' },
    { name: 'Cover', kind: 'image', cardinality: 'single' },
  ];
  const configuration = (database) =>
    find(planBackendFeature(makeConfig({ fields, database })), 'Configurations/ProductConfiguration.cs');

  const sqlServer = configuration('sqlserver');
  assert.match(sqlServer, /link\.ToTable\("ProductTags"\)/);
  assert.equal((sqlServer.match(/DeleteBehavior\.Cascade\)/g) ?? []).length, 2, 'one relationship and the link owner');
  assert.match(sqlServer, /DeleteBehavior\.ClientCascade/);
  assert.match(sqlServer, /DeleteBehavior\.ClientSetNull/);
  assert.doesNotMatch(configuration('sqlite'), /DeleteBehavior\.Client/);
});

test('Stale or malformed RowVersion values never reach the database as an unhandled error', () => {
  for (const architecture of ['cqrs-mediatr', 'services']) {
    const files = planBackendFeature(makeConfig({ architecture }));
    const all = files.map((file) => file.contents).join('\n');
    assert.match(all, /catch \(DbUpdateConcurrencyException\)/);
    assert.match(all, /Convert\.TryFromBase64String/);
    assert.doesNotMatch(all, /_dbContext\.Products\.Remove\(/, 'delete must be a soft delete');
  }
});

test('Relationships that cannot compile are rejected while planning', () => {
  const relation = (name, target, display) => ({
    name, target, display, kind: 'relationship', relationshipType: 'many-to-many',
  });
  const plan = (fields, options = {}) => () => planBackendFeature(makeConfig({ fields, ...options }));
  const text = { name: 'Name', type: 'string', required: true };

  assert.throws(plan([text, relation('Tags', 'Tag', 'Weight')]), /that field is int, not a string/);
  assert.throws(plan([text, relation('Tags', 'Tag', 'Title')]), /does not exist/);
  assert.throws(plan([text, relation('Tags', 'Tag'), relation('Labels', 'Tag')]), /Only one to-many relationship/);
  assert.throws(
    plan([text], { presentation: 'mvc', operations: { search: false } }),
    /cannot use --no-search with MVC or Razor Pages/,
  );
});

test('Upload policy grows from image to file and never shrinks, and rules are kept per feature', () => {
  const image = [{ name: 'Name', type: 'string' }, { name: 'Cover', kind: 'image', maxSize: 1000 }];
  const file = [{ name: 'Name', type: 'string' }, { name: 'Doc', kind: 'file', maxSize: 20971520 }];
  const storage = new Map();
  const apply = (config) => {
    for (const { relativePath, update } of planBackendRegistryUpdates(config, { hasFileStorage: storage.size > 0 })) {
      if (/FileUploadPolicy|FileFieldRules/.test(relativePath)) {
        storage.set(path.basename(relativePath), update(storage.get(path.basename(relativePath)) ?? ''));
      }
    }
  };

  apply(makeConfig({ fields: image }));
  assert.doesNotMatch(storage.get('FileUploadPolicy.cs'), /"\.pdf"\] =/);
  assert.match(storage.get('FileUploadPolicy.cs'), /MaxUploadBytes = 1000L/);

  apply({ ...makeConfig({ fields: file, singularName: 'Contract' }) });
  const policy = storage.get('FileUploadPolicy.cs');
  assert.match(policy, /\["\.pdf"\] = "application\/pdf"/);
  assert.match(policy, /MaxUploadBytes = 20971520L/);
  const rules = storage.get('FileFieldRules.cs');
  assert.match(rules, /\["Product\.Cover"\] = new\(ImagesOnly: true, MaxBytes: 1000L\)/);
  assert.match(rules, /\["Contract\.Doc"\] = new\(ImagesOnly: false, MaxBytes: 20971520L\)/);

  apply(makeConfig({ fields: image }));
  assert.equal(storage.get('FileUploadPolicy.cs'), policy);
  assert.equal((storage.get('FileFieldRules.cs').match(/"Product\.Cover"/g) ?? []).length, 1);

  const large = renderFileUploadPolicy('Acme', { maxUploadBytes: 5000, imageOnly: false });
  assert.equal(extendFileUploadPolicy(large, { maxUploadBytes: 10, imageOnly: true }), large);
});

test('Endpoints generated without authentication are closed when it is added', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flatron-auth-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  for (const presentation of ['controllers', 'minimal-api', 'mvc', 'razor-pages']) {
    const projectRoot = path.join(root, presentation);
    for (const file of planBackendFeature(makeConfig({ presentation }))) {
      const target = path.join(projectRoot, file.relativePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.contents);
    }
    const manifest = {
      paths: { backend: '.' },
      backend: { presentation },
      features: { Product: { entity: 'Product', plural: 'Products', backend: true } },
    };
    const changed = await requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest);
    assert.ok(changed.some((file) => /Files|Download/.test(file)), `${presentation}: file endpoints`);
    assert.ok(changed.some((file) => file.includes('Products')), `${presentation}: feature endpoints`);
    for (const file of changed) {
      assert.match(await fs.readFile(path.join(projectRoot, file), 'utf8'), /\[Authorize\]|\.RequireAuthorization\(\)/);
    }
    assert.deepEqual(await requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest), [], 'idempotent');
  }

  const open = '[AllowAnonymous]\npublic sealed class AController : ControllerBase\n{\n}\n';
  assert.equal(requireAuthorizationInSource(open), open);
});

function actionAccess(files, presentation) {
  const text = (suffix) => files.find((file) => file.relativePath.replaceAll('\\', '/').endsWith(suffix))?.contents;
  if (presentation === 'minimal-api') {
    return Object.fromEntries(
      files
        .filter((file) => /Products[\\/]\w+Endpoint\.cs$/.test(file.relativePath))
        .map((file) => [
          /Router\.Products\.(\w+)/.exec(file.contents)[1],
          file.contents.includes('.AllowAnonymous()')
            ? 'anonymous'
            : file.contents.includes('.RequireAuthorization(') ? 'protected' : 'open',
        ]),
    );
  }
  if (presentation === 'razor-pages') {
    return Object.fromEntries(
      ['Index', 'Details', 'Create', 'Edit', 'Delete'].map((page) => [
        page,
        text(`Products/${page}.cshtml.cs`).includes('[AllowAnonymous]') ? 'anonymous' : 'protected',
      ]),
    );
  }
  const controller = text('ProductsController.cs');
  assert.match(controller, /^\[Authorize\]/m);
  return Object.fromEntries(
    [...controller.matchAll(/((?:^ {4}\[.*\]\r?\n)*) {4}public (?:async Task<IActionResult>|IActionResult) (\w+)\(/gm)].map(
      ([, attributes, name]) => [name, attributes.includes('[AllowAnonymous]') ? 'anonymous' : 'protected'],
    ),
  );
}

const anonymousActions = (access) => Object.keys(access).filter((name) => access[name] !== 'protected').sort();

test('Visitors can only read a public feature of a project with authentication', () => {
  const reads = {
    controllers: ['GetById', 'Search'],
    'minimal-api': ['ById', 'Search'],
    mvc: ['Details', 'Index'],
    'razor-pages': ['Details', 'Index'],
  };
  for (const [presentation, expected] of Object.entries(reads)) {
    for (const architecture of ['cqrs-mediatr', 'services']) {
      for (const permissions of [true, false]) {
        for (const surface of ['dashboard', 'public', 'both']) {
          const config = makeConfig({ presentation, architecture, permissions, surface, authentication: 'identity' });
          const access = actionAccess(planBackendFeature(config), presentation);
          const label = `${presentation} ${architecture} ${surface} ${permissions}`;
          assert.ok(Object.keys(access).length > expected.length, label);
          assert.deepEqual(anonymousActions(access), surface === 'dashboard' ? [] : expected, label);
        }
      }
    }
  }
});

test('Files stay protected unless a public feature shows them', () => {
  const projectFeatures = {
    Secret: { entity: 'Secret', plural: 'Secrets', surface: ['public'], fields: [{ name: 'Scan', kind: 'file', multiple: false }] },
    Album: { entity: 'Album', plural: 'Albums', publicRead: true, fields: [{ name: 'Art', kind: 'image', multiple: false }] },
  };
  for (const presentation of ['controllers', 'minimal-api', 'mvc', 'razor-pages']) {
    const apply = (options) => {
      const config = makeConfig({ presentation, authentication: 'identity', ...options });
      config.projectFeatures = { ...PROJECT_FEATURES, ...projectFeatures };
      if (options.surface === 'dashboard') delete config.projectFeatures.Album;
      const files = planBackendFeature(config);
      const contents = new Map(files.map((file) => [file.relativePath, file.contents]));
      const registrations = 'public static class InfrastructureServiceExtensions\n{\n    public static IServiceCollection RegisterFeatureInfrastructure(this IServiceCollection services)\n    {\n        return services;\n    }\n}\n';
      for (const { relativePath, update } of planPublicFileAccess(config)) {
        const missing = relativePath.endsWith('InfrastructureServiceExtensions.cs') ? registrations : '';
        contents.set(relativePath, update(contents.get(relativePath) ?? missing));
      }
      const named = (suffix) =>
        [...contents].find(([file]) => file.replaceAll('\\', '/').endsWith(suffix))?.[1];
      return { named, endpoint: named('FilesController.cs') ?? named('FilesEndpoints.cs') ?? named('Files/Download.cshtml.cs') };
    };

    const open = apply({ surface: 'both' });
    const access = open.named('Services/PublicFileAccess.cs');
    assert.match(access, /Set<Product>\(\)[\s\S]*entity\.CoverId == fileId[\s\S]*entity\.Photos\.Any\(file => file\.Id == fileId\)/);
    assert.match(access, /Set<Album>\(\)/);
    assert.doesNotMatch(access, /Secret/, 'a feature whose API is protected does not share files');
    assert.match(open.named('InfrastructureServiceExtensions.cs'), /AddScoped<IPublicFileAccess, PublicFileAccess>/);
    assert.match(open.endpoint, /\[AllowAnonymous\]\s+\[FileReadAccess\]|\.AllowPublicFiles\(\)/);
    assert.equal(open.endpoint.match(/FileReadAccess\]|AllowPublicFiles/g).length, 1);
    assert.equal(allowPublicFilesInSource(open.endpoint), open.endpoint, 'idempotent');
    if (presentation === 'minimal-api') {
      assert.match(open.endpoint, /RequireAuthorization\(\)\s+\.WithTags\("Files"\)\s+\.WithName\("UploadFile"\)/);
    } else if (presentation === 'controllers') {
      assert.match(open.endpoint, /\n\[Authorize\]\n/);
    }

    const closed = apply({ surface: 'dashboard' });
    assert.equal(closed.named('PublicFileAccess.cs'), undefined);
    assert.doesNotMatch(closed.endpoint, /AllowAnonymous|AllowPublicFiles/);
  }
});

test('Adding authentication keeps public features readable and closes everything else', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flatron-public-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await Promise.all(['controllers', 'minimal-api', 'mvc', 'razor-pages'].map(async (presentation) => {
    const projectRoot = path.join(root, presentation);
    const planned = planBackendFeature(makeConfig({ presentation, surface: 'both' }));
    for (const file of planned) {
      const target = path.join(projectRoot, file.relativePath);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.contents);
    }
    const manifest = {
      projectName: 'Acme',
      paths: { backend: '.' },
      backend: { presentation },
      features: {
        products: {
          entity: 'Product', plural: 'Products', backend: true, surface: ['dashboard', 'public'],
          fields: [{ name: 'Cover', kind: 'image', multiple: false }],
        },
      },
    };
    await requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest);
    assert.equal(manifest.features.products.publicRead, true);

    const files = await Promise.all(planned.map(async (file) => ({
      relativePath: file.relativePath,
      contents: await fs.readFile(path.join(projectRoot, file.relativePath), 'utf8'),
    })));
    const access = actionAccess(files, presentation);
    assert.equal(anonymousActions(access).length, 2, `${presentation}: ${JSON.stringify(access)}`);
    const endpoint = files.find((file) => /FilesController|FilesEndpoints|Download\.cshtml\.cs/.test(file.relativePath));
    assert.match(endpoint.contents, /FileReadAccess|AllowPublicFiles/);
    const list = await fs.readFile(path.join(projectRoot, 'Infrastructure', 'Services', 'PublicFileAccess.cs'), 'utf8');
    assert.match(list, /entity\.CoverId == fileId/);

    const before = JSON.stringify(files);
    await requireAuthorizationOnGeneratedEndpoints(projectRoot, manifest);
    const after = await Promise.all(planned.map(async (file) => ({
      relativePath: file.relativePath,
      contents: await fs.readFile(path.join(projectRoot, file.relativePath), 'utf8'),
    })));
    assert.equal(JSON.stringify(after), before, 'idempotent');
  }));
});

test('Pages of a public feature show management links to signed-in users only', () => {
  for (const presentation of ['mvc', 'razor-pages']) {
    const index = (surface) =>
      planBackendFeature(makeConfig({ presentation, surface, authentication: 'identity' })).find((file) =>
        /Index\.cshtml$/.test(file.relativePath),
      ).contents;
    const open = index('both').replace(/^( *)@if \(User\.Identity\?\.IsAuthenticated == true\)\n\1\{\n[\s\S]*?\n\1\}/gm, '');
    assert.match(index('both'), /"(?:\.\/)?Create"[\s\S]*"(?:\.\/)?Edit"[\s\S]*"(?:\.\/)?Delete"/);
    assert.doesNotMatch(open, /"(?:\.\/)?(?:Create|Edit|Delete)"/);
    assert.match(open, /"(?:\.\/)?Details"/);
    assert.doesNotMatch(index('dashboard'), /IsAuthenticated/);
  }
});

test('Web projects list every feature in the navigation and hide protected ones from visitors', () => {
  const plan = (overrides) =>
    planWebNavigation({
      ...makeConfig({ presentation: 'mvc', authentication: 'identity', ...overrides }),
      projectFeatures: { Order: { entity: 'Order', plural: 'Orders', publicRead: false } },
    });
  const navigation = (updates) => updates.find(({ relativePath }) => /GeneratedNavigation\.cs$/.test(relativePath)).update('');
  assert.match(navigation(plan({ surface: 'both' })), /new\("Orders", "\/Orders", false\),\n\s+new\("Products", "\/Products", true\)/);
  assert.match(navigation(plan({ surface: 'dashboard' })), /new\("Products", "\/Products", false\)/);
  assert.match(navigation(plan({ authentication: 'none' })), /new\("Orders", "\/Orders", true\)/);
  assert.deepEqual(planWebNavigation(makeConfig({ presentation: 'controllers' })), []);
});

test('An existing layout receives the stylesheet and links once and keeps its own content', () => {
  const layout = `<head>
    <title>Mine</title>
</head>
<body>
    <ul class="navbar-nav flex-grow-1">
        <li class="nav-item"><a href="/about">About</a></li>
    </ul>
</body>
`;
  const updated = connectWebLayout(layout, 'Acme');
  assert.equal(updated.match(/app-shell\.css/g).length, 1);
  assert.match(updated, /About<\/a><\/li>\n {8}@foreach \(var link in Acme\.Web\.Navigation[\s\S]*<\/ul>\n {4}<partial name="_AccountLinks" optional="true" \/>/);
  assert.equal(connectWebLayout(updated, 'Acme'), updated);
  assert.equal(connectWebLayout('<body>custom</body>', 'Acme'), '<body>custom</body>');
});

test('Shared C# files keep a leading byte order mark at the start', () => {
  const updated = preserveSourceFormat((source) => `using A;\n${source}`)('\uFEFFusing B;\n');
  assert.equal(updated, '\uFEFFusing A;\nusing B;\n');

  const updates = planBackendRegistryUpdates(makeConfig({ presentation: 'minimal-api' }));
  const program = updates.find((entry) => entry.relativePath.endsWith('Program.cs'));
  const patched = program.update('\uFEFFvar app = builder.Build();\napp.Run();\n');
  assert.equal(patched.lastIndexOf('\uFEFF'), 0);
});

test('Hangfire dashboard is closed to anonymous remote users', () => {
  assert.match(renderHangfireDashboardEndpoint(), /HangfireDashboardAuthorizationFilter/);
  const filter = renderHangfireDashboardFilter('Acme', 'API');
  assert.match(filter, /IsInRole\(/);
  assert.match(filter, /IsDevelopment\(\)/);
  assert.match(filter, /IsLoopback\(/);
});

test('Hybrid services read through the Dapper repository and write through EF Core', () => {
  const files = planBackendFeature(makeConfig({ orm: 'efcore-dapper', architecture: 'services' }));
  const service = find(files, 'Services/ProductService.cs');
  for (const read of ['SearchAsync', 'LookupAsync', 'GetByIdAsync']) {
    assert.match(service, new RegExp(`_repository\\.${read}\\(`));
  }
  assert.match(service, /_dbContext\.SaveChangesAsync/);
  assert.doesNotMatch(service, /_repository\.(?:InsertAsync|UpdateAsync|SoftDeleteAsync)/);
  assert.ok(!files.some((file) => normalize(file).includes('/Schema/')), 'EF Core migrations own the schema');
});

test('The DbContext stamps RowVersion outside SQL Server and stores dates every provider accepts', async () => {
  const source = await fs.readFile(
    new URL('../src/templates/backend/Infrastructure/Persistence/ApplicationDbContext.cs', import.meta.url),
    'utf8',
  );
  assert.match(source, /stampRowVersion = !DatabaseGeneratesRowVersion/);
  assert.match(source, /entry\.Entity\.RowVersion = Guid\.NewGuid\(\)\.ToByteArray\(\)/);
  assert.match(source, /IsRequired\(\)\.IsConcurrencyToken\(\)/);
  assert.match(source, /value\.UtcDateTime/);

  const handlers = renderPostgreSqlTypeHandlers('Acme');
  assert.match(handlers, /RemoveTypeMap\(typeof\(DateTime\)\)/);
  assert.match(handlers, /ToUniversalTime\(\)/);
});

test('Dapper on SQLite sorts text-stored decimals and offsets by value', () => {
  const fields = [
    { name: 'Name', type: 'string', required: true },
    { name: 'Price', type: 'decimal', required: true },
    { name: 'ShippedAt', type: 'DateTimeOffset', required: false },
  ];
  const repository = (database) =>
    find(planBackendFeature(makeConfig({ orm: 'dapper', database, fields })), '/ProductsRepository.cs');
  assert.match(repository('sqlite'), /CAST\(t\.\\"Price\\" AS REAL\)/);
  assert.match(repository('sqlite'), /julianday\(t\.\\"ShippedAt\\"\)/);
  assert.doesNotMatch(repository('postgresql'), /julianday|AS REAL/);
});
