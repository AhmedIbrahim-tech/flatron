import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { runCommand } from '../utils/command.js';
import { copyTemplate, ensureDir, pathExists, removeFilesMatching, templatesRoot, upsertCsprojProperties, writeFile } from '../utils/filesystem.js';
import { assertDotnetAvailable, CURRENT_TARGET_FRAMEWORK, detectTargetFramework } from '../utils/dotnet.js';
import { buildDotnetAddPackageArgs } from '../utils/nuget-packages.js';
import { logger } from '../utils/logger.js';
import {
  assertBackendCompatibility,
  isJwtAuthMode,
  normalizeAuthenticationMode,
  shouldGenerateIdentityArtifacts,
} from '../models/backend.js';
import {
  renderApplicationServiceExtensions,
  renderApiServiceExtensions,
  renderWebServiceExtensions,
} from '../feature-generator/backend/clean-architecture.js';

/**
 * @param {object} options
 */
export async function generateBackend(options) {
  assertDotnetAvailable();
  const backend = typeof options.backend === 'object' ? options.backend : {};
  const targetFramework = detectTargetFramework(backend.targetFramework ?? backend.dotnet ?? options.dotnet);
  const backendDir = options.backendDirectory ?? (options.paths?.backend
    ? (options.paths.backend === '.' ? options.targetDirectory : path.join(options.targetDirectory, options.paths.backend))
    : options.targetDirectory);

  await ensureDir(backendDir);

  const architecture = backend.architecture ?? options.architecture ?? 'cqrs-mediatr';
  const presentation = backend.presentation ?? options.presentation ?? 'controllers';
  const mapping = backend.mapping ?? options.mapping ?? 'manual';
  const orm = backend.orm ?? options.orm ?? 'efcore';
  const database = backend.database ?? options.database ?? (options.sqlServer === false ? 'sqlite' : 'sqlserver');
  const logging = backend.logging ?? options.logging ?? 'serilog';
  const backgroundJobs = backend.backgroundJobs ?? options.backgroundJobs ?? 'none';
  const realtime = backend.realtime ?? options.realtime ?? 'none';
  const authMode = normalizeAuthenticationMode(
    backend.authentication ?? options.authMode ?? (options.auth ? 'identity-jwt' : 'none'),
    'none',
  );

  const isWebProject = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWebProject ? 'Web' : 'API';
  let presentationTemplate = 'webapi';
  if (presentation === 'mvc') presentationTemplate = 'mvc';
  else if (presentation === 'razor-pages') presentationTemplate = 'webapp';

  const backendConfig = {
    architecture,
    presentation,
    mapping,
    orm,
    database,
    logging,
    backgroundJobs,
    realtime,
    authMode,
    swagger: options.backend?.swagger,
    healthChecks: options.backend?.healthChecks,
  };

  assertBackendCompatibility({ orm, authentication: authMode, presentation });

  const projects = [
    { folder: 'Domain', template: 'classlib', log: 'Domain created' },
    { folder: 'Application', template: 'classlib', log: 'Application created' },
    { folder: 'Infrastructure', template: 'classlib', log: 'Infrastructure created' },
    { folder: presentationFolder, template: presentationTemplate, log: `${presentationFolder} created` },
  ];

  for (const project of projects) {
    const args = [
      'new',
      project.template,
      '--name',
      project.folder,
      '--output',
      project.folder,
      '--framework',
      targetFramework,
      '--force',
    ];

    if (project.template === 'webapi') {
      if (presentation === 'controllers') {
        args.push('--use-controllers');
      }
      args.push('--no-openapi', '--auth', 'None');
    } else if (project.template === 'mvc' || project.template === 'webapp') {
      args.push('--auth', 'None');
    }

    args.push('--no-restore');

    runCommand('dotnet', args, {
      cwd: backendDir,
      step: `Create ${project.folder} project`,
    });

    await upsertCsprojProperties(path.join(backendDir, project.folder, `${project.folder}.csproj`), {
      RootNamespace: `${options.pascalName}.${project.folder}`,
      AssemblyName: `${options.pascalName}.${project.folder}`,
    });

    if (isWebProject && project.folder === 'Web') {
      await fixScopedStylesheetLink(
        path.join(backendDir, 'Web', presentation === 'mvc' ? 'Views' : 'Pages', 'Shared', '_Layout.cshtml'),
        `${options.pascalName}.Web`,
      );
    }

    await removeFilesMatching(path.join(backendDir, project.folder), (filePath) => {
      const base = path.basename(filePath);
      return base === 'WeatherForecast.cs' || base === 'WeatherForecastController.cs' || base === 'Class1.cs';
    });

    logger.success(project.log);
  }

  addProjectReferences(backendDir, presentationFolder);
  logger.success('Project references configured');

  addBackendPackages(backendDir, backendConfig, presentationFolder, targetFramework);
  await configureToolingPrivateAssets(backendDir, presentationFolder);
  logger.success('Backend packages installed');

  await overlayBackendTemplates(options, backendConfig, backendDir);
}

/**
 * The scoped CSS bundle is named after the assembly, but the .NET template links it by
 * project name.
 *
 * @param {string} layoutPath
 * @param {string} assemblyName
 */
async function fixScopedStylesheetLink(layoutPath, assemblyName) {
  if (!(await pathExists(layoutPath))) {
    return;
  }
  const layout = await fs.readFile(layoutPath, 'utf8');
  await writeFile(layoutPath, layout.replace('~/Web.styles.css', `~/${assemblyName}.styles.css`));
}

/**
 * @param {string} cwd
 * @param {string} presentationFolder
 */
function addProjectReferences(cwd, presentationFolder) {
  runCommand(
    'dotnet',
    ['add', path.join('Application', 'Application.csproj'), 'reference', path.join('Domain', 'Domain.csproj')],
    { cwd, step: 'Reference Application → Domain' },
  );

  runCommand(
    'dotnet',
    [
      'add',
      path.join('Infrastructure', 'Infrastructure.csproj'),
      'reference',
      path.join('Application', 'Application.csproj'),
      path.join('Domain', 'Domain.csproj'),
    ],
    { cwd, step: 'Reference Infrastructure → Application, Domain' },
  );

  runCommand(
    'dotnet',
    [
      'add',
      path.join(presentationFolder, `${presentationFolder}.csproj`),
      'reference',
      path.join('Application', 'Application.csproj'),
      path.join('Infrastructure', 'Infrastructure.csproj'),
    ],
    { cwd, step: `Reference ${presentationFolder} → Application, Infrastructure` },
  );
}

