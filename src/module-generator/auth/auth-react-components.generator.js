import { reactRouterKit } from './auth-react.generator.js';

export function renderAuthInitializer(profile = { state: 'redux' }) {
  if (profile.state === 'zustand') {
    return `"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { installAuthInterceptors } from "@/lib/api/api-client.auth";
import { useAuth } from "../hooks/useAuth";
import { useAuthStore } from "../store/use-auth-store";
import { authService } from "../services/auth.service";

export function AuthInitializer({ children }: { children?: ReactNode }) {
  const { isInitialized } = useAuth();
  const startedRef = useRef(false);

  useEffect(() => {
    const eject = installAuthInterceptors({
      getAccessToken: () => useAuthStore.getState().accessToken,
      setAccessToken: (token) => useAuthStore.getState().setAccessToken(token),
      refresh: async () => {
        try {
          const result = await authService.refresh();
          useAuthStore.getState().setSession(result);
          return result.accessToken;
        } catch {
          useAuthStore.getState().clearSession();
          return null;
        }
      },
      onSessionExpired: () => useAuthStore.getState().clearSession(),
    });

    return eject;
  }, []);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    void authService
      .refresh()
      .then((result) => useAuthStore.getState().setSession(result))
      .catch(() => useAuthStore.getState().markInitialized());
  }, []);

  if (!isInitialized) {
    return (
      <div className="ui-boot">
        <span className="ui-spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  return <>{children}</>;
}
`;
  }

  if (profile.state === 'none') {
    return `"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { installAuthInterceptors } from "@/lib/api/api-client.auth";
import { authService } from "../services/auth.service";
import {
  clearAuthSession,
  getAuthSession,
  markAuthInitialized,
  setAuthAccessToken,
  setAuthSession,
  subscribeAuth,
} from "../services/auth-session";

export function AuthInitializer({ children }: { children?: ReactNode }) {
  const session = useSyncExternalStore(subscribeAuth, getAuthSession, getAuthSession);
  const startedRef = useRef(false);

  useEffect(() => {
    const eject = installAuthInterceptors({
      getAccessToken: () => getAuthSession().accessToken,
      setAccessToken: (token) => setAuthAccessToken(token),
      refresh: async () => {
        try {
          const result = await authService.refresh();
          setAuthSession(result);
          return result.accessToken;
        } catch {
          clearAuthSession();
          return null;
        }
      },
      onSessionExpired: () => clearAuthSession(),
    });

    return eject;
  }, []);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    void authService
      .refresh()
      .then((result) => setAuthSession(result))
      .catch(() => markAuthInitialized());
  }, []);

  if (!session.isInitialized) {
    return (
      <div className="ui-boot">
        <span className="ui-spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  return <>{children}</>;
}
`;
  }

  return `"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useAppStore } from "@/store/hooks";
import { installAuthInterceptors } from "@/lib/api/api-client.auth";
import { useAuth } from "../hooks/useAuth";
import { refresh } from "../slices/thunks/refresh.thunk";
import { setAccessToken, sessionExpired } from "../slices/auth.slice";

export function AuthInitializer({ children }: { children?: ReactNode }) {
  const store = useAppStore();
  const { isInitialized } = useAuth();
  const startedRef = useRef(false);

  useEffect(() => {
    const eject = installAuthInterceptors({
      getAccessToken: () => store.getState().auth.accessToken,
      setAccessToken: (token) => store.dispatch(setAccessToken(token)),
      refresh: async () => {
        const result = await store.dispatch(refresh());
        if (refresh.fulfilled.match(result)) {
          return result.payload.accessToken;
        }
        return null;
      },
      onSessionExpired: () => store.dispatch(sessionExpired()),
    });

    return eject;
  }, [store]);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    void store.dispatch(refresh());
  }, [store]);

  if (!isInitialized) {
    return (
      <div className="ui-boot">
        <span className="ui-spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  return <>{children}</>;
}
`;
}

