import { planAuthReactModule } from './auth-react.generator.js';
import { planAuthAngularModule } from './auth-angular.generator.js';

export function planAuthFrontend(config) {
  const library = config?.frontendStrategy?.library;

  if (library === 'react') {
    return planAuthReactModule(config);
  }

  if (library === 'angular') {
    return planAuthAngularModule(config);
  }

  throw new Error(
    `Cannot generate auth frontend: unsupported or missing frontend library "${library ?? '(none)'}". Expected "react" or "angular".`,
  );
}
