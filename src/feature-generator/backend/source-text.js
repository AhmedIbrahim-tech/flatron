const BOM = '\uFEFF';

export function preserveBom(update) {
  return (source) => {
    const text = source ?? '';
    if (!text.startsWith(BOM)) {
      return update(text);
    }
    return `${BOM}${update(text.slice(1))}`;
  };
}

export function prependUsing(source, usingLine) {
  return source.includes(usingLine) ? source : `${usingLine}\n${source}`;
}

export function insertBeforeRun(source, mapLine) {
  if (source.includes(mapLine)) {
    return source;
  }
  return source.replace(/^([ \t]*)(?:await[ \t]+)?app\.Run(?:Async)?\(/m, `$1${mapLine}\n$&`);
}
