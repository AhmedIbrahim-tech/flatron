import test from 'node:test';
import assert from 'node:assert/strict';

import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import {
  planBackendFeature,
  planBackendRegistryUpdates,
} from '../src/feature-generator/backend/backend-feature.generator.js';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  planFileStorageInfrastructure,
  planFileStorageRegistry,
  resolveMaxUploadBytes,
} from '../src/feature-generator/backend/file-storage.generator.js';

function makeMediaConfig({
  singularName = 'Product',
  architecture = 'cqrs-mediatr',
  presentation = 'controllers',
  orm = 'efcore',
  authentication = 'none',
  fields = [
    { name: 'Name', type: 'string', required: true, searchable: true },
    { name: 'CoverImage', kind: 'image', cardinality: 'single', required: true, nullable: false, maxSize: 2097152 },
  ],
} = {}) {
  return buildFeatureConfig({
    singularName,
    fields,
    manifest: {
      paths: { backend: '.' },
      backend: {
        enabled: true,
        presentation,
        architecture,
        orm,
        database: 'sqlite',
        authentication,
      },
      frontend: { enabled: false },
    },
    projectRoot: '/tmp/test',
    projectName: 'AcmeApp',
  });
}

test('EF Core media features use _dbContext.StoredFiles everywhere and never _dbContext.Files', () => {
  for (const architecture of ['cqrs-mediatr', 'services']) {
    const config = makeMediaConfig({
      architecture,
      fields: [
        { name: 'Name', type: 'string', required: true, searchable: true },
        { name: 'CoverImage', kind: 'image', cardinality: 'single', required: false, nullable: true },
        { name: 'Gallery', kind: 'image', cardinality: 'multiple', maxFiles: 5 },
      ],
    });
    const files = planBackendFeature(config);
    for (const file of files) {
      assert.doesNotMatch(
        file.contents,
        /_dbContext\.Files\b/,
        `Unexpected _dbContext.Files reference in ${file.relativePath} (${architecture})`,
      );
    }

    const combined = files.map((f) => f.contents).join('\n');
    assert.match(combined, /_dbContext\.StoredFiles\.Add\(entity\)/);
    // The file is loaded, not only counted, so the limits of the field can be checked.
    assert.match(combined, /coverImageReference = await _dbContext\.StoredFiles[\s\S]*?FirstOrDefaultAsync/);
    assert.match(combined, /FileFieldRules\.Validate\("Product\.CoverImage", coverImageReference\)/);
    assert.match(combined, /FileFieldRules\.Validate\("Product\.Gallery", file\)/);
    assert.match(combined, /_dbContext\.StoredFiles[\s\S]*Where\(/);
  }
});

test('Application Services file storage places DTO/Interface/Service under Modules.Files.* matching DI registration', () => {
  const config = makeMediaConfig({ architecture: 'services' });
  const files = planFileStorageInfrastructure('AcmeApp', config);
  const paths = files.map((f) => f.relativePath.replaceAll('\\', '/'));

  assert.ok(paths.some((p) => p.endsWith('Application/Modules/Files/DTOs/StoredFileDto.cs')));
  assert.ok(paths.some((p) => p.endsWith('Application/Modules/Files/Interfaces/IFilesService.cs')));
  assert.ok(paths.some((p) => p.endsWith('Application/Modules/Files/Services/FilesService.cs')));
  assert.ok(!paths.some((p) => p.includes('Application/Features/Files')));

  const updates = planFileStorageRegistry(config);
  const appDi = updates.find((u) => u.relativePath.replaceAll('\\', '/').endsWith('ApplicationServiceExtensions.cs'));
  assert.ok(appDi);
  const renderedDi = appDi.update('');
  assert.match(renderedDi, /using AcmeApp\.Application\.Modules\.Files\.Interfaces;/);
  assert.match(renderedDi, /using AcmeApp\.Application\.Modules\.Files\.Services;/);
  assert.match(renderedDi, /services\.AddScoped<IFilesService, FilesService>\(\);/);
});

test('Minimal API emits FilesEndpoints.cs and wires MapFilesEndpoints without FilesController', () => {
  const config = makeMediaConfig({ presentation: 'minimal-api', authentication: 'identity-jwt' });
  const files = planFileStorageInfrastructure('AcmeApp', config);
  const paths = files.map((f) => f.relativePath.replaceAll('\\', '/'));

  assert.ok(paths.some((p) => p.endsWith('API/Endpoints/Files/FilesEndpoints.cs')));
  assert.ok(!paths.some((p) => p.endsWith('FilesController.cs')));

  const endpointFile = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('FilesEndpoints.cs'));
  assert.match(endpointFile.contents, /\.RequireAuthorization\(\)/);
  assert.match(endpointFile.contents, /FileUploadPolicy\.MaxRequestBytes/);

  const updates = planFileStorageRegistry(config);
  const progUpdate = updates.find((u) => u.relativePath.replaceAll('\\', '/').endsWith('Program.cs'));
  assert.ok(progUpdate);
  const patched = progUpdate.update('var app = builder.Build();\napp.Run();\n');
  assert.match(patched, /using AcmeApp\.API\.Endpoints\.Files;/);
  assert.match(patched, /app\.MapFilesEndpoints\(\);/);
  // Idempotent
  const patchedTwice = progUpdate.update(patched);
  assert.equal((patchedTwice.match(/MapFilesEndpoints/g) ?? []).length, 1);
});

