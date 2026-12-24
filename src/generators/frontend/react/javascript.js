import { transform } from 'sucrase';

/**
 * Convert TypeScript/TSX source into plain JavaScript/JSX.
 *
 * Types are erased by a real parser, JSX and modern syntax are left untouched,
 * and imports that were only used as types are removed. The conversion is
 * idempotent, so JavaScript input passes through unchanged.
 *
 * @param {string} source
 * @returns {string}
 */
export function convertTypeScriptToJavaScript(source) {
  if (!source.trim()) {
    return source;
  }

  const input = source.replace(/\r\n/g, '\n');
  const { code } = transform(input, {
    transforms: ['typescript', 'jsx'],
    jsxRuntime: 'preserve',
    disableESTransforms: true,
  });

  const output = removeErasedLines(input, code);
  // Type-only modules still have to be valid ES modules.
  return output.trim() ? output : 'export {};\n';
}

/**
 * The transform keeps every line in place and leaves blank lines where types
 * used to be. Lines are compared with the original so that only lines emptied
 * by the transform are dropped; blank lines that belong to the source (for
 * example inside template literals) are preserved.
 *
 * @param {string} original
 * @param {string} converted
 */
function removeErasedLines(original, converted) {
  const before = original.split('\n');
  const after = converted.split('\n');
  if (before.length !== after.length) {
    return converted;
  }

  /** @type {string[]} */
  const lines = [];
  let removedSinceLastLine = false;

  after.forEach((line, index) => {
    if (line === before[index]) {
      const isLastLine = index === after.length - 1;
      const previousIsBlank = lines.length === 0 || lines[lines.length - 1].trim() === '';
      if (removedSinceLastLine && line.trim() === '' && previousIsBlank && !isLastLine) {
        return;
      }
      lines.push(line);
      removedSinceLastLine = false;
      return;
    }

    const trimmed = line.trimEnd();
    if (trimmed.trim() === '' || trimmed.trim() === ';') {
      removedSinceLastLine = true;
      return;
    }
    if (removedSinceLastLine && trimmed.trimStart().startsWith('(') && lines.length > 0) {
      // Multi-line type arguments: keep the call on the line of its callee.
      lines[lines.length - 1] += trimmed.trimStart();
    } else {
      lines.push(trimmed);
    }
    removedSinceLastLine = false;
  });

  // Erased declarations at the end of a file leave their separator behind.
  return lines.join('\n').replace(/\n{2,}$/, '\n');
}

/**
 * @param {string} filePath
 */
export function toJavaScriptFileName(filePath) {
  if (filePath.endsWith('.tsx')) {
    return `${filePath.slice(0, -4)}.jsx`;
  }
  if (filePath.endsWith('.ts') && !filePath.endsWith('.d.ts')) {
    return `${filePath.slice(0, -3)}.js`;
  }
  return filePath;
}