/**
 * @param {string} cwd
 * @param {object} config
 * @param {string} [presentationFolder]
 * @param {string} [targetFramework]
 */
function addBackendPackages(cwd, config, presentationFolder = 'API', targetFramework = CURRENT_TARGET_FRAMEWORK) {
  // 1. Application Layer Packages
  const applicationPackages = [
    'FluentValidation',
    'FluentValidation.DependencyInjectionExtensions',
    'Microsoft.Extensions.Logging.Abstractions',
    'Microsoft.Extensions.DependencyInjection.Abstractions',
  ];

  if (config.architecture === 'cqrs-mediatr') {
    applicationPackages.push('MediatR');
  }

  if (config.mapping === 'automapper') {
    applicationPackages.push('AutoMapper');
  }

  if (config.orm === 'efcore' || config.orm === 'efcore-dapper') {
    applicationPackages.push('Microsoft.EntityFrameworkCore');
  }

  addPackages(cwd, path.join('Application', 'Application.csproj'), applicationPackages, targetFramework);

  // 2. Infrastructure Layer Packages
  // Identity projects reference the ASP.NET Core shared framework, which already has these.
  const usesSharedFramework =
    shouldGenerateIdentityArtifacts(config.authMode) && config.orm !== 'dapper';
  const infrastructurePackages = usesSharedFramework
    ? []
    : [
        'Microsoft.Extensions.Configuration.Abstractions',
        'Microsoft.Extensions.DependencyInjection.Abstractions',
      ];

  if (config.orm === 'efcore' || config.orm === 'efcore-dapper') {
    infrastructurePackages.push(
      'Microsoft.EntityFrameworkCore',
      'Microsoft.EntityFrameworkCore.Design',
      'Microsoft.EntityFrameworkCore.Tools',
    );

    if (config.database === 'sqlserver') {
      infrastructurePackages.push('Microsoft.EntityFrameworkCore.SqlServer');
    } else if (config.database === 'postgresql') {
      infrastructurePackages.push('Npgsql.EntityFrameworkCore.PostgreSQL');
    } else if (config.database === 'sqlite') {
      infrastructurePackages.push('Microsoft.EntityFrameworkCore.Sqlite');
    }
  }

  if (config.orm === 'dapper' || config.orm === 'efcore-dapper') {
    infrastructurePackages.push('Dapper');

    if (config.database === 'sqlserver') {
      infrastructurePackages.push('Microsoft.Data.SqlClient');
    } else if (config.database === 'postgresql') {
      infrastructurePackages.push('Npgsql');
    } else if (config.database === 'sqlite') {
      infrastructurePackages.push('Microsoft.Data.Sqlite');
    }
  }

  if (shouldGenerateIdentityArtifacts(config.authMode) && config.orm !== 'dapper') {
    infrastructurePackages.push('Microsoft.AspNetCore.Identity.EntityFrameworkCore');
    if (isJwtAuthMode(config.authMode)) {
      infrastructurePackages.push('Microsoft.AspNetCore.Authentication.JwtBearer', 'System.IdentityModel.Tokens.Jwt');
    }
  }

  if (config.backgroundJobs === 'hangfire') {
    infrastructurePackages.push('Hangfire.Core', 'Hangfire.AspNetCore', 'Newtonsoft.Json');
    if (config.database === 'sqlserver') {
      infrastructurePackages.push('Hangfire.SqlServer');
    } else if (config.database === 'postgresql') {
      infrastructurePackages.push('Hangfire.PostgreSql');
    } else {
      infrastructurePackages.push('Hangfire.MemoryStorage');
    }
  }

  addPackages(cwd, path.join('Infrastructure', 'Infrastructure.csproj'), infrastructurePackages, targetFramework);

  // 3. Presentation Layer Packages
  const presentationPackages = [];

  if (config.orm === 'efcore' || config.orm === 'efcore-dapper') {
    // `dotnet ef` resolves its design-time services from the startup project, and the
    // Infrastructure reference is PrivateAssets=all, so it never flows here transitively.
    presentationPackages.push('Microsoft.EntityFrameworkCore.Design');
  }

  if (presentationFolder === 'API') {
    if (config.swagger !== false) {
      presentationPackages.push('Swashbuckle.AspNetCore');
    }
    if (isJwtAuthMode(config.authMode)) {
      presentationPackages.push('Microsoft.AspNetCore.Authentication.JwtBearer', 'System.IdentityModel.Tokens.Jwt');
    }
  }

  if (config.logging === 'serilog') {
    presentationPackages.push('Serilog.AspNetCore');
  }

  if (config.backgroundJobs === 'hangfire') {
    presentationPackages.push('Hangfire.AspNetCore');
  }

  if (presentationPackages.length > 0) {
    addPackages(cwd, path.join(presentationFolder, `${presentationFolder}.csproj`), presentationPackages, targetFramework);
  }
}

/**
 * Local credentials belong in user secrets, which ASP.NET Core only reads in Development.
 *
 * @param {string} backendDir
 * @param {string} pascalName
 * @param {string} presentationFolder
 */
async function enableUserSecrets(backendDir, pascalName, presentationFolder) {
  const csprojPath = path.join(backendDir, presentationFolder, `${presentationFolder}.csproj`);
  if (!(await pathExists(csprojPath))) {
    return;
  }
  const xml = await fs.readFile(csprojPath, 'utf8');
  if (!xml.includes('<UserSecretsId>')) {
    await writeFile(
      csprojPath,
      xml.replace(
        '</PropertyGroup>',
        `  <UserSecretsId>${pascalName}-${randomUUID()}</UserSecretsId>\n  </PropertyGroup>`,
      ),
    );
  }
}