export function renderAuthGate(ctx) {
  if (ctx.framework === 'next') {
    return `"use client";

import { useEffect } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../hooks/useAuth";
import { authAppRoutes } from "../services/auth.routes";

export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { isAuthenticated, isInitialized } = useAuth();

  useEffect(() => {
    if (isInitialized && !isAuthenticated) {
      router.replace(authAppRoutes.login);
    }
  }, [isInitialized, isAuthenticated, router]);

  if (!isInitialized) {
    return (
      <div className="ui-boot">
        <span className="ui-spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
}
`;
  }

  return `import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { authAppRoutes } from "../services/auth.routes";

export function AuthGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isInitialized } = useAuth();

  if (!isInitialized) {
    return (
      <div className="ui-boot">
        <span className="ui-spinner" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to={authAppRoutes.login} replace />;
  }

  return <>{children}</>;
}
`;
}

export const ACCOUNT_MENU_IMPORT =
  'import { AccountMenu } from "@/modules/auth/components/AccountMenu";\n';

export const ACCOUNT_MENU = `"use client";

import { useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useAuthController } from "../hooks/useAuthController";

export function AccountMenu() {
  const { user } = useAuth();
  const { signOut } = useAuthController();
  const [open, setOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
  };

  return (
    <div className="ui-relative">
      <button
        type="button"
        className="ui-btn ui-btn-ghost"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <UserRound size={16} />
        Account
      </button>
      {open ? (
        <div className="ui-popover ui-account">
          <strong>{user?.displayName}</strong>
          <span className="ui-note">{user?.email}</span>
          <button
            type="button"
            className="ui-btn ui-btn-ghost"
            disabled={isSigningOut}
            onClick={() => void handleSignOut()}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}
`;

export function renderPermissionGate() {
  return `"use client";

import type { ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";

type PermissionGateProps = {
  permission?: string;
  permissions?: string[];
  mode?: "all" | "any";
  fallback?: ReactNode;
  children: ReactNode;
};

export function PermissionGate({
  permission,
  permissions,
  mode = "all",
  fallback = null,
  children,
}: PermissionGateProps) {
  const { permissions: granted } = useAuth();

  const required = permission ? [permission] : (permissions ?? []);
  const allowed =
    required.length === 0 ||
    (mode === "all"
      ? required.every((item) => granted.includes(item))
      : required.some((item) => granted.includes(item)));

  return <>{allowed ? children : fallback}</>;
}
`;
}

export function renderCan() {
  return `"use client";

import type { ReactNode } from "react";
import { useAuth } from "../hooks/useAuth";

type CanProps = {
  permission?: string;
  role?: string;
  fallback?: ReactNode;
  children: ReactNode;
};

export function Can({ permission, role, fallback = null, children }: CanProps) {
  const { permissions, roles } = useAuth();

  const allowed =
    (!permission || permissions.includes(permission)) &&
    (!role || roles.includes(role));

  return <>{allowed ? children : fallback}</>;
}
`;
}

export function renderLoginForm(ctx) {
  const nav = reactRouterKit(ctx.framework);

  return `"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
${nav.formImports}
import { loginSchema, type LoginFormValues } from "../schemas/auth.schema";
import { useAuthController } from "../hooks/useAuthController";
import { authAppRoutes } from "../services/auth.routes";

export function LoginForm() {
  ${nav.routerSetup}
  const { signIn, isLoading } = useAuthController();
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  return (
    <form
      className="ui-form-stack"
      onSubmit={form.handleSubmit(async (values) => {
        const ok = await signIn(values);
        if (ok) {
          ${nav.go('authAppRoutes.dashboard')};
        }
      })}
      noValidate
    >
      <label className="ui-field">
        Email
        <input
          type="email"
          autoComplete="email"
          className="ui-input"
          {...form.register("email")}
        />
        {form.formState.errors.email ? (
          <span className="ui-error-text">
            {form.formState.errors.email.message}
          </span>
        ) : null}
      </label>

      <label className="ui-field">
        Password
        <input
          type="password"
          autoComplete="current-password"
          className="ui-input"
          {...form.register("password")}
        />
        {form.formState.errors.password ? (
          <span className="ui-error-text">
            {form.formState.errors.password.message}
          </span>
        ) : null}
      </label>

      <button
        type="submit"
        disabled={isLoading}
        className="ui-btn ui-btn-primary"
      >
        {isLoading ? "Signing in..." : "Sign in"}
      </button>

      <p className="ui-form-foot">
        Need an account?{" "}
        ${nav.linkOpen('authAppRoutes.register')}>
          Create one
        </Link>
        <br />
        ${nav.linkOpen('"/forgot-password"')}>
          Forgot password
        </Link>
      </p>
    </form>
  );
}
`;
}

