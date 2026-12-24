import test from 'node:test';
import assert from 'node:assert/strict';

import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import {
  planBackendFeature,
  planBackendRegistryUpdates,
} from '../src/feature-generator/backend/backend-feature.generator.js';
import { dapperQueryUsings } from '../src/feature-generator/backend/dapper-persistence.generator.js';

function makeConfig({
  singularName = 'Category',
  architecture = 'cqrs-mediatr',
  orm = 'dapper',
  database = 'sqlite',
  fields = [
    { name: 'Name', type: 'string', required: true, searchable: true },
    { name: 'Description', type: 'string', required: false },
  ],
  operations = {
    search: true,
    getById: true,
    create: true,
    update: true,
    delete: true,
    restore: false,
  },
} = {}) {
  return buildFeatureConfig({
    singularName,
    fields,
    operations,
    manifest: {
      paths: { backend: '.' },
      backend: {
        enabled: true,
        presentation: 'controllers',
        architecture,
        orm,
        database,
        authentication: 'none',
      },
      frontend: { enabled: false },
    },
    projectRoot: '/tmp/test',
    projectName: 'AcmeApp',
  });
}

test('Dapper + CQRS repositories reference singular Features.{SingularName}.Queries.Search and .Lookup namespaces', () => {
  const config = makeConfig({ singularName: 'Category', architecture: 'cqrs-mediatr', orm: 'dapper' });
  const files = planBackendFeature(config);

  const repoInterface = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/ICategoriesRepository.cs'));
  const repoImpl = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/CategoriesRepository.cs'));
  assert.ok(repoInterface, 'Expected ICategoriesRepository.cs');
  assert.ok(repoImpl, 'Expected CategoriesRepository.cs');

  for (const file of [repoInterface, repoImpl]) {
    assert.match(file.contents, /using AcmeApp\.Application\.Features\.Category\.Queries\.Search;/);
    assert.match(file.contents, /using AcmeApp\.Application\.Features\.Category\.Queries\.Lookup;/);
    assert.doesNotMatch(file.contents, /Application\.Features\.Categories\./);
    assert.doesNotMatch(file.contents, /Application\.Features\.Category\.Search;/);
    assert.doesNotMatch(file.contents, /Application\.Features\.Category\.Lookup;/);
  }
});

test('Every Feature using directive across Dapper + CQRS generated files resolves to a declared namespace', () => {
  const config = makeConfig({
    singularName: 'Product',
    architecture: 'cqrs-mediatr',
    orm: 'dapper',
    fields: [
      { name: 'Name', type: 'string', required: true, searchable: true },
      { name: 'Price', type: 'decimal', required: true },
      { name: 'Status', kind: 'enum', enumName: 'ProductStatus', enumValues: ['Draft', 'Active'], required: true },
      {
        name: 'Category',
        kind: 'relationship',
        relationshipType: 'many-to-one',
        target: 'Category',
        targetPlural: 'Categories',
        foreignKeyName: 'CategoryId',
        display: 'Name',
        displayName: 'CategoryName',
        required: true,
        nullable: false,
      },
    ],
  });

  const files = planBackendFeature(config);
  const declaredNamespaces = new Set();
  for (const file of files) {
    const match = file.contents.match(/^namespace\s+([\w.]+);/m);
    if (match) {
      declaredNamespaces.add(match[1]);
    }
  }

  for (const file of files) {
    for (const match of file.contents.matchAll(/^using\s+(AcmeApp\.Application\.Features\.[\w.]+);/gm)) {
      assert.ok(
        declaredNamespaces.has(match[1]),
        `Unresolved using "${match[1]}" in ${file.relativePath}. Declared: ${[...declaredNamespaces].join(', ')}`,
      );
    }
  }

  // Verify repository includes enum filter, FK filter, sorting, and pagination
  const repoImpl = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/ProductsRepository.cs'));
  assert.ok(repoImpl);
  assert.match(repoImpl.contents, /if \(query\.CategoryId\.HasValue\)/);
  assert.match(repoImpl.contents, /if \(query\.Status\.HasValue\)/);
  assert.match(repoImpl.contents, /ORDER BY \{sortColumn\} \{direction\}/);
  assert.match(repoImpl.contents, /LIMIT @PageSize OFFSET @Offset/);
});

