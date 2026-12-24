const BOM = '\uFEFF';

/**
 * Wrap a source mutation so a leading byte order mark (Visual Studio writes one) stays
 * at the start of the file instead of ending up after an inserted using directive,
 * where the C# compiler rejects it.
 *
 * @param {(source: string) => string} update
 * @returns {(source: string) => string}
 */
export function preserveBom(update) {
  return (source) => {
    const text = source ?? '';
    if (!text.startsWith(BOM)) {
      return update(text);
    }
    return `${BOM}${update(text.slice(1))}`;
  };
}

/**
 * Insert a using directive at the top of a top-level-statement file such as Program.cs.
 *
 * @param {string} source
 * @param {string} usingLine
 */
export function prependUsing(source, usingLine) {
  return source.includes(usingLine) ? source : `${usingLine}\n${source}`;
}

/**
 * Insert an endpoint mapping before `app.Run();`.
 *
 * @param {string} source
 * @param {string} mapLine
 */
export function insertBeforeRun(source, mapLine) {
  if (source.includes(mapLine)) {
    return source;
  }
  return source.replace(/^([ \t]*)(?:await[ \t]+)?app\.Run(?:Async)?\(/m, `$1${mapLine}\n$&`);
}