export function renderRegisterForm(ctx) {
  const nav = reactRouterKit(ctx.framework);

  return `"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
${nav.formImports}
import { registerSchema, type RegisterFormValues } from "../schemas/auth.schema";
import { useAuthController } from "../hooks/useAuthController";
import { authAppRoutes } from "../services/auth.routes";

export function RegisterForm() {
  ${nav.routerSetup}
  const { signUp, isLoading } = useAuthController();
  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      displayName: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  return (
    <form
      className="ui-form-stack"
      onSubmit={form.handleSubmit(async (values) => {
        const ok = await signUp({
          email: values.email,
          displayName: values.displayName,
          password: values.password,
        });
        if (ok) {
          ${nav.go('authAppRoutes.dashboard')};
        }
      })}
      noValidate
    >
      <label className="ui-field">
        Name
        <input
          type="text"
          autoComplete="name"
          className="ui-input"
          {...form.register("displayName")}
        />
        {form.formState.errors.displayName ? (
          <span className="ui-error-text">
            {form.formState.errors.displayName.message}
          </span>
        ) : null}
      </label>

      <label className="ui-field">
        Email
        <input
          type="email"
          autoComplete="email"
          className="ui-input"
          {...form.register("email")}
        />
        {form.formState.errors.email ? (
          <span className="ui-error-text">
            {form.formState.errors.email.message}
          </span>
        ) : null}
      </label>

      <label className="ui-field">
        Password
        <input
          type="password"
          autoComplete="new-password"
          className="ui-input"
          {...form.register("password")}
        />
        {form.formState.errors.password ? (
          <span className="ui-error-text">
            {form.formState.errors.password.message}
          </span>
        ) : null}
      </label>

      <label className="ui-field">
        Confirm password
        <input
          type="password"
          autoComplete="new-password"
          className="ui-input"
          {...form.register("confirmPassword")}
        />
        {form.formState.errors.confirmPassword ? (
          <span className="ui-error-text">
            {form.formState.errors.confirmPassword.message}
          </span>
        ) : null}
      </label>

      <button
        type="submit"
        disabled={isLoading}
        className="ui-btn ui-btn-primary"
      >
        {isLoading ? "Creating account..." : "Create account"}
      </button>

      <p className="ui-form-foot">
        Already have an account?{" "}
        ${nav.linkOpen('authAppRoutes.login')}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
`;
}

export function renderPlainLoginForm(ctx) {
  const nav = reactRouterKit(ctx.framework);

  return `"use client";

import { useState } from "react";
${nav.formImports}
import { useAuthController } from "../hooks/useAuthController";
import { authAppRoutes } from "../services/auth.routes";

export function LoginForm() {
  ${nav.routerSetup}
  const { signIn, isLoading } = useAuthController();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = async () => {
    const ok = await signIn({ email: email.trim(), password });
    if (ok) {
      ${nav.go('authAppRoutes.dashboard')};
    }
  };

  return (
    <form
      className="ui-form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="ui-field">
        Email
        <input
          type="email"
          autoComplete="email"
          className="ui-input"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
      </label>

      <label className="ui-field">
        Password
        <input
          type="password"
          autoComplete="current-password"
          className="ui-input"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
      </label>

      <button
        type="submit"
        disabled={isLoading}
        className="ui-btn ui-btn-primary"
      >
        {isLoading ? "Signing in..." : "Sign in"}
      </button>

      <p className="ui-form-foot">
        Need an account?{" "}
        ${nav.linkOpen('authAppRoutes.register')}>
          Create one
        </Link>
        <br />
        ${nav.linkOpen('"/forgot-password"')}>
          Forgot password
        </Link>
      </p>
    </form>
  );
}
`;
}

