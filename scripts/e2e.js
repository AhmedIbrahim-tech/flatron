import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REJECTIONS, SCENARIOS } from './e2e-scenarios.js';
import { resolveSpawnTarget } from '../src/utils/command.js';
import { pathExists } from '../src/utils/filesystem.js';

const USAGE = `Usage: node scripts/e2e.js [options]

  --list                 Print scenario ids as JSON and exit
  --group <name>         backend | react | angular | rejections (repeatable)
  --only <id>            Run one scenario (repeatable)
  --concurrency <n>      Scenarios to run at once (default: 2)
  --output <dir>         Where to generate projects (default: a temporary directory)
  --keep                 Keep generated projects
`;

const flatron = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'flatron.js');

/**
 * @param {string[]} argv
 */
function parseOptions(argv) {
  const options = { list: false, keep: false, groups: [], only: [], concurrency: 2, output: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      index += 1;
      if (!argv[index]) throw new Error(`Missing value for ${arg}.`);
      return argv[index];
    };
    if (arg === '--list') options.list = true;
    else if (arg === '--keep') options.keep = true;
    else if (arg === '--group') options.groups.push(value());
    else if (arg === '--only') options.only.push(value());
    else if (arg === '--concurrency') options.concurrency = Math.max(1, Number(value()) || 1);
    else if (arg === '--output') options.output = path.resolve(value());
    else throw new Error(`Unknown option ${arg}.\n\n${USAGE}`);
  }
  return options;
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 * @returns {Promise<{ code: number, output: string }>}
 */
