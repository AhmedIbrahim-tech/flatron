import { ANGULAR_ACCESS_TOKEN_PROVIDER } from '../../generators/frontend/angular/signalr.js';
import { isCookieAuthMode } from '../../models/backend.js';
import { paths } from '../modules-orchestrator-helpers.js';

/**
 * V4 Authentication — Angular module generator.
 *
 * Security model (mirrors the React generator):
 *  - The access token lives in RUNTIME MEMORY ONLY (NgRx state + a signal-backed
 *    `AuthTokenStore` read synchronously by the interceptor). It is never
 *    persisted to localStorage/sessionStorage.
 *  - The refresh token is an HttpOnly cookie sent via `withCredentials`.
 *  - `RefreshClient` builds an `HttpClient` from `HttpBackend`, which bypasses
 *    ALL interceptors — the refresh call can therefore never recurse through the
 *    401-refresh interceptor.
 *  - A shared `AuthRefreshCoordinator` performs a single-flight refresh so a
 *    burst of concurrent 401s only triggers one refresh.
 *  - `provideAppInitializer` performs one silent refresh at startup; anonymous
 *    visitors are handled quietly (no toast).
 *
 * @param {{ frontendStrategy?: { library?: string, framework?: string }, projectName?: string }} config
 * @returns {{
 *   files: { relativePath: string, contents: string, writeMode?: string }[],
 *   registryUpdates: { relativePath: string, update: (existing: string) => string }[],
 * }}
 */
export function planAuthAngularModule(config) {
  const cookies = isCookieAuthMode(config?.manifest?.backend?.authentication);
  const coreBase = (...segments) => paths.client('app', 'core', 'auth', ...segments);
  const authFeatureBase = (...segments) => paths.angularFeature('auth', ...segments);

  /** @type {{ relativePath: string, contents: string, writeMode?: string }[]} */
  const files = [
    { relativePath: coreBase('auth.models.ts'), contents: renderModels(cookies) },
    { relativePath: coreBase('refresh-client.ts'), contents: renderRefreshClient(cookies) },
    { relativePath: coreBase('auth.service.ts'), contents: renderService(cookies) },
    { relativePath: coreBase('auth.token-store.ts'), contents: renderTokenStore() },
    { relativePath: coreBase('auth.state.ts'), contents: renderState() },
    { relativePath: coreBase('auth.actions.ts'), contents: renderActions() },
    { relativePath: coreBase('auth.reducer.ts'), contents: renderReducer() },
    { relativePath: coreBase('auth.effects.ts'), contents: renderEffects() },
    { relativePath: coreBase('auth.selectors.ts'), contents: renderSelectors() },
    {
      relativePath: coreBase('auth.refresh-coordinator.ts'),
      contents: renderRefreshCoordinator(),
    },
    { relativePath: coreBase('auth.interceptor.ts'), contents: renderInterceptor() },
    { relativePath: coreBase('auth.guard.ts'), contents: renderAuthGuard() },
    { relativePath: coreBase('permission.guard.ts'), contents: renderPermissionGuard() },
    { relativePath: coreBase('auth.providers.ts'), contents: renderProviders() },
    { relativePath: coreBase('account-menu.component.ts'), contents: ACCOUNT_MENU },
    {
      relativePath: paths.client('app', 'core', 'services', 'access-token.provider.ts'),
      contents: ANGULAR_ACCESS_TOKEN_PROVIDER,
      writeMode: 'ifMissing',
    },
    {
      relativePath: authFeatureBase('login.page.ts'),
      contents: renderLoginPage(),
      writeMode: 'replace',
    },
    {
      relativePath: authFeatureBase('register.page.ts'),
      contents: renderRegisterPage(),
      writeMode: 'replace',
    },
  ];

  /** @type {{ relativePath: string, update: (existing: string) => string }[]} */
  const registryUpdates = [
    {
      relativePath: paths.client('app', 'app.config.ts'),
      update: (existing) => buildAngularAppConfigUpdate(existing),
    },
    {
      relativePath: paths.client('app', 'app.routes.ts'),
      update: (existing) => buildAngularRoutesGuardUpdate(existing),
    },
    {
      relativePath: paths.client(
        'app',
        'layouts',
        'dashboard-layout',
        'dashboard-layout.component.ts',
      ),
      update: buildAngularAccountMenuUpdate,
    },
  ];

  return { files, registryUpdates };
}

