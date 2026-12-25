import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { reactReducerUpdate } from '../../feature-generator/frontend/react/react-registries.js';
import { toJavaScriptFile, toJavaScriptFileName } from '../../generators/frontend/react/javascript.js';
import { ACCESS_TOKEN_MODULE } from '../../generators/frontend/react/react-variants.js';
import { isCookieAuthMode } from '../../models/backend.js';
import { planAccountSlot } from '../dashboard/dashboard-shell-slots.js';
import { toDisplayName } from '../../utils/naming.js';
import { modulePaths, reactLinkFile, sharedReactFiles } from '../modules-orchestrator-helpers.js';
import {
  mergeReactAuthPage,
  mergeReactDashboardLayout,
  mergeReactProviders,
} from './auth-existing-files.js';
import {
  ACCOUNT_MENU,
  ACCOUNT_MENU_IMPORT,
  renderAuthGate,
  renderAuthInitializer,
  renderCan,
  renderLoginForm,
  renderLoginPage,
  renderPermissionGate,
  renderPlainLoginForm,
  renderPlainRegisterForm,
  renderRegisterForm,
  renderRegisterPage,
} from './auth-react-components.generator.js';

function resolveAuthFrontendProfile(config) {
  const frontend = config?.manifest?.frontend ?? {};
  return {
    state:
      frontend.state === 'zustand' ? 'zustand' : frontend.state === 'none' ? 'none' : 'redux',
    httpClient: frontend.httpClient === 'fetch' ? 'fetch' : 'axios',
    language: frontend.language === 'javascript' ? 'javascript' : 'typescript',
    forms: frontend.forms === 'none' ? 'none' : 'rhf',
    cookies: isCookieAuthMode(config?.manifest?.backend?.authentication),
  };
}