function execute(command, args, cwd) {
  const target = command === 'flatron'
    ? { file: process.execPath, prefix: [flatron] }
    : resolveSpawnTarget(command);
  return new Promise((resolve) => {
    const child = spawn(target.file, [...target.prefix, ...args], {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: '1', DOTNET_CLI_TELEMETRY_OPTOUT: '1', MSBUILDDISABLENODEREUSE: '1', NG_CLI_ANALYTICS: 'false' },
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', (error) => resolve({ code: 1, output: `${output}\n${error.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

/**
 * @param {string} step
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 */
async function expectSuccess(step, command, args, cwd) {
  const result = await execute(command, args, cwd);
  if (result.code !== 0) {
    throw new Error(`${step} failed (exit ${result.code}).\n${result.output.trim().split('\n').slice(-60).join('\n')}`);
  }
  return result.output;
}

/**
 * @param {string} projectDir
 */
async function readManifest(projectDir) {
  return JSON.parse(await fs.readFile(path.join(projectDir, '.fullstack-app.json'), 'utf8'));
}

/**
 * Every module and feature the scenario asked for must be recorded as installed.
 *
 * @param {object} manifest
 * @param {import('./e2e-scenarios.js').Scenario} scenario
 */
function checkManifest(manifest, scenario) {
  for (const id of scenario.modules ?? []) {
    const key = id === 'rich-text' ? 'richText' : id;
    if (!manifest.modules?.[key]?.enabled) {
      throw new Error(`Manifest does not list module "${id}" as enabled.`);
    }
  }
  const usesAuth = manifest.backend?.enabled && manifest.backend.authentication !== 'none';
  if (usesAuth && !manifest.modules?.auth?.enabled) {
    throw new Error('Manifest selects authentication but the auth module is not enabled.');
  }
  const entities = Object.values(manifest.features ?? {}).map((feature) => feature.entity);
  for (const [name] of scenario.features ?? []) {
    if (!entities.includes(name)) {
      throw new Error(`Manifest does not list feature "${name}".`);
    }
  }
}

/**
 * @param {string} projectDir
 * @param {object} manifest
 * @param {import('./e2e-scenarios.js').Scenario} scenario
 */
async function verifyBackend(projectDir, manifest, scenario) {
  const cwd = path.join(projectDir, manifest.paths.backend);
  const output = await expectSuccess('dotnet build', 'dotnet', ['build', '-nologo', '-v', 'q'], cwd);
  const packageWarning = output.match(/warning (NU\d+): [^\r\n]*/);
  if (packageWarning) {
    throw new Error(`dotnet build reported a package warning: ${packageWarning[0]}`);
  }

  const audit = await expectSuccess(
    'NuGet audit',
    'dotnet',
    ['list', 'package', '--vulnerable', '--include-transitive', '--format', 'json'],
    cwd,
  );
  if (/"severity"\s*:/i.test(audit)) {
    throw new Error(`NuGet audit found vulnerable packages.\n${audit}`);
  }

  if (scenario.migration) {
    const startup = ['mvc', 'razor-pages'].includes(manifest.backend.presentation) ? 'Web' : 'API';
    await expectSuccess(
      'dotnet ef migrations add',
      'dotnet',
      ['ef', 'migrations', 'add', 'EndToEnd', '--project', 'Infrastructure', '--startup-project', startup, '--output-dir', 'Persistence/Migrations'],
      cwd,
    );
  }
}

/**
 * @param {string} projectDir
 * @param {object} manifest
 */
async function verifyFrontend(projectDir, manifest) {
  const cwd = path.join(projectDir, manifest.paths.frontend);
  const { scripts = {}, dependencies = {} } = JSON.parse(await fs.readFile(path.join(cwd, 'package.json'), 'utf8'));
  await expectSuccess('npm run build', 'npm', ['run', 'build'], cwd);
  if (scripts.lint) {
    await expectSuccess('npm run lint', 'npm', ['run', 'lint'], cwd);
  }
  await expectSuccess('npm audit', 'npm', ['audit', '--omit=dev', '--audit-level=high'], cwd);

  // Angular CLI projects have no lint script, so the official setup is added here only.
  const angularMajor = dependencies['@angular/core']?.match(/\d+/)?.[0];
  if (angularMajor && !scripts.lint) {
    await expectSuccess(
      'ng add angular-eslint',
      'npx',
      ['ng', 'add', `angular-eslint@${angularMajor}`, '--skip-confirmation'],
      cwd,
    );
    await expectSuccess('ng lint', 'npx', ['ng', 'lint'], cwd);
  }
}

/**
 * @param {import('./e2e-scenarios.js').Scenario} scenario
 * @param {string} root
 */
async function runScenario(scenario, root) {
  await expectSuccess('Create project', 'flatron', [scenario.id, ...scenario.args, '--yes'], root);
  const projectDir = path.join(root, scenario.id);
  for (const id of scenario.modules ?? []) {
    await expectSuccess(`Install module ${id}`, 'flatron', ['create', 'module', id, '--yes'], projectDir);
  }
  for (const feature of scenario.features ?? []) {
    await expectSuccess(`Create feature ${feature[0]}`, 'flatron', ['create', 'feature', ...feature, '--yes'], projectDir);
  }

  const manifest = await readManifest(projectDir);
  checkManifest(manifest, scenario);

  /** @type {Promise<void>[]} */
  const checks = [];
  if (manifest.backend?.enabled) checks.push(verifyBackend(projectDir, manifest, scenario));
  if (manifest.frontend?.enabled) checks.push(verifyFrontend(projectDir, manifest));
  const failures = (await Promise.allSettled(checks)).filter((result) => result.status === 'rejected');
  if (failures.length > 0) {
    throw new Error(failures.map((failure) => failure.reason.message).join('\n\n'));
  }
}

/**
 * @param {{ id: string, args: string[], message: RegExp }} rejection
 * @param {string} root
 */
async function runRejection(rejection, root) {
  const result = await execute('flatron', [rejection.id, ...rejection.args, '--yes'], root);
  if (result.code === 0) {
    throw new Error('The CLI accepted an unsupported configuration.');
  }
  if (!rejection.message.test(result.output)) {
    throw new Error(`Unexpected error message:\n${result.output}`);
  }
  if (await pathExists(path.join(root, rejection.id))) {
    throw new Error('Files were written before the configuration was rejected.');
  }
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const all = [
    ...REJECTIONS.map((entry) => ({ id: entry.id, group: 'rejections', run: (root) => runRejection(entry, root) })),
    ...SCENARIOS.map((entry) => ({ id: entry.id, group: entry.group, run: (root) => runScenario(entry, root) })),
  ];
  const selected = all.filter(
    (entry) =>
      (options.groups.length === 0 && options.only.length === 0) ||
      options.groups.includes(entry.group) ||
      options.only.includes(entry.id),
  );

  if (options.list) {
    process.stdout.write(`${JSON.stringify(selected.map((entry) => entry.id))}\n`);
    return;
  }
  if (selected.length === 0) {
    throw new Error('No scenario matches the given --group or --only values.');
  }

  const root = options.output || (await fs.mkdtemp(path.join(os.tmpdir(), 'flatron-e2e-')));
  await fs.mkdir(root, { recursive: true });
  process.stdout.write(`Running ${selected.length} scenario(s) in ${root}\n`);

  /** @type {string[]} */
  const failed = [];
  const queue = [...selected];
  const worker = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const startedAt = Date.now();
      try {
        await entry.run(root);
        process.stdout.write(`✓ ${entry.id} (${Math.round((Date.now() - startedAt) / 1000)}s)\n`);
        if (!options.keep) {
          await fs.rm(path.join(root, entry.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
        }
      } catch (error) {
        failed.push(entry.id);
        process.stderr.write(`✗ ${entry.id}\n${error instanceof Error ? error.message : error}\n`);
      }
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));

  process.stdout.write(`\n${selected.length - failed.length} passed, ${failed.length} failed\n`);
  if (failed.length > 0) {
    process.stderr.write(`Failed: ${failed.join(', ')}\n`);
    process.exitCode = 1;
  } else if (!options.output && !options.keep) {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
