import {
  buildAngularDashboardNav,
  buildAngularGeneratedRoutes,
} from '../../feature-generator/frontend/angular/angular-registries.js';
import {
  reactDashboardNavUpdate,
  reactReducerUpdate,
} from '../../feature-generator/frontend/react/react-registries.js';
import { viteDashboardRouteUpdate } from '../../feature-generator/frontend/react/vite-feature.generator.js';
import { hasDashboardShellSlot } from '../dashboard/dashboard-shell-slots.js';
import {
  applicationServiceRegistrationUpdate,
  dbSetUpdates,
  finalizePlan,
  getReactStateMode,
  isAngular,
  isMinimalApi,
  isNext,
  isReact,
  isRealtime,
  isServicesArchitecture,
  minimalApiProgramUpdate,
  modulePaths,
  moduleRegistrationFile,
  routerUpdate,
} from '../modules-orchestrator-helpers.js';
import { registerFeaturePermissions } from '../permissions/permissions.generator.js';
import {
  ngAppConfigUpdate,
  ngBellUpdate,
  planNotificationsAngular,
} from './notifications-angular.generator.js';
import { planNotificationsBackend, realtimeProgramUpdate } from './notifications-backend.generator.js';
import { planNotificationsReact, reactBellUpdate } from './notifications-react.generator.js';

export function planNotificationsModule(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  const servicesArch = isServicesArchitecture(config);
  const minimalApi = isMinimalApi(config);
  const reactState = getReactStateMode(config);

  const files = [];
  const registryUpdates = [];

  registryUpdates.push(registerFeaturePermissions(config, 'Notifications', ['Send']));
  registryUpdates.push(...dbSetUpdates(config, 'Notification', 'Notifications'));
  registryUpdates.push(
    routerUpdate(config, 'Notifications', 'Notifications', [
      { name: 'Root' },
      { name: 'Mine', suffix: '/Mine' },
      { name: 'UnreadCount', suffix: '/UnreadCount' },
      { name: 'Read', suffix: '/{id:guid}/Read' },
      { name: 'ReadAll', suffix: '/ReadAll' },
      { name: 'Send', suffix: '/Send' },
    ]),
  );

  if (servicesArch) {
    registryUpdates.push(
      applicationServiceRegistrationUpdate(
        config,
        'Notifications',
        'Notifications',
        config.manifest?.backend?.mapping ?? 'manual',
      ),
    );
  }

  if (minimalApi) {
    registryUpdates.push(
      minimalApiProgramUpdate(config, 'Notifications', 'app.MapNotificationEndpoints();'),
    );
  }

  const realtime = isRealtime(config);
  const frontendNotes = [];
  files.push(...planNotificationsBackend(config, { servicesArch, minimalApi, realtime }));
  if (realtime) {
    registryUpdates.push(realtimeProgramUpdate(config));
  }
  const { file: registrationFile, registration } = moduleRegistrationFile({
    config,
    moduleName: 'Notifications',
    usings: [
      `using ${ns}.Application.Abstractions.Notifications;`,
      `using ${ns}.Infrastructure.Notifications.Services;`,
    ],
    body: ['        services.AddScoped<INotificationService, NotificationService>();'],
  });
  files.push(registrationFile);

  if (isReact(config)) {
    files.push(...planNotificationsReact(config, reactState));
    if (hasDashboardShellSlot(config, 'notifications')) {
      registryUpdates.push(reactBellUpdate(config));
    } else {
      frontendNotes.push(
        'The dashboard shell has no notification slot. Render <NotificationBell /> from "@/modules/notifications" in your layout.',
      );
    }
    if (reactState === 'redux') {
      registryUpdates.push({
        relativePath: paths.client('store', 'generated-reducers.ts'),
        update: reactReducerUpdate({
          reducerKey: 'notifications',
          importName: 'notificationsReducer',
          importPath: '@/modules/notifications/slices/notifications.slice',
        }),
      });
    }
    registryUpdates.push({
      relativePath: paths.client('navigation', 'generated-dashboard-nav.ts'),
      update: reactDashboardNavUpdate({
        navKey: 'notifications',
        label: 'Notifications',
        href: '/dashboard/notifications',
        icon: 'Bell',
      }),
    });
    if (!isNext(config)) {
      registryUpdates.push({
        relativePath: paths.client('app', 'router', 'generated-routes.tsx'),
        update: viteDashboardRouteUpdate({
          component: 'NotificationsPage',
          from: '@/modules/notifications/pages/NotificationsPage',
          path: '/dashboard/notifications',
        }),
      });
    }
  }

  if (isAngular(config)) {
    files.push(...planNotificationsAngular(config));
    registryUpdates.push(
      { relativePath: paths.client('app', 'app.config.ts'), update: ngAppConfigUpdate },
      {
        relativePath: paths.client(
          'app',
          'layouts',
          'dashboard-layout',
          'dashboard-layout.component.ts',
        ),
        update: ngBellUpdate,
      },
    );
    const angularConfig = {
      feature: {
        kebabName: 'notification',
        kebabPluralName: 'notifications',
        camelName: 'notifications',
        camelPluralName: 'notifications',
        pluralName: 'Notifications',
      },
      surface: { dashboard: true, public: false },
      labels: { enPlural: 'Notifications' },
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
    id: 'notifications',
    requires: ['auth'],
    files,
    registryUpdates,
    registrations: [registration],
    notes: [
      'My-notification queries/commands always use ICurrentUser.UserId; client-provided user ids are ignored.',
      'Only SendNotificationToUser targets another user, and it requires the Notifications.Send permission.',
      ...(isRealtime(config)
        ? ['New notifications are pushed to the recipient over the authenticated hub at /hubs/notifications.']
        : []),
      ...frontendNotes,
    ],
  });
}