export function renderPlainRegisterForm(ctx) {
  const nav = reactRouterKit(ctx.framework);

  return `"use client";

import { useState } from "react";
${nav.formImports}
import { useAuthController } from "../hooks/useAuthController";
import { authAppRoutes } from "../services/auth.routes";

export function RegisterForm() {
  ${nav.routerSetup}
  const { signUp, isLoading } = useAuthController();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mismatch, setMismatch] = useState(false);

  const submit = async () => {
    const matches = password === confirmPassword;
    setMismatch(!matches);
    if (!matches) {
      return;
    }

    const ok = await signUp({
      email: email.trim(),
      displayName: displayName.trim(),
      password,
    });
    if (ok) {
      ${nav.go('authAppRoutes.dashboard')};
    }
  };

  return (
    <form
      className="ui-form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="ui-field">
        Name
        <input
          type="text"
          autoComplete="name"
          className="ui-input"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          required
          maxLength={120}
        />
      </label>

      <label className="ui-field">
        Email
        <input
          type="email"
          autoComplete="email"
          className="ui-input"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
      </label>

      <label className="ui-field">
        Password
        <input
          type="password"
          autoComplete="new-password"
          className="ui-input"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
          minLength={8}
        />
      </label>

      <label className="ui-field">
        Confirm password
        <input
          type="password"
          autoComplete="new-password"
          className="ui-input"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
        />
      </label>
      {mismatch ? <span className="ui-error-text">Passwords do not match</span> : null}

      <button
        type="submit"
        disabled={isLoading}
        className="ui-btn ui-btn-primary"
      >
        {isLoading ? "Creating account..." : "Create account"}
      </button>

      <p className="ui-form-foot">
        Already have an account?{" "}
        ${nav.linkOpen('authAppRoutes.login')}>
          Sign in
        </Link>
      </p>
    </form>
  );
}
`;
}

export function renderLoginPage(ctx = { framework: 'next' }) {
  const isNext = ctx.framework === 'next';
  const linkImport = isNext
    ? 'import Link from "next/link";'
    : 'import { Link } from "react-router-dom";';
  const toProp = isNext ? 'href' : 'to';
  return `"use client";

import type { ReactElement } from "react";
${linkImport}
import { LoginForm } from "../components/LoginForm";
import { AuthFrame } from "@/shared/components/auth/AuthFrame";
import type { AppLinkProps } from "@/shared/navigation/app-link";

function AppLink({ href, className, children, onClick }: AppLinkProps): ReactElement {
  return (
    <Link ${toProp}={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}

export default function LoginPage() {
  return (
    <AuthFrame
      productName="Workspace"
      title="Sign in"
      description="Enter your credentials to continue."
      Link={AppLink}
    >
      <LoginForm />
    </AuthFrame>
  );
}
`;
}

export function renderRegisterPage(ctx = { framework: 'next' }) {
  const isNext = ctx.framework === 'next';
  const linkImport = isNext
    ? 'import Link from "next/link";'
    : 'import { Link } from "react-router-dom";';
  const toProp = isNext ? 'href' : 'to';
  return `"use client";

import type { ReactElement } from "react";
${linkImport}
import { RegisterForm } from "../components/RegisterForm";
import { AuthFrame } from "@/shared/components/auth/AuthFrame";
import type { AppLinkProps } from "@/shared/navigation/app-link";

function AppLink({ href, className, children, onClick }: AppLinkProps): ReactElement {
  return (
    <Link ${toProp}={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}

export default function RegisterPage() {
  return (
    <AuthFrame
      productName="Workspace"
      title="Create account"
      description="Set up workspace access for this application."
      Link={AppLink}
    >
      <RegisterForm />
    </AuthFrame>
  );
}
`;
}