export function planAuthReactModule(config) {
  const paths = modulePaths(config.manifest);
  const framework =
    config?.frontendStrategy?.framework === 'vite' ? 'vite' : 'next';
  const profile = resolveAuthFrontendProfile(config);
  const ctx = { framework, productName: toDisplayName(config.projectName), ...profile };

  const moduleBase = paths.reactModule('auth');
  const libApiBase = paths.client('lib', 'api');

  assertFetchClientSupportsAuth(config, profile, libApiBase);

  const files = [];

  files.push({
    relativePath: path.join(moduleBase, 'types', 'auth.types.ts'),
    contents: renderTypes(profile),
  });
  if (profile.forms === 'rhf') {
    files.push({
      relativePath: path.join(moduleBase, 'schemas', 'auth.schema.ts'),
      contents: renderSchema(),
    });
  }

  files.push({
    relativePath: path.join(moduleBase, 'services', 'auth.routes.ts'),
    contents: renderRoutes(profile),
  });
  files.push({
    relativePath: path.join(moduleBase, 'services', 'refresh-client.ts'),
    contents: renderRefreshClient(profile),
  });
  files.push({
    relativePath: path.join(moduleBase, 'services', 'auth.service.ts'),
    contents: renderService(profile),
  });

  if (profile.state === 'redux') {
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'thunks', 'login.thunk.ts'),
      contents: renderLoginThunk(),
    });
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'thunks', 'register.thunk.ts'),
      contents: renderRegisterThunk(),
    });
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'thunks', 'refresh.thunk.ts'),
      contents: renderRefreshThunk(),
    });
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'thunks', 'logout.thunk.ts'),
      contents: renderLogoutThunk(),
    });
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'thunks', 'me.thunk.ts'),
      contents: renderMeThunk(),
    });
    files.push({
      relativePath: path.join(moduleBase, 'slices', 'auth.slice.ts'),
      contents: renderSlice(),
    });
  } else if (profile.state === 'zustand') {
    files.push({
      relativePath: path.join(moduleBase, 'store', 'use-auth-store.ts'),
      contents: renderZustandAuthStore(),
    });
  } else {
    files.push({
      relativePath: path.join(moduleBase, 'services', 'auth-session.ts'),
      contents: renderMemoryAuthSession(),
    });
  }

  files.push({
    relativePath: path.join(moduleBase, 'hooks', 'useAuth.ts'),
    contents: renderUseAuth(profile),
  });
  files.push({
    relativePath: path.join(moduleBase, 'hooks', 'useAuthController.ts'),
    contents: renderUseAuthController(profile),
  });

  files.push({
    relativePath: path.join(moduleBase, 'components', 'AuthInitializer.tsx'),
    contents: renderAuthInitializer(profile),
  });
  files.push({
    relativePath: path.join(moduleBase, 'components', 'AuthGate.tsx'),
    contents: renderAuthGate(ctx),
  });
  files.push(...sharedReactFiles(config, 'hooks/use-popover.ts'), reactLinkFile(config));
  files.push({
    relativePath: path.join(moduleBase, 'components', 'AccountMenu.tsx'),
    contents: ACCOUNT_MENU,
  });
  files.push({
    relativePath: path.join(moduleBase, 'components', 'PermissionGate.tsx'),
    contents: renderPermissionGate(),
  });
  files.push({
    relativePath: path.join(moduleBase, 'components', 'Can.tsx'),
    contents: renderCan(),
  });
  files.push({
    relativePath: path.join(moduleBase, 'components', 'LoginForm.tsx'),
    contents: ctx.forms === 'none' ? renderPlainLoginForm(ctx) : renderLoginForm(ctx),
  });
  files.push({
    relativePath: path.join(moduleBase, 'components', 'RegisterForm.tsx'),
    contents: ctx.forms === 'none' ? renderPlainRegisterForm(ctx) : renderRegisterForm(ctx),
  });

  files.push({
    relativePath: path.join(moduleBase, 'pages', 'LoginPage.tsx'),
    contents: renderLoginPage(ctx),
  });
  files.push({
    relativePath: path.join(moduleBase, 'pages', 'RegisterPage.tsx'),
    contents: renderRegisterPage(ctx),
  });

  files.push({
    relativePath: path.join(moduleBase, 'index.ts'),
    contents: renderIndex(profile),
  });

  files.push({
    relativePath: path.join(libApiBase, 'api-client.auth.ts'),
    contents: renderApiClientAuth(profile),
  });
  files.push({
    relativePath: path.join(libApiBase, 'access-token.ts'),
    contents: ACCESS_TOKEN_MODULE,
    writeMode: 'ifMissing',
  });

  const { hasAccountSlot, registryUpdates: shellUpdates } = planAccountSlot(config);
  files.push(
    ...(framework === 'next'
      ? planNextWiring(config, profile, hasAccountSlot)
      : planViteWiring(config, profile, hasAccountSlot)),
  );

  const registryUpdates = [
    ...shellUpdates,
    ...(profile.state === 'redux'
      ? [
          {
            relativePath: paths.client(
              'store',
              profile.language === 'javascript'
                ? toJavaScriptFileName('generated-reducers.ts')
                : 'generated-reducers.ts',
            ),
            update: reactReducerUpdate({
              reducerKey: 'auth',
              importName: 'authReducer',
              importPath: '@/modules/auth/slices/auth.slice',
            }),
          },
        ]
      : []),
  ];

  return {
    files: profile.language === 'javascript' ? files.map(toJavaScriptFile) : files,
    registryUpdates,
    notes: hasAccountSlot
      ? []
      : [
          'The dashboard shell has no account slot. Render <AccountMenu /> from "@/modules/auth" in your layout to let users sign out.',
        ],
  };
}

function assertFetchClientSupportsAuth(config, profile, libApiBase) {
  const client = path.join(libApiBase, profile.language === 'javascript' ? 'api-client.js' : 'api-client.ts');
  const absolute = path.join(config.projectRoot ?? '', client);
  const isRepaired = config.repairs?.some(({ file }) => path.resolve(file) === path.resolve(absolute));
  if (profile.httpClient !== 'fetch' || !config.projectRoot || !existsSync(absolute) || isRepaired) {
    return;
  }
  if (!readFileSync(absolute, 'utf8').includes('class FetchClientError')) {
    throw new Error(
      `Authentication needs a FetchClientError class exported from ${client}, and this file has changes that Flatron will not overwrite. Throw a FetchClientError with "config" and "response" for failed requests, pass a Headers object to the interceptors, and run the command again.`,
    );
  }
}