/**
 * Configure PrivateAssets and IncludeAssets for EF Core design-time/tooling packages in the
 * Infrastructure project and in the startup (API or Web) project.
 *
 * @param {string} backendDir
 * @param {string} presentationFolder
 */
async function configureToolingPrivateAssets(backendDir, presentationFolder) {
  for (const project of ['Infrastructure', presentationFolder]) {
    await markToolingPackagesPrivate(path.join(backendDir, project, `${project}.csproj`));
  }
}

/**
 * @param {string} csprojPath
 */
async function markToolingPackagesPrivate(csprojPath) {
  if (!(await pathExists(csprojPath))) {
    return;
  }

  let xml = await fs.readFile(csprojPath, 'utf8');

  // Match PackageReference for Microsoft.EntityFrameworkCore.Design
  xml = xml.replace(
    /<PackageReference\s+Include="Microsoft\.EntityFrameworkCore\.Design"\s+Version="([^"]+)"\s*\/>/g,
    '<PackageReference Include="Microsoft.EntityFrameworkCore.Design" Version="$1">\n      <PrivateAssets>all</PrivateAssets>\n      <IncludeAssets>runtime; build; native; contentfiles; analyzers; buildtransitive</IncludeAssets>\n    </PackageReference>',
  );

  // Match PackageReference for Microsoft.EntityFrameworkCore.Tools
  xml = xml.replace(
    /<PackageReference\s+Include="Microsoft\.EntityFrameworkCore\.Tools"\s+Version="([^"]+)"\s*\/>/g,
    '<PackageReference Include="Microsoft.EntityFrameworkCore.Tools" Version="$1">\n      <PrivateAssets>all</PrivateAssets>\n      <IncludeAssets>runtime; build; native; contentfiles; analyzers; buildtransitive</IncludeAssets>\n    </PackageReference>',
  );

  await writeFile(csprojPath, xml);
}

/**
 * @param {string} cwd
 * @param {string} csproj
 * @param {string[]} packages
 * @param {string} [targetFramework]
 */
function addPackages(cwd, csproj, packages, targetFramework = CURRENT_TARGET_FRAMEWORK) {
  for (const packageName of packages) {
    runCommand(
      'dotnet',
      buildDotnetAddPackageArgs(csproj, packageName, {
        targetFramework,
        noRestore: true,
      }),
      {
        cwd,
        step: `Add package ${packageName}`,
      },
    );
  }
}

async function removeObsoleteArchitectureFiles(backendDir) {
  const obsolete = [
    path.join('API', 'Routing', 'Router.cs'),
    path.join('API', 'ExceptionHandling', 'GlobalExceptionHandler.cs'),
    path.join('API', 'Endpoints', 'ApiControllerBase.cs'),
    path.join('API', 'Controllers', 'WeatherForecastController.cs'),
    path.join('Application', 'DependencyInjection.cs'),
    path.join('Infrastructure', 'DependencyInjection.cs'),
    path.join('Infrastructure', 'DependencyInjection.Generated.g.cs'),
    path.join('Infrastructure', 'DependencyInjection.Modules.g.cs'),
    path.join('Domain', 'Enums', 'DomainEnums.cs'),
    path.join('Domain', 'ValueObjects', 'ValueObject.cs'),
    path.join('Domain', 'DomainEvents', 'IDomainEvent.cs'),
    path.join('Domain', 'Specifications', 'ISpecification.cs'),
  ];

  for (const relative of obsolete) {
    const absolute = path.join(backendDir, relative);
    if (await pathExists(absolute)) {
      await fs.unlink(absolute);
    }
  }

  for (const relativeDir of [
    path.join('API', 'Endpoints'),
    path.join('API', 'Routing'),
    path.join('API', 'ExceptionHandling'),
    path.join('Domain', 'Enums'),
    path.join('Domain', 'ValueObjects'),
    path.join('Domain', 'DomainEvents'),
    path.join('Domain', 'Specifications'),
  ]) {
    const absolute = path.join(backendDir, relativeDir);
    try {
      const entries = await fs.readdir(absolute);
      if (entries.length === 0) {
        await fs.rmdir(absolute);
      }
    } catch {
      // Folder absent or not empty.
    }
  }
}

/**
 * @param {object} options
 * @param {object} config
 * @param {string} backendDir
 */
