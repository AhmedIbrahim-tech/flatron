import { promises as fs } from 'node:fs';
import path from 'node:path';
import { applyReplacements, copyTemplate, templatesRoot, writeFile } from '../utils/filesystem.js';
import { BOOTSTRAP_STYLESHEET, readUiStylesheet } from './frontend/ui-styles.js';

const WEB_RULES = `
main > .ui-auth-card {
  margin-inline: auto;
}

.ui-nav-actions form {
  margin: 0;
}

.ui-mobile-panel form {
  display: grid;
}

.ui-input.input-validation-error {
  border-color: var(--ui-danger);
}

.field-validation-valid,
.validation-summary-valid {
  display: none;
}

.validation-summary-errors ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
`;

export function webStylesheet() {
  return `${readUiStylesheet().trimEnd()}\n${WEB_RULES}`;
}

export function renderNavigation(ns, links) {
  const rows = links.map(
    ({ label, path: href, isPublic }) => `        new("${label}", "${href}", ${isPublic}),`,
  );
  return `using System.Security.Claims;

namespace ${ns}.Web.Navigation;

public sealed record NavigationLink(string Label, string Path, bool IsPublic);

public static class GeneratedNavigation
{
    private static readonly NavigationLink[] Links =
    [${rows.length > 0 ? `\n${rows.join('\n')}\n    ` : ''}];

    public static IEnumerable<NavigationLink> For(ClaimsPrincipal user) =>
        Links.Where(link => link.IsPublic || user.Identity?.IsAuthenticated == true);
}
`;
}

export async function writeWebShell(webDir, presentation, replacements) {
  const isRazor = presentation === 'razor-pages';
  const templates = path.join(templatesRoot(), 'web');
  const read = async (name) =>
    applyReplacements(await fs.readFile(path.join(templates, name), 'utf8'), replacements);
  const pages = path.join(webDir, isRazor ? 'Pages' : 'Views');
  const home = isRazor ? pages : path.join(pages, 'Home');
  const shared = path.join(pages, 'Shared');

  await writeFile(path.join(shared, '_Layout.cshtml'), await read('_Layout.cshtml'));
  await writeFile(
    path.join(home, 'Index.cshtml'),
    `${isRazor ? '@page\n@model IndexModel\n' : ''}${await read('Index.cshtml')}`,
  );
  await writeFile(
    path.join(isRazor ? pages : shared, 'Error.cshtml'),
    `${isRazor ? '@page\n@model ErrorModel\n' : ''}${await read('Error.cshtml')}`,
  );
  await copyTemplate(path.join(templates, 'wwwroot'), path.join(webDir, 'wwwroot'), replacements);
  await writeFile(
    path.join(webDir, 'wwwroot', 'css', 'site.css'),
    BOOTSTRAP_STYLESHEET.replace('"bootstrap/', '"../lib/bootstrap/'),
  );
  await writeFile(path.join(webDir, 'wwwroot', 'css', 'app-shell.css'), webStylesheet());
  await writeFile(
    path.join(webDir, 'Navigation', 'GeneratedNavigation.cs'),
    renderNavigation(replacements.__PASCAL_NAME__, []),
  );
  await removePlaceholders(pages, home, webDir, isRazor);
}

async function removePlaceholders(pages, home, webDir, isRazor) {
  const obsolete = [
    path.join(pages, 'Shared', '_Layout.cshtml.css'),
    path.join(home, 'Privacy.cshtml'),
    ...(isRazor ? [path.join(home, 'Privacy.cshtml.cs')] : []),
  ];
  await Promise.all(obsolete.map((file) => fs.rm(file, { force: true })));
  if (!isRazor) {
    const controller = path.join(webDir, 'Controllers', 'HomeController.cs');
    const source = await fs.readFile(controller, 'utf8');
    await writeFile(
      controller,
      source.replace(/ {4}public IActionResult Privacy\(\)\r?\n {4}\{[^}]*\}\r?\n(\r?\n)?/, ''),
    );
  }
}