test('Upload endpoints enforce [Authorize]/.RequireAuthorization() when Auth enabled and omit it for Auth None', () => {
  const jwtCtrl = planFileStorageInfrastructure(
    'AcmeApp',
    makeMediaConfig({ presentation: 'controllers', authentication: 'identity-jwt' }),
  ).find((f) => f.relativePath.replaceAll('\\', '/').endsWith('FilesController.cs'));
  assert.match(jwtCtrl.contents, /using Microsoft\.AspNetCore\.Authorization;/);
  assert.match(jwtCtrl.contents, /\[Authorize\]/);

  const noneCtrl = planFileStorageInfrastructure(
    'AcmeApp',
    makeMediaConfig({ presentation: 'controllers', authentication: 'none' }),
  ).find((f) => f.relativePath.replaceAll('\\', '/').endsWith('FilesController.cs'));
  assert.doesNotMatch(noneCtrl.contents, /\[Authorize\]/);
  assert.doesNotMatch(noneCtrl.contents, /Microsoft\.AspNetCore\.Authorization/);

  const noneMinimal = planFileStorageInfrastructure(
    'AcmeApp',
    makeMediaConfig({ presentation: 'minimal-api', authentication: 'none' }),
  ).find((f) => f.relativePath.replaceAll('\\', '/').endsWith('FilesEndpoints.cs'));
  assert.doesNotMatch(noneMinimal.contents, /RequireAuthorization/);
});

