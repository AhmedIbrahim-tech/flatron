/**
 * End-to-end scenarios. Each one scaffolds a real project with the CLI, adds
 * modules and features, then builds the result.
 */

const CATEGORY = ['Category', '--plural', 'Categories', '--field', 'Name:string:required:max=100'];
const TAG = ['Tag', '--plural', 'Tags', '--field', 'Name:string:required:max=100'];

/** Covers every field kind, required and optional. */
const PRODUCT = [
  'Product',
  '--plural',
  'Products',
  '--field',
  'Name:string:required:max=200',
  '--field',
  'Note:string:optional',
  '--field',
  'Price:decimal:required:min=0',
  '--field',
  'Stock:int:optional',
  '--field',
  'ReleasedOn:DateTime:optional',
  '--field',
  'IsActive:boolean:required',
  '--field',
  'Status:enum:name=ProductStatus:values=Draft|Active:required',
  '--field',
  'Body:richText:optional',
  '--field',
  'Category:relationship:target=Category:type=many-to-one:required:display=Name',
  '--field',
  'SecondCategory:relationship:target=Category:type=many-to-one:optional:display=Name',
  '--field',
  'Tags:relationship:target=Tag:type=many-to-many:display=Name',
  '--field',
  'Cover:image:single:optional',
  '--field',
  'Photos:image:multiple:max-files=4',
  '--field',
  'Manual:file:single:optional:max-size=20971520',
];

const FEATURES = [CATEGORY, TAG, PRODUCT];
/** New projects already have sample pages at /categories. */
const PUBLIC_FEATURES = [[...CATEGORY, '--surface', 'both'], TAG, PRODUCT];
const ALL_MODULES = ['permissions', 'users', 'notifications', 'audit'];

/**
 * @param {Record<string, string>} options
 * @returns {string[]}
 */
function flags(options) {
  return Object.entries(options).flatMap(([key, value]) => [`--${key}`, value]);
}

/**
 * @param {Record<string, string>} options
 */
const backend = (options) =>
  flags({
    type: 'backend',
    'backend-type': 'controllers',
    architecture: 'cqrs',
    mapping: 'manual',
    orm: 'efcore',
    db: 'sqlite',
    auth: 'jwt',
    ...options,
  });

/**
 * @param {Record<string, string>} options
 */
const react = (options) =>
  flags({
    type: 'fullstack',
    'backend-type': 'controllers',
    architecture: 'cqrs',
    mapping: 'manual',
    orm: 'efcore',
    db: 'sqlite',
    auth: 'jwt',
    frontend: 'react',
    'frontend-tooling': 'vite',
    language: 'typescript',
    styling: 'tailwind',
    state: 'zustand',
    http: 'axios',
    forms: 'rhf-zod',
    ui: 'none',
    ...options,
  });

/**
 * @param {Record<string, string>} options
 */
const angular = (options) =>
  flags({
    type: 'fullstack',
    'backend-type': 'controllers',
    architecture: 'services',
    mapping: 'manual',
    orm: 'efcore',
    db: 'sqlite',
    auth: 'jwt',
    frontend: 'angular',
    'frontend-tooling': 'angular-cli',
    language: 'typescript',
    styling: 'tailwind',
    state: 'ngrx',
    http: 'angular-http',
    forms: 'angular-reactive',
    ui: 'none',
    ...options,
  });

/**
 * @typedef {object} Scenario
 * @property {string} id
 * @property {'backend' | 'react' | 'angular'} group
 * @property {string[]} args
 * @property {string[]} [modules]
 * @property {string[][]} [features]
 * @property {boolean} [migration] Add an EF migration at the end.
 */

