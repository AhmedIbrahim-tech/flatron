import fs from 'node:fs';
import path from 'node:path';
import { renderNavigation, webStylesheet } from '../../generators/web-shell.js';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { usesIdentityAuth } from '../feature-profile.js';
import { isMvc, isRazorPages } from './architecture.js';
import { projectFeatures } from './schema-naming.js';
import { fieldLabel } from './web-forms.js';

function navigationLinks(config) {
  const isProtected = usesIdentityAuth(config);
  const features = new Map(
    Object.values(projectFeatures(config))
      .filter((feature) => feature?.plural)
      .map(({ plural, publicRead }) => [plural, publicRead === true]),
  );
  if (config.feature) {
    features.set(config.feature.pluralName, config.surface?.public === true);
  }
  return [...features]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([plural, publicRead]) => ({
      label: fieldLabel(plural),
      path: `/${plural}`,
      isPublic: !isProtected || publicRead,
    }));
}

export function connectWebLayout(source, ns) {
  if (!source?.trim()) {
    return source;
  }
  let next = source;
  if (!next.includes('app-shell.css')) {
    next = next.replace(
      /^([ \t]*)<\/head>/m,
      '$1    <link rel="stylesheet" href="~/css/app-shell.css" asp-append-version="true" />\n$&',
    );
  }
  const menu = /(<ul class="navbar-nav[^>]*>[\s\S]*?)^([ \t]*)<\/ul>/m;
  if (!next.includes('GeneratedNavigation')) {
    next = next.replace(menu, (match, start, indent) => `${start}${indent}    @foreach (var link in ${ns}.Web.Navigation.GeneratedNavigation.For(User))
${indent}    {
${indent}        <li class="nav-item">
${indent}            <a class="nav-link text-dark" href="@Url.Content($"~{link.Path}")">@link.Label</a>
${indent}        </li>
${indent}    }
${indent}</ul>`);
  }
  if (!next.includes('_AccountLinks')) {
    next = next.replace(menu, '$&\n$2<partial name="_AccountLinks" optional="true" />');
  }
  return next;
}

export function planWebNavigation(config) {
  if (!isMvc(config.presentation) && !isRazorPages(config.presentation)) {
    return [];
  }
  const ns = config.projectName;
  const web = (...segments) => getBackendFilePath(config, 'Web', ...segments);
  const layout = web(isMvc(config.presentation) ? 'Views' : 'Pages', 'Shared', '_Layout.cshtml');
  const hasLayout = Boolean(config.projectRoot) && fs.existsSync(path.join(config.projectRoot, layout));

  return [
    {
      relativePath: web('Navigation', 'GeneratedNavigation.cs'),
      update: () => renderNavigation(ns, navigationLinks(config)),
    },
    {
      relativePath: web('wwwroot', 'css', 'app-shell.css'),
      update: (existing) => (existing?.trim() ? existing : webStylesheet()),
    },
    ...(hasLayout
      ? [{ relativePath: layout, update: (existing) => connectWebLayout(existing, ns) }]
      : []),
  ];
}