function planNextWiring(config, profile, hasAccountSlot) {
  const paths = modulePaths(config.manifest);
  const appBase = paths.client('app');

  return [
    {
      relativePath: path.join(appBase, 'providers.tsx'),
      contents: renderAuthProviders(profile, true),
      writeMode: 'replace',
      merge: mergeReactProviders,
      manualStep: 'wrap {children} in <AuthInitializer>',
    },
    {
      relativePath: path.join(appBase, '(auth)', 'login', 'page.tsx'),
      contents: `export { default } from "@/modules/auth/pages/LoginPage";
`,
      writeMode: 'replace',
      merge: mergeReactAuthPage('AuthSignInForm', 'LoginForm'),
      manualStep: 'render <LoginForm /> from "@/modules/auth/components/LoginForm"',
    },
    {
      relativePath: path.join(appBase, '(auth)', 'register', 'page.tsx'),
      contents: `export { default } from "@/modules/auth/pages/RegisterPage";
`,
      writeMode: 'replace',
      merge: mergeReactAuthPage('AuthRegisterForm', 'RegisterForm'),
      manualStep: 'render <RegisterForm /> from "@/modules/auth/components/RegisterForm"',
    },
    {
      relativePath: path.join(appBase, '(dashboard)', 'layout.tsx'),
      contents: `"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DashboardShell } from "@/shared/components/navigation/DashboardShell";
import { generatedDashboardNav } from "@/navigation/generated-dashboard-nav";
import { AppLink } from "@/app/navigation/app-link";
${hasAccountSlot ? ACCOUNT_MENU_IMPORT : ''}import { AuthGate } from "@/modules/auth/components/AuthGate";

export default function DashboardGroupLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const pathname = usePathname();

  return (
    <AuthGate>
      <DashboardShell
        productName="${toDisplayName(config.projectName)}"
        pathname={pathname}
        navItems={generatedDashboardNav}
        Link={AppLink}${hasAccountSlot ? '\n        account={<AccountMenu />}' : ''}
      >
        {children}
      </DashboardShell>
    </AuthGate>
  );
}
`,
      writeMode: 'replace',
      merge: mergeReactDashboardLayout(hasAccountSlot),
      manualStep: 'wrap the dashboard in <AuthGate>',
    },
  ];
}

function planViteWiring(config, profile, hasAccountSlot) {
  const paths = modulePaths(config.manifest);
  const appBase = paths.client('app');

  return [
    {
      relativePath: path.join(appBase, 'providers.tsx'),
      contents: renderAuthProviders(profile, false),
      writeMode: 'replace',
      merge: mergeReactProviders,
      manualStep: 'wrap {children} in <AuthInitializer>',
    },
    {
      relativePath: path.join(appBase, 'pages', 'LoginPage.tsx'),
      contents: `export { default as LoginPage } from "@/modules/auth/pages/LoginPage";
`,
      writeMode: 'replace',
      merge: mergeReactAuthPage('AuthSignInForm', 'LoginForm'),
      manualStep: 'render <LoginForm /> from "@/modules/auth/components/LoginForm"',
    },
    {
      relativePath: path.join(appBase, 'pages', 'RegisterPage.tsx'),
      contents: `export { default as RegisterPage } from "@/modules/auth/pages/RegisterPage";
`,
      writeMode: 'replace',
      merge: mergeReactAuthPage('AuthRegisterForm', 'RegisterForm'),
      manualStep: 'render <RegisterForm /> from "@/modules/auth/components/RegisterForm"',
    },
    {
      relativePath: path.join(appBase, 'layouts', 'DashboardLayout.tsx'),
      contents: `import { Outlet, useLocation } from "react-router-dom";
import { DashboardShell } from "@/shared/components/navigation/DashboardShell";
import { generatedDashboardNav } from "@/navigation/generated-dashboard-nav";
import { AppLink } from "@/app/navigation/app-link";
${hasAccountSlot ? ACCOUNT_MENU_IMPORT : ''}import { AuthGate } from "@/modules/auth/components/AuthGate";

export function DashboardLayout() {
  const location = useLocation();

  return (
    <AuthGate>
      <DashboardShell
        productName="${toDisplayName(config.projectName)}"
        pathname={location.pathname}
        navItems={generatedDashboardNav}
        Link={AppLink}${hasAccountSlot ? '\n        account={<AccountMenu />}' : ''}
      >
        <Outlet />
      </DashboardShell>
    </AuthGate>
  );
}
`,
      writeMode: 'replace',
      merge: mergeReactDashboardLayout(hasAccountSlot),
      manualStep: 'wrap the dashboard in <AuthGate>',
    },
  ];
}

