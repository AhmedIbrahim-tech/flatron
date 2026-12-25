import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseArguments } from '../src/cli/arguments.js';
import { validateCompatibility, validateFlagUsage } from '../src/cli/validate-options.js';
import {
  assertModulesCompatible,
  listProjectModules,
  resolveProjectModules,
} from '../src/module-generator/project-modules.js';
import { applyFrontendLanguage } from '../src/module-generator/frontend-language.js';
import { buildCliContract } from '../src/contract.js';
import { MODULES } from '../src/module-generator/module.registry.js';
import {
  backUpFiles,
  findUserFileConflicts,
  hashContents,
  readGeneratedFilesIndex,
  tracksGeneratedFiles,
  withProjectRollback,
} from '../src/utils/project-transaction.js';
import { describeMigrationCommand, presentationProject } from '../src/utils/ef-migrations.js';
import { getNuGetPackageVersion, matchInstalledEfCoreVersion } from '../src/utils/nuget-packages.js';
import { planNotificationsModule } from '../src/module-generator/notifications/notifications.generator.js';
import { readManifest } from '../src/feature-generator/utils/manifest.js';
import { templatesRoot } from '../src/utils/filesystem.js';
import { planProtectedAuditEndpoints } from '../src/module-generator/audit/audit-backend.generator.js';
import { buildFeatureConfig } from '../src/feature-generator/feature.config.js';
import { addAccountSlot, addAccountStyles } from '../src/module-generator/dashboard/dashboard-shell-slots.js';
import { planAuthBackend } from '../src/module-generator/auth/auth-backend.generator.js';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'flatron.js');
const parse = (...args) => parseArguments(['node', 'flatron', 'App', ...args]);