/** @type {Scenario[]} */
export const SCENARIOS = [
  // Backend: every presentation, architecture, ORM, and database provider.
  { id: 'api-ef-cqrs-sqlite', group: 'backend', args: backend({}), modules: [...ALL_MODULES, 'localization'], features: FEATURES, migration: true },
  { id: 'api-ef-services-postgresql', group: 'backend', args: backend({ architecture: 'services', mapping: 'automapper', db: 'postgresql' }), modules: ALL_MODULES, features: FEATURES, migration: true },
  { id: 'api-ef-cqrs-sqlserver-jobs', group: 'backend', args: [...backend({ db: 'sqlserver', auth: 'cookies' }), '--hangfire', '--signalr'], modules: ALL_MODULES, features: FEATURES, migration: true },
  { id: 'api-dapper-cqrs-sqlite', group: 'backend', args: backend({ orm: 'dapper', auth: 'none' }), features: FEATURES },
  { id: 'api-dapper-services-postgresql', group: 'backend', args: backend({ orm: 'dapper', auth: 'none', architecture: 'services', db: 'postgresql' }), features: FEATURES },
  { id: 'api-dapper-cqrs-sqlserver', group: 'backend', args: backend({ orm: 'dapper', auth: 'none', db: 'sqlserver' }), features: FEATURES },
  { id: 'api-hybrid-cqrs-sqlserver', group: 'backend', args: [...backend({ orm: 'hybrid', db: 'sqlserver' }), '--hangfire', '--no-swagger', '--no-health-checks'], modules: ALL_MODULES, features: FEATURES, migration: true },
  { id: 'minimal-ef-services-sqlite', group: 'backend', args: [...backend({ 'backend-type': 'minimal-api', architecture: 'services', auth: 'none' }), '--signalr'], modules: ['auth', ...ALL_MODULES], features: FEATURES, migration: true },
  { id: 'minimal-ef-cqrs-postgresql', group: 'backend', args: [...backend({ 'backend-type': 'minimal-api', mapping: 'automapper', db: 'postgresql', logging: 'builtin' }), '--no-swagger', '--no-health-checks'], modules: ALL_MODULES, features: FEATURES, migration: true },
  { id: 'mvc-ef-cqrs-cookies', group: 'backend', args: backend({ 'backend-type': 'mvc', auth: 'cookies' }), modules: ['permissions'], features: FEATURES, migration: true },
  { id: 'mvc-hybrid-services', group: 'backend', args: backend({ 'backend-type': 'mvc', architecture: 'services', orm: 'hybrid', auth: 'none', db: 'postgresql' }), features: FEATURES, migration: true },
  { id: 'razor-ef-cqrs', group: 'backend', args: backend({ 'backend-type': 'razor-pages', auth: 'none' }), features: FEATURES, migration: true },
  { id: 'razor-ef-services-cookies', group: 'backend', args: backend({ 'backend-type': 'razor-pages', architecture: 'services', auth: 'cookies', db: 'sqlserver' }), modules: ['permissions'], features: FEATURES, migration: true },

  // React
  { id: 'vite-zustand-ts', group: 'react', args: [...react({ ui: 'shadcn' }), '--signalr'], modules: [...ALL_MODULES, 'rich-text'], features: PUBLIC_FEATURES },
  { id: 'vite-redux-ts', group: 'react', args: react({ state: 'redux', architecture: 'services' }), modules: [...ALL_MODULES, 'rich-text'], features: FEATURES },
  { id: 'vite-none-ts', group: 'react', args: react({ state: 'none', styling: 'bootstrap', http: 'fetch', auth: 'cookies' }), modules: ALL_MODULES, features: FEATURES },
  { id: 'vite-zustand-js', group: 'react', args: react({ language: 'javascript' }), modules: ALL_MODULES, features: FEATURES },
  { id: 'vite-redux-js', group: 'react', args: react({ language: 'javascript', state: 'redux', forms: 'none', 'backend-type': 'minimal-api' }), modules: ALL_MODULES, features: PUBLIC_FEATURES },
  { id: 'vite-dapper', group: 'react', args: [...react({ orm: 'dapper', auth: 'none' }), '--localization'], features: FEATURES },
  { id: 'next-redux-ts', group: 'react', args: react({ 'frontend-tooling': 'next', state: 'redux', ui: 'shadcn' }), modules: [...ALL_MODULES, 'rich-text'], features: PUBLIC_FEATURES },
  { id: 'next-zustand-ts', group: 'react', args: react({ 'frontend-tooling': 'next', forms: 'none' }), modules: ALL_MODULES, features: FEATURES },
  { id: 'next-none-ts', group: 'react', args: react({ 'frontend-tooling': 'next', state: 'none', http: 'fetch', auth: 'none' }), features: FEATURES },
  { id: 'next-redux-js', group: 'react', args: react({ 'frontend-tooling': 'next', language: 'javascript', state: 'redux' }), modules: ALL_MODULES, features: PUBLIC_FEATURES },
  { id: 'vite-frontend-only', group: 'react', args: [...flags({ type: 'frontend', frontend: 'react', 'frontend-tooling': 'vite', language: 'typescript', styling: 'tailwind', state: 'zustand', http: 'axios', forms: 'rhf-zod', ui: 'none' }), '--rich-text'], features: FEATURES },

  // Angular
  { id: 'angular-ngrx', group: 'angular', args: [...angular({}), '--signalr'], modules: [...ALL_MODULES, 'rich-text', 'localization'], features: PUBLIC_FEATURES },
  { id: 'angular-none', group: 'angular', args: angular({ state: 'none', auth: 'none', styling: 'bootstrap' }), features: PUBLIC_FEATURES },
];

