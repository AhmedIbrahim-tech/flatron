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

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9]*$/;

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

export function buildForeignKeyName(navigationName) {
  const name = String(navigationName ?? '').trim();
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Invalid navigation name for foreign key: ${navigationName}`);
  }
  return `${name}Id`;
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

export function validateTargetExists(manifest, target) {
  const name = String(target ?? '').trim();
  if (!name) {
    return { ok: false, error: 'Relationship target is required.' };
  }

  const features = collectFeatureNames(manifest);

  if (features.length === 0) {
    return { ok: true };
  }

  if (features.includes(name.toLowerCase())) {
    return { ok: true };
  }

  return {
    ok: false,
    error: `Relationship target "${target}" was not found among generated features.`,
  };
}

function collectFeatureNames(manifest) {
  const raw = manifest?.features;
  const names = [];

  const pushEntry = (entry) => {
    if (typeof entry === 'string') {
      names.push(entry.toLowerCase());
      return;
    }
    if (entry && typeof entry === 'object') {
      for (const candidate of [
        entry.singularName,
        entry.singular,
        entry.name,
        entry.entity,
        entry.plural,
      ]) {
        if (candidate) {
          names.push(String(candidate).toLowerCase());
        }
      }
    }
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      pushEntry(entry);
    }
    return names;
  }

  if (raw && typeof raw === 'object') {
    for (const [key, entry] of Object.entries(raw)) {
      names.push(String(key).toLowerCase());
      pushEntry(entry);
    }
  }

  return names;
}
