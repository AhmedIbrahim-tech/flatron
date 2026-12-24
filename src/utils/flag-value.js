/**
 * @param {string[]} args
 * @param {number} index
 * @param {string} flag
 */
export function requireValue(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith('-')) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return value;
}