/**
 * Configurations that must be refused before anything is written.
 * @type {{ id: string, args: string[], message: RegExp }[]}
 */
export const REJECTIONS = [
  { id: 'angular-none-jwt', args: angular({ state: 'none' }), message: /requires NgRx/ },
  { id: 'angular-none-cookies', args: angular({ state: 'none', auth: 'cookies' }), message: /requires NgRx/ },
  { id: 'angular-vite', args: angular({ 'frontend-tooling': 'vite' }), message: /Angular does not support --frontend-tooling vite/ },
  { id: 'angular-javascript', args: angular({ language: 'javascript' }), message: /Angular does not support JavaScript/ },
  { id: 'angular-material', args: angular({ ui: 'angular-material' }), message: /not implemented for Angular/ },
  { id: 'angular-forms-none', args: angular({ forms: 'none' }), message: /Reactive Forms/ },
  { id: 'react-ngrx', args: react({ state: 'ngrx' }), message: /React does not support --state ngrx/ },
  { id: 'react-shadcn-bootstrap', args: react({ styling: 'bootstrap', ui: 'shadcn' }), message: /requires Tailwind/ },
  { id: 'dapper-jwt', args: backend({ orm: 'dapper' }), message: /Identity requires EF Core/ },
  { id: 'dapper-domain-localization', args: [...backend({ orm: 'dapper', auth: 'none' }), '--domain-localization'], message: /requires EF Core/ },
  { id: 'mvc-jwt', args: backend({ 'backend-type': 'mvc' }), message: /cookie authentication/ },
  { id: 'mvc-signalr', args: [...backend({ 'backend-type': 'mvc', auth: 'cookies' }), '--signalr'], message: /Web API projects only/ },
  { id: 'mvc-users', args: [...backend({ 'backend-type': 'mvc', auth: 'cookies' }), '--users'], message: /requires a Web API/ },
  { id: 'fullstack-mvc', args: react({ 'backend-type': 'mvc' }), message: /Full Stack mode only supports Web API/ },
  { id: 'users-without-auth', args: [...backend({ auth: 'none' }), '--users'], message: /requires authentication/ },
  { id: 'backend-with-frontend-flags', args: [...backend({}), '--state', 'zustand'], message: /cannot be used with a backend-only project/ },
];