function renderTypes({ cookies }) {
  return `export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
};

export type LoginRequest = {
  email: string;
  password: string;
};

export type RegisterRequest = {
  email: string;
  displayName: string;
  password: string;
};

${
  cookies
    ? `export type AuthResponse = {
  accessToken: null;`
    : `export type AuthResponse = {
  accessToken: string;`
}
  user: AuthUser;
};

export type AuthState = {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;
};
`;
}

function renderSchema() {
  return `import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

export const registerSchema = z
  .object({
    displayName: z.string().min(1, "Name is required").max(120),
    email: z.string().min(1, "Email is required").email("Enter a valid email"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;
`;
}

function renderRoutes({ cookies }) {
  return `export const authApiRoutes = {
  login: "/api/v1/Auth/Login",
  register: "/api/v1/Auth/Register",
${cookies ? '' : '  refresh: "/api/v1/Auth/Refresh",\n'}  logout: "/api/v1/Auth/Logout",
  me: "/api/v1/Auth/Me",
} as const;

export const authAppRoutes = {
  login: "/login",
  register: "/register",
  dashboard: "/dashboard",
} as const;
`;
}

function renderRefreshClient(profile = { httpClient: 'axios' }) {
  if (profile.httpClient === 'fetch') {
    return `import { createFetchClient } from "@/lib/api/api-client";
import { publicEnv } from "@/lib/config/env";

export const refreshClient = createFetchClient({ baseURL: publicEnv.apiUrl });
`;
  }

  return `import axios from "axios";
import { publicEnv } from "@/lib/config/env";

export const refreshClient = axios.create({
  baseURL: publicEnv.apiUrl,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});
`;
}

const TOKEN_AUTH_CALLS = `  async login(input: LoginRequest): Promise<AuthResponse> {
    const response = await apiClient.post<AuthResponse>(
      authApiRoutes.login,
      input,
    );
    return response.data;
  },

  async register(input: RegisterRequest): Promise<AuthResponse> {
    await apiClient.post(authApiRoutes.register, input);
    return authService.login({ email: input.email, password: input.password });
  },

  async refresh(): Promise<AuthResponse> {
    const response = await refreshClient.post<AuthResponse>(
      authApiRoutes.refresh,
    );
    return response.data;
  },

`;

const COOKIE_AUTH_CALLS = `  async login(input: LoginRequest): Promise<AuthResponse> {
    const response = await apiClient.post<AuthUser>(authApiRoutes.login, input);
    return { accessToken: null, user: response.data };
  },

  async register(input: RegisterRequest): Promise<AuthResponse> {
    await apiClient.post(authApiRoutes.register, input);
    return authService.login({ email: input.email, password: input.password });
  },

  async refresh(): Promise<AuthResponse> {
    const response = await refreshClient.get<AuthUser>(authApiRoutes.me);
    return { accessToken: null, user: response.data };
  },

`;

function renderService({ cookies }) {
  return `import { apiClient } from "@/lib/api/api-client";
import { refreshClient } from "./refresh-client";
import { authApiRoutes } from "./auth.routes";
import type {
  AuthResponse,
  AuthUser,
  LoginRequest,
  RegisterRequest,
} from "../types/auth.types";

export const authService = {
${cookies ? COOKIE_AUTH_CALLS : TOKEN_AUTH_CALLS}  async logout(): Promise<void> {
    await apiClient.post(authApiRoutes.logout);
  },

  async me(): Promise<AuthUser> {
    const response = await apiClient.get<AuthUser>(authApiRoutes.me);
    return response.data;
  },
};
`;
}

function renderLoginThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { authService } from "../../services/auth.service";
import type { AuthResponse, LoginRequest } from "../../types/auth.types";

export const login = createAsyncThunk<
  AuthResponse,
  LoginRequest,
  { rejectValue: string }
>("auth/login", async (input, { rejectWithValue }) => {
  try {
    return await authService.login(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function renderRegisterThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { authService } from "../../services/auth.service";
import type { AuthResponse, RegisterRequest } from "../../types/auth.types";

export const register = createAsyncThunk<
  AuthResponse,
  RegisterRequest,
  { rejectValue: string }
>("auth/register", async (input, { rejectWithValue }) => {
  try {
    return await authService.register(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function renderRefreshThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { authService } from "../../services/auth.service";
import type { AuthResponse } from "../../types/auth.types";

export const refresh = createAsyncThunk<
  AuthResponse,
  void,
  { rejectValue: string }
>("auth/refresh", async (_, { rejectWithValue }) => {
  try {
    return await authService.refresh();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function renderLogoutThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { authService } from "../../services/auth.service";

export const logout = createAsyncThunk<void, void, { rejectValue: string }>(
  "auth/logout",
  async (_, { rejectWithValue }) => {
    try {
      await authService.logout();
    } catch (error) {
      return rejectWithValue(getErrorMessage(error));
    }
  },
);
`;
}

function renderMeThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { authService } from "../../services/auth.service";
import type { AuthUser } from "../../types/auth.types";

export const loadCurrentUser = createAsyncThunk<
  AuthUser,
  void,
  { rejectValue: string }
>("auth/me", async (_, { rejectWithValue }) => {
  try {
    return await authService.me();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function renderSlice() {
  return `import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { AuthState } from "../types/auth.types";
import { login } from "./thunks/login.thunk";
import { register } from "./thunks/register.thunk";
import { refresh } from "./thunks/refresh.thunk";
import { logout } from "./thunks/logout.thunk";
import { loadCurrentUser } from "./thunks/me.thunk";

const initialState: AuthState = {
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitialized: false,
  isLoading: false,
  error: null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setAccessToken(state, action: PayloadAction<string | null>) {
      state.accessToken = action.payload;
      state.isAuthenticated = action.payload != null && state.user != null;
    },
    sessionExpired(state) {
      state.user = null;
      state.accessToken = null;
      state.isAuthenticated = false;
      state.isInitialized = true;
    },
    setInitialized(state) {
      state.isInitialized = true;
    },
    clearAuthError(state) {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(login.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(login.fulfilled, (state, action) => {
        state.isLoading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.isAuthenticated = true;
        state.isInitialized = true;
      })
      .addCase(login.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to sign in";
      })
      .addCase(register.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(register.fulfilled, (state, action) => {
        state.isLoading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.isAuthenticated = true;
        state.isInitialized = true;
      })
      .addCase(register.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to create account";
      })
      .addCase(refresh.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(refresh.fulfilled, (state, action) => {
        state.isLoading = false;
        state.user = action.payload.user;
        state.accessToken = action.payload.accessToken;
        state.isAuthenticated = true;
        state.isInitialized = true;
      })
      .addCase(refresh.rejected, (state) => {
        state.isLoading = false;
        state.user = null;
        state.accessToken = null;
        state.isAuthenticated = false;
        state.isInitialized = true;
      })
      .addCase(logout.pending, (state) => {
        state.isLoading = true;
      })
      .addCase(logout.fulfilled, (state) => {
        state.isLoading = false;
        state.user = null;
        state.accessToken = null;
        state.isAuthenticated = false;
        state.isInitialized = true;
      })
      .addCase(logout.rejected, (state) => {
        state.isLoading = false;
        state.user = null;
        state.accessToken = null;
        state.isAuthenticated = false;
        state.isInitialized = true;
      })
      .addCase(loadCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.isAuthenticated = true;
      });
  },
});

export const { setAccessToken, sessionExpired, setInitialized, clearAuthError } =
  authSlice.actions;
export default authSlice.reducer;
`;
}

function renderUseAuth(profile = { state: 'redux' }) {
  if (profile.state === 'zustand') {
    return `"use client";

import { useMemo } from "react";
import { useAuthStore } from "../store/use-auth-store";

export function useAuth() {
  const auth = useAuthStore();

  return useMemo(() => {
    const roles = auth.user?.roles ?? [];
    const permissions = auth.user?.permissions ?? [];

    return {
      user: auth.user,
      accessToken: auth.accessToken,
      isAuthenticated: auth.isAuthenticated,
      isInitialized: auth.isInitialized,
      isLoading: auth.isLoading,
      error: auth.error,
      roles,
      permissions,
      hasRole: (role: string) => roles.includes(role),
      hasPermission: (permission: string) => permissions.includes(permission),
    };
  }, [auth]);
}
`;
  }

  if (profile.state === 'none') {
    return `"use client";

import { useMemo, useSyncExternalStore } from "react";
import { getAuthSession, subscribeAuth } from "../services/auth-session";

export function useAuth() {
  const auth = useSyncExternalStore(subscribeAuth, getAuthSession, getAuthSession);

  return useMemo(() => {
    const roles = auth.user?.roles ?? [];
    const permissions = auth.user?.permissions ?? [];

    return {
      user: auth.user,
      accessToken: auth.accessToken,
      isAuthenticated: auth.isAuthenticated,
      isInitialized: auth.isInitialized,
      isLoading: auth.isLoading,
      error: auth.error,
      roles,
      permissions,
      hasRole: (role: string) => roles.includes(role),
      hasPermission: (permission: string) => permissions.includes(permission),
    };
  }, [auth]);
}
`;
  }

  return `"use client";

import { useMemo } from "react";
import { useAppSelector } from "@/store/hooks";

export function useAuth() {
  const auth = useAppSelector((state) => state.auth);

  return useMemo(() => {
    const roles = auth.user?.roles ?? [];
    const permissions = auth.user?.permissions ?? [];

    return {
      user: auth.user,
      accessToken: auth.accessToken,
      isAuthenticated: auth.isAuthenticated,
      isInitialized: auth.isInitialized,
      isLoading: auth.isLoading,
      error: auth.error,
      roles,
      permissions,
      hasRole: (role: string) => roles.includes(role),
      hasPermission: (permission: string) => permissions.includes(permission),
    };
  }, [auth]);
}
`;
}

const SIGN_OUT_FAILED =
  'You are signed out here, but the server could not be reached to end the session.';

function renderUseAuthController(profile = { state: 'redux' }) {
  if (profile.state === 'zustand') {
    return `"use client";

import { useCallback } from "react";
import { notify } from "@/shared/utils/toast";
import { useAuthStore } from "../store/use-auth-store";
import { authAppRoutes } from "../services/auth.routes";
import { authService } from "../services/auth.service";
import type { LoginRequest, RegisterRequest } from "../types/auth.types";

export function useAuthController() {
  const isLoading = useAuthStore((state) => state.isLoading);
  const error = useAuthStore((state) => state.error);
  const setSession = useAuthStore((state) => state.setSession);
  const clearSession = useAuthStore((state) => state.clearSession);
  const setError = useAuthStore((state) => state.setError);
  const setLoading = useAuthStore((state) => state.setLoading);

  const signIn = useCallback(
    async (input: LoginRequest) => {
      setLoading(true);
      try {
        const result = await authService.login(input);
        setSession(result);
        notify.success("Signed in");
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to sign in");
        notify.error("Unable to sign in");
        return false;
      }
    },
    [setError, setLoading, setSession],
  );

  const signUp = useCallback(
    async (input: RegisterRequest) => {
      setLoading(true);
      try {
        const result = await authService.register(input);
        setSession(result);
        notify.success("Account created");
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to create account");
        notify.error("Unable to create account");
        return false;
      }
    },
    [setError, setLoading, setSession],
  );

  const signOut = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      clearSession();
      notify.error("${SIGN_OUT_FAILED}");
      return;
    }
    clearSession();
    window.location.assign(authAppRoutes.login);
  }, [clearSession]);

  const clearError = useCallback(() => setError(null), [setError]);

  return { signIn, signUp, signOut, clearError, isLoading, error };
}
`;
  }

  if (profile.state === 'none') {
    return `"use client";

import { useCallback, useSyncExternalStore } from "react";
import { notify } from "@/shared/utils/toast";
import { authAppRoutes } from "../services/auth.routes";
import { authService } from "../services/auth.service";
import {
  clearAuthSession,
  getAuthSession,
  setAuthError,
  setAuthLoading,
  setAuthSession,
  subscribeAuth,
} from "../services/auth-session";
import type { LoginRequest, RegisterRequest } from "../types/auth.types";

export function useAuthController() {
  const session = useSyncExternalStore(subscribeAuth, getAuthSession, getAuthSession);

  const signIn = useCallback(async (input: LoginRequest) => {
    setAuthLoading(true);
    try {
      const result = await authService.login(input);
      setAuthSession(result);
      notify.success("Signed in");
      return true;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to sign in");
      notify.error("Unable to sign in");
      return false;
    }
  }, []);

  const signUp = useCallback(async (input: RegisterRequest) => {
    setAuthLoading(true);
    try {
      const result = await authService.register(input);
      setAuthSession(result);
      notify.success("Account created");
      return true;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Unable to create account");
      notify.error("Unable to create account");
      return false;
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      clearAuthSession();
      notify.error("${SIGN_OUT_FAILED}");
      return;
    }
    clearAuthSession();
    window.location.assign(authAppRoutes.login);
  }, []);

  const clearError = useCallback(() => setAuthError(null), []);

  return {
    signIn,
    signUp,
    signOut,
    clearError,
    isLoading: session.isLoading,
    error: session.error,
  };
}
`;
  }

  return `"use client";

import { useCallback } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { notify } from "@/shared/utils/toast";
import { login } from "../slices/thunks/login.thunk";
import { register } from "../slices/thunks/register.thunk";
import { logout } from "../slices/thunks/logout.thunk";
import { clearAuthError } from "../slices/auth.slice";
import { authAppRoutes } from "../services/auth.routes";
import type { LoginRequest, RegisterRequest } from "../types/auth.types";

export function useAuthController() {
  const dispatch = useAppDispatch();
  const isLoading = useAppSelector((state) => state.auth.isLoading);
  const error = useAppSelector((state) => state.auth.error);

  const signIn = useCallback(
    async (input: LoginRequest) => {
      const result = await dispatch(login(input));
      if (login.fulfilled.match(result)) {
        notify.success("Signed in");
        return true;
      }
      notify.error(result.payload ?? "Unable to sign in");
      return false;
    },
    [dispatch],
  );

  const signUp = useCallback(
    async (input: RegisterRequest) => {
      const result = await dispatch(register(input));
      if (register.fulfilled.match(result)) {
        notify.success("Account created");
        return true;
      }
      notify.error(result.payload ?? "Unable to create account");
      return false;
    },
    [dispatch],
  );

  const signOut = useCallback(async () => {
    const result = await dispatch(logout());
    if (logout.rejected.match(result)) {
      notify.error("${SIGN_OUT_FAILED}");
      return;
    }
    window.location.assign(authAppRoutes.login);
  }, [dispatch]);

  const clearError = useCallback(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  return { signIn, signUp, signOut, clearError, isLoading, error };
}
`;
}

function renderIndex(profile = { state: 'redux' }) {
  const reduxExports =
    profile.state === 'redux'
      ? `export { default as authReducer } from "./slices/auth.slice";
export {
  setAccessToken,
  sessionExpired,
  setInitialized,
  clearAuthError,
} from "./slices/auth.slice";

export { login } from "./slices/thunks/login.thunk";
export { register } from "./slices/thunks/register.thunk";
export { refresh } from "./slices/thunks/refresh.thunk";
export { logout } from "./slices/thunks/logout.thunk";
export { loadCurrentUser } from "./slices/thunks/me.thunk";
`
      : '';

  return `${reduxExports}export { default as LoginPage } from "./pages/LoginPage";
export { default as RegisterPage } from "./pages/RegisterPage";

export { LoginForm } from "./components/LoginForm";
export { RegisterForm } from "./components/RegisterForm";
export { AuthInitializer } from "./components/AuthInitializer";
export { AuthGate } from "./components/AuthGate";
export { AccountMenu } from "./components/AccountMenu";
export { PermissionGate } from "./components/PermissionGate";
export { Can } from "./components/Can";

export { useAuth } from "./hooks/useAuth";
export { useAuthController } from "./hooks/useAuthController";

export { authService } from "./services/auth.service";
export { authApiRoutes, authAppRoutes } from "./services/auth.routes";
export { refreshClient } from "./services/refresh-client";

export type {
  AuthUser,
  AuthState,
  AuthResponse,
  LoginRequest,
  RegisterRequest,
} from "./types/auth.types";
`;
}

function renderApiClientAuth(profile = { httpClient: 'axios' }) {
  const isFetch = profile.httpClient === 'fetch';
  const imports = isFetch
    ? `import { setAccessTokenReader } from "./access-token";
import { apiClient, FetchClientError } from "./api-client";`
    : `import axios, { type InternalAxiosRequestConfig } from "axios";
import { setAccessTokenReader } from "./access-token";
import { apiClient } from "./api-client";

type RetriableRequest = InternalAxiosRequestConfig & { _authRetry?: boolean };`;
  const guard = isFetch
    ? `if (!(error instanceof FetchClientError)) {
        throw error;
      }

      const original = error.config;
      if (error.response.status !== 401 || original._authRetry) {
        throw error;
      }`
    : `if (!axios.isAxiosError(error)) {
        throw error;
      }

      const original: RetriableRequest | undefined = error.config;
      if (error.response?.status !== 401 || !original || original._authRetry) {
        throw error;
      }`;

  return `${imports}

export type InstallAuthInterceptorsOptions = {
  getAccessToken: () => string | null;
  setAccessToken: (token: string | null) => void;
  refresh: () => Promise<string | null>;
  onSessionExpired: () => void;
  client?: typeof apiClient;
};

export function installAuthInterceptors(
  options: InstallAuthInterceptorsOptions,
): () => void {
  const client = options.client ?? apiClient;
  let refreshPromise: Promise<string | null> | null = null;

  const runSingleFlightRefresh = (): Promise<string | null> => {
    if (!refreshPromise) {
      refreshPromise = options.refresh().finally(() => {
        refreshPromise = null;
      });
    }
    return refreshPromise;
  };

  setAccessTokenReader(options.getAccessToken);

  const requestId = client.interceptors.request.use((config) => {
    const token = options.getAccessToken();
    if (token) {
      config.headers.set("Authorization", \`Bearer \${token}\`);
    }
    return config;
  });

  const responseId = client.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      ${guard}

      original._authRetry = true;

      let token: string | null;
      try {
        token = await runSingleFlightRefresh();
      } catch (refreshError) {
        options.onSessionExpired();
        throw refreshError;
      }

      if (!token) {
        options.onSessionExpired();
        throw error;
      }

      options.setAccessToken(token);
      original.headers.set("Authorization", \`Bearer \${token}\`);
      return client(original);
    },
  );

  return () => {
    setAccessTokenReader(() => null);
    client.interceptors.request.eject(requestId);
    client.interceptors.response.eject(responseId);
  };
}
`;
}

function renderAuthProviders(profile = { state: 'redux' }, useClientDirective = true) {
  const client = useClientDirective ? `"use client";\n\n` : '';
  if (profile.state === 'redux') {
    return `${client}import { Toaster } from "sonner";
import type { ReactNode } from "react";
import { StoreProvider } from "@/store/provider";
import { AuthInitializer } from "@/modules/auth/components/AuthInitializer";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      <AuthInitializer>{children}</AuthInitializer>
      <Toaster richColors closeButton position="top-right" />
    </StoreProvider>
  );
}
`;
  }

  return `${client}import { Toaster } from "sonner";
import type { ReactNode } from "react";
import { AuthInitializer } from "@/modules/auth/components/AuthInitializer";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthInitializer>{children}</AuthInitializer>
      <Toaster richColors closeButton position="top-right" />
    </>
  );
}
`;
}

function renderZustandAuthStore() {
  return `import { create } from "zustand";
import type { AuthResponse, AuthUser } from "../types/auth.types";

type AuthStore = {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;
  setSession: (response: AuthResponse) => void;
  setAccessToken: (token: string | null) => void;
  clearSession: () => void;
  markInitialized: () => void;
  setError: (error: string | null) => void;
  setLoading: (isLoading: boolean) => void;
};

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitialized: false,
  isLoading: false,
  error: null,
  setSession: (response) =>
    set({
      user: response.user,
      accessToken: response.accessToken,
      isAuthenticated: true,
      isInitialized: true,
      isLoading: false,
      error: null,
    }),
  setAccessToken: (token) =>
    set({
      accessToken: token,
      isAuthenticated: token != null,
    }),
  clearSession: () =>
    set({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isInitialized: true,
      isLoading: false,
      error: null,
    }),
  markInitialized: () => set({ isInitialized: true, isLoading: false }),
  setError: (error) => set({ error, isLoading: false }),
  setLoading: (isLoading) => set({ isLoading }),
}));
`;
}

function renderMemoryAuthSession() {
  return `import type { AuthResponse, AuthUser } from "../types/auth.types";

type AuthSession = {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;
};

const listeners = new Set<() => void>();

let session: AuthSession = {
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isInitialized: false,
  isLoading: false,
  error: null,
};

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function getAuthSession() {
  return session;
}

export function subscribeAuth(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAuthSession(response: AuthResponse) {
  session = {
    user: response.user,
    accessToken: response.accessToken,
    isAuthenticated: true,
    isInitialized: true,
    isLoading: false,
    error: null,
  };
  emit();
}

export function setAuthAccessToken(token: string | null) {
  session = { ...session, accessToken: token };
  emit();
}

export function setAuthLoading(isLoading: boolean) {
  session = { ...session, isLoading };
  emit();
}

export function setAuthError(error: string | null) {
  session = { ...session, error, isLoading: false };
  emit();
}

export function clearAuthSession() {
  session = {
    user: null,
    accessToken: null,
    isAuthenticated: false,
    isInitialized: true,
    isLoading: false,
    error: null,
  };
  emit();
}

export function markAuthInitialized() {
  session = { ...session, isInitialized: true, isLoading: false };
  emit();
}
`;
}

export function reactRouterKit(framework) {
  if (framework === 'next') {
    return {
      formImports: 'import Link from "next/link";\nimport { useRouter } from "next/navigation";',
      routerSetup: 'const router = useRouter();',
      go: (expr) => `router.push(${expr})`,
      linkOpen: (expr) => `<Link href={${expr}}`,
    };
  }

  return {
    formImports: 'import { Link, useNavigate } from "react-router-dom";',
    routerSetup: 'const navigate = useNavigate();',
    go: (expr) => `navigate(${expr})`,
    linkOpen: (expr) => `<Link to={${expr}}`,
  };
}