// ===========================================================================
// Registry patchers
// ===========================================================================

/**
 * Idempotently wires the auth interceptor and `provideAuth()` into the
 * generated `app.config.ts`.
 * @param {string} existing
 * @returns {string}
 */
export function buildAngularAppConfigUpdate(existing) {
  if (!existing || !existing.includes('withInterceptors(')) {
    return existing;
  }
  if (existing.includes('...provideAuth()')) {
    return existing;
  }

  let content = existing;
  content = ensureImport(
    content,
    'import { authInterceptor } from "./core/auth/auth.interceptor";',
  );
  content = ensureImport(
    content,
    'import { provideAuth } from "./core/auth/auth.providers";',
  );

  content = content.replace(/withInterceptors\(\[([^\]]*)\]\)/, (match, inner) => {
    const items = String(inner)
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (!items.includes('authInterceptor')) {
      items.push('authInterceptor');
    }
    return `withInterceptors([${items.join(', ')}])`;
  });

  content = content.replace(
    /(providers:\s*\[)(\r?\n)/,
    (match, open, newline) => `${open}${newline}    ...provideAuth(),${newline}`,
  );

  return content;
}

/**
 * Idempotently guards the dashboard route tree with `authGuard`.
 * @param {string} existing
 * @returns {string}
 */
export function buildAngularRoutesGuardUpdate(existing) {
  if (!existing || existing.includes('authGuard')) {
    return existing;
  }
  if (!existing.includes('DashboardLayoutComponent')) {
    return existing;
  }

  let content = ensureImport(
    existing,
    'import { authGuard } from "./core/auth/auth.guard";',
  );

  content = content.replace(
    /(path:\s*"dashboard",\r?\n\s*component:\s*DashboardLayoutComponent,)(\r?\n)/,
    (match, head, newline) => `${head}${newline}    canActivate: [authGuard],${newline}`,
  );

  return content;
}

/**
 * Idempotently replace the sign-in link of the dashboard top bar with the
 * account menu. A layout the user has rewritten is left alone.
 * @param {string} existing
 * @returns {string}
 */
