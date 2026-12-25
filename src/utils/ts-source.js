export function ensureImport(content, importLine) {
  if (content.includes(importLine)) {
    return content;
  }

  const lines = content.split('\n');
  const firstImport = lines.findIndex((line) => /^import\s/.test(line));
  if (firstImport !== -1) {
    lines.splice(firstImport, 0, importLine);
    return lines.join('\n');
  }

  const headerEnd = /^\/\//.test(content) ? content.indexOf('\n\n') : -1;
  return headerEnd === -1
    ? `${importLine}\n\n${content.trimStart()}`
    : `${content.slice(0, headerEnd)}\n\n${importLine}${content.slice(headerEnd)}`;
}

export function ensureObjectEntry(content, objectName, entryLine) {
  const emptyPattern = new RegExp(`export const ${objectName} = \\{\\};`);
  if (emptyPattern.test(content)) {
    return content.replace(
      emptyPattern,
      `export const ${objectName} = {\n${entryLine}\n};`,
    );
  }

  const filledPattern = new RegExp(
    `(export const ${objectName} = \\{)([\\s\\S]*?)(\\n\\};)`,
  );
  return content.replace(filledPattern, (match, open, inner, close) => {
    const body = inner.replace(/\s+$/, '');
    return `${open}${body}\n${entryLine}${close}`;
  });
}
