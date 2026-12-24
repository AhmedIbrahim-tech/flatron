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
  currentUserAbstraction,
  dbSetUpdates,
  finalizePlan,
  getReactStateMode,
  hasAuthConfigured,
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
import { planAuditAngular } from './audit-angular.generator.js';
import {
  planAuditApplication,
  renderAuditActionEnum,
  renderAuditLogConfiguration,
  renderAuditLogEntity,
  renderInterceptor,
  resolveBaseEntityUpgrade,
} from './audit-backend.generator.js';
import { planAuditReact } from './audit-react.generator.js';

export async function planAuditModule(config) {
  const paths = modulePaths(config.manifest);
  const ns = config.projectName;
  const servicesArch = isServicesArchitecture(config);
  const minimalApi = isMinimalApi(config);
  const reactState = getReactStateMode(config);
  const hasAuth = hasAuthConfigured(config);

  const files = [];
  const registryUpdates = [];
  const notes = [];

  registryUpdates.push(registerFeaturePermissions(config, 'Audit', ['View']));
  registryUpdates.push(...dbSetUpdates(config, 'AuditLog', 'AuditLogs'));
  registryUpdates.push(
    routerUpdate(config, 'AuditLogs', 'AuditLogs', [
      { name: 'Root' },
      { name: 'Search', suffix: '/Search' },
      { name: 'ById', suffix: '/{id:guid}' },
    ]),
  );

  if (servicesArch) {
    registryUpdates.push(
      applicationServiceRegistrationUpdate(
        config,
        'AuditLogs',
        'AuditLogs',
        config.manifest?.backend?.mapping ?? 'manual',
      ),
    );
  }

  if (minimalApi) {
    registryUpdates.push(
      minimalApiProgramUpdate(config, 'AuditLogs', 'app.MapAuditLogEndpoints();'),
    );
  }

  const baseEntity = await resolveBaseEntityUpgrade(config);
  files.push(...baseEntity.files);
  notes.push(...baseEntity.notes);

  files.push({
    writeMode: 'ifMissing',
    relativePath: paths.domain('Enums', 'AuditAction.cs'),
    contents: renderAuditActionEnum(ns),
  });
  files.push({
    relativePath: paths.domain('Entities', 'AuditLog.cs'),
    contents: renderAuditLogEntity(ns),
  });

  files.push({
    relativePath: paths.infrastructure(
      'Persistence',
      'Configurations',
      'AuditLogConfiguration.cs',
    ),
    contents: renderAuditLogConfiguration(ns),
  });

  files.push(...currentUserAbstraction(config));
  files.push({
    relativePath: paths.infrastructure('Auditing', 'AuditSaveChangesInterceptor.cs'),
    contents: renderInterceptor(ns, baseEntity.hasAuditUserFields),
  });

  files.push(...planAuditApplication(config, { servicesArch, minimalApi, hasAuth }));

  const { file: registrationFile, registration } = moduleRegistrationFile({
    config,
    moduleName: 'Audit',
    usings: [
      'using Microsoft.EntityFrameworkCore.Diagnostics;',
      `using ${ns}.Infrastructure.Auditing;`,
    ],
    body: [
      '        services.AddScoped<AuditSaveChangesInterceptor>();',
      '        services.AddScoped<ISaveChangesInterceptor>(provider =>',
      '            provider.GetRequiredService<AuditSaveChangesInterceptor>());',
    ],
  });
  files.push(registrationFile);
  notes.push(
    'Wire the interceptor into the DbContext registration: AddDbContext((sp, options) => options.AddInterceptors(sp.GetRequiredService<AuditSaveChangesInterceptor>())). EF Core does not auto-discover DI-registered interceptors.',
  );

  if (isReact(config)) {
    files.push(...planAuditReact(config, reactState));
    if (reactState === 'redux') {
      registryUpdates.push({
        relativePath: paths.client('store', 'generated-reducers.ts'),
        update: reactReducerUpdate({
          reducerKey: 'auditLogs',
          importName: 'auditLogsReducer',
          importPath: '@/modules/audit/slices/auditLogs.slice',
        }),
      });
    }
    registryUpdates.push({
      relativePath: paths.client('navigation', 'generated-dashboard-nav.ts'),
      update: reactDashboardNavUpdate({
        navKey: 'auditLogs',
        label: 'Audit Trail',
        href: '/dashboard/audit',
        icon: 'ScrollText',
      }),
    });
    if (!isNext(config)) {
      registryUpdates.push({
        relativePath: paths.client('app', 'router', 'generated-routes.tsx'),
        update: viteDashboardRouteUpdate({
          component: 'AuditDashboardPage',
          from: '@/modules/audit/pages/AuditDashboardPage',
          path: '/dashboard/audit',
        }),
      });
    }
  }

  if (isAngular(config)) {
    files.push(...planAuditAngular(config));
    const angularConfig = {
      feature: {
        kebabName: 'audit-log',
        kebabPluralName: 'audit',
        camelName: 'auditLogs',
        camelPluralName: 'auditLogs',
        pluralName: 'Audit Trail',
      },
      surface: { dashboard: true, public: false },
      labels: { enPlural: 'Audit Trail' },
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
    id: 'audit',
    requires: [],
    files,
    registryUpdates,
    registrations: [registration],
    notes,
  });
}