export function buildAngularAccountMenuUpdate(existing) {
  const link = /<a routerLink="\/login" class="ui-btn ui-btn-ghost">[^<]*<\/a>/;
  if (!existing || existing.includes('AccountMenuComponent') || !link.test(existing)) {
    return existing;
  }
  return ensureImport(
    existing.replace(link, '<app-account-menu />').replace(/imports: \[/, 'imports: [AccountMenuComponent, '),
    'import { AccountMenuComponent } from "../../core/auth/account-menu.component";',
  );
}

// ===========================================================================
// core/auth file renderers
// ===========================================================================

function renderModels(cookies) {
  return `export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  displayName: string;
  password: string;
}

${
  cookies
    ? `/** The API signs in with an HttpOnly cookie, so there is never an access token. */
export interface AuthResponse {
  accessToken: null;`
    : `/**
 * Login/refresh responses carry the access token in the body (kept in memory
 * only). The refresh token is set separately as an HttpOnly cookie by the API.
 */
export interface AuthResponse {
  accessToken: string;`
}
  user: AuthUser;
}

export const AUTH_API_ROUTES = {
  login: "/api/v1/Auth/Login",
  register: "/api/v1/Auth/Register",
${cookies ? '' : '  refresh: "/api/v1/Auth/Refresh",\n'}  logout: "/api/v1/Auth/Logout",
  me: "/api/v1/Auth/Me",
} as const;
`;
}

function renderRefreshClient(cookies) {
  return `import { HttpBackend, HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { ${cookies ? 'Observable, map' : 'Observable'} } from "rxjs";
import { APP_CONFIG_TOKEN } from "../config/app-config.token";
import { AUTH_API_ROUTES, type AuthResponse${cookies ? ', type AuthUser' : ''} } from "./auth.models";

/**
 * Refresh transport built directly on \`HttpBackend\`, which BYPASSES every
 * HTTP interceptor (including the 401-refresh interceptor). This is what makes
 * the refresh call recursion-proof. \`withCredentials\` sends the HttpOnly
 * refresh cookie.
 */
@Injectable({ providedIn: "root" })
export class RefreshClient {
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly config = inject(APP_CONFIG_TOKEN);

${
  cookies
    ? `  /** Restores the session behind the HttpOnly cookie, if there is one. */
  refresh(): Observable<AuthResponse> {
    return this.http
      .get<AuthUser>(\`\${this.config.apiUrl}\${AUTH_API_ROUTES.me}\`, {
        withCredentials: true,
      })
      .pipe(map((user) => ({ accessToken: null, user })));
  }`
    : `  refresh(): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(
      \`\${this.config.apiUrl}\${AUTH_API_ROUTES.refresh}\`,
      {},
      { withCredentials: true },
    );
  }`
}
}
`;
}

function renderService(cookies) {
  return `import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { ${cookies ? 'Observable, map, switchMap' : 'Observable, switchMap'} } from "rxjs";
import {
  AUTH_API_ROUTES,
  type AuthResponse,
  type AuthUser,
  type LoginRequest,
  type RegisterRequest,
} from "./auth.models";

/**
 * Login/register/logout/me all flow through the global \`apiInterceptor\`, which
 * prefixes the API base URL and sets \`withCredentials\`. Refresh is handled
 * separately by \`RefreshClient\` / \`AuthRefreshCoordinator\`.
 */
@Injectable({ providedIn: "root" })
export class AuthService {
  private readonly http = inject(HttpClient);

${
  cookies
    ? `  /** The API returns the user itself and keeps the session in a cookie. */
  login(input: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthUser>(AUTH_API_ROUTES.login, input)
      .pipe(map((user) => ({ accessToken: null, user })));
  }

  /** Registration does not sign in, so it is followed by a login. */
  register(input: RegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<void>(AUTH_API_ROUTES.register, input)
      .pipe(switchMap(() => this.login({ email: input.email, password: input.password })));
  }`
    : `  login(input: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(AUTH_API_ROUTES.login, input);
  }

  /** Registration does not sign in, so it is followed by a login. */
  register(input: RegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<void>(AUTH_API_ROUTES.register, input)
      .pipe(switchMap(() => this.login({ email: input.email, password: input.password })));
  }`
}

  logout(): Observable<void> {
    return this.http.post<void>(AUTH_API_ROUTES.logout, {});
  }

  me(): Observable<AuthUser> {
    return this.http.get<AuthUser>(AUTH_API_ROUTES.me);
  }
}
`;
}

function renderTokenStore() {
  return `import { Injectable, signal } from "@angular/core";

/**
 * Runtime-memory holder for the access token. The interceptor reads it
 * synchronously on every request. Cleared on logout / session expiry. It is
 * never persisted to storage.
 */
@Injectable({ providedIn: "root" })
export class AuthTokenStore {
  private readonly accessToken = signal<string | null>(null);

  readonly token = this.accessToken.asReadonly();

  set(token: string | null): void {
    this.accessToken.set(token);
  }

  clear(): void {
    this.accessToken.set(null);
  }
}
`;
}

function renderState() {
  return `import type { AuthUser } from "./auth.models";

export const authFeatureKey = "auth";

export type AuthStatus = "idle" | "loading" | "succeeded" | "failed";

export interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  status: AuthStatus;
  error: string | null;
}

export const initialAuthState: AuthState = {
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitialized: false,
  status: "idle",
  error: null,
};
`;
}

function renderActions() {
  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type {
  AuthResponse,
  AuthUser,
  LoginRequest,
  RegisterRequest,
} from "./auth.models";

export const AuthActions = createActionGroup({
  source: "Auth",
  events: {
    Login: props<{ credentials: LoginRequest }>(),
    "Login Success": props<{ response: AuthResponse }>(),
    "Login Failure": props<{ error: string }>(),
    Register: props<{ input: RegisterRequest }>(),
    "Register Success": props<{ response: AuthResponse }>(),
    "Register Failure": props<{ error: string }>(),
    "Refresh Success": props<{ response: AuthResponse }>(),
    "Load Current User": emptyProps(),
    "Load Current User Success": props<{ user: AuthUser }>(),
    "Load Current User Failure": props<{ error: string }>(),
    Logout: emptyProps(),
    "Session Expired": emptyProps(),
    "Set Initialized": emptyProps(),
    "Clear Error": emptyProps(),
  },
});
`;
}

function renderReducer() {
  return `import { createReducer, on } from "@ngrx/store";
import { AuthActions } from "./auth.actions";
import { initialAuthState } from "./auth.state";

export const authReducer = createReducer(
  initialAuthState,
  on(AuthActions.login, AuthActions.register, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(
    AuthActions.loginSuccess,
    AuthActions.registerSuccess,
    AuthActions.refreshSuccess,
    (state, { response }) => ({
      ...state,
      status: "succeeded" as const,
      user: response.user,
      accessToken: response.accessToken,
      isAuthenticated: true,
      isInitialized: true,
      error: null,
    }),
  ),
  on(AuthActions.loginFailure, AuthActions.registerFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  })),
  on(AuthActions.loadCurrentUserSuccess, (state, { user }) => ({
    ...state,
    user,
    isAuthenticated: true,
  })),
  on(AuthActions.sessionExpired, (state) => ({
    ...state,
    user: null,
    accessToken: null,
    isAuthenticated: false,
    isInitialized: true,
    status: "idle" as const,
  })),
  on(AuthActions.setInitialized, (state) => ({
    ...state,
    isInitialized: true,
  })),
  on(AuthActions.clearError, (state) => ({
    ...state,
    error: null,
  })),
);
`;
}

function renderEffects() {
  return `import { DOCUMENT } from "@angular/common";
import { Injectable, inject } from "@angular/core";
import { Router } from "@angular/router";
import { Actions, createEffect, ofType } from "@ngrx/effects";
import { catchError, exhaustMap, map, of, tap } from "rxjs";
import { getErrorMessage } from "../../shared/utils/get-error-message";
import { ToastService } from "../services/toast.service";
import { AuthService } from "./auth.service";
import { AuthTokenStore } from "./auth.token-store";
import { AuthActions } from "./auth.actions";

@Injectable()
export class AuthEffects {
  private readonly actions$ = inject(Actions);
  private readonly authService = inject(AuthService);
  private readonly tokenStore = inject(AuthTokenStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  login$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.login),
      exhaustMap(({ credentials }) =>
        this.authService.login(credentials).pipe(
          map((response) => AuthActions.loginSuccess({ response })),
          catchError((error: unknown) =>
            of(AuthActions.loginFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  register$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.register),
      exhaustMap(({ input }) =>
        this.authService.register(input).pipe(
          map((response) => AuthActions.registerSuccess({ response })),
          catchError((error: unknown) =>
            of(AuthActions.registerFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  loadCurrentUser$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.loadCurrentUser),
      exhaustMap(() =>
        this.authService.me().pipe(
          map((user) => AuthActions.loadCurrentUserSuccess({ user })),
          catchError((error: unknown) =>
            of(
              AuthActions.loadCurrentUserFailure({
                error: getErrorMessage(error),
              }),
            ),
          ),
        ),
      ),
    ),
  );

  syncToken$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(
          AuthActions.loginSuccess,
          AuthActions.registerSuccess,
          AuthActions.refreshSuccess,
        ),
        tap(({ response }) => this.tokenStore.set(response.accessToken)),
      ),
    { dispatch: false },
  );

  clearToken$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.sessionExpired),
        tap(() => this.tokenStore.clear()),
      ),
    { dispatch: false },
  );

  redirectAfterAuth$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.loginSuccess, AuthActions.registerSuccess),
        tap(() => {
          void this.router.navigateByUrl("/dashboard");
        }),
      ),
    { dispatch: false },
  );

  /**
   * The request needs the token, so the session is cleared afterwards. The login
   * page is then loaded anew: no data of the previous user stays in memory and
   * open connections are closed.
   */
  logout$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuthActions.logout),
      exhaustMap(() =>
        this.authService.logout().pipe(
          tap(() => this.document.defaultView?.location.assign("/login")),
          catchError(() => {
            this.toast.error(
              "You are signed out here, but the server could not be reached to end the session.",
            );
            void this.router.navigateByUrl("/login");
            return of(null);
          }),
          map(() => AuthActions.sessionExpired()),
        ),
      ),
    ),
  );

  notifyFailure$ = createEffect(
    () =>
      this.actions$.pipe(
        ofType(AuthActions.loginFailure, AuthActions.registerFailure),
        tap(({ error }) => this.toast.error(error)),
      ),
    { dispatch: false },
  );
}
`;
}

function renderSelectors() {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { authFeatureKey, type AuthState } from "./auth.state";

export const selectAuthState =
  createFeatureSelector<AuthState>(authFeatureKey);

export const selectAuthUser = createSelector(
  selectAuthState,
  (state) => state.user,
);
export const selectAccessToken = createSelector(
  selectAuthState,
  (state) => state.accessToken,
);
export const selectIsAuthenticated = createSelector(
  selectAuthState,
  (state) => state.isAuthenticated,
);
export const selectIsInitialized = createSelector(
  selectAuthState,
  (state) => state.isInitialized,
);
export const selectAuthStatus = createSelector(
  selectAuthState,
  (state) => state.status,
);
export const selectAuthError = createSelector(
  selectAuthState,
  (state) => state.error,
);
export const selectRoles = createSelector(
  selectAuthUser,
  (user) => user?.roles ?? [],
);
export const selectPermissions = createSelector(
  selectAuthUser,
  (user) => user?.permissions ?? [],
);
`;
}

function renderRefreshCoordinator() {
  return `import { Injectable, inject } from "@angular/core";
import { Store } from "@ngrx/store";
import { Observable, catchError, finalize, map, of, shareReplay } from "rxjs";
import { RefreshClient } from "./refresh-client";
import { AuthActions } from "./auth.actions";

/**
 * Single-flight refresh. Concurrent 401s all subscribe to the same in-flight
 * refresh; the shared result is replayed to every caller and the slot is reset
 * once it settles. On success it emits the new access token and dispatches
 * \`refreshSuccess\`; on failure it emits \`null\` and dispatches \`sessionExpired\`.
 */
@Injectable({ providedIn: "root" })
export class AuthRefreshCoordinator {
  private readonly refreshClient = inject(RefreshClient);
  private readonly store = inject(Store);

  private inFlight: Observable<string | null> | null = null;

  refresh(): Observable<string | null> {
    if (!this.inFlight) {
      this.inFlight = this.refreshClient.refresh().pipe(
        map((response) => {
          this.store.dispatch(AuthActions.refreshSuccess({ response }));
          return response.accessToken;
        }),
        catchError(() => {
          this.store.dispatch(AuthActions.sessionExpired());
          return of<string | null>(null);
        }),
        finalize(() => {
          this.inFlight = null;
        }),
        shareReplay(1),
      );
    }

    return this.inFlight;
  }
}
`;
}

function renderInterceptor() {
  return `import { HttpErrorResponse, type HttpInterceptorFn } from "@angular/common/http";
import { inject } from "@angular/core";
import { catchError, switchMap, throwError } from "rxjs";
import { AuthTokenStore } from "./auth.token-store";
import { AuthRefreshCoordinator } from "./auth.refresh-coordinator";

const RETRY_HEADER = "X-Auth-Retry";

/**
 * Attaches the in-memory Bearer token and, on a 401, runs a single-flight
 * refresh (via \`AuthRefreshCoordinator\`) before retrying the original request
 * exactly once. Register this AFTER \`apiInterceptor\` so the request already
 * carries the absolute URL and \`withCredentials\`.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const tokenStore = inject(AuthTokenStore);
  const coordinator = inject(AuthRefreshCoordinator);

  const token = tokenStore.token();
  const authReq = token
    ? req.clone({ setHeaders: { Authorization: \`Bearer \${token}\` } })
    : req;

  return next(authReq).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !req.headers.has(RETRY_HEADER)
      ) {
        return coordinator.refresh().pipe(
          switchMap((newToken) => {
            if (!newToken) {
              return throwError(() => error);
            }
            const retried = req.clone({
              setHeaders: {
                Authorization: \`Bearer \${newToken}\`,
                [RETRY_HEADER]: "true",
              },
            });
            return next(retried);
          }),
        );
      }

      return throwError(() => error);
    }),
  );
};
`;
}

function renderAuthGuard() {
  return `import { inject } from "@angular/core";
import { type CanActivateFn, Router } from "@angular/router";
import { Store } from "@ngrx/store";
import { selectIsAuthenticated } from "./auth.selectors";

export const authGuard: CanActivateFn = () => {
  const store = inject(Store);
  const router = inject(Router);

  if (store.selectSignal(selectIsAuthenticated)()) {
    return true;
  }

  return router.parseUrl("/login");
};
`;
}

const ACCOUNT_MENU = `import { Component, inject, signal } from "@angular/core";
import { Store } from "@ngrx/store";
import { AuthActions } from "./auth.actions";
import { selectAuthUser } from "./auth.selectors";

/** Shows who is signed in and lets them sign out. */
@Component({
  selector: "app-account-menu",
  standalone: true,
  template: \`
    <div class="ui-relative">
      <button type="button" class="ui-btn ui-btn-ghost" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        Account
      </button>
      @if (open()) {
        <div class="ui-popover ui-account">
          <strong>{{ user()?.displayName }}</strong>
          <span class="ui-note">{{ user()?.email }}</span>
          <button type="button" class="ui-btn ui-btn-ghost" [disabled]="isSigningOut()" (click)="signOut()">
            Sign out
          </button>
        </div>
      }
    </div>
  \`,
})
export class AccountMenuComponent {
  private readonly store = inject(Store);

  readonly user = this.store.selectSignal(selectAuthUser);
  readonly open = signal(false);
  readonly isSigningOut = signal(false);

  signOut(): void {
    this.isSigningOut.set(true);
    this.store.dispatch(AuthActions.logout());
  }
}
`;

function renderPermissionGuard() {
  return `import { inject } from "@angular/core";
import { type CanActivateFn, Router } from "@angular/router";
import { Store } from "@ngrx/store";
import { selectPermissions } from "./auth.selectors";

/**
 * Route guard factory: allows activation only when the current user holds the
 * given permission, otherwise redirects to the dashboard.
 *
 * @example
 * { path: "admin", canActivate: [permissionGuard("users.manage")], ... }
 */
export function permissionGuard(permission: string): CanActivateFn {
  return () => {
    const store = inject(Store);
    const router = inject(Router);

    if (store.selectSignal(selectPermissions)().includes(permission)) {
      return true;
    }

    return router.parseUrl("/dashboard");
  };
}
`;
}

function renderProviders() {
  return `import {
  type EnvironmentProviders,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
} from "@angular/core";
import { provideEffects } from "@ngrx/effects";
import { Store, provideState } from "@ngrx/store";
import { catchError, finalize, firstValueFrom, of } from "rxjs";
import { AuthActions } from "./auth.actions";
import { AuthEffects } from "./auth.effects";
import { AuthRefreshCoordinator } from "./auth.refresh-coordinator";
import { authReducer } from "./auth.reducer";
import { authFeatureKey } from "./auth.state";
import { AuthTokenStore } from "./auth.token-store";
import { ACCESS_TOKEN_PROVIDER } from "../services/access-token.provider";

/**
 * Registers the auth NgRx feature + effects and performs a single silent
 * refresh at startup. Spread into the root \`ApplicationConfig.providers\`.
 */
export function provideAuth(): EnvironmentProviders[] {
  return [
    makeEnvironmentProviders([
      {
        provide: ACCESS_TOKEN_PROVIDER,
        useFactory: () => inject(AuthTokenStore).token,
      },
    ]),
    provideState(authFeatureKey, authReducer),
    provideEffects(AuthEffects),
    provideAppInitializer(() => {
      const coordinator = inject(AuthRefreshCoordinator);
      const store = inject(Store);
      return firstValueFrom(
        coordinator.refresh().pipe(
          catchError(() => of(null)),
          finalize(() => store.dispatch(AuthActions.setInitialized())),
        ),
      );
    }),
  ];
}
`;
}

function renderLoginPage() {
  return `import { Component, computed, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { RouterLink } from "@angular/router";
import { Store } from "@ngrx/store";
import { AuthActions } from "../../core/auth/auth.actions";
import {
  selectAuthError,
  selectAuthStatus,
} from "../../core/auth/auth.selectors";
import { AuthFrameComponent } from "../../shared/components/auth-frame.component";

@Component({
  selector: "app-login-page",
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, AuthFrameComponent],
  template: \`
    <app-auth-frame title="Sign in" description="Enter your credentials to continue.">
      @if (error(); as message) {
        <p class="ui-error-text" role="alert">{{ message }}</p>
      }

      <form class="ui-form-stack" [formGroup]="form" (ngSubmit)="submit()">
        <label class="ui-field">
          Email
          <input type="email" autocomplete="email" class="ui-input" formControlName="email" />
        </label>

        <label class="ui-field">
          Password
          <input type="password" autocomplete="current-password" class="ui-input" formControlName="password" />
        </label>

        <button type="submit" class="ui-btn ui-btn-primary" [disabled]="submitting()">
          {{ submitting() ? "Signing in..." : "Sign in" }}
        </button>

        <p class="ui-form-foot">
          Need an account?
          <a routerLink="/register">Create one</a>
          <br />
          <a routerLink="/forgot-password">Forgot password</a>
        </p>
      </form>
    </app-auth-frame>
  \`,
})
export class LoginPageComponent {
  private readonly store = inject(Store);
  private readonly fb = inject(FormBuilder);
  private readonly status = this.store.selectSignal(selectAuthStatus);

  readonly error = this.store.selectSignal(selectAuthError);
  readonly submitting = computed(() => this.status() === "loading");

  readonly form = this.fb.nonNullable.group({
    email: ["", [Validators.required, Validators.email]],
    password: ["", [Validators.required]],
  });

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.store.dispatch(
      AuthActions.login({ credentials: this.form.getRawValue() }),
    );
  }
}
`;
}

function renderRegisterPage() {
  return `import { Component, computed, inject } from "@angular/core";
import {
  type AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from "@angular/forms";
import { RouterLink } from "@angular/router";
import { Store } from "@ngrx/store";
import { AuthActions } from "../../core/auth/auth.actions";
import {
  selectAuthError,
  selectAuthStatus,
} from "../../core/auth/auth.selectors";
import { AuthFrameComponent } from "../../shared/components/auth-frame.component";

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const password = group.get("password")?.value;
  const confirmPassword = group.get("confirmPassword")?.value;
  return password === confirmPassword ? null : { passwordMismatch: true };
}

@Component({
  selector: "app-register-page",
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, AuthFrameComponent],
  template: \`
    <app-auth-frame title="Create account" description="Set up workspace access for this application.">
      @if (error(); as message) {
        <p class="ui-error-text" role="alert">{{ message }}</p>
      }

      <form class="ui-form-stack" [formGroup]="form" (ngSubmit)="submit()">
        <label class="ui-field">
          Name
          <input type="text" autocomplete="name" class="ui-input" formControlName="displayName" />
        </label>

        <label class="ui-field">
          Email
          <input type="email" autocomplete="email" class="ui-input" formControlName="email" />
        </label>

        <label class="ui-field">
          Password
          <input type="password" autocomplete="new-password" class="ui-input" formControlName="password" />
        </label>

        <label class="ui-field">
          Confirm password
          <input type="password" autocomplete="new-password" class="ui-input" formControlName="confirmPassword" />
        </label>

        @if (
          form.hasError("passwordMismatch") &&
          form.get("confirmPassword")?.touched
        ) {
          <p class="ui-error-text" role="alert">
            Passwords do not match.
          </p>
        }

        <button type="submit" class="ui-btn ui-btn-primary" [disabled]="submitting()">
          {{ submitting() ? "Creating account..." : "Create account" }}
        </button>

        <p class="ui-form-foot">
          Already have an account?
          <a routerLink="/login">Sign in</a>
        </p>
      </form>
    </app-auth-frame>
  \`,
})
export class RegisterPageComponent {
  private readonly store = inject(Store);
  private readonly fb = inject(FormBuilder);
  private readonly status = this.store.selectSignal(selectAuthStatus);

  readonly error = this.store.selectSignal(selectAuthError);
  readonly submitting = computed(() => this.status() === "loading");

  readonly form = this.fb.nonNullable.group(
    {
      displayName: ["", [Validators.required, Validators.maxLength(120)]],
      email: ["", [Validators.required, Validators.email]],
      password: ["", [Validators.required, Validators.minLength(8)]],
      confirmPassword: ["", [Validators.required]],
    },
    { validators: passwordsMatch },
  );

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { displayName, email, password } = this.form.getRawValue();
    this.store.dispatch(
      AuthActions.register({ input: { displayName, email, password } }),
    );
  }
}
`;
}

// ===========================================================================
// Shared helpers
// ===========================================================================

/**
 * @param {string} content
 * @param {string} importLine
 */
function ensureImport(content, importLine) {
  if (content.includes(importLine)) {
    return content;
  }

  // Insert BEFORE the first import so we never split a multi-line import
  // statement (e.g. `import {\n  a,\n  b,\n} from "...";`).
  const lines = content.split('\n');
  let firstImport = -1;
  for (let index = 0; index < lines.length; index += 1) {
    if (/^import\s/.test(lines[index])) {
      firstImport = index;
      break;
    }
  }

  if (firstImport === -1) {
    return `${importLine}\n${content}`;
  }

  lines.splice(firstImport, 0, importLine);
  return lines.join('\n');
}
