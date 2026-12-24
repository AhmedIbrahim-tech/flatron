import path from 'node:path';
import { writeFile } from '../utils/filesystem.js';
import { describeFrontend } from '../models/frontend.js';
import { isCookieAuthMode, isJwtAuthMode, shouldGenerateIdentityArtifacts } from '../models/backend.js';
import { readPackageMeta } from '../cli/arguments.js';
import { resolveProjectPaths } from '../utils/project-paths.js';

/**
 * How to set up the database and the values that must not be committed.
 *
 * @param {object} backend
 * @param {string} startupProject
 */
function configurationSection(backend, startupProject) {
  const lines = ['## Database and Secrets', ''];

  if (backend.database === 'postgresql') {
    lines.push(
      'The committed connection string has no password. Store the full one in user secrets for local development:',
      '',
      '```bash',
      `dotnet user-secrets set "ConnectionStrings:DefaultConnection" "Host=localhost;Port=5432;Database=<name>;Username=<user>;Password=<password>" --project ${startupProject}`,
      '```',
      '',
    );
  }

  if (backend.orm !== 'dapper') {
    lines.push(
      'Create and apply the first migration:',
      '',
      '```bash',
      `dotnet ef migrations add Initial --project Infrastructure --startup-project ${startupProject} --output-dir Persistence/Migrations`,
      `dotnet ef database update --project Infrastructure --startup-project ${startupProject}`,
      '```',
      '',
    );
  }

  lines.push('In production, set configuration through environment variables or your secret store:', '');
  lines.push('- `ConnectionStrings__DefaultConnection`');
  if (isJwtAuthMode(backend.authentication)) {
    lines.push(
      '- `Jwt__SigningKey`: a random value of at least 32 bytes. The API does not start in production without it.',
    );
  }
  lines.push('');

  return lines;
}

/**
 * @param {object} options
 */
