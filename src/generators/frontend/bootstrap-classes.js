/**
 * Generated pages are written once with utility classes. Projects styled with
 * Bootstrap get the same markup with every class list translated here, so there
 * is a single set of templates and a single place that knows both vocabularies.
 */

/** Spacing steps: the utility scale mapped to the nearest Bootstrap step. */
const SPACING = {
  '0.5': 1, 1: 1, '1.5': 2, 2: 2, 3: 2, 4: 3, 5: 4, 6: 4, 8: 5, 10: 5, 16: 5,
};
const SPACING_PREFIXES = {
  p: 'p', px: 'px', py: 'py', pb: 'pb', pl: 'ps', mr: 'me', mt: 'mt', mb: 'mb', my: 'my', gap: 'gap',
};

/** An empty value means Bootstrap already looks that way without a class. */
const TOKENS = {
  flex: 'd-flex',
  'inline-flex': 'd-inline-flex',
  'inline-block': 'd-inline-block',
  block: 'd-block',
  relative: 'position-relative',
  absolute: 'position-absolute',
  fixed: 'position-fixed',
  'inset-0': 'top-0 bottom-0 start-0 end-0',
  'right-0': 'end-0',
  'top-4': 'top-0 mt-3',
  'right-4': 'end-0 me-3',
  '-right-0.5': 'start-100 translate-middle',
  '-top-0.5': 'top-0',
  'flex-1': 'flex-grow-1',
  'flex-col': 'flex-column',
  'items-center': 'align-items-center',
  'items-start': 'align-items-start',
  'items-end': 'align-items-end',
  'justify-between': 'justify-content-between',
  'justify-center': 'justify-content-center',
  'justify-end': 'justify-content-end',
  'w-full': 'w-100',
  'h-full': 'h-100',
  'min-w-full': 'w-100',
  'min-h-screen': '',
  'object-cover': 'object-fit-cover',
  'text-xs': 'small',
  'text-sm': 'small',
  'text-base': '',
  'text-lg': 'fs-5',
  'text-xl': 'fs-5',
  'text-2xl': 'fs-4',
  'text-3xl': 'fs-2',
  'text-4xl': 'fs-1',
  'text-left': 'text-start',
  'text-right': 'text-end',
  'font-medium': 'fw-medium',
  'font-semibold': 'fw-semibold',
  uppercase: 'text-uppercase',
  'tracking-wide': '',
  truncate: 'text-truncate',
  underline: 'text-decoration-underline',
  'sr-only': 'visually-hidden',
  'text-zinc-900': '',
  'text-zinc-800': '',
  'text-zinc-700': '',
  'text-zinc-600': 'text-secondary',
  'text-zinc-500': 'text-secondary',
  'text-red-600': 'text-danger',
  'text-red-700': 'text-danger',
  'text-green-700': 'text-success',
  'bg-zinc-50': 'bg-light',
  'bg-zinc-100': 'bg-light',
  'bg-zinc-900': 'bg-dark',
  'bg-red-50': 'bg-danger-subtle',
  'bg-red-600': 'bg-danger',
  'bg-black/40': 'bg-dark bg-opacity-50',
  'rounded-md': 'rounded',
  'rounded-full': 'rounded-pill',
  'border-b': 'border-bottom',
  'border-l-2': 'border-start border-2',
  'border-zinc-100': '',
  'border-zinc-200': '',
  'border-zinc-300': '',
  'border-zinc-900': '',
  'border-red-200': 'border-danger-subtle',
  'cursor-pointer': '',
  'list-disc': '',
  'list-decimal': '',
  'animate-pulse': '',
  'prose-zinc': '',
  'max-w-none': '',
  // Shapes Bootstrap has no utility for; defined in BOOTSTRAP_STYLESHEET.
  'border-dashed': 'ui-dashed',
  'whitespace-pre-wrap': 'ui-pre-wrap',
  'divide-y': 'ui-divided',
  'divide-zinc-100': '',
  'divide-zinc-200': '',
};

