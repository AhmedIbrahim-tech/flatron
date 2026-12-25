import { promises as fs } from 'node:fs';
import path from 'node:path';
import { preserveSourceFormat } from '../feature-generator/backend/source-text.js';
import { dapperTypeHandlers } from '../generators/backend.generator.js';
import { renderApiClient } from '../generators/frontend/react/react-variants.js';
import { convertTypeScriptToJavaScript } from '../generators/frontend/react/javascript.js';
import { addMissingUiStyles } from '../generators/frontend/ui-styles.js';
import { repairGeneratedJavaScript } from './legacy-javascript.js';
import { ANGULAR_STATE_PACKAGES } from '../generators/frontend/angular/angular.generator.js';
import { ensureInfrastructureFrameworkReference } from '../utils/dotnet.js';
import { ensureStartupDesignPackage } from '../utils/ef-migrations.js';
import { writeManifest } from '../feature-generator/utils/manifest.js';
import { upsertUsing } from '../utils/csharp-source.js';
import { pathExists, writeFile } from '../utils/filesystem.js';
import { logger } from '../utils/logger.js';
import { add as installNpmPackages } from '../utils/package-manager.js';
import { getBackendDirectory, getFrontendDirectory } from '../utils/project-paths.js';
import { hashContents, toPortablePath, tracksGeneratedFiles } from '../utils/project-transaction.js';
import { ensureImport } from '../utils/ts-source.js';

const LEGACY_GENERATOR_VERSION = '4.0.0';

export async function isLegacyProject(projectRoot, manifest) {
  return manifest?.generatorVersion === LEGACY_GENERATOR_VERSION || !(await tracksGeneratedFiles(projectRoot));
}

function repairPermissionRegistry(source) {
  return source.replace(/new\[\](\s*\{\s*\})/g, 'new string[]$1');
}

function repairQueryRepositoryUsings(source, { manifest }) {
  return source.replace(
    /^using (\w[\w.]*\.Application\.Features)\.(\w+)\.(Search|Lookup);/gm,
    (line, root, plural, query) => {
      const feature = Object.values(manifest.features ?? {}).find((entry) => entry.plural === plural);
      return feature ? `using ${root}.${feature.entity}.Queries.${query};` : line;
    },
  );
}

function repairQuotedIdentifiers(source) {
  const selected = source.match(/SELECT "[^\n]*/g) ?? [];
  const identifiers = new Set(selected.flatMap((line) => [...line.matchAll(/"([A-Z]\w*)"/g)].map((match) => match[1])));
  return source
    .split('\n')
    .map((line) =>
      line.includes('parameters.Add(')
        ? line
        : line.replace(/(?<!\\)"([A-Z]\w*)"/g, (quoted, name) => (identifiers.has(name) ? `\\"${name}\\"` : quoted)),
    )
    .join('\n');
}

const FETCH_CLIENT_EXPORT = 'export const apiClient = createFetchClient';
const LEGACY_FETCH_CLIENT_HASHES = new Set([
  '1df03d87c4fc2e6f6bdac2b0ac5e4030a9e435a6f971de5966199db271f3451b',
  '658141656c584037137c8019c37910501284cc8c2502c7daae7bfce5d21e65cb',
]);

function repairFetchClient(source, { manifest }) {
  const end = source.indexOf(FETCH_CLIENT_EXPORT);
  if (end === -1 || !LEGACY_FETCH_CLIENT_HASHES.has(hashContents(source.slice(0, end).replace(/\s/g, '')))) {
    return source;
  }
  const current = renderApiClient('fetch');
  const client = current.slice(0, current.indexOf(FETCH_CLIENT_EXPORT));
  const setup = source
    .slice(end)
    .replace(
      /if \(typeof Headers !== "undefined" && config\.headers instanceof Headers\) \{\s*([^\n]+)\s*\} else \{[^}]*\{\};\s*[^}]*\}/,
      '$1',
    )
    .replace(/^ *config\.headers = config\.headers \|\| \{\};\n/gm, '')
    .replace(/config\.headers\["([^"]+)"\] = ([^;\n]+);/g, 'config.headers.set("$1", $2);');
  return manifest.frontend.language === 'javascript' ? convertTypeScriptToJavaScript(`${client}${setup}`) : `${client}${setup}`;
}