test('Hybrid (efcore-dapper) + CQRS uses query repository with singular CQRS Search/Lookup namespaces', () => {
  const config = makeConfig({ singularName: 'Product', architecture: 'cqrs-mediatr', orm: 'efcore-dapper' });
  const files = planBackendFeature(config);

  const queryRepoIface = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/IProductsQueryRepository.cs'));
  const queryRepoImpl = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/ProductsQueryRepository.cs'));
  assert.ok(queryRepoIface, 'Expected IProductsQueryRepository.cs');
  assert.ok(queryRepoImpl, 'Expected ProductsQueryRepository.cs');

  for (const file of [queryRepoIface, queryRepoImpl]) {
    assert.match(file.contents, /using AcmeApp\.Application\.Features\.Product\.Queries\.Search;/);
    assert.match(file.contents, /using AcmeApp\.Application\.Features\.Product\.Queries\.Lookup;/);
    assert.doesNotMatch(file.contents, /Application\.Features\.Products\./);
  }
});

test('Dapper + Application Services uses Modules.{PluralName}.DTOs and emits no Features.* namespaces', () => {
  const config = makeConfig({ singularName: 'Category', architecture: 'services', orm: 'dapper' });
  const files = planBackendFeature(config);

  const repoIface = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/ICategoriesRepository.cs'));
  const repoImpl = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/CategoriesRepository.cs'));
  assert.ok(repoIface && repoImpl);

  for (const file of [repoIface, repoImpl]) {
    assert.match(file.contents, /using AcmeApp\.Application\.Modules\.Categories\.DTOs;/);
    assert.doesNotMatch(file.contents, /Application\.Features\./);
  }

  assert.deepEqual(dapperQueryUsings(config), [
    'using AcmeApp.Application.Modules.Categories.DTOs;',
    'using AcmeApp.Application.Common.Models;',
  ]);
});

test('Dapper repository DI registration is planned idempotently for both dapper and hybrid', () => {
  const dapperConfig = makeConfig({ singularName: 'Category', orm: 'dapper' });
  const updates = planBackendRegistryUpdates(dapperConfig);
  const diUpdate = updates.find((u) => u.relativePath.replaceAll('\\', '/').endsWith('InfrastructureServiceExtensions.cs'));
  assert.ok(diUpdate, 'Expected InfrastructureServiceExtensions.cs update');

  const once = diUpdate.update('');
  const twice = diUpdate.update(once);
  assert.match(once, /services\.AddScoped<ICategoriesRepository, CategoriesRepository>\(\);/);
  assert.equal(
    (twice.match(/AddScoped<ICategoriesRepository, CategoriesRepository>/g) ?? []).length,
    1,
    'Repository DI registration must be idempotent',
  );
});

test('Dapper repository escapes quoted SQL identifiers for C# string literals on SQLite and PostgreSQL', () => {
  for (const database of ['sqlite', 'postgresql']) {
    const config = makeConfig({ singularName: 'Category', orm: 'dapper', database });
    const files = planBackendFeature(config);
    const repoImpl = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('/CategoriesRepository.cs'));
    assert.ok(repoImpl, `Expected CategoriesRepository.cs for ${database}`);
    assert.doesNotMatch(
      repoImpl.contents,
      /\{\s*""IsDeleted"/,
      `${database} repository must escape double quotes inside C# string literals`,
    );
    assert.match(
      repoImpl.contents,
      /\\"IsDeleted\\"/,
      `${database} repository must emit C#-escaped quoted identifiers`,
    );
  }
});