export async function writeGeneratedReadme(options) {
  const pm = options.packageManager ?? 'npm';
  const installCmd = pm === 'yarn' ? 'yarn' : `${pm} install`;
  const devCmd = pm === 'yarn' ? 'yarn dev' : `${pm} run dev`;
  const frontend = options.frontend ?? { enabled: false };
  const backend = options.backend?.enabled || options.backend === true
    ? (typeof options.backend === 'object' ? options.backend : { enabled: true })
    : { enabled: false };

  const paths = options.paths ?? resolveProjectPaths({
    backend,
    frontend,
  });

  const isWeb = backend.presentation === 'mvc' || backend.presentation === 'razor-pages';
  const startupProject = isWeb ? 'Web' : 'API';
  const sections = [];

  sections.push(`# ${options.displayName}`, '', `Generated with Flatron.`, '');

  sections.push('## Project Architecture', '');
  if (backend.enabled) {
    const isBackendNested = paths.backend === 'Backend';
    const prefix = isBackendNested ? 'Backend/' : '';
    const hub = backend.realtime === 'signalr' && !isWeb;
    sections.push(
      `### Backend (${isWeb ? (backend.presentation === 'mvc' ? 'ASP.NET Core MVC' : 'ASP.NET Core Razor Pages') : 'ASP.NET Core Web API'})`,
      `- **Architecture**: Clean Architecture (${backend.architecture === 'services' ? 'Application Services' : 'CQRS + MediatR'})`,
      `- **Data Access**: ${backend.orm === 'dapper' ? 'Dapper' : backend.orm === 'efcore-dapper' ? 'EF Core + Dapper' : 'Entity Framework Core'}`,
      `- **Database**: ${backend.database === 'postgresql' ? 'PostgreSQL' : backend.database === 'sqlite' ? 'SQLite' : 'SQL Server'}`,
      `- **Logging**: ${backend.logging === 'ilogger' ? 'Built-in ILogger' : 'Serilog'}`,
      `- **Authentication**: ${!shouldGenerateIdentityArtifacts(backend.authentication) ? 'None' : isCookieAuthMode(backend.authentication) ? 'ASP.NET Core Identity' : 'ASP.NET Core Identity + JWT'}`,
      ...(hub ? ['- **Real Time**: SignalR hub (`/hubs/app`)'] : []),
      ...(hub && options.modules?.notifications
        ? ['- **Notifications**: pushed to the signed-in recipient over `/hubs/notifications`']
        : []),
      ...(backend.backgroundJobs === 'hangfire'
        ? [
            '- **Background Jobs**: Hangfire dashboard (`/hangfire`), limited to the `Admin` role, or to local requests in Development when authentication is off',
          ]
        : []),
      '',
      'Folder structure:',
      isWeb
        ? `- \`${prefix}Web/\` — ${backend.presentation === 'mvc' ? 'controllers, views, view models' : 'Razor Pages'}, layer DI`
        : `- \`${prefix}API/\` — ${backend.presentation === 'minimal-api' ? 'endpoints' : 'controllers'}, \`Contracts/Router.cs\`, middleware, filters, hubs, layer DI`,
      `- \`${prefix}Application/\` — feature use cases (\`${backend.architecture === 'services' ? 'Modules/{Name}' : 'Features/{Name}/Commands|Queries|DTOs'}\`), abstractions, layer DI`,
      `- \`${prefix}Domain/\` — entities, value objects, domain events, specifications, exceptions`,
      `- \`${prefix}Infrastructure/\` — persistence, identity, authentication implementations, seeders, layer DI`,
      `- \`${prefix}${options.pascalName}.slnx\` — solution file`,
      '',
    );
  }

  if (frontend.enabled) {
    const isFrontendNested = paths.frontend === 'Frontend';
    const prefix = isFrontendNested ? 'Frontend/' : '';
    sections.push(
      `### Frontend (${describeFrontend(frontend)})`,
      `- **Language**: ${frontend.language === 'javascript' ? 'JavaScript' : 'TypeScript'}`,
      `- **Styling**: ${frontend.styling === 'bootstrap' ? 'Bootstrap' : 'Tailwind CSS'}`,
      `- **State**: ${frontend.state === 'zustand' ? 'Zustand' : frontend.state === 'none' ? 'None' : frontend.library === 'angular' ? 'NgRx' : 'Redux Toolkit'}`,
      `- **HTTP Client**: ${frontend.httpClient === 'fetch' ? 'Fetch API' : frontend.library === 'angular' ? 'Angular HttpClient' : 'Axios'}`,
      `- **Forms**: ${frontend.forms === 'none' ? 'None' : frontend.library === 'angular' ? 'Angular Reactive Forms' : 'React Hook Form + Zod'}`,
      `- **Component System**: ${frontend.componentSystem === 'shadcn' ? 'shadcn/ui' : frontend.componentSystem === 'mui' ? 'Material UI' : frontend.componentSystem === 'antd' ? 'Ant Design' : 'None'}`,
      `- **Layout Foundations**: Auth Layout (\`/login\`, \`/register\`, \`/forgot-password\`), Dashboard Layout (\`/dashboard\`), Website Layout (\`/\`)`,
      ...(frontend.realtime === 'signalr' ? ['- **Real Time**: SignalR client'] : []),
      '',
      isFrontendNested ? `- \`${prefix}\` — Frontend application root` : `- Frontend files live at the project root`,
      '',
    );
  }

  sections.push('## Requirements', '');
  if (frontend.enabled) {
    sections.push('- Node.js 20+');
  }
  if (backend.enabled) {
    sections.push(
      '- .NET SDK 10.0+',
      backend.database === 'postgresql'
        ? '- PostgreSQL Server'
        : backend.database === 'sqlite'
          ? '- SQLite (embedded)'
          : '- SQL Server (LocalDB, SQL Server Express, or Docker)',
    );
  }
  sections.push('');

  if (backend.enabled) {
    const isBackendNested = paths.backend === 'Backend';
    sections.push(
      '## Run the Backend API',
      '',
      '```bash',
      ...(isBackendNested ? ['cd Backend'] : []),
      'dotnet restore',
      'dotnet build',
      `dotnet run --project ${startupProject}`,
      '```',
      '',
      ...(isWeb
        ? ['The console prints the address the site listens on.']
        : [
            `The API listens on \`http://localhost:5000\`${backend.swagger === false ? '' : ' (Swagger UI at `/swagger` in Development)'}.`,
          ]),
      ...(backend.healthChecks === false ? [] : ['The health check endpoint is `/health`.']),
      '',
      ...configurationSection(backend, startupProject),
    );
  }

  if (frontend.enabled) {
    const isFrontendNested = paths.frontend === 'Frontend';
    sections.push(
      '## Run the Frontend Client',
      '',
      '```bash',
      ...(isFrontendNested ? ['cd Frontend'] : []),
      installCmd,
      devCmd,
      '```',
      '',
    );
  }

  const pkg = readPackageMeta();
  sections.push('---', `Generated with Flatron v${pkg.version}`, '');

  await writeFile(
    path.join(options.targetDirectory, 'README.md'),
    `${sections.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`,
  );
}