function repairConnectionFactory(source, { manifest }) {
  const handlers = dapperTypeHandlers(manifest.backend.database, manifest.projectName);
  return !handlers || source.includes('static DbConnectionFactory()')
    ? source
    : source.replace(
        /^( +)public DbConnectionFactory\(/m,
        (match, indent) => `${indent}static DbConnectionFactory()
${indent}{
${indent}    ${handlers.className}.Register();
${indent}}

${match}`,
      );
}

function repairEnumUsings(source, { manifest }) {
  const enumNames = Object.values(manifest.features ?? {})
    .flatMap((feature) => feature.fields ?? [])
    .flatMap((field) => (field.kind === 'enum' ? [field.enumName] : []));
  const usesEnum = enumNames.some((name) => new RegExp(`\\b${name}\\??\\s+\\w+ \\{`).test(source));
  return usesEnum ? upsertUsing(source, `using ${manifest.projectName}.Domain.Enums;`) : source;
}

function repairWebPages(source) {
  return source
    .replaceAll('result.Value.Items', 'result.Value.Data')
    .replace('public byte[] RowVersion { get; set; } = [];', 'public string RowVersion { get; set; } = string.Empty;');
}

function keepUneditedLinks(source, { links, file }) {
  const names = links.find(({ entity, plural }) =>
    new RegExp(`(^|/)(${plural}Controller\\.cs|Update${entity}ViewModel\\.cs|${plural}/Edit\\.cshtml(\\.cs)?)$`).test(file),
  )?.names;
  if (!names) {
    return source;
  }
  return names
    .filter((name) => !new RegExp(`\\b${name}\\b`).test(source))
    .reduce(
      (text, name) =>
        text
          .replace(
            /^( *)public string RowVersion \{ get; set; \} = string\.Empty;\n/m,
            (line, indent) => `${line}${indent}public Guid? ${name} { get; set; }\n`,
          )
          .replace(
            /^( *)RowVersion = (item|model)\.RowVersion,\n/gm,
            (line, indent, origin) => `${line}${indent}${name} = ${origin}.${name},\n`,
          )
          .replace(/^.*type="hidden".*RowVersion.*\n/m, (line) => `${line}${line.replace('RowVersion', name)}`),
      source,
    );
}

function repairRowVersion(source) {
  if (source.includes('DatabaseGeneratesRowVersion')) {
    return source;
  }
  const convention =
    /private static void ApplyRowVersionConvention\(ModelBuilder modelBuilder\)([\s\S]*?)\n( +)modelBuilder\n\s*\.Entity\(entityType\.ClrType\)\n\s*\.Property\(nameof\(BaseEntity\.RowVersion\)\)\n\s*\.IsRowVersion\(\);/;
  const loop = 'foreach (var entry in ChangeTracker.Entries<BaseEntity>())\n        {\n';
  if (!convention.test(source) || !source.includes(loop)) {
    return source;
  }
  return source
    .replace(
      convention,
      (match, head, indent) => `private bool DatabaseGeneratesRowVersion =>
        Database.ProviderName == "Microsoft.EntityFrameworkCore.SqlServer";

    private void ApplyRowVersionConvention(ModelBuilder modelBuilder)${head}
${indent}var rowVersion = modelBuilder
${indent}    .Entity(entityType.ClrType)
${indent}    .Property(nameof(BaseEntity.RowVersion));

${indent}if (DatabaseGeneratesRowVersion)
${indent}{
${indent}    rowVersion.IsRowVersion();
${indent}}
${indent}else
${indent}{
${indent}    rowVersion.IsRequired().IsConcurrencyToken();
${indent}}`,
    )
    .replace(
      loop,
      `${loop}            if (!DatabaseGeneratesRowVersion && entry.State is (EntityState.Added or EntityState.Modified))
            {
                entry.Entity.RowVersion = Guid.NewGuid().ToByteArray();
            }

`,
    );
}

function removeUnusedTypeImports(source) {
  return source.replace(/^import type \{([^}]*)\} from "[^"]+";\n/gm, (statement, names) => {
    const rest = source.replace(statement, '').replace(/"[^"\n]*"|`[^`]*`/g, '""');
    const used = names
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name && new RegExp(`\\b${name}\\b`).test(rest));
    if (used.length === names.split(',').filter((name) => name.trim()).length) {
      return statement;
    }
    return used.length === 0 ? '' : statement.replace(names, ` ${used.join(', ')} `);
  });
}

