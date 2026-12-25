const BOM = '\uFEFF';

export function preserveSourceFormat(update) {
  return (source) => {
    const text = source ?? '';
    const bom = text.startsWith(BOM) ? BOM : '';
    const usesCrlf = text.includes('\r\n');
    const next = update(text.slice(bom.length).replaceAll('\r\n', '\n'));
    if (next == null) {
      return next;
    }
    return `${bom}${usesCrlf ? next.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n') : next}`;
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
