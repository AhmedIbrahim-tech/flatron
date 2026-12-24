import {
  buildAngularDashboardNav,
  buildAngularGeneratedRoutes,
} from '../../feature-generator/frontend/angular/angular-registries.js';
import {
  reactDashboardNavUpdate,
  reactReducerUpdate,
} from '../../feature-generator/frontend/react/react-registries.js';
import { viteDashboardRouteUpdate } from '../../feature-generator/frontend/react/vite-feature.generator.js';
import {
  applicationServiceRegistrationUpdate,
  finalizePlan,
  getReactStateMode,
  isAngular,
  isMinimalApi,
  isNext,
  isReact,
  isServicesArchitecture,
  minimalApiProgramUpdate,
  modulePaths,
  moduleRegistrationFile,
  routerUpdate,
} from '../modules-orchestrator-helpers.js';
import { registerFeaturePermissions } from '../permissions/permissions.generator.js';
import { planUsersAngular } from './users-angular.generator.js';
import { planUsersBackend } from './users-backend.generator.js';
import { planUsersReact } from './users-react.generator.js';

export function planUsersModule(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  const servicesArch = isServicesArchitecture(config);
  const minimalApi = isMinimalApi(config);
  const reactState = getReactStateMode(config);

  const files = [];
  const registryUpdates = [];
  const registrations = [];

  registryUpdates.push(registerFeaturePermissions(config, 'Users', ['View', 'Manage']));

  files.push(...planUsersBackend(config, { servicesArch, minimalApi }));
  registryUpdates.push(
    routerUpdate(config, 'Users', 'Users', [
      { name: 'Root' },
      { name: 'Search', suffix: '/Search' },
      { name: 'ById', suffix: '/{id:guid}' },
      { name: 'Create' },
      { name: 'Update', suffix: '/{id:guid}' },
      { name: 'ChangeRoles', suffix: '/{id:guid}/Roles' },
    ]),
  );

  if (servicesArch) {
    registryUpdates.push(
      applicationServiceRegistrationUpdate(
        config,
        'Users',
        'Users',
        config.manifest?.backend?.mapping ?? 'manual',
      ),
    );
  }

  if (minimalApi) {
    registryUpdates.push(
      minimalApiProgramUpdate(config, 'Users', 'app.MapUserEndpoints();'),
    );
  }

  const { file: registrationFile, registration } = moduleRegistrationFile({
    config,
    moduleName: 'Users',
    usings: [
      `using ${ns}.Application.Abstractions.Identity;`,
      `using ${ns}.Infrastructure.Identity.Services;`,
    ],
    body: ['        services.AddScoped<IUserDirectory, UserDirectory>();'],
  });
  files.push(registrationFile);
  registrations.push(registration);

  if (isReact(config)) {
    files.push(...planUsersReact(config, reactState));
    if (reactState === 'redux') {
      registryUpdates.push({
        relativePath: paths.client('store', 'generated-reducers.ts'),
        update: reactReducerUpdate({
          reducerKey: 'users',
          importName: 'usersReducer',
          importPath: '@/modules/users/slices/users.slice',
        }),
      });
    }
    registryUpdates.push({
      relativePath: paths.client('navigation', 'generated-dashboard-nav.ts'),
      update: reactDashboardNavUpdate({
        navKey: 'users',
        label: 'Users',
        href: '/dashboard/users',
        icon: 'Users',
      }),
    });
    if (!isNext(config)) {
      registryUpdates.push({
        relativePath: paths.client('app', 'router', 'generated-routes.tsx'),
        update: viteDashboardRouteUpdate({
          component: 'UsersPage',
          from: '@/modules/users/pages/UsersPage',
          path: '/dashboard/users',
        }),
      });
    }
  }

  if (isAngular(config)) {
    files.push(...planUsersAngular(config));
    const angularConfig = {
      feature: {
        kebabName: 'user',
        kebabPluralName: 'users',
        camelName: 'users',
        camelPluralName: 'users',
        pluralName: 'Users',
      },
      surface: { dashboard: true, public: false },
      labels: { enPlural: 'Users' },
    };
    registryUpdates.push({
      relativePath: paths.client('app', 'router', 'generated-routes.ts'),
      update: (existing) => buildAngularGeneratedRoutes(angularConfig, existing).contents,
    });
    registryUpdates.push({
      relativePath: paths.client('app', 'navigation', 'generated-dashboard-nav.ts'),
      update: (existing) => buildAngularDashboardNav(angularConfig, existing).contents,
    });
  }

  return finalizePlan({
    id: 'users',
    requires: ['auth'],
    files,
    registryUpdates,
    registrations,
    notes: [
      'Users endpoints are protected: reads require Users.View, writes require Users.Manage.',
      'UserDto is intentionally minimal and never exposes password hashes or security stamps.',
      'IUserDirectory is implemented in Infrastructure over UserManager/RoleManager from the auth module.',
    ],
  });
}