function repairOptionalSchemaFields(source) {
  return source.replaceAll('.nullable().optional()', '.nullable()');
}

function repairOptionalNumberInputs(source, { sibling }) {
  const schema = sibling('schemas', '.schema.ts');
  return source.replace(
    /form\.register\("(\w+)", \{ valueAsNumber: true \}\)/g,
    (call, name) =>
      new RegExp(`\\b${name}: z\\.number\\(\\)[^\\n]*\\.nullable\\(\\)`).test(schema)
        ? `form.register("${name}", { setValueAs: (value) => (value === "" || value === null ? null : Number(value)) })`
        : call,
  );
}

function repairAuthFrame(source) {
  return source
    .replace(/^( *)description: string;/m, '$1description?: string;')
    .replace(/^( *)<p>\{description\}<\/p>/m, '$1{description ? <p>{description}</p> : null}');
}

function repairLocalStateFlags(source) {
  if (!/const \[isLoading, setLoading\] = useState/.test(source) || source.includes('.finally(')) {
    return source;
  }
  return source
    .replace(/^( *)( {2}setError\(getErrorMessage\(cause\)\);\n)\1\}\);$/gm, '$1$2$1})\n$1.finally(() => setLoading(false));')
    .replace(/^( *)(setError\(getErrorMessage\(cause\)\);\n)(?=\1notify\.error\()/gm, '$1$2$1setSubmitting(false);\n');
}

