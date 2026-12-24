import { transform } from 'sucrase';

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
  return output.trim() ? output : 'export {};\n';
}

function removeErasedLines(original, converted) {
  const before = original.split('\n');
  const after = converted.split('\n');
  if (before.length !== after.length) {
    return converted;
  }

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
      lines[lines.length - 1] += trimmed.trimStart();
    } else {
      lines.push(trimmed);
    }
    removedSinceLastLine = false;
  });

  return lines.join('\n').replace(/\n{2,}$/, '\n');
}

export function toJavaScriptFileName(filePath) {
  if (filePath.endsWith('.tsx')) {
    return `${filePath.slice(0, -4)}.jsx`;
  }
  if (filePath.endsWith('.ts') && !filePath.endsWith('.d.ts')) {
    return `${filePath.slice(0, -3)}.js`;
  }
  return filePath;
}

export function toJavaScriptFile(file) {
  return {
    ...file,
    relativePath: toJavaScriptFileName(file.relativePath),
    contents: convertTypeScriptToJavaScript(file.contents),
  };
}
