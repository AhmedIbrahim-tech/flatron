import { OPTION_DEFINITIONS } from './cli/option-definitions.js';
import { DEFAULT_OPTIONS, readPackageMeta } from './cli/arguments.js';
import {
  BACKEND_ARCHITECTURES,
  BACKEND_AUTHENTICATIONS,
  BACKEND_BACKGROUND_JOBS,
  BACKEND_DATABASES,
  BACKEND_LOGGINGS,
  BACKEND_MAPPINGS,
  BACKEND_ORMS,
  BACKEND_PRESENTATIONS,
  BACKEND_REALTIMES,
  normalizeAuthenticationMode,
} from './models/backend.js';
import { FIELD_KINDS, FIELD_TYPES, MEDIA_KINDS, RELATIONSHIP_TYPES } from './feature-generator/fields/field-types.js';
import { MODULE_GENERATOR_VERSION, MODULES } from './module-generator/module.registry.js';

/** Bump when the shape of the contract changes, not when its values do. */
export const CONTRACT_VERSION = 1;

/**
 * Everything another tool needs to build valid Flatron commands and to predict
 * the resulting manifest. Flatron Platform keeps a snapshot of this output.
 */
export function buildCliContract() {
  const meta = readPackageMeta();

  return {
    contractVersion: CONTRACT_VERSION,
    cliVersion: meta.version,
    moduleGeneratorVersion: MODULE_GENERATOR_VERSION,
    options: Object.fromEntries(
      Object.entries(OPTION_DEFINITIONS).map(([key, definition]) => [
        key,
        {
          flag: definition.flag,
          supported: [...definition.supported],
          aliases: { ...definition.aliases },
        },
      ]),
    ),
    defaults: { ...DEFAULT_OPTIONS },
    modules: MODULES,
    fieldTypes: [...FIELD_TYPES],
    fieldKinds: [...FIELD_KINDS],
    mediaKinds: [...MEDIA_KINDS],
    relationshipTypes: [...RELATIONSHIP_TYPES],
    operations: ['search', 'pagination', 'create', 'update', 'delete', 'restore'],
    manifestValues: {
      backend: {
        presentation: [...BACKEND_PRESENTATIONS],
        architecture: [...BACKEND_ARCHITECTURES],
        mapping: [...BACKEND_MAPPINGS],
        orm: [...BACKEND_ORMS],
        database: [...BACKEND_DATABASES],
        logging: [...BACKEND_LOGGINGS],
        backgroundJobs: [...BACKEND_BACKGROUND_JOBS],
        realtime: [...BACKEND_REALTIMES],
        authentication: [
          ...new Set(BACKEND_AUTHENTICATIONS.map((value) => normalizeAuthenticationMode(value))),
        ],
      },
      frontend: {
        react: {
          framework: ['next', 'vite'],
          language: ['typescript', 'javascript'],
          state: ['redux', 'zustand', 'none'],
          httpClient: ['axios', 'fetch'],
          forms: ['react-hook-form-zod', 'none'],
          componentSystem: ['shadcn', 'mui', 'antd', 'none'],
        },
        angular: {
          framework: [null],
          language: ['typescript'],
          state: ['ngrx', 'none'],
          httpClient: ['httpclient'],
          forms: ['reactive-forms'],
          componentSystem: ['none'],
        },
      },
    },
  };
}
