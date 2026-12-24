import { planAuthReactModule } from './auth-react.generator.js';
import { planAuthAngularModule } from './auth-angular.generator.js';

export function planAuthFrontend(config) {
  const library = config?.frontendStrategy?.library;

  if (library === 'react') {
    return combine(planShared(config), planAuthReactModule(config));
  }

  if (library === 'angular') {
    return combine(planShared(config), planAuthAngularModule(config));
  }

  throw new Error(
    `Cannot generate auth frontend: unsupported or missing frontend library "${library ?? '(none)'}". Expected "react" or "angular".`,
  );
}

export function planShared(_config) {
  return { files: [], registryUpdates: [] };
}

function combine(...plans) {
  const merged = { files: [], registryUpdates: [], notes: [] };

  for (const plan of plans) {
    if (!plan) {
      continue;
    }
    merged.files.push(...(plan.files ?? []));
    merged.registryUpdates.push(...(plan.registryUpdates ?? []));
    merged.notes.push(...(plan.notes ?? []));
  }

  return merged;
}

export { planAuthReactModule, planAuthAngularModule };