/** Values without a Bootstrap utility, as `ui-` classes of the project stylesheet. */
const SIZES = {
  'h-5': 'height: 1.25rem',
  'h-8': 'height: 2rem',
  'h-20': 'height: 5rem',
  'h-24': 'height: 6rem',
  'h-32': 'height: 8rem',
  'w-5': 'width: 1.25rem',
  'w-8': 'width: 2rem',
  'w-20': 'width: 5rem',
  'w-32': 'width: 8rem',
  'w-80': 'width: 20rem',
  'max-h-96': 'max-height: 24rem',
  'max-w-md': 'max-width: 28rem',
  'max-w-xl': 'max-width: 36rem',
  'max-w-2xl': 'max-width: 42rem',
  'max-w-3xl': 'max-width: 48rem',
  'max-w-4xl': 'max-width: 56rem',
  'max-w-5xl': 'max-width: 64rem',
  'max-w-6xl': 'max-width: 72rem',
  'min-w-[1.25rem]': 'min-width: 1.25rem',
  'min-w-[16rem]': 'min-width: 16rem',
  'min-h-[160px]': 'min-height: 160px',
  'z-50': 'z-index: 50',
};
const sizeClass = (token) => `ui-${token.replace(/[[\]]/g, '').replace('.', '-')}`;

/** Styles that accompany the translated classes; written once per project. */
export const BOOTSTRAP_STYLESHEET = `@import "bootstrap/dist/css/bootstrap.min.css";

body {
  margin: 0;
  color: var(--ui-ink);
  background: var(--ui-bg);
  font-family: var(--ui-font);
}

/* Links follow the surrounding text, as in the application shell. */
a {
  color: inherit;
  text-decoration: none;
}

.ui-dashed {
  border-style: dashed !important;
}

.ui-pre-wrap {
  white-space: pre-wrap;
}

.ui-divided > * + * {
  border-top: 1px solid var(--bs-border-color);
}

${Object.entries(SIZES)
  .map(([token, rule]) => `.${sizeClass(token)} {\n  ${rule};\n}`)
  .join('\n\n')}
`;

/**
 * @param {string} token
 * @returns {string}
 */
function translateToken(token) {
  if (Object.hasOwn(TOKENS, token)) {
    return TOKENS[token];
  }
  if (Object.hasOwn(SIZES, token)) {
    return sizeClass(token);
  }
  // State and part variants are built into the Bootstrap components.
  if (/^(?:hover|disabled|file|last):/.test(token)) {
    return '';
  }
  const spacing = /^(p|px|py|pb|pl|mr|mt|mb|my|gap)-([\d.]+)$/.exec(token);
  if (spacing && Object.hasOwn(SPACING, spacing[2])) {
    return `${SPACING_PREFIXES[spacing[1]]}-${SPACING[spacing[2]]}`;
  }
  return token;
}

const LAYOUT = /^(?:w-(?!4$)|m[tby]-|mx-auto$|max-w-)/;

/**
 * Class lists that describe a component become that component. The result still
 * goes through `translateToken`, so layout utilities are simply passed on.
 *
 * @param {string[]} tokens
 * @param {string} tag
 * @returns {string[] | null}
 */
function componentClasses(tokens, tag) {
  const has = (/** @type {string} */ token) => tokens.includes(token);
  const layout = tokens.filter((token) => LAYOUT.test(token));

  switch (tag) {
    case 'table':
      return ['table', 'table-hover', 'align-middle', 'mb-0'];
    case 'thead':
      return ['table-light'];
    case 'tbody':
      return [];
    case 'th':
    case 'td':
      return tokens.filter((token) => token === 'text-right');
    case 'select':
      return ['form-select'];
    case 'textarea':
      return ['form-control'];
    case 'input':
      if (has('sr-only')) {
        return ['btn-check'];
      }
      return has('h-4') ? ['form-check-input', 'm-0'] : ['form-control'];
    default:
  }

  const isAction =
    /^(?:button|a|Link|AppLink)$/.test(tag) || (tag === 'label' && has('cursor-pointer'));
  if (!isAction) {
    return null;
  }
  const small = has('py-1.5') ? ['btn-sm'] : [];
  if (tokens.some((token) => token.startsWith('px-'))) {
    if (has('bg-zinc-900')) {
      return ['btn', 'btn-dark', ...small, ...layout];
    }
    if (has('bg-red-600')) {
      return ['btn', 'btn-danger', ...small, ...layout];
    }
    if (has('border')) {
      return ['btn', 'btn-outline-secondary', ...small, ...layout];
    }
  }
  if (tag !== 'button') {
    return null;
  }
  if (has('rounded-full')) {
    return ['btn', 'btn-light', 'position-relative', 'rounded-circle'];
  }
  if (has('underline')) {
    const danger = tokens.some((token) => token.startsWith('text-red-'));
    return ['btn', 'btn-link', 'btn-sm', 'p-0', danger ? 'link-danger' : 'link-dark', ...layout];
  }
  return has('text-left') ? ['btn', 'text-start', 'p-0', ...layout] : null;
}