async function overlayBackendTemplates(options, config, backendDir) {
  const pascalName = options.pascalName;
  const presentation = config.presentation ?? 'controllers';
  const isWebProject = presentation === 'mvc' || presentation === 'razor-pages';
  const presentationFolder = isWebProject ? 'Web' : 'API';

  // Connection strings based on database
  let connectionString = `Server=localhost;Database=${pascalName};Trusted_Connection=True;TrustServerCertificate=True;MultipleActiveResultSets=True`;
  if (config.database === 'sqlserver') {
    connectionString = `Server=(localdb)\\\\mssqllocaldb;Database=${pascalName}Db;Trusted_Connection=True;TrustServerCertificate=True;MultipleActiveResultSets=True`;
  } else if (config.database === 'postgresql') {
    // No password here: appsettings.json is committed. The README explains user secrets.
    connectionString = `Host=localhost;Port=5432;Database=${pascalName}Db;Username=postgres`;
  } else if (config.database === 'sqlite') {
    connectionString = `Data Source=${pascalName}.db`;
  }

  const replacements = {
    __PASCAL_NAME__: pascalName,
    ...options.replacements,
    __CONNECTION_STRING__: connectionString,
  };

  await copyTemplate(path.join(templatesRoot(), 'backend'), backendDir, replacements);

  if (isWebProject) {
    await fs.rm(path.join(backendDir, 'API'), { recursive: true, force: true });
    await ensureDir(path.join(backendDir, 'Web', 'DependencyInjection'));
    if (presentation === 'mvc') {
      await ensureDir(path.join(backendDir, 'Web', 'ViewModels'));
      await ensureDir(path.join(backendDir, 'Web', 'Controllers'));
      await ensureDir(path.join(backendDir, 'Web', 'Views'));
    } else {
      await ensureDir(path.join(backendDir, 'Web', 'Models'));
      await ensureDir(path.join(backendDir, 'Web', 'Pages'));
    }
  } else {
    if (presentation === 'minimal-api') {
      await fs.rm(path.join(backendDir, 'API', 'Controllers'), { recursive: true, force: true });
      await ensureDir(path.join(backendDir, 'API', 'Endpoints'));
      await writeFile(path.join(backendDir, 'API', 'Endpoints', '.gitkeep'), '\n');
    } else {
      await removeFilesMatching(path.join(backendDir, 'API', 'Endpoints'), () => true);
      await ensureDir(path.join(backendDir, 'API', 'Controllers'));
    }
    await ensureDir(path.join(backendDir, 'API', 'Filters'));
    await ensureDir(path.join(backendDir, 'API', 'Attributes'));
  }

  await removeObsoleteArchitectureFiles(backendDir);
  await ensureDir(path.join(backendDir, 'Domain', 'Entities'));

  if (config.architecture === 'services') {
    await fs.rm(path.join(backendDir, 'Application', 'Behaviors'), { recursive: true, force: true });
    await fs.rm(path.join(backendDir, 'Application', 'Features'), { recursive: true, force: true });
    await ensureDir(path.join(backendDir, 'Application', 'Modules'));
    await writeFile(path.join(backendDir, 'Application', 'Modules', '.gitkeep'), '\n');
  }

  if (config.orm === 'dapper') {
    await removeFilesMatching(path.join(backendDir, 'Infrastructure', 'Persistence'), (filePath) => {
      const base = path.basename(filePath);
      return base === 'ApplicationDbContext.cs' || base.startsWith('ApplicationDbContext.');
    });
    await removeFilesMatching(
      path.join(backendDir, 'Application', 'Abstractions', 'Persistence'),
      (filePath) => path.basename(filePath).startsWith('IApplicationDbContext'),
    );
  }

  if (!shouldGenerateIdentityArtifacts(config.authMode)) {
    await removeFilesMatching(path.join(backendDir, 'Infrastructure', 'Authentication'), () => true);
  }

  // Ensure FrameworkReference in Infrastructure.csproj if identity is enabled
  if (shouldGenerateIdentityArtifacts(config.authMode) && config.orm !== 'dapper') {
    const infraCsprojPath = path.join(backendDir, 'Infrastructure', 'Infrastructure.csproj');
    if (await pathExists(infraCsprojPath)) {
      let contents = await fs.readFile(infraCsprojPath, 'utf8');
      if (!contents.includes('Microsoft.AspNetCore.App')) {
        contents = contents.replace(
          /<\/Project>/,
          `  <ItemGroup>\n    <FrameworkReference Include="Microsoft.AspNetCore.App" />\n  </ItemGroup>\n</Project>`,
        );
        await writeFile(infraCsprojPath, contents);
      }
    }
  }

  await enableUserSecrets(backendDir, pascalName, presentationFolder);

  if (config.swagger === false && !isWebProject) {
    const launchSettingsPath = path.join(backendDir, 'API', 'Properties', 'launchSettings.json');
    const launchSettings = JSON.parse(await fs.readFile(launchSettingsPath, 'utf8'));
    for (const profile of Object.values(launchSettings.profiles)) {
      delete profile.launchUrl;
      profile.launchBrowser = false;
    }
    await writeFile(launchSettingsPath, `${JSON.stringify(launchSettings, null, 2)}\n`);
  }

  // Write tailored appsettings.json
  await writeAppSettings(backendDir, pascalName, connectionString, config, presentationFolder);

  await writeInfrastructureDi(backendDir, pascalName, config);
  await writeApplicationDi(backendDir, pascalName, config);
  await writePresentationDi(backendDir, pascalName, config, presentationFolder);
  await writePresentationProgramCs(backendDir, pascalName, config, presentationFolder);
  await writeGlobalUsings(backendDir, pascalName, config, presentationFolder);

  // If Dapper is selected, write IDbConnectionFactory
  if (config.orm === 'dapper' || config.orm === 'efcore-dapper') {
    await writeDapperConnectionFactory(backendDir, pascalName, config);
  }

  if (config.backgroundJobs === 'hangfire') {
    await writeFile(
      path.join(backendDir, presentationFolder, 'Filters', 'HangfireDashboardAuthorizationFilter.cs'),
      renderHangfireDashboardFilter(pascalName, presentationFolder),
    );
  }

  // If SignalR is selected and API project, write AppHub
  if (config.realtime === 'signalr' && presentationFolder === 'API') {
    await writeSignalRHub(backendDir, pascalName);
  }
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {string} connectionString
 * @param {object} config
 * @param {string} presentationFolder
 */
async function writeAppSettings(targetDir, pascalName, connectionString, config, presentationFolder) {
  const isWeb = presentationFolder === 'Web';
  const appSettings = {
    ConnectionStrings: {
      DefaultConnection: connectionString.replace(/\\\\/g, '\\'),
    },
    AllowedHosts: '*',
  };

  if (!isWeb) {
    appSettings.Cors = {
      AllowedOrigins: [
        'http://localhost:3000',
        'http://localhost:5173',
        'http://localhost:4200',
      ],
    };
  }

  if (config.logging === 'serilog') {
    appSettings.Serilog = {
      MinimumLevel: {
        Default: 'Information',
        Override: {
          Microsoft: 'Warning',
          'Microsoft.AspNetCore': 'Warning',
        },
      },
    };
  }

  if (shouldGenerateIdentityArtifacts(config.authMode)) {
    appSettings.Auth = {
      SeedAdmin: {
        Enabled: false,
        Email: 'admin@example.com',
        Password: '',
      },
    };
  }

  await writeFile(
    path.join(targetDir, presentationFolder, 'appsettings.json'),
    `${JSON.stringify(appSettings, null, 2)}\n`,
  );

  const devSettings = {
    ConnectionStrings: {
      DefaultConnection: connectionString.replace(/\\\\/g, '\\'),
    },
  };

  if (config.logging === 'serilog') {
    devSettings.Serilog = {
      MinimumLevel: {
        Default: 'Debug',
        Override: {
          Microsoft: 'Information',
          'Microsoft.AspNetCore': 'Information',
        },
      },
    };
  }

  await writeFile(
    path.join(targetDir, presentationFolder, 'appsettings.Development.json'),
    `${JSON.stringify(devSettings, null, 2)}\n`,
  );
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
/**
 * @param {string} pascalName
 * @param {object} config
 */
export function renderInfrastructureDi(pascalName, config) {
  let dbRegistration = '';
  let usings = [
    'using Microsoft.Extensions.Configuration;',
    'using Microsoft.Extensions.DependencyInjection;',
    `using ${pascalName}.Infrastructure.Seeders;`,
  ];

  const needsConnectionString =
    config.orm === 'efcore' ||
    config.orm === 'efcore-dapper' ||
    (config.backgroundJobs === 'hangfire' && config.database !== 'sqlite');

  if (needsConnectionString) {
    dbRegistration += `
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("Connection string 'DefaultConnection' was not found.");
`;
  }

  if (config.orm === 'efcore' || config.orm === 'efcore-dapper') {
    usings.push('using Microsoft.EntityFrameworkCore;');
    usings.push(`using ${pascalName}.Application.Abstractions.Persistence;`);
    usings.push(`using ${pascalName}.Infrastructure.Persistence;`);

    let efMethod = 'UseSqlServer';
    if (config.database === 'postgresql') efMethod = 'UseNpgsql';
    if (config.database === 'sqlite') efMethod = 'UseSqlite';

    dbRegistration += `
        services.AddDbContext<ApplicationDbContext>((serviceProvider, options) =>
        {
            options.${efMethod}(connectionString);
            options.AddInterceptors(serviceProvider.GetServices<Microsoft.EntityFrameworkCore.Diagnostics.ISaveChangesInterceptor>());
        });

        services.AddScoped<IApplicationDbContext>(provider =>
            provider.GetRequiredService<ApplicationDbContext>());
`;
  }

  if (config.orm === 'dapper' || config.orm === 'efcore-dapper') {
    usings.push(`using ${pascalName}.Application.Abstractions.Persistence;`);
    usings.push(`using ${pascalName}.Infrastructure.Persistence;`);
    dbRegistration += `
        services.AddScoped<IDbConnectionFactory, DbConnectionFactory>();
`;
  }

  if (config.backgroundJobs === 'hangfire') {
    usings.push('using Hangfire;');
    let storageMethod = 'UseSqlServerStorage(connectionString)';
    if (config.database === 'postgresql') {
      usings.push('using Hangfire.PostgreSql;');
      storageMethod = 'UsePostgreSqlStorage(storage => storage.UseNpgsqlConnection(connectionString))';
    }
    if (config.database === 'sqlite') {
      usings.push('using Hangfire.MemoryStorage;');
      storageMethod = 'UseMemoryStorage()';
    }

    dbRegistration += `
        services.AddHangfire(hangfire =>
        {
            hangfire.SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
                  .UseSimpleAssemblyNameTypeSerializer()
                  .UseRecommendedSerializerSettings()
                  .${storageMethod};
        });
        services.AddHangfireServer();
`;
  }

  dbRegistration += `
        services.AddScoped<DatabaseSeeder>();
        RegisterFeatureInfrastructure(services, configuration);
`;

  const distinctUsings = [...new Set(usings)].join('\n');

  return `${distinctUsings}

namespace ${pascalName}.Infrastructure.DependencyInjection;

public static class InfrastructureServiceExtensions
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
${dbRegistration}
        return services;
    }

    static void RegisterFeatureInfrastructure(
        IServiceCollection services,
        IConfiguration configuration)
    {
        // Feature generator appends optional infrastructure registrations here.
    }
}
`;
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
async function writeInfrastructureDi(targetDir, pascalName, config) {
  await writeFile(
    path.join(targetDir, 'Infrastructure', 'DependencyInjection', 'InfrastructureServiceExtensions.cs'),
    renderInfrastructureDi(pascalName, config),
  );
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
async function writeApplicationDi(targetDir, pascalName, config) {
  const content = renderApplicationServiceExtensions(pascalName, {
    servicesArchitecture: config.architecture === 'services',
    mapping: config.mapping,
  });
  await writeFile(
    path.join(targetDir, 'Application', 'DependencyInjection', 'ApplicationServiceExtensions.cs'),
    content,
  );
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 * @param {string} presentationFolder
 */
async function writePresentationDi(targetDir, pascalName, config, presentationFolder) {
  const authMode = normalizeAuthenticationMode(config.authMode ?? config.authentication, 'none');
  const hasAuth = shouldGenerateIdentityArtifacts(authMode);
  const isJwt = isJwtAuthMode(authMode);
  if (presentationFolder === 'Web') {
    await writeFile(
      path.join(targetDir, 'Web', 'DependencyInjection', 'WebServiceExtensions.cs'),
      renderWebServiceExtensions(pascalName, {
        presentation: config.presentation,
        hasAuth,
        isJwt,
      }),
    );
  } else {
    let extra = '';
    if (config.realtime === 'signalr') {
      extra = '        services.AddSignalR();\n';
    }
    await writeFile(
      path.join(targetDir, 'API', 'DependencyInjection', 'ApiServiceExtensions.cs'),
      renderApiServiceExtensions(pascalName, {
        minimalApi: config.presentation === 'minimal-api',
        extraRegistrations: extra,
        swagger: config.swagger,
        healthChecks: config.healthChecks,
        hasAuth,
        isJwt,
      }),
    );
  }
}

/**
 * Generate layer-specific GlobalUsings.cs for each project.
 *
 * @param {string} backendDir
 * @param {string} pascalName
 * @param {object} config
 * @param {string} presentationFolder
 */
export async function writeGlobalUsings(backendDir, pascalName, config, presentationFolder) {
  // 1. Domain/GlobalUsings.cs (Framework-independent, BCL only)
  const domainUsings = [
    'global using System;',
    'global using System.Collections.Generic;',
    'global using System.Linq;',
    'global using System.Threading;',
    'global using System.Threading.Tasks;',
  ];
  await writeFile(
    path.join(backendDir, 'Domain', 'GlobalUsings.cs'),
    `${domainUsings.join('\n')}\n`,
  );

  // 2. Application/GlobalUsings.cs
  const applicationUsings = [
    'global using System;',
    'global using System.Collections.Generic;',
    'global using System.Linq;',
    'global using System.Threading;',
    'global using System.Threading.Tasks;',
    `global using ${pascalName}.Domain.Common;`,
    `global using ${pascalName}.Domain.Exceptions;`,
    `global using ${pascalName}.Application.Common.Results;`,
    // FluentValidation is always installed in the Application project.
    'global using FluentValidation;',
  ];

  if (config.architecture === 'cqrs-mediatr') {
    applicationUsings.push('global using MediatR;');
  }

  if (config.mapping === 'automapper') {
    applicationUsings.push('global using AutoMapper;');
  }

  await writeFile(
    path.join(backendDir, 'Application', 'GlobalUsings.cs'),
    `${applicationUsings.join('\n')}\n`,
  );

  // 3. Infrastructure/GlobalUsings.cs
  const infrastructureUsings = [
    'global using System;',
    'global using System.Collections.Generic;',
    'global using System.Linq;',
    'global using System.Threading;',
    'global using System.Threading.Tasks;',
    'global using Microsoft.Extensions.Configuration;',
    'global using Microsoft.Extensions.DependencyInjection;',
    'global using Microsoft.Extensions.Logging;',
  ];

  if (config.orm === 'efcore' || config.orm === 'efcore-dapper') {
    infrastructureUsings.push('global using Microsoft.EntityFrameworkCore;');
  }

  if (shouldGenerateIdentityArtifacts(config.authMode) && config.orm !== 'dapper') {
    infrastructureUsings.push(
      'global using Microsoft.AspNetCore.Identity;',
      `global using ${pascalName}.Infrastructure.Identity.Entities;`,
      `global using ${pascalName}.Infrastructure.Identity.Services;`,
    );
  }

  await writeFile(
    path.join(backendDir, 'Infrastructure', 'GlobalUsings.cs'),
    `${infrastructureUsings.join('\n')}\n`,
  );

  // 4. Presentation (API or Web) GlobalUsings.cs
  const isWeb = presentationFolder === 'Web';
  const presentationUsings = [
    'global using System;',
    'global using System.Collections.Generic;',
    'global using System.Linq;',
    'global using System.Threading;',
    'global using System.Threading.Tasks;',
    'global using Microsoft.AspNetCore.Builder;',
    'global using Microsoft.AspNetCore.Http;',
    'global using Microsoft.Extensions.DependencyInjection;',
    'global using Microsoft.Extensions.Hosting;',
    'global using Microsoft.Extensions.Logging;',
  ];

  if (isWeb || config.presentation === 'controllers') {
    presentationUsings.push('global using Microsoft.AspNetCore.Mvc;');
  }

  if (config.architecture === 'cqrs-mediatr') {
    presentationUsings.push('global using MediatR;');
  }

  if (config.logging === 'serilog') {
    presentationUsings.push('global using Serilog;');
  }

  const authMode = normalizeAuthenticationMode(config.authMode ?? config.authentication, 'none');
  if (shouldGenerateIdentityArtifacts(authMode)) {
    const isJwt = isJwtAuthMode(authMode);
    presentationUsings.push(
      'global using Microsoft.AspNetCore.Authorization;',
      `global using ${pascalName}.${presentationFolder}.Attributes;`,
      `global using ${pascalName}.${presentationFolder}.Authorization;`,
      `global using ${pascalName}.${presentationFolder}.Services;`,
      `global using ${pascalName}.Application.Common.Authorization;`,
    );
    if (isJwt) {
      presentationUsings.push(`global using ${pascalName}.${presentationFolder}.Authentication.Services;`);
    }
  }

  await writeFile(
    path.join(backendDir, presentationFolder, 'GlobalUsings.cs'),
    `${presentationUsings.join('\n')}\n`,
  );
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 * @param {string} presentationFolder
 */
async function writePresentationProgramCs(targetDir, pascalName, config, presentationFolder) {
  if (presentationFolder === 'Web') {
    await writeWebProgramCs(targetDir, pascalName, config);
  } else {
    await writeApiProgramCs(targetDir, pascalName, config);
  }
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
async function writeApiProgramCs(targetDir, pascalName, config) {
  const usings = [
    `using ${pascalName}.API.DependencyInjection;`,
    `using ${pascalName}.Application.DependencyInjection;`,
    `using ${pascalName}.Infrastructure.DependencyInjection;`,
  ];

  if (config.logging === 'serilog') {
    usings.push('using Serilog;');
  }

  let serilogBuilder = '';
  let serilogMiddleware = '';
  if (config.logging === 'serilog') {
    serilogBuilder = `
builder.Host.UseSerilog((context, services, configuration) =>
{
    configuration
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext()
        .WriteTo.Console();
});
`;
    serilogMiddleware = 'app.UseSerilogRequestLogging();\n';
  }

  let signalrEndpoint = '';
  if (config.realtime === 'signalr') {
    signalrEndpoint = `app.MapHub<${pascalName}.API.Hubs.AppHub>("/hubs/app");\n`;
  }

  let hangfireEndpoint = '';
  if (config.backgroundJobs === 'hangfire') {
    usings.push('using Hangfire;', `using ${pascalName}.API.Filters;`);
    hangfireEndpoint = renderHangfireDashboardEndpoint();
  }

  const distinctUsings = [...new Set(usings)].join('\n');
  const controllerMapping = config.presentation === 'controllers'
    ? 'app.MapControllers();\n'
    : '';

  const content = `${distinctUsings}

var builder = WebApplication.CreateBuilder(args);
${serilogBuilder}
builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddApiServices(builder.Configuration);

var app = builder.Build();

app.UseExceptionHandler();
${serilogMiddleware}
${config.swagger === false ? '' : `if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

`}if (!app.Environment.IsDevelopment())
{
    app.UseHttpsRedirection();
}

app.UseCors("Client");
${config.healthChecks === false ? '' : 'app.MapHealthChecks("/health");\n'}${hangfireEndpoint}${signalrEndpoint}${controllerMapping}app.Run();
`;

  await writeFile(path.join(targetDir, 'API', 'Program.cs'), content);
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
async function writeWebProgramCs(targetDir, pascalName, config) {
  const usings = [
    `using ${pascalName}.Application.DependencyInjection;`,
    `using ${pascalName}.Infrastructure.DependencyInjection;`,
    `using ${pascalName}.Web.DependencyInjection;`,
  ];

  if (config.logging === 'serilog') {
    usings.push('using Serilog;');
  }

  let serilogBuilder = '';
  let serilogMiddleware = '';
  if (config.logging === 'serilog') {
    serilogBuilder = `
builder.Host.UseSerilog((context, services, configuration) =>
{
    configuration
        .ReadFrom.Configuration(context.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext()
        .WriteTo.Console();
});
`;
    serilogMiddleware = 'app.UseSerilogRequestLogging();\n';
  }

  let hangfireEndpoint = '';
  if (config.backgroundJobs === 'hangfire') {
    usings.push('using Hangfire;', `using ${pascalName}.Web.Filters;`);
    hangfireEndpoint = renderHangfireDashboardEndpoint();
  }

  const isRazor = config.presentation === 'razor-pages';
  const routingEndpoint = isRazor
    ? 'app.MapRazorPages();\n'
    : `app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");\n`;

  const exceptionPath = isRazor ? '/Error' : '/Home/Error';

  const distinctUsings = [...new Set(usings)].join('\n');

  const content = `${distinctUsings}

var builder = WebApplication.CreateBuilder(args);
${serilogBuilder}
builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddWebServices(builder.Configuration);
${config.healthChecks === false ? '' : 'builder.Services.AddHealthChecks();\n'}
var app = builder.Build();

${serilogMiddleware}
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("${exceptionPath}");
    app.UseHsts();
}

app.UseHttpsRedirection();
app.UseStaticFiles();

app.UseRouting();

app.UseAuthorization();
${hangfireEndpoint}
${config.healthChecks === false ? '' : 'app.MapHealthChecks("/health");\n'}${routingEndpoint}app.Run();
`;

  await writeFile(path.join(targetDir, 'Web', 'Program.cs'), content);
}

/**
 * The dashboard is mapped as an endpoint so it always runs after the authentication
 * middleware, wherever the auth module inserts `UseAuthentication()`.
 */
export function renderHangfireDashboardEndpoint() {
  return `app.MapHangfireDashboard("/hangfire", new DashboardOptions
{
    Authorization =
    [
        new HangfireDashboardAuthorizationFilter(
            app.Configuration["Hangfire:DashboardRole"] ?? "Admin"),
    ],
});
`;
}

/**
 * @param {string} ns
 * @param {string} presentationFolder
 */
export function renderHangfireDashboardFilter(ns, presentationFolder) {
  return `using System.Net;
using Hangfire.Dashboard;
using Microsoft.AspNetCore.Authentication;

namespace ${ns}.${presentationFolder}.Filters;

/// <summary>
/// Guards the Hangfire dashboard, which can trigger and delete jobs.
/// When authentication is configured the caller must be signed in and hold the dashboard
/// role ("Admin" unless "Hangfire:DashboardRole" overrides it). Without authentication
/// the dashboard only answers loopback requests in Development and is closed elsewhere.
/// </summary>
public sealed class HangfireDashboardAuthorizationFilter : IDashboardAuthorizationFilter
{
    private readonly string _requiredRole;

    public HangfireDashboardAuthorizationFilter(string requiredRole)
    {
        _requiredRole = requiredRole;
    }

    public bool Authorize(DashboardContext context)
    {
        var httpContext = context.GetHttpContext();
        var schemes = httpContext.RequestServices.GetService<IAuthenticationSchemeProvider>();
        var authenticationConfigured = schemes is not null
            && schemes.GetAllSchemesAsync().GetAwaiter().GetResult().Any();

        if (authenticationConfigured)
        {
            return httpContext.User.Identity?.IsAuthenticated == true
                && httpContext.User.IsInRole(_requiredRole);
        }

        var environment = httpContext.RequestServices.GetRequiredService<IHostEnvironment>();
        return environment.IsDevelopment() && IsLocalRequest(httpContext);
    }

    private static bool IsLocalRequest(HttpContext httpContext)
    {
        if (httpContext.Request.Headers.ContainsKey("X-Forwarded-For"))
        {
            return false;
        }

        var remoteAddress = httpContext.Connection.RemoteIpAddress;
        return remoteAddress is not null && IPAddress.IsLoopback(remoteAddress);
    }
}
`;
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 * @param {object} config
 */
async function writeDapperConnectionFactory(targetDir, pascalName, config) {
  // Interface in Application
  const iface = `using System.Data;

namespace ${pascalName}.Application.Abstractions.Persistence;

public interface IDbConnectionFactory
{
    IDbConnection CreateConnection();
}
`;
  await writeFile(path.join(targetDir, 'Application', 'Abstractions', 'Persistence', 'IDbConnectionFactory.cs'), iface);

  // Implementation in Infrastructure
  let connectionClass = 'SqlConnection';
  let connectionUsing = 'using Microsoft.Data.SqlClient;';
  if (config.database === 'postgresql') {
    connectionClass = 'NpgsqlConnection';
    connectionUsing = 'using Npgsql;';
  } else if (config.database === 'sqlite') {
    connectionClass = 'SqliteConnection';
    connectionUsing = 'using Microsoft.Data.Sqlite;';
  }

  const typeHandlers = {
    sqlite: { className: 'SqliteTypeHandlers', render: renderSqliteTypeHandlers },
    postgresql: { className: 'PostgreSqlTypeHandlers', render: renderPostgreSqlTypeHandlers },
  }[config.database];

  const impl = `using System.Data;
using Microsoft.Extensions.Configuration;
using ${pascalName}.Application.Abstractions.Persistence;
${connectionUsing}

namespace ${pascalName}.Infrastructure.Persistence;

public class DbConnectionFactory : IDbConnectionFactory
{
    private readonly string _connectionString;
${typeHandlers ? `
    static DbConnectionFactory()
    {
        ${typeHandlers.className}.Register();
    }
` : ''}
    public DbConnectionFactory(IConfiguration configuration)
    {
        _connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("Connection string 'DefaultConnection' was not found.");
    }

    public IDbConnection CreateConnection()
    {
        return new ${connectionClass}(_connectionString);
    }
}
`;
  await writeFile(path.join(targetDir, 'Infrastructure', 'Persistence', 'DbConnectionFactory.cs'), impl);

  if (typeHandlers) {
    await writeFile(
      path.join(targetDir, 'Infrastructure', 'Persistence', `${typeHandlers.className}.cs`),
      typeHandlers.render(pascalName),
    );
  }
}

/**
 * Npgsql rejects DateTime values that are not UTC for "timestamp with time zone".
 *
 * @param {string} ns
 */
export function renderPostgreSqlTypeHandlers(ns) {
  return `using System.Data;
using Dapper;

namespace ${ns}.Infrastructure.Persistence;

/// <summary>
/// Writes DateTime and DateTimeOffset as UTC, the only form PostgreSQL accepts for
/// "timestamp with time zone". Values without a time zone are taken as UTC.
/// </summary>
internal static class PostgreSqlTypeHandlers
{
    public static void Register()
    {
        // Built-in mappings take precedence over handlers, so they are removed first.
        SqlMapper.RemoveTypeMap(typeof(DateTime));
        SqlMapper.RemoveTypeMap(typeof(DateTime?));
        SqlMapper.RemoveTypeMap(typeof(DateTimeOffset));
        SqlMapper.RemoveTypeMap(typeof(DateTimeOffset?));
        SqlMapper.AddTypeHandler(new DateTimeHandler());
        SqlMapper.AddTypeHandler(new DateTimeOffsetHandler());
    }

    private sealed class DateTimeHandler : SqlMapper.TypeHandler<DateTime>
    {
        public override void SetValue(IDbDataParameter parameter, DateTime value)
        {
            parameter.Value = value.Kind == DateTimeKind.Unspecified
                ? DateTime.SpecifyKind(value, DateTimeKind.Utc)
                : value.ToUniversalTime();
        }

        public override DateTime Parse(object value) => (DateTime)value;
    }

    private sealed class DateTimeOffsetHandler : SqlMapper.TypeHandler<DateTimeOffset>
    {
        public override void SetValue(IDbDataParameter parameter, DateTimeOffset value)
        {
            parameter.Value = value.ToUniversalTime();
        }

        public override DateTimeOffset Parse(object value) => value is DateTimeOffset offset
            ? offset
            : new DateTimeOffset(DateTime.SpecifyKind((DateTime)value, DateTimeKind.Utc));
    }
}
`;
}

/**
 * SQLite has no native Guid, DateTime, DateTimeOffset, or decimal storage class: the driver
 * writes them as TEXT and Dapper cannot convert that text back without explicit handlers.
 *
 * @param {string} ns
 */
export function renderSqliteTypeHandlers(ns) {
  return `using System.Data;
using System.Globalization;
using Dapper;

namespace ${ns}.Infrastructure.Persistence;

/// <summary>
/// Reads the TEXT values that SQLite stores for Guid, DateTime, DateTimeOffset, and decimal.
/// Values are written unchanged so the driver keeps the same format EF Core uses.
/// </summary>
internal static class SqliteTypeHandlers
{
    public static void Register()
    {
        SqlMapper.AddTypeHandler(new GuidHandler());
        SqlMapper.AddTypeHandler(new DateTimeHandler());
        SqlMapper.AddTypeHandler(new DateTimeOffsetHandler());
        SqlMapper.AddTypeHandler(new DecimalHandler());
    }

    private abstract class PassThroughHandler<T> : SqlMapper.TypeHandler<T>
    {
        public override void SetValue(IDbDataParameter parameter, T? value)
        {
            parameter.Value = value is null ? DBNull.Value : value;
        }
    }

    private sealed class GuidHandler : PassThroughHandler<Guid>
    {
        public override Guid Parse(object value) => value switch
        {
            Guid guid => guid,
            byte[] bytes => new Guid(bytes),
            _ => Guid.Parse(Convert.ToString(value, CultureInfo.InvariantCulture)!),
        };
    }

    private sealed class DateTimeHandler : PassThroughHandler<DateTime>
    {
        public override DateTime Parse(object value) => value is DateTime dateTime
            ? dateTime
            : DateTime.Parse(
                Convert.ToString(value, CultureInfo.InvariantCulture)!,
                CultureInfo.InvariantCulture,
                DateTimeStyles.RoundtripKind);
    }

    private sealed class DateTimeOffsetHandler : PassThroughHandler<DateTimeOffset>
    {
        public override DateTimeOffset Parse(object value) => value is DateTimeOffset dateTimeOffset
            ? dateTimeOffset
            : DateTimeOffset.Parse(
                Convert.ToString(value, CultureInfo.InvariantCulture)!,
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal);
    }

    private sealed class DecimalHandler : PassThroughHandler<decimal>
    {
        public override decimal Parse(object value) =>
            Convert.ToDecimal(value, CultureInfo.InvariantCulture);
    }
}
`;
}

/**
 * @param {string} targetDir
 * @param {string} pascalName
 */
async function writeSignalRHub(targetDir, pascalName) {
  const hub = `using Microsoft.AspNetCore.SignalR;

namespace ${pascalName}.API.Hubs;

public class AppHub : Hub
{
    public async Task SendMessage(string user, string message)
    {
        await Clients.All.SendAsync("ReceiveMessage", user, message);
    }
}
`;
  await writeFile(path.join(targetDir, 'API', 'Hubs', 'AppHub.cs'), hub);
}
