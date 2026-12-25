import { registerPage } from '../feature-generator/frontend/react/vite-feature.generator.js';
import { reactDashboardNavUpdate } from '../feature-generator/frontend/react/react-registries.js';
import { convertTypeScriptToJavaScript } from '../generators/frontend/react/javascript.js';

const JSON_HEADERS = '{\n    "Content-Type": "application/json",\n  }';

const LOST_VALUES = {
  headers: JSON_HEADERS,
  withCredentials: 'true',
  pageSize: '20',
  icon: 'Boxes',
  resolve: 'null',
  open: 'false',
  selected: 'null',
  pagination: 'null',
  error: 'null',
  isLoading: 'false',
  isSubmitting: 'false',
  rowVersion: 'selected.rowVersion',
  lng: 'initialLocale',
  ar: '{ translation: ar }',
  interpolation: '{\n    escapeValue: false,\n  }',
  currentPage: 'input.currentPage',
  totalCount: 'input.totalCount',
  meta: 'input.meta ?? null',
  hasPreviousPage: 'input.hasPreviousPage ?? input.currentPage > 1',
};

const EXACT_REPAIRS = [
  ['description, icon= Inbox,', 'description,\n  icon: Icon = Inbox,'],
  ['items, pagination=== undefined ? state.pagination : pagination, isLoading,', 'items,\n      pagination: pagination === undefined ? state.pagination : pagination,\n      isLoading: false,'],
  ['set({ selected, isLoading, error: null })', 'set({ selected, isLoading: false, error: null })'],
  ['set(isLoading ? { isLoading, error: null } )', 'set(isLoading ? { isLoading, error: null } : { isLoading })'],
  ['set({ error, isLoading, isSubmitting: false })', 'set({ error, isLoading: false, isSubmitting: false })'],
  [', selected=== id ? null : state.selected, isSubmitting,', ',\n      selected: state.selected?.id === id ? null : state.selected,\n      isSubmitting: false,'],
  ['typed API client — generated"', 'typed API client — generated as a coherent application instead of a starter screen."'],
  ['foundation. Generate features\n', 'foundation. Generate features as your domain grows.\n'],
  ['({ ...current, open, resolve: null })', '({ ...current, open: false, resolve: null })'],
  ['...init, headers,', '...init,\n    headers: {\n      "Content-Type": "application/json",\n      Accept: "application/json",\n      ...init?.headers,\n    },'],
];

function lostFieldDefault(name, fields) {
  const field = fields.find((entry) => entry.name.charAt(0).toLowerCase() + entry.name.slice(1) === name);
  if (!field) {
    return name.endsWith('Ids') ? '[]' : 'null';
  }
  if (field.kind === 'boolean') {
    return 'false';
  }
  return field.kind === 'enum' && field.required ? '1' : 'null';
}

function restoreFormDefaults(source, fields) {
  return source.replace(/const defaultValues= \{\n[\s\S]*?\n\};/, (block) =>
    restoreEntries(block, (name) => lostFieldDefault(name, fields)),
  );
}

function restoreEntries(source, valueOf) {
  return source
    .split('\n')
    .map((line) => {
      if (!/^\s*[^/\s].*, \w+,$/.test(line) || /^\s*(import|export|const|let)\b/.test(line)) {
        return line;
      }
      const indent = /^\s*/.exec(line)[0];
      const [first, ...names] = line.slice(indent.length, -1).split(/, (?=\w+(?:,|$))/);
      const values = names.map((name) => [name, valueOf(name, first)]);
      return values.some(([, value]) => value === undefined)
        ? line
        : [`${first},`, ...values.map(([name, value]) => `${name}: ${value},`)].map((entry) => `${indent}${entry}`).join('\n');
    })
    .join('\n');
}

function restoreBarrelNames(source) {
  return source.replace(/^export \{ default\} from "(\.\/[^"]+)";$/gm, (line, target) => {
    const name = target.split('/').at(-1);
    const slice = /^(\w+)\.slice$/.exec(name)?.[1];
    return `export { default as ${slice ? `${slice}Reducer` : name} } from "${target}";`;
  });
}