function repairFormReset(source) {
  return source
    .replace(/^ {2}const reset = \((.*)\) => \{\n( {4}setValues\(\{\n[\s\S]*?\n {4}\}\);\n) {2}\};\n/m, '  const reset = useCallback(($1) => {\n$2  }, []);\n')
    .replace('import { useState } from "react";', (line) =>
      /^ {2}const reset = \(.*\) => \{\n {4}setValues\(/m.test(source) ? 'import { useCallback, useState } from "react";' : line,
    );
}

function repairEditFormLoop(source) {
  if (!source.includes('}, [selected, id, form]);') || source.includes('form.control')) {
    return source;
  }
  return source
    .replace(/^( *)const form = use\w+Form\(\);\n/m, '$&$1const { reset } = form;\n')
    .replace('form.reset({', 'reset({')
    .replace('}, [selected, id, form]);', '}, [selected, id, reset]);');
}

function repairTailwindLoader(source, { packageJson }) {
  if (!packageJson.includes('"@tailwindcss/turbopack"') || source.includes('@tailwindcss/turbopack')) {
    return source;
  }
  return source.replace(
    /^(const nextConfig(?:: NextConfig)? = )\{(\s*)/m,
    `$1{
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
$2`,
  );
}

function repairAngularSearch(source) {
  const next = source.replace(
    /(search\(query: \w+\): Observable<(PaginationResult<\w+>)> \{\n) {4}let params = new HttpParams\(\)\n[\s\S]*?\n {4}return this\.http\.get<\2>\(basePath, \{ params \}\);\n/,
    (match, head, result) => `${head}    return this.http.post<${result}>(\`\${basePath}/Search\`, {
      page: query.page,
      pageSize: query.pageSize,
      searchTerm: query.search ?? null,
    });
`,
  );
  return /\bHttpParams\b(?! \})/.test(next)
    ? next
    : next.replace('import { HttpClient, HttpParams }', 'import { HttpClient }');
}

function enumMembers(enums, enumName) {
  const body = new RegExp(`enum ${enumName}\\s*\\{([^}]*)\\}`).exec(enums)?.[1] ?? '';
  return new Map([...body.matchAll(/(\w+) = (\d+)/g)].map(([, name, value]) => [name, value]));
}

function repairAngularEnums(source, { enums }) {
  return source.replace(
    /export type (\w+) = ("[^;]+");\nexport const \1Options: LookupOption\[\] = \[\n([\s\S]*?)\n\];/g,
    (block, enumName, names, options) => {
      const members = enumMembers(enums, enumName);
      const values = [...names.matchAll(/"(\w+)"/g)].map((match) => members.get(match[1]));
      if (values.some((value) => value === undefined)) {
        return block;
      }
      return `export const ${enumName}Options = [\n${options.replace(
        /value: "(\w+)"/g,
        (entry, name) => `value: ${members.get(name)}`,
      )}\n] as const;\nexport type ${enumName} = (typeof ${enumName}Options)[number]["value"];`;
    },
  ).replace(/^import type \{ LookupOption \} from "[^"]+";\n+(?![\s\S]*\bLookupOption\b)/m, '');
}

function repairAngularEnumSelect(source) {
  if (!source.includes('input<LookupOption[]>([])')) {
    return source;
  }
  return source
    .replace(/^import type \{ LookupOption \} from "[^"]+";\n/m, '\ntype EnumOption = { readonly value: number; readonly label: string };\n')
    .replace('input<LookupOption[]>([])', 'input<readonly EnumOption[]>([])')
    .replaceAll('string | null', 'number | null')
    .replace('const next = raw ? raw : null;', 'const next = raw ? Number(raw) : null;');
}

function repairAngularEnumCells(source, { manifest, sibling }) {
  const model = sibling('models', '.model.ts');
  const enums = Object.values(manifest.features ?? {})
    .flatMap((feature) => feature.fields ?? [])
    .filter((field) => field.kind === 'enum' && model.includes(`${field.enumName}Options = [\n`));
  let next = source;
  for (const { name, enumName } of enums) {
    const property = name.charAt(0).toLowerCase() + name.slice(1);
    const cell = `{{ item.${property} ?? "—" }}`;
    if (!next.includes(cell) || next.includes(`${enumName}Options`)) {
      continue;
    }
    const modelImport = /import type \{ \w+ \} from ("\.\.\/\.\.\/models\/[^"]+");/.exec(next)?.[1];
    next = ensureImport(
      next
        .replace(
          cell,
          `@for (option of ${enumName}Options; track option.value) {
                  @if (option.value === item.${property}) { {{ option.label }} }
                }`,
        )
        .replace(/export class \w+ \{\n/, (head) => `${head}  protected readonly ${enumName}Options = ${enumName}Options;\n`),
      `import { ${enumName}Options } from ${modelImport};`,
    );
  }
  return next;
}

function repairAngularStore(source) {
  if (source.includes('provideStore(')) {
    return source;
  }
  return ensureImport(
    ensureImport(
      source.replace(
        /^( *)(provideHttpClient\([^\n]*\),)\n/m,
        (match, indent, call) => `${indent}${call}\n${indent}provideStore(),\n${indent}provideEffects(),\n`,
      ),
      'import { provideStore } from "@ngrx/store";',
    ),
    'import { provideEffects } from "@ngrx/effects";',
  );
}

const usesAngular = ({ frontend }) => frontend?.enabled && frontend.library === 'angular';
const usesReact = ({ frontend }) => frontend?.enabled && frontend.library === 'react';
const usesReactTypeScript = (manifest) => usesReact(manifest) && manifest.frontend.language !== 'javascript';

const REPAIRS = [
  {
    reason: 'new pages use styles the project does not have yet',
    root: 'frontend',
    folder: 'src/styles',
    files: /^app-shell\.css$/,
    update: addMissingUiStyles,
  },
  {
    reason: 'the empty permission list did not compile',
    root: 'backend',
    folder: 'Application/Common/Authorization',
    files: /AppPermissions\.cs$/,
    update: repairPermissionRegistry,
  },
  {
    reason: 'the query repository used namespaces that do not exist',
    root: 'backend',
    applies: ({ backend }) => backend?.architecture !== 'services',
    folder: '.',
    files: /^(Application\/Abstractions\/Persistence|Infrastructure\/Persistence)\/.*QueryRepository\.cs$/,
    update: repairQueryRepositoryUsings,
  },
  {
    reason: 'the SQL text did not compile',
    root: 'backend',
    applies: ({ backend }) => backend?.database !== 'sqlserver',
    folder: 'Infrastructure/Persistence/Repositories',
    files: /QueryRepository\.cs$/,
    update: repairQuotedIdentifiers,
  },
  {
    reason: 'Dapper could not read identifiers and dates from this database',
    root: 'backend',
    applies: ({ backend }) => backend?.database !== 'sqlserver',
    folder: 'Infrastructure/Persistence',
    files: /^DbConnectionFactory\.cs$/,
    update: repairConnectionFactory,
  },
  {
    reason: 'the enum namespace was not imported',
    root: 'backend',
    folder: 'Web',
    files: /\.cs$/,
    update: repairEnumUsings,
  },
  {
    reason: 'the pages did not match the application layer',
    root: 'backend',
    folder: 'Web',
    files: /\.cs$/,
    update: repairWebPages,
  },
  {
    reason: 'saving the edit form cleared a related record',
    root: 'backend',
    folder: 'Web',
    files: /\.(cs|cshtml)$/,
    update: keepUneditedLinks,
  },
  {
    reason: 'new records could not be saved because this database does not generate RowVersion',
    root: 'backend',
    applies: ({ backend }) => backend?.database !== 'sqlserver',
    folder: 'Infrastructure/Persistence',
    files: /^ApplicationDbContext\.cs$/,
    update: repairRowVersion,
  },
  {
    reason: 'the file was not valid JavaScript',
    root: 'frontend',
    applies: (manifest) => usesReact(manifest) && manifest.frontend.language === 'javascript',
    folder: 'src',
    files: /\.jsx?$/,
    update: repairGeneratedJavaScript,
  },
  {
    reason: 'the Next.js build does not allow the Redux store to be created while prerendering',
    root: 'frontend',
    applies: (manifest) => usesReact(manifest) && manifest.frontend.framework === 'next' && manifest.frontend.state === 'redux',
    folder: '.',
    files: /^next\.config\.\w+$/,
    update: (source) => source.replace(/^ *(?:cacheComponents|partialPrefetching): true,\n/gm, ''),
  },
  {
    reason: 'Tailwind styles were never generated',
    root: 'frontend',
    applies: (manifest) => usesReact(manifest) && manifest.frontend.framework === 'next',
    folder: '.',
    files: /^next\.config\.\w+$/,
    update: repairTailwindLoader,
  },
  {
    reason: 'the fetch client did not support session refresh',
    root: 'frontend',
    applies: usesReact,
    folder: 'src/lib/api',
    files: /^api-client\.[jt]s$/,
    update: repairFetchClient,
  },
  {
    reason: 'the sign-in pages have no description',
    root: 'frontend',
    applies: usesReact,
    folder: 'src/shared/components/auth',
    files: /^AuthFrame\.[jt]sx$/,
    update: repairAuthFrame,
  },
  {
    reason: 'the loading state never ended',
    root: 'frontend',
    applies: usesReact,
    folder: 'src/modules',
    files: /\/hooks\/use\w+Controller\.[jt]s$/,
    update: repairLocalStateFlags,
  },
  {
    reason: 'the edit form reset itself while typing',
    root: 'frontend',
    applies: (manifest) => usesReact(manifest) && manifest.frontend.forms === 'none',
    folder: 'src/modules',
    files: /\/hooks\/use\w+Form\.[jt]s$/,
    update: repairFormReset,
  },
  {
    reason: 'the edit form reset itself while typing',
    root: 'frontend',
    applies: (manifest) => usesReact(manifest) && manifest.frontend.forms === 'none',
    folder: 'src/modules',
    files: /\/pages\/Edit\w+Page\.[jt]sx$/,
    update: repairEditFormLoop,
  },
  {
    reason: 'unused imports stopped the TypeScript build',
    root: 'frontend',
    applies: usesReactTypeScript,
    folder: 'src/modules',
    files: /\/hooks\/use\w+Controller\.ts$/,
    update: removeUnusedTypeImports,
  },
  {
    reason: 'optional fields did not match the request type',
    root: 'frontend',
    applies: usesReactTypeScript,
    folder: 'src/modules',
    files: /\/schemas\/\w+\.schema\.ts$/,
    update: repairOptionalSchemaFields,
  },
  {
    reason: 'an empty optional number could not be submitted',
    root: 'frontend',
    applies: usesReactTypeScript,
    folder: 'src/modules',
    files: /\/components\/\w+Form\.tsx$/,
    update: repairOptionalNumberInputs,
  },
  {
    reason: 'the list called a search address the API does not have',
    root: 'frontend',
    applies: usesAngular,
    folder: 'src/app/features',
    files: /\/services\/[\w-]+\.service\.ts$/,
    update: repairAngularSearch,
  },
  {
    reason: 'enum values were sent as text while the API expects numbers',
    root: 'frontend',
    applies: usesAngular,
    folder: 'src/app/features',
    files: /\/models\/[\w-]+\.model\.ts$/,
    update: repairAngularEnums,
  },
  {
    reason: 'enum values were sent as text while the API expects numbers',
    root: 'frontend',
    applies: usesAngular,
    folder: 'src/app/shared/components/forms',
    files: /^enum-select\.component\.ts$/,
    update: repairAngularEnumSelect,
  },
  {
    reason: 'enum values are shown by their label',
    root: 'frontend',
    applies: usesAngular,
    folder: 'src/app/features',
    files: /\/components\/.*-table\.component\.ts$/,
    update: repairAngularEnumCells,
  },
];

async function listFiles(directory) {
  if (!(await pathExists(directory))) {
    return [];
  }
  return (await fs.readdir(directory, { recursive: true }))
    .map(toPortablePath)
    .filter((file) => /\.\w+$/.test(file) && !/(^|\/)(bin|obj|node_modules)\//.test(file));
}

async function readAll(directory) {
  const files = await listFiles(directory);
  return (await Promise.all(files.map((file) => fs.readFile(path.join(directory, file), 'utf8')))).join('\n');
}

async function uneditedLinks(backendDir, manifest) {
  if (!backendDir || !(await pathExists(path.join(backendDir, 'Web')))) {
    return [];
  }
  const requests = await readAll(path.join(backendDir, 'Application'));
  return Object.values(manifest.features ?? {}).map(({ entity, plural }) => {
    const request = new RegExp(`record Update${entity}(?:Command|Dto)\\b[\\s\\S]*?\\n\\}`).exec(requests)?.[0] ?? '';
    return { entity, plural, names: [...request.matchAll(/public Guid\? (\w+Id) \{/g)].map((match) => match[1]) };
  });
}

async function planFileRepairs(projectRoot, manifest) {
  const roots = {
    backend: getBackendDirectory(projectRoot, manifest),
    frontend: getFrontendDirectory(projectRoot, manifest),
  };
  const enums = roots.backend ? await readAll(path.join(roots.backend, 'Domain', 'Enums')) : '';
  const links = await uneditedLinks(roots.backend, manifest);
  const packageFile = roots.frontend && path.join(roots.frontend, 'package.json');
  const packageJson = packageFile && (await pathExists(packageFile)) ? await fs.readFile(packageFile, 'utf8') : '';
  const pending = new Map();
  const read = async (file) => pending.get(file)?.contents ?? (await fs.readFile(file, 'utf8'));

  for (const repair of REPAIRS) {
    if (!roots[repair.root] || (repair.applies && !repair.applies(manifest))) {
      continue;
    }
    const directory = path.join(roots[repair.root], repair.folder);
    const available = repair.folder === '.' && repair.root === 'frontend' ? await fs.readdir(directory) : await listFiles(directory);
    for (const relative of available.filter((file) => repair.files.test(file))) {
      const file = path.join(directory, relative);
      const featureFolder = relative.split('/')[0];
      const siblings = new Map();
      for (const other of available.filter((entry) => entry.startsWith(`${featureFolder}/`))) {
        if (/^[^/]+\/(schemas|models)\//.test(other)) {
          siblings.set(other, (await read(path.join(directory, other))).replaceAll('\r\n', '\n'));
        }
      }
      const sibling = (folder, suffix) =>
        [...siblings].find(([name]) => name.includes(`/${folder}/`) && name.endsWith(suffix))?.[1] ?? '';
      const source = await read(file);
      const contents = preserveSourceFormat((text) => repair.update(text, { manifest, enums, links, sibling, file: relative, files: available, packageJson }))(source);
      if (contents !== source) {
        const previous = pending.get(file)?.reasons ?? [];
        pending.set(file, { contents, reasons: [...previous, repair.reason] });
      }
    }
  }

  return [...pending].map(([file, { contents, reasons }]) => ({
    file,
    relativePath: toPortablePath(path.relative(projectRoot, file)),
    contents,
    reason: [...new Set(reasons)].join('; '),
  }));
}

async function usesUndeclaredNgRx(projectRoot, manifest) {
  if (!usesAngular(manifest) || manifest.frontend.state === 'ngrx') {
    return false;
  }
  const client = getFrontendDirectory(projectRoot, manifest);
  return /from "@ngrx\/store"/.test(await readAll(path.join(client, 'src', 'app', 'features')));
}

export async function planLegacyRepairs(projectRoot, manifest) {
  const repairs = await planFileRepairs(projectRoot, manifest);
  const factory = repairs.find(({ file }) => path.basename(file) === 'DbConnectionFactory.cs');
  if (factory) {
    const { className, contents } = dapperTypeHandlers(manifest.backend.database, manifest.projectName);
    const file = path.join(path.dirname(factory.file), `${className}.cs`);
    repairs.push({
      file,
      relativePath: toPortablePath(path.relative(projectRoot, file)),
      contents,
      reason: 'added for Dapper',
    });
  }
  const addsNgRx = await usesUndeclaredNgRx(projectRoot, manifest);
  if (addsNgRx) {
    const file = path.join(getFrontendDirectory(projectRoot, manifest), 'src', 'app', 'app.config.ts');
    const source = await fs.readFile(file, 'utf8');
    repairs.push({
      file,
      relativePath: toPortablePath(path.relative(projectRoot, file)),
      contents: preserveSourceFormat(repairAngularStore)(source),
      reason: 'features use NgRx, but the store was never installed or provided',
    });
    manifest.frontend.state = 'ngrx';
  }
  return { repairs, addsNgRx };
}

export async function applyLegacyRepairs(projectRoot, manifest, currentVersion) {
  const { repairs, addsNgRx } = await planLegacyRepairs(projectRoot, manifest);
  for (const { file, contents } of repairs) {
    await writeFile(file, contents);
  }
  if (addsNgRx) {
    installNpmPackages(manifest.packageManager ?? 'npm', ANGULAR_STATE_PACKAGES, {
      cwd: getFrontendDirectory(projectRoot, manifest),
      step: 'Install NgRx',
    });
  }
  const backendDir = getBackendDirectory(projectRoot, manifest);
  if (backendDir) {
    if (await pathExists(path.join(backendDir, 'Infrastructure', 'Localization', 'CurrentLanguageContext.cs'))) {
      await ensureInfrastructureFrameworkReference(backendDir);
    }
    if (manifest.backend?.orm !== 'dapper') {
      await ensureStartupDesignPackage(backendDir, manifest);
    }
  }
  manifest.generatorVersion = currentVersion;
  await writeManifest(projectRoot, manifest);
  if (repairs.length > 0) {
    logger.info(`Repaired files generated by an older version:\n${describeRepairs(repairs)}`);
  }
}

export function describeRepairs(repairs) {
  return repairs.map(({ relativePath, reason }) => `  - ${relativePath}: ${reason}`).join('\n');
}
