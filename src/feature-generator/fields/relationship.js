const DELETE_BEHAVIOR_MAP = Object.freeze({
  restrict: 'Restrict',
  cascade: 'Cascade',
  setnull: 'SetNull',
  'set-null': 'SetNull',
  noaction: 'NoAction',
  'no-action': 'NoAction',
});

export const RELATIONSHIP_TYPES = Object.freeze([
  'many-to-one',
  'one-to-many',
  'many-to-many',
  'one-to-one',
]);

export function validateDeleteBehavior(value) {
  const key = String(value ?? '').trim().toLowerCase();
  const resolved = DELETE_BEHAVIOR_MAP[key];
  if (!resolved) {
    throw new Error(
      `Invalid delete behavior "${value}". Expected restrict, cascade, set-null, or no-action.`,
    );
  }
  return resolved;
}

export function normalizeRelationshipType(value) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');

  if (!RELATIONSHIP_TYPES.includes(normalized)) {
    throw new Error(
      `Invalid relationship type "${value}". Expected one of ${RELATIONSHIP_TYPES.join(', ')}.`,
    );
  }

  return normalized;
}
