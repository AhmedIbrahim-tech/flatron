import { ensureImport } from '../../utils/ts-source.js';
import { registerFeaturePermissions } from '../permissions/permissions.generator.js';

const PERMISSION_GROUPS = [
  ['Users', ['View', 'Manage']],
  ['Notifications', ['Send']],
  ['Audit', ['View']],
];

export function mergeAppPermissions(config) {
  return (source) =>
    /public static class PermissionConstants\b/.test(source)
      ? PERMISSION_GROUPS.reduce(
          (contents, [feature, actions]) => registerFeaturePermissions(config, feature, actions).update(contents),
          source,
        )
      : null;
}

function replaceImport(source, name, importLine) {
  return source.replace(new RegExp(`^import \\{ ${name} \\} from "[^"]+";$`, 'm'), importLine);
}

export function mergeReactProviders(source) {
  if (source.includes('<AuthInitializer')) {
    return source;
  }
  if (source.split('{children}').length !== 2) {
    return null;
  }
  return ensureImport(
    source.replace('{children}', '<AuthInitializer>{children}</AuthInitializer>'),
    'import { AuthInitializer } from "@/modules/auth/components/AuthInitializer";',
  );
}

export function mergeReactAuthPage(previousForm, form) {
  return (source) => {
    if (source.includes(`<${form}`) || source.includes('@/modules/auth/pages/')) {
      return source;
    }
    const element = new RegExp(`<${previousForm}\\b[^>]*/>`);
    return element.test(source)
      ? replaceImport(
          source.replace(element, `<${form} />`),
          previousForm,
          `import { ${form} } from "@/modules/auth/components/${form}";`,
        )
      : null;
  };
}

export function mergeReactDashboardLayout(hasAccountSlot) {
  return (source) => {
    if (source.includes('<AuthGate')) {
      return source;
    }
    const shell = /^([ \t]*)<DashboardShell\b[\s\S]*?^\1<\/DashboardShell>/m;
    if (!shell.test(source)) {
      return null;
    }
    const addsAccount = hasAccountSlot && !/\baccount=\{/.test(source);
    const guarded = source.replace(shell, (block, indent) => {
      const content = addsAccount
        ? block.replace('<DashboardShell', `<DashboardShell\n${indent}  account={<AccountMenu />}`)
        : block;
      const nested = content.split('\n').map((line) => (line ? `  ${line}` : line));
      return [`${indent}<AuthGate>`, ...nested, `${indent}</AuthGate>`].join('\n');
    });
    const withGate = ensureImport(guarded, 'import { AuthGate } from "@/modules/auth/components/AuthGate";');
    return addsAccount
      ? ensureImport(withGate, 'import { AccountMenu } from "@/modules/auth/components/AccountMenu";')
      : withGate;
  };
}

const ANGULAR_PLACEHOLDER = /window\.setTimeout\(\(\) => \{[\s\S]*?Enable the auth module[\s\S]*?\}, \d+\);/;

export function mergeAngularAuthPage(action) {
  return (source) => {
    if (source.includes('AuthActions.')) {
      return source;
    }
    const loading = '  readonly loading = signal(false);\n';
    if (!ANGULAR_PLACEHOLDER.test(source) || !source.includes(loading)) {
      return null;
    }
    const contents = source
      .replace(ANGULAR_PLACEHOLDER, `this.store.dispatch(${action});`)
      .replace(
        loading,
        `${loading}  private readonly store = inject(Store);
  private readonly status = this.store.selectSignal(selectAuthStatus);
  private readonly serverError = this.store.selectSignal(selectAuthError);
  private readonly showResult = effect(() => {
    this.loading.set(this.status() === "loading");
    this.error.set(this.serverError());
  });
`,
      )
      .replace(/^import \{ ([^}]*\bsignal\b[^}]*) \} from "@angular\/core";$/m, (line, names) => {
        const imported = new Set(names.split(',').map((name) => name.trim()));
        return `import { ${[...imported, ...['effect', 'inject'].filter((name) => !imported.has(name))].join(', ')} } from "@angular/core";`;
      });
    return [
      'import { selectAuthError, selectAuthStatus } from "../../core/auth/auth.selectors";',
      'import { AuthActions } from "../../core/auth/auth.actions";',
      'import { Store } from "@ngrx/store";',
    ].reduce(ensureImport, contents);
  };
}