function restorePublicRoutes(source) {
  const list = /list: "\/dashboard(\/[^"]+)"/.exec(source)?.[1];
  return list
    ? source.replace(/^( *)\}, public,$/m, (line, indent) =>
        [`},`, 'public: {', `  list: "${list}",`, `  detail: (id) => \`${list}/\${id}\`,`, '},'].map((entry) => `${indent}${entry}`).join('\n'),
      )
    : source;
}

function featureFolders(manifest, files) {
  return Object.entries(manifest.features ?? {}).flatMap(([navKey, { entity, plural, surface = [] }]) => {
    const page = files.find((file) => new RegExp(`^modules/[^/]+/pages/${plural}(Public)?Page\\.jsx$`).test(file));
    return page ? [{ navKey, entity, plural, surface, folder: page.split('/')[1] }] : [];
  });
}

function restoreRoutes(source, features, files) {
  if (!source.includes('generatedWebsiteRoutes= [')) {
    return source;
  }
  return features.reduce(
    (text, { entity, plural, folder }) =>
      [
        ['generatedDashboardRoutes', `/dashboard/${folder}`, `${plural}Page`],
        ['generatedDashboardRoutes', `/dashboard/${folder}/create`, `Create${entity}Page`],
        ['generatedDashboardRoutes', `/dashboard/${folder}/:id/edit`, `Edit${entity}Page`],
        ['generatedWebsiteRoutes', `/${folder}`, `${plural}PublicPage`],
      ]
        .filter(([, , component]) => files.includes(`modules/${folder}/pages/${component}.jsx`))
        .reduce(
          (contents, [array, path, component]) =>
            registerPage(contents, array, { component, from: `@/modules/${folder}/pages/${component}`, path }),
          text,
        ),
    source.replace(/^(export const \w+)= \[/gm, '$1 = ['),
  );
}

function restoreNavigation(source, features) {
  if (!source.includes('generatedDashboardNav= [')) {
    return source;
  }
  return features
    .filter(({ surface }) => surface.includes('dashboard'))
    .reduce(
      (text, { navKey, plural, folder }) => reactDashboardNavUpdate({ navKey, label: plural, href: `/dashboard/${folder}` })(text),
      source.replace('generatedDashboardNav= [', 'generatedDashboardNav = ['),
    );
}

export function repairGeneratedJavaScript(source, { file, manifest, files = [] }) {
  const moduleFolder = /^modules\/([^/]+)\//.exec(file)?.[1];
  const feature = manifest.features?.[moduleFolder];
  let text = source;

  for (const [broken, fixed] of EXACT_REPAIRS) {
    text = text.replaceAll(broken, fixed);
  }
  text = restorePublicRoutes(restoreBarrelNames(restoreFormDefaults(text, feature?.fields ?? [])));
  if (/^modules\/[^/]+\/hooks\//.test(file)) {
    text = text
      .replace(/^( *)(resolver: [^\n]+\)), defaultValues,$/m, '$1$2,\n$1defaultValues: {\n$1  ...defaultValues,\n$1  ...initialValues,\n$1},')
      .replace(/^export \{ defaultValues\};$/m, () => `export { defaultValues as ${feature ? feature.entity.charAt(0).toLowerCase() + feature.entity.slice(1) : 'form'}FormDefaults };`);
  } else {
    text = text.replace(/^( *)(resolver: [^\n]+\)), defaultValues,$/m, '$1$2,\n$1defaultValues: {\n$1  name: "",\n$1  description: "",\n$1},');
  }
  const entity = /export const \{ clear(\w+)Error\b/.exec(text)?.[1];
  text = text.replace(/^( *)initialState, reducers,$/m, (line, indent) =>
    ['initialState,', 'reducers: {', `  clear${entity}Error(state) {`, '    state.error = null;', '  },'].map((entry) => `${indent}${entry}`).join('\n'),
  );
  text = restoreEntries(text, (name, first) => {
    if (/^\w+: selected\.\w+$/.test(first)) {
      return `selected.${name}`;
    }
    if (/^\w+: \w+Reducer$/.test(first)) {
      return `${name}Reducer`;
    }
    return LOST_VALUES[name];
  });
  if (/generated-(routes|dashboard-nav)\.jsx?$/.test(file)) {
    const features = featureFolders(manifest, files);
    text = restoreNavigation(restoreRoutes(text, features, files), features);
  }

  const converted = convertTypeScriptToJavaScript(text);
  return converted.replace(/\s/g, '') === source.replace(/\s/g, '') ? source : converted;
}