function tempProject(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flatron-tx-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

const angular = (overrides = {}) => ({
  enabled: true,
  library: 'angular',
  framework: 'angular-cli',
  language: 'typescript',
  styling: 'tailwind',
  state: 'ngrx',
  httpClient: 'angular-http',
  forms: 'angular-reactive',
  componentSystem: 'none',
  ...overrides,
});
const api = (overrides = {}) => ({
  enabled: true,
  presentation: 'controllers',
  architecture: 'cqrs-mediatr',
  orm: 'efcore',
  authentication: 'identity-jwt',
  ...overrides,
});

test('Angular rejects option values it cannot generate', () => {
  const check = (frontend, backend = api()) =>
    validateCompatibility({ mode: 'fullstack', backend, frontend });

  assert.doesNotThrow(() => check(angular()));
  assert.throws(() => check(angular({ state: 'none' })), /requires NgRx/);
  assert.doesNotThrow(() => check(angular({ state: 'none' }), api({ authentication: 'none' })));
  assert.throws(() => check(angular({ forms: 'none' })), /Reactive Forms/);
  assert.throws(() => check(angular({ componentSystem: 'angular-material' })), /not implemented/);
});

test('flags that would have no effect are rejected', () => {
  assert.throws(
    () => validateFlagUsage(parse('--frontend-only', '--orm', 'dapper'), 'frontend-only'),
    /--orm cannot be used with a frontend-only project/,
  );
  assert.throws(
    () => validateFlagUsage(parse('--backend-only', '--ui', 'mui'), 'backend-only'),
    /--ui cannot be used with a backend-only project/,
  );
  assert.throws(
    () => validateFlagUsage(parse('--no-fluent-validation'), 'fullstack'),
    /--no-fluent-validation is not supported/,
  );
  assert.throws(
    () => validateFlagUsage(parse('--no-global-usings'), 'fullstack'),
    /--no-global-usings is not supported/,
  );
});

test('--no-auth and the SQL Server shortcuts map to real options', () => {
  assert.equal(parse('--no-auth').auth, 'none');
  assert.equal(parse('--sql-server').database, 'sqlserver');
  assert.throws(() => parse('--sql-server', '--db', 'postgresql'));
});

test('UI localization does not force the EF-only domain module onto Dapper', () => {
  const frontend = { enabled: true, library: 'react', localization: true };
  const dapper = api({ orm: 'dapper', authentication: 'none' });

  const automatic = resolveProjectModules({
    parsed: { localization: true },
    mode: 'fullstack',
    backend: dapper,
    frontend,
  });
  assert.equal(automatic.modules.localization, false);
  assert.equal(automatic.skipped[0].id, 'localization');

  const requested = resolveProjectModules({
    parsed: { domainLocalization: true },
    mode: 'fullstack',
    backend: dapper,
    frontend,
  });
  assert.throws(() =>
    assertModulesCompatible({
      mode: 'fullstack',
      backend: dapper,
      frontend,
      modules: requested.modules,
    }),
  );
});

test('modules that need authentication are rejected when it is disabled', () => {
  const options = {
    mode: 'backend-only',
    backend: api({ authentication: 'none' }),
    frontend: { enabled: false },
    modules: { users: true },
  };
  assert.throws(() => assertModulesCompatible(options), /requires authentication/);
  options.backend.authentication = 'identity-jwt';
  assert.doesNotThrow(() => assertModulesCompatible(options));
});

test('project modules install in dependency order', () => {
  assert.deepEqual(
    listProjectModules({ modules: { dashboard: true, users: true, permissions: true, auth: true } }),
    ['auth', 'permissions', 'users', 'dashboard'],
  );
});

test('invalid combinations fail before any file is written', (t) => {
  const cwd = tempProject(t);
  const result = spawnSync(
    process.execPath,
    [cli, 'Broken', '--yes', '--frontend', 'angular', '--state', 'none'],
    { cwd, encoding: 'utf8' },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /requires NgRx/);
  assert.deepEqual(fs.readdirSync(cwd), []);
});

test('a failed operation restores changed, deleted and created files', async (t) => {
  const root = tempProject(t);
  fs.writeFileSync(path.join(root, 'keep.cs'), 'original');
  fs.writeFileSync(path.join(root, 'gone.cs'), 'original');

  await assert.rejects(
    withProjectRollback(root, async () => {
      fs.writeFileSync(path.join(root, 'keep.cs'), 'changed');
      fs.rmSync(path.join(root, 'gone.cs'));
      fs.mkdirSync(path.join(root, 'New', 'Deep'), { recursive: true });
      fs.writeFileSync(path.join(root, 'New', 'Deep', 'file.cs'), 'new');
      throw new Error('boom');
    }),
    /boom/,
  );

  assert.equal(fs.readFileSync(path.join(root, 'keep.cs'), 'utf8'), 'original');
  assert.equal(fs.readFileSync(path.join(root, 'gone.cs'), 'utf8'), 'original');
  assert.deepEqual(fs.readdirSync(root).sort(), ['gone.cs', 'keep.cs']);
});

test('edited files are conflicts, untouched generated files are not', async (t) => {
  const root = tempProject(t);
  const file = path.join(root, 'Login.tsx');
  await withProjectRollback(root, async () => fs.writeFileSync(file, 'v1\n'));

  const plan = [{ relativePath: 'Login.tsx', contents: 'v2\n' }];
  assert.deepEqual(await findUserFileConflicts(root, plan), []);

  fs.writeFileSync(file, 'v1\r\n');
  assert.deepEqual(await findUserFileConflicts(root, plan), [], 'line endings are not an edit');

  fs.writeFileSync(file, 'mine\n');
  assert.deepEqual(await findUserFileConflicts(root, plan), ['Login.tsx']);
  assert.deepEqual(
    await findUserFileConflicts(root, [{ ...plan[0], writeMode: 'ifMissing' }]),
    [],
  );

  await withProjectRollback(root, async () => fs.writeFileSync(file, 'mine + patch\n'));
  assert.equal((await readGeneratedFilesIndex(root))['Login.tsx'], hashContents('v1\n'));
  assert.deepEqual(await findUserFileConflicts(root, plan), ['Login.tsx']);
});

test('module frontend files become JavaScript in JavaScript projects', () => {
  const plan = {
    files: [
      {
        relativePath: 'src/features/x/X.tsx',
        contents: 'export function X({ a }: { a: string }) { return <p>{a}</p>; }\n',
      },
      { relativePath: 'README.md', contents: 'a: string' },
    ],
    registryUpdates: [
      { relativePath: 'src/app/router.tsx', update: (text) => `${text}export const n: number = 1;\n` },
    ],
  };
  const frontend = { enabled: true, library: 'react', language: 'javascript', path: '.' };
  const result = applyFrontendLanguage(plan, { mode: 'frontend-only', frontend });
  assert.equal(result.files[0].relativePath, 'src/features/x/X.jsx');
  assert.doesNotMatch(result.files[0].contents, /: string/);
  assert.equal(result.files[1].contents, 'a: string');
  assert.equal(result.registryUpdates[0].relativePath, 'src/app/router.jsx');
  assert.doesNotMatch(result.registryUpdates[0].update(''), /: number/);

  assert.equal(
    applyFrontendLanguage(plan, { frontend: { ...frontend, language: 'typescript' } }),
    plan,
  );
});

test('EF migrations use the project that hosts the backend', () => {
  assert.equal(presentationProject({ backend: { presentation: 'mvc' } }), 'Web');
  assert.equal(presentationProject({ backend: { presentation: 'razor-pages' } }), 'Web');
  assert.equal(presentationProject({ backend: { presentation: 'minimal-api' } }), 'API');
  assert.match(
    describeMigrationCommand('AddX', { backend: { presentation: 'mvc' } }),
    /--startup-project Web /,
  );
});

test('the auth module has no built-in signing key', () => {
  const files = planAuthBackend({
    projectName: 'Demo',
    manifest: { backend: { enabled: true, presentation: 'controllers', authentication: 'identity-jwt' } },
  });
  const text = files.map((file) => file.contents).join('\n');
  assert.match(text, /ResolveSigningKey/);
  assert.match(text, /RandomNumberGenerator/);
  assert.match(text, /IsDevelopment\(\)/);
  assert.match(text, /PermissionConstants\.All/, 'feature permissions are granted to Admin');
});

test('notifications are pushed only when the project uses SignalR', () => {
  const plan = (realtime) => {
    const manifest = {
      mode: 'backend-only',
      backend: { enabled: true, presentation: 'controllers', architecture: 'cqrs-mediatr', realtime },
      frontend: { enabled: false },
    };
    return planNotificationsModule({ projectName: 'Demo', manifest });
  };

  const push = plan('signalr');
  const hub = push.files.find((file) => file.relativePath.endsWith('NotificationHub.cs'));
  assert.match(hub.contents, /\[Authorize\]/);
  assert.doesNotMatch(hub.contents, /public .*Task/, 'clients cannot push to other users');

  const program = push.registryUpdates.find((update) => update.relativePath.endsWith('Program.cs'));
  const once = program.update('var app = builder.Build();\napp.Run();\n');
  assert.match(once, /AddNotificationsRealtime\(\);\s+var app/);
  assert.match(once, /MapNotificationsRealtime\(\);\s+app\.Run/);
  assert.equal(program.update(once), once, 'patching twice changes nothing');

  const stored = plan('none').files.map((file) => file.contents).join('\n');
  assert.doesNotMatch(stored, /SignalR|INotificationPushService/);
});

test('package pins satisfy each other', () => {
  assert.equal(getNuGetPackageVersion('Microsoft.Data.SqlClient'), '6.1.8');
  assert.equal(getNuGetPackageVersion('Newtonsoft.Json'), '13.0.4');
});

test('a manifest saved with a byte order mark is readable', async (t) => {
  const root = tempProject(t);
  fs.writeFileSync(path.join(root, '.fullstack-app.json'), '\uFEFF{"projectName":"Demo"}');
  assert.equal((await readManifest(root)).projectName, 'Demo');
});

test('audit endpoints get a permission check when authentication is added later', () => {
  for (const presentation of ['controllers', 'minimal-api']) {
    for (const architecture of ['cqrs-mediatr', 'services']) {
      const manifest = { backend: { enabled: true, presentation, architecture, authentication: 'none' } };
      const { contents } = planProtectedAuditEndpoints({ projectName: 'Demo', manifest });
      assert.equal(contents.match(/PermissionConstants\.AuditView/g).length, 2);
    }
  }
});

test('--no-search keeps the list endpoint a generated client depends on', () => {
  const build = (mode) =>
    buildFeatureConfig({
      singularName: 'Product',
      mode,
      operations: { search: false },
      fields: [{ name: 'Name', type: 'string' }],
    }).operations;
  assert.equal(build('fullstack').list, true);
  assert.equal(build('fullstack').search, false);
  assert.equal(build('backend').list, false);
});

test('the contract exposes every module and option', () => {
  const contract = buildCliContract();
  assert.deepEqual(Object.keys(contract.modules), Object.keys(MODULES));
  assert.ok(contract.options.orm.supported.includes('dapper'));
  assert.doesNotThrow(() => JSON.stringify(contract));
});

test('a relationship to a feature that does not exist fails before any file is written', (t) => {
  const cwd = tempProject(t);
  const manifest = {
    projectName: 'Demo',
    mode: 'backend-only',
    backend: api({ authentication: 'none' }),
    frontend: { enabled: false },
    paths: { backend: '.', frontend: null },
    modules: {},
    features: {},
  };
  fs.writeFileSync(path.join(cwd, '.fullstack-app.json'), JSON.stringify(manifest));
  const result = spawnSync(
    process.execPath,
    [cli, 'create', 'feature', 'Product', '--field', 'Brand:relationship:target=Brand:type=many-to-one', '--yes'],
    { cwd, encoding: 'utf8' },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /Relationship target "Brand" was not found in project features/);
  assert.deepEqual(fs.readdirSync(cwd), ['.fullstack-app.json']);
});

test('feature permissions are registered inside the backend folder of a full stack project', (t) => {
  const cwd = tempProject(t);
  const manifest = {
    projectName: 'Demo',
    mode: 'fullstack',
    backend: api({ database: 'sqlite', mapping: 'manual' }),
    frontend: { enabled: false },
    paths: { backend: 'Backend', frontend: null },
    modules: { auth: { enabled: true }, permissions: { enabled: true } },
    features: {},
  };
  for (const file of ['Application/Abstractions/Persistence/IApplicationDbContext.cs', 'Infrastructure/Persistence/ApplicationDbContext.cs']) {
    fs.cpSync(path.join(templatesRoot(), 'backend', file), path.join(cwd, 'Backend', file));
  }
  fs.writeFileSync(path.join(cwd, '.fullstack-app.json'), JSON.stringify(manifest));
  const result = spawnSync(
    process.execPath,
    [cli, 'create', 'feature', 'Product', '--field', 'Name:string:required', '--yes'],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const registry = path.join('Application', 'Common', 'Authorization', 'AppPermissions.cs');
  assert.match(fs.readFileSync(path.join(cwd, 'Backend', registry), 'utf8'), /ProductsCreate = "Products\.Create"/);
  assert.equal(fs.existsSync(path.join(cwd, registry)), false);
});

test('a project without tracked files is backed up before a module replaces its files', async (t) => {
  const root = tempProject(t);
  const file = 'Frontend/src/app/providers.tsx';
  fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), 'custom');

  assert.equal(await tracksGeneratedFiles(root), false);
  assert.deepEqual(await findUserFileConflicts(root, [{ relativePath: file, contents: 'new' }]), [file]);

  const directory = await backUpFiles(root, [file]);
  assert.match(directory, /^\.flatron\/backup\//);
  assert.equal(fs.readFileSync(path.join(root, directory, `${file}.bak`), 'utf8'), 'custom');
});

test('authentication keeps the Entity Framework version of an older project', () => {
  const identity = 'Microsoft.AspNetCore.Identity.EntityFrameworkCore';
  const csproj = (version) => `<PackageReference Include="Microsoft.EntityFrameworkCore" Version="${version}" />`;

  assert.equal(matchInstalledEfCoreVersion(identity, csproj('10.0.9'), '10.0.16'), '10.0.9');
  assert.equal(matchInstalledEfCoreVersion(identity, csproj('10.0.20'), '10.0.16'), '10.0.16');
  assert.equal(matchInstalledEfCoreVersion(identity, '', '10.0.16'), '10.0.16');
  assert.equal(matchInstalledEfCoreVersion('System.IdentityModel.Tokens.Jwt', csproj('10.0.9'), '8.26.0'), '8.26.0');
});

test('authentication adds the account control to an older dashboard shell without losing edits', () => {
  const shell = [
    'type DashboardShellProps = {',
    '  Link: (props: AppLinkProps) => ReactElement;',
    '  children: ReactNode;',
    '};',
    'export function DashboardShell({',
    '  Link,',
    '  children,',
    '}: DashboardShellProps) {',
    '  return (',
    '    <header>',
    '      <strong>My own heading</strong>',
    '      <Link href="/login" className="ui-btn ui-btn-ghost">',
    '        Account',
    '      </Link>',
    '    </header>',
    '  );',
    '}',
    '',
  ];
  for (const eol of ['\n', '\r\n']) {
    const updated = addAccountSlot(shell.join(eol));
    assert.match(updated, /account\?: ReactNode;/);
    assert.match(updated, /\{account \?\? \(\r?\n {8}<Link href="\/login" className="ui-btn ui-btn-ghost">\r?\n {10}Sign in/);
    assert.match(updated, /My own heading/);
    assert.equal(addAccountSlot(updated), updated);
  }
});

test('authentication keeps the account menu above the page in older stylesheets', () => {
  const css = '.ui-topbar {\n  display: flex;\n}\n';
  const updated = addAccountStyles(css);

  assert.match(updated, /\.ui-topbar \{\n {2}position: relative;\n {2}z-index: 10;\n {2}display: flex;/);
  assert.match(updated, /\.ui-account \{/);
  assert.equal(addAccountStyles(updated), updated);
  assert.match(addAccountStyles(`${css}\n.ui-account {\n  gap: 1rem;\n}\n`), /position: relative;/);
  assert.equal(addAccountStyles('.other {}\n'), '.other {}\n');
});