/**
 * Translate one class list for the element it is on.
 * @param {string} classes
 * @param {string} [tag]
 */
export function toBootstrapClassList(classes, tag = '') {
  const tokens = classes.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.every((token) => token.startsWith('ui-'))) {
    return classes;
  }

  const has = (/** @type {string} */ token) => tokens.includes(token);

  // Bootstrap lays grids out with rows, whose gutters replace the gap.
  const columns = tokens.map((token) => /^sm:grid-cols-(\d)$/.exec(token)).find(Boolean);
  const list = /^[uo]l$/.test(tag) && !has('list-disc') && !has('list-decimal') ? ['list-unstyled', 'mb-0'] : [];
  const source = columns
    ? [
        'row',
        'row-cols-1',
        `row-cols-sm-${columns[1]}`,
        'g-3',
        ...tokens.filter((token) => !/^(?:grid|sm:grid-cols-\d|gap-\d+)$/.test(token)),
      ]
    : (componentClasses(tokens, tag) ?? tokens);

  const translated = [...list, ...source].flatMap((token) => translateToken(token).split(' ')).filter(Boolean);
  return [...new Set(translated)].join(' ');
}

/**
 * End of the `{...}` expression that starts at `open`, skipping strings.
 * @param {string} source
 * @param {number} open
 */
function expressionEnd(source, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '"' || char === "'") {
      const close = source.indexOf(char, index + 1);
      if (close === -1) {
        return source.length;
      }
      index = close;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
  }
  return source.length;
}

/**
 * Name of the element whose opening tag contains `index`.
 * @param {string} source
 * @param {number} index
 */
function enclosingTag(source, index) {
  const before = source.slice(Math.max(0, index - 2000), index);
  const tags = [...before.matchAll(/<([A-Za-z][\w-]*)/g)];
  return tags.length > 0 ? tags[tags.length - 1][1] : '';
}

/**
 * Translate every class list of a JSX source or an Angular inline template.
 * @param {string} source
 */
export function toBootstrapSource(source) {
  const attribute = /(?:\bclassName=|(?<![\w-])class=|\[class\]=|(?<![\w-])class: )(?=["{])/g;
  let output = '';
  let position = 0;

  for (let match = attribute.exec(source); match; match = attribute.exec(source)) {
    const start = match.index + match[0].length;
    const end =
      source[start] === '{'
        ? expressionEnd(source, start)
        : source.indexOf('"', start + 1) + 1;
    const value = source.slice(start, end);
    const tag = enclosingTag(source, match.index);
    const translate = (/** @type {string} */ list) => toBootstrapClassList(list, tag);

    let translated;
    if (match[0] === '[class]=') {
      translated = value.replace(/'([^']*)'/g, (_, list) => `'${translate(list)}'`);
    } else if (value.startsWith('{')) {
      translated = value.replace(/"([^"]*)"/g, (_, list) => `"${translate(list)}"`);
    } else {
      translated = `"${translate(value.slice(1, -1))}"`;
    }

    output += source.slice(position, start) + translated;
    position = end;
    attribute.lastIndex = end;
  }
  return output + source.slice(position);
}

/**
 * Translate planned frontend sources when the project is styled with Bootstrap.
 *
 * @template {{ relativePath: string, contents: string }} T
 * @param {T[]} files
 * @param {string | null | undefined} styling
 * @returns {T[]}
 */
export function applyBootstrapClasses(files, styling) {
  if (styling !== 'bootstrap') {
    return files;
  }
  return files.map((file) =>
    /\.(?:tsx|jsx|ts)$/.test(file.relativePath)
      ? { ...file, contents: toBootstrapSource(file.contents) }
      : file,
  );
}