test('LocalFileStorageService includes canonical path-traversal guards, safe filenames, and non-overwrite FileMode.CreateNew', () => {
  const config = makeMediaConfig();
  const files = planFileStorageInfrastructure('AcmeApp', config);
  const storage = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('LocalFileStorageService.cs'));
  assert.ok(storage);

  assert.match(storage.contents, /ResolveSafePath\(/);
  assert.match(storage.contents, /Path\.IsPathRooted\(storagePath\)/);
  assert.match(storage.contents, /segment == "\.\."/);
  assert.match(storage.contents, /Path\.GetFullPath\(/);
  assert.match(storage.contents, /!fullPath\.StartsWith\(rootWithSeparator/);
  assert.match(storage.contents, /FileMode\.CreateNew/);
  assert.match(storage.contents, /totalBytes > FileUploadPolicy\.MaxUploadBytes/);

  // Both OpenReadAsync and DeleteAsync must call ResolveSafePath
  assert.equal((storage.contents.match(/ResolveSafePath\(storagePath\)/g) ?? []).length, 2);
});

test('FileUploadPolicy enforces configured maxSize, allowed extensions, and binary signature checks', () => {
  const imageConfig = makeMediaConfig({
    fields: [
      { name: 'Title', type: 'string', required: true },
      { name: 'Cover', kind: 'image', cardinality: 'single', maxSize: 2097152 },
    ],
  });
  assert.equal(resolveMaxUploadBytes(imageConfig), 2097152);
  assert.equal(resolveMaxUploadBytes({ fields: [] }), DEFAULT_MAX_UPLOAD_BYTES);

  const policyFile = planFileStorageInfrastructure('AcmeApp', imageConfig)
    .find((f) => f.relativePath.replaceAll('\\', '/').endsWith('FileUploadPolicy.cs'));
  assert.ok(policyFile);
  assert.match(policyFile.contents, /MaxUploadBytes = 2097152L;/);
  assert.match(policyFile.contents, /MatchesSignature/);
  assert.match(policyFile.contents, /\[".png"\] = "image\/png"/);
  assert.doesNotMatch(policyFile.contents, /\[".exe"\]|\[".html"\]|\[".svg"\]|\[".pdf"\]/);

  const multiConfig = makeMediaConfig({
    fields: [
      { name: 'Title', type: 'string', required: true },
      { name: 'Attachments', kind: 'file', cardinality: 'multiple', maxFiles: 4 },
    ],
  });
  const validator = planBackendFeature(multiConfig)
    .find((f) => f.relativePath.replaceAll('\\', '/').endsWith('CreateProductCommandValidator.cs'));
  assert.ok(validator);
  assert.match(validator.contents, /ids\.Count <= 4/);
});

test('Required single media field generates non-nullable Guid, DeleteBehavior.Restrict, and navigation mapping', () => {
  const config = makeMediaConfig({
    fields: [
      { name: 'Title', type: 'string', required: true },
      { name: 'CoverImage', kind: 'image', cardinality: 'single', required: true, nullable: false },
    ],
  });
  const files = planBackendFeature(config);
  const cmd = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('CreateProductCommand.cs'));
  const handler = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('CreateProductCommandHandler.cs'));
  const efConfig = files.find((f) => f.relativePath.replaceAll('\\', '/').endsWith('ProductConfiguration.cs'));

  assert.match(cmd.contents, /public Guid CoverImageId \{ get; init; \}/);
  assert.doesNotMatch(handler.contents, /CoverImageId\.HasValue/);
  assert.match(efConfig.contents, /builder\.HasOne\(entity => entity\.CoverImage\)/);
  assert.match(efConfig.contents, /DeleteBehavior\.Restrict/);
  assert.match(efConfig.contents, /\.IsRequired\(\)/);
});

test('File storage registry updates are idempotent with no duplicate DbSet or DI entries', () => {
  const config = makeMediaConfig();
  const updates = planFileStorageRegistry(config);

  const dbCtxUpdate = updates.find((u) => u.relativePath.replaceAll('\\', '/').endsWith('/ApplicationDbContext.cs'));
  assert.ok(dbCtxUpdate);
  const baseDbCtx = `using Microsoft.EntityFrameworkCore;\nnamespace AcmeApp.Infrastructure.Persistence;\npublic class ApplicationDbContext : DbContext\n{\n}\n`;
  const once = dbCtxUpdate.update(baseDbCtx);
  const twice = dbCtxUpdate.update(once);
  assert.equal((twice.match(/StoredFiles/g) ?? []).length, 1);

  const infraUpdate = updates.find((u) => u.relativePath.replaceAll('\\', '/').endsWith('/InfrastructureServiceExtensions.cs'));
  assert.ok(infraUpdate);
  const infraOnce = infraUpdate.update('');
  const infraTwice = infraUpdate.update(infraOnce);
  assert.equal((infraTwice.match(/AddFileStorage\(\)/g) ?? []).length, 1);
});
