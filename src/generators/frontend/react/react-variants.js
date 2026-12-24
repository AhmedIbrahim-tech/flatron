/**
 * TypeScript sources for the parts of the React overlay that depend on the
 * selected state, HTTP client, and forms profile. JavaScript projects receive
 * the same sources after the overlay has been converted.
 */

/**
 * @param {'axios' | 'fetch'} httpClient
 */
export function renderApiClient(httpClient) {
  return httpClient === 'fetch' ? FETCH_API_CLIENT : AXIOS_API_CLIENT;
}

// No default Content-Type: axios picks JSON for objects and multipart for
// FormData. A fixed JSON header would serialize uploads as JSON.
const AXIOS_API_CLIENT = `import axios from "axios";
import { publicEnv } from "@/lib/config/env";

export const apiClient = axios.create({
  baseURL: publicEnv.apiUrl,
  withCredentials: true,
});

apiClient.interceptors.request.use((config) => {
  if (typeof document !== "undefined") {
    const locale = document.cookie
      .split("; ")
      .find((row) => row.startsWith("locale="))
      ?.split("=")[1];

    if (locale) {
      config.headers.set("Accept-Language", locale);
    }
  }

  return config;
});
`;

const FETCH_API_CLIENT = `import { publicEnv } from "@/lib/config/env";

export type FetchClientOptions = {
  params?: object;
  headers?: HeadersInit;
  signal?: AbortSignal;
  /** Successful bodies are read as JSON unless a blob is requested. */
  responseType?: "blob";
};

export type FetchClientRequestConfig = Omit<FetchClientOptions, "headers"> & {
  url: string;
  method: string;
  data?: unknown;
  headers: Headers;
  /** Set once a request has been replayed after a token refresh. */
  _authRetry?: boolean;
};

export type FetchClientResponse<T = unknown> = {
  data: T;
  status: number;
  statusText: string;
  config: FetchClientRequestConfig;
  headers: Headers;
};

export class FetchClientError extends Error {
  readonly config: FetchClientRequestConfig;
  readonly response: FetchClientResponse;

  constructor(response: FetchClientResponse) {
    super(response.statusText || \`Request failed with status \${response.status}\`);
    this.name = "FetchClientError";
    this.config = response.config;
    this.response = response;
  }
}

type FulfilledHandler<T> = (value: T) => T | Promise<T>;
type RejectedHandler<T> = (error: unknown) => T | Promise<T>;

type InterceptorHandler<T> = {
  onFulfilled?: FulfilledHandler<T>;
  onRejected?: RejectedHandler<T>;
};

function createInterceptor<T>() {
  const handlers: (InterceptorHandler<T> | null)[] = [];
  return {
    use(onFulfilled?: FulfilledHandler<T>, onRejected?: RejectedHandler<T>) {
      handlers.push({ onFulfilled, onRejected });
      return handlers.length - 1;
    },
    eject(id: number) {
      handlers[id] = null;
    },
    handlers,
  };
}

function buildUrl(baseURL: string, url: string, params?: object) {
  const target = url.startsWith("http")
    ? url
    : \`\${baseURL.replace(/\\/$/, "")}/\${url.replace(/^\\//, "")}\`;
  if (!params) return target;

  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? \`\${target}?\${query}\` : target;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function createFetchClient(options: { baseURL: string }) {
  const request = createInterceptor<FetchClientRequestConfig>();
  const response = createInterceptor<FetchClientResponse>();

  async function dispatch(config: FetchClientRequestConfig): Promise<FetchClientResponse> {
    const isFormData = typeof FormData !== "undefined" && config.data instanceof FormData;
    const headers = new Headers(config.headers);
    if (!isFormData && config.data !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const fetched = await fetch(buildUrl(options.baseURL, config.url, config.params), {
      method: config.method,
      credentials: "include",
      headers,
      signal: config.signal,
      body:
        config.data === undefined
          ? undefined
          : config.data instanceof FormData
            ? config.data
            : JSON.stringify(config.data),
    });

    const result: FetchClientResponse = {
      data:
        fetched.ok && config.responseType === "blob"
          ? await fetched.blob()
          : await readBody(fetched),
      status: fetched.status,
      statusText: fetched.statusText,
      config,
      headers: fetched.headers,
    };
    if (!fetched.ok) {
      throw new FetchClientError(result);
    }
    return result;
  }

  async function send<T>(config: FetchClientRequestConfig): Promise<FetchClientResponse<T>> {
    let next: FetchClientRequestConfig = { ...config, headers: new Headers(config.headers) };
    for (const handler of request.handlers) {
      if (handler?.onFulfilled) next = await handler.onFulfilled(next);
    }

    let result: FetchClientResponse;
    try {
      result = await dispatch(next);
    } catch (error) {
      const recover = response.handlers.find((handler) => handler?.onRejected)?.onRejected;
      if (!recover) throw error;
      return (await recover(error)) as FetchClientResponse<T>;
    }

    for (const handler of response.handlers) {
      if (handler?.onFulfilled) result = await handler.onFulfilled(result);
    }
    return result as FetchClientResponse<T>;
  }

  function run<T>(method: string, url: string, data: unknown, config: FetchClientOptions) {
    return send<T>({ ...config, method, url, data, headers: new Headers(config.headers) });
  }

  return Object.assign(send, {
    interceptors: { request, response },
    get<T>(url: string, config: FetchClientOptions = {}) {
      return run<T>("GET", url, undefined, config);
    },
    post<T>(url: string, data?: unknown, config: FetchClientOptions = {}) {
      return run<T>("POST", url, data, config);
    },
    put<T>(url: string, data?: unknown, config: FetchClientOptions = {}) {
      return run<T>("PUT", url, data, config);
    },
    delete<T>(url: string, config: FetchClientOptions = {}) {
      return run<T>("DELETE", url, undefined, config);
    },
  });
}

export const apiClient = createFetchClient({
  baseURL: publicEnv.apiUrl,
});

apiClient.interceptors.request.use((config) => {
  if (typeof document !== "undefined") {
    const locale = document.cookie
      .split("; ")
      .find((row) => row.startsWith("locale="))
      ?.split("=")[1];

    if (locale) {
      config.headers.set("Accept-Language", locale);
    }
  }

  return config;
});
`;

/**
 * @param {'axios' | 'fetch'} httpClient
 */
export function renderGetErrorMessage(httpClient) {
  const isFetch = httpClient === 'fetch';
  return `${isFetch ? 'import { FetchClientError } from "@/lib/api/api-client";' : 'import axios from "axios";'}

export function getErrorMessage(error: unknown): string {
  if (${isFetch ? 'error instanceof FetchClientError' : 'axios.isAxiosError(error)'}) {
    const data${isFetch ? '' : ': unknown'} = error.response${isFetch ? '' : '?'}.data;

    if (typeof data === "string" && data.length > 0) {
      return data;
    }

    if (
      data &&
      typeof data === "object" &&
      "title" in data &&
      typeof data.title === "string" &&
      data.title.length > 0
    ) {
      return data.title;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === "string" && error.length > 0) {
    return error;
  }

  return "Unexpected error";
}
`;
}

/**
 * @param {{ state: string }} profile
 */
export function renderProviders(profile) {
  const useStore = profile.state === 'redux';
  return `"use client";

import { Toaster } from "sonner";
import type { ReactNode } from "react";
${useStore ? 'import { StoreProvider } from "@/store/provider";\n' : ''}
export function Providers({ children }: { children: ReactNode }) {
  return (
    <${useStore ? 'StoreProvider' : ''}>
      {children}
      <Toaster richColors closeButton position="top-right" />
    </${useStore ? 'StoreProvider' : ''}>
  );
}
`;
}

export const CATEGORY_INDEX = `export { default as CategoriesPage } from "./pages/CategoriesPage";
export { default as CreateCategoryPage } from "./pages/CreateCategoryPage";
export { default as EditCategoryPage } from "./pages/EditCategoryPage";
export { default as CategoryDetailsPage } from "./pages/CategoryDetailsPage";
export { useCategoriesController } from "./hooks/useCategoriesController";
export { categoryService } from "./services/category.service";
`;

export const ZUSTAND_APP_STORE = `import { create } from "zustand";
import type { Category } from "@/modules/category/types/category.types";

type AppState = {
  category: {
    items: Category[];
    selected: Category | null;
    status: "idle" | "loading" | "succeeded" | "failed";
    error: string | null;
  };
  setCategoryItems: (items: Category[]) => void;
  setCategorySelected: (selected: Category | null) => void;
  setCategoryError: (error: string | null) => void;
  setCategoryStatus: (status: AppState["category"]["status"]) => void;
};

export const useAppStore = create<AppState>((set) => ({
  category: {
    items: [],
    selected: null,
    status: "idle",
    error: null,
  },
  setCategoryItems: (items) =>
    set((state) => ({ category: { ...state.category, items, status: "succeeded", error: null } })),
  setCategorySelected: (selected) =>
    set((state) => ({ category: { ...state.category, selected, status: "succeeded", error: null } })),
  setCategoryError: (error) =>
    set((state) => ({ category: { ...state.category, status: "failed", error } })),
  setCategoryStatus: (status) =>
    set((state) => ({ category: { ...state.category, status } })),
}));
`;

export const ZUSTAND_CATEGORY_CONTROLLER = `"use client";

import { useCallback } from "react";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { useAppStore } from "@/store/use-app-store";
import { categoryService } from "../services/category.service";
import type {
  CategoryQuery,
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../types/category.types";

export function useCategoriesController() {
  const items = useAppStore((state) => state.category.items);
  const selected = useAppStore((state) => state.category.selected);
  const status = useAppStore((state) => state.category.status);
  const error = useAppStore((state) => state.category.error);
  const setCategoryItems = useAppStore((state) => state.setCategoryItems);
  const setCategorySelected = useAppStore((state) => state.setCategorySelected);
  const setCategoryError = useAppStore((state) => state.setCategoryError);
  const setCategoryStatus = useAppStore((state) => state.setCategoryStatus);

  const load = useCallback((query: CategoryQuery) => {
    setCategoryStatus("loading");
    void categoryService
      .search(query)
      .then((result) => setCategoryItems(result.data ?? []))
      .catch((cause: unknown) => setCategoryError(getErrorMessage(cause)));
  }, [setCategoryError, setCategoryItems, setCategoryStatus]);

  const loadById = useCallback((id: string) => {
    setCategoryStatus("loading");
    void categoryService
      .getById(id)
      .then((item) => setCategorySelected(item))
      .catch((cause: unknown) => setCategoryError(getErrorMessage(cause)));
  }, [setCategoryError, setCategorySelected, setCategoryStatus]);

  const create = useCallback((input: CreateCategoryInput) => {
    void categoryService
      .create(input)
      .then((item) => setCategoryItems([item, ...useAppStore.getState().category.items]))
      .catch((cause: unknown) => setCategoryError(getErrorMessage(cause)));
  }, [setCategoryError, setCategoryItems]);

  const update = useCallback((input: UpdateCategoryInput) => {
    void categoryService
      .update(input)
      .then((item) => {
        const current = useAppStore.getState().category.items;
        setCategoryItems(current.map((entry) => (entry.id === item.id ? item : entry)));
        setCategorySelected(item);
      })
      .catch((cause: unknown) => setCategoryError(getErrorMessage(cause)));
  }, [setCategoryError, setCategoryItems, setCategorySelected]);

  return { items, selected, status, error, load, loadById, create, update };
}
`;

export const LOCAL_CATEGORY_CONTROLLER = `"use client";

import { useCallback, useState } from "react";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { categoryService } from "../services/category.service";
import type {
  Category,
  CategoryQuery,
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../types/category.types";

type Status = "idle" | "loading" | "succeeded" | "failed";

export function useCategoriesController() {
  const [items, setItems] = useState<Category[]>([]);
  const [selected, setSelected] = useState<Category | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<void>) => {
    setStatus("loading");
    setError(null);
    try {
      await action();
      setStatus("succeeded");
    } catch (cause) {
      setError(getErrorMessage(cause));
      setStatus("failed");
    }
  }, []);

  const load = useCallback((query: CategoryQuery) => {
    void run(async () => {
      const result = await categoryService.search(query);
      setItems(result.data ?? []);
    });
  }, [run]);

  const loadById = useCallback((id: string) => {
    void run(async () => {
      setSelected(await categoryService.getById(id));
    });
  }, [run]);

  const create = useCallback((input: CreateCategoryInput) => {
    void run(async () => {
      const created = await categoryService.create(input);
      setItems((current) => [created, ...current]);
    });
  }, [run]);

  const update = useCallback((input: UpdateCategoryInput) => {
    void run(async () => {
      const updated = await categoryService.update(input);
      setSelected(updated);
      setItems((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    });
  }, [run]);

  return { items, selected, status, error, load, loadById, create, update };
}
`;

/** Category form used when the project has no form library. */
export const PLAIN_CATEGORY_FORM = `"use client";

import { useState } from "react";
import type { CreateCategoryInput } from "../types/category.types";

type CategoryFormProps = {
  initialValues?: CreateCategoryInput;
  submitLabel: string;
  disabled?: boolean;
  onSubmit: (values: CreateCategoryInput) => void;
};

export function CategoryForm({
  initialValues,
  submitLabel,
  disabled = false,
  onSubmit,
}: CategoryFormProps) {
  const [name, setName] = useState(initialValues?.name ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");

  return (
    <form
      className="ui-card"
      style={{ margin: "1.2rem 0" }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        onSubmit({ name, description });
      }}
    >
      <label className="ui-field">
        Name
        <input className="ui-input" value={name} onChange={(event) => setName(event.target.value)} required />
      </label>
      <label className="ui-field">
        Description
        <textarea className="ui-input" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <button type="submit" className="ui-btn ui-btn-primary" disabled={disabled}>
        {submitLabel}
      </button>
    </form>
  );
}
`;

export const PLAIN_CREATE_CATEGORY_PAGE = `"use client";

import { CategoryForm } from "../components/CategoryForm";
import { useCategoriesController } from "../hooks/useCategoriesController";
import { AppLink } from "@/app/navigation/app-link";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { ErrorState } from "@/shared/components/empty-state/ErrorState";

export default function CreateCategoryPage() {
  const { status, error, create } = useCategoriesController();

  return (
    <main className="ui-container ui-page" style={{ paddingTop: "2.5rem", paddingBottom: "3.5rem" }}>
      <PageHeader
        title="Create category"
        description="Add a category name and optional description."
        actions={
          <AppLink href="/dashboard/category" className="ui-btn ui-btn-ghost">
            Back to list
          </AppLink>
        }
      />

      {status === "failed" && error ? <ErrorState description={error} /> : null}

      <CategoryForm submitLabel="Save category" disabled={status === "loading"} onSubmit={create} />
    </main>
  );
}
`;

export const PLAIN_EDIT_CATEGORY_PAGE = `"use client";

import { useEffect } from "react";
import { CategoryForm } from "../components/CategoryForm";
import { useCategoriesController } from "../hooks/useCategoriesController";
import { AppLink } from "@/app/navigation/app-link";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
import { ErrorState } from "@/shared/components/empty-state/ErrorState";
import { LoadingState } from "@/shared/components/loaders/LoadingState";

export default function EditCategoryPage({ id }: { id: string }) {
  const { selected, status, error, loadById, update } = useCategoriesController();
  const category = selected?.id === id ? selected : null;

  useEffect(() => {
    if (id) {
      loadById(id);
    }
  }, [id, loadById]);

  return (
    <main className="ui-container ui-page" style={{ paddingTop: "2.5rem", paddingBottom: "3.5rem" }}>
      <PageHeader
        title="Edit category"
        description="Update the category name or description."
        actions={
          <AppLink href="/dashboard/category" className="ui-btn ui-btn-ghost">
            Back to list
          </AppLink>
        }
      />

      {status === "failed" && error ? <ErrorState description={error} /> : null}
      {status === "loading" && !category ? <LoadingState description="Loading category…" /> : null}

      {category ? (
        <CategoryForm
          key={category.id}
          initialValues={{ name: category.name, description: category.description ?? "" }}
          submitLabel="Save changes"
          disabled={status === "loading"}
          onSubmit={(values) => update({ id, ...values })}
        />
      ) : status !== "loading" ? (
        <EmptyState title="Category not loaded" description="Open a category from the list to edit it." />
      ) : null}
    </main>
  );
}
`;

/**
 * Bridge between the in-memory access token and code outside the HTTP client.
 * Written by the SignalR overlay and by the auth module.
 */
export const ACCESS_TOKEN_MODULE = `type AccessTokenReader = () => string | null;

let readAccessToken: AccessTokenReader = () => null;

/**
 * The access token lives in memory only. The auth module registers a reader
 * here so non-HTTP clients (for example SignalR) can use the current token.
 */
export function setAccessTokenReader(reader: AccessTokenReader) {
  readAccessToken = reader;
}

export function getAccessToken() {
  return readAccessToken();
}
`;

export const SIGNALR_HOOK = `"use client";

import { useEffect, useState } from "react";
import * as signalR from "@microsoft/signalr";
import { getAccessToken } from "@/lib/api/access-token";
import { publicEnv } from "@/lib/config/env";

export function useSignalR(hubPath = "/hubs/app") {
  const [connection, setConnection] = useState<signalR.HubConnection | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    let active = true;
    const url = hubPath.startsWith("http") ? hubPath : \`\${publicEnv.apiUrl}\${hubPath}\`;
    const conn = new signalR.HubConnectionBuilder()
      .withUrl(url, {
        accessTokenFactory: () => getAccessToken() ?? "",
        withCredentials: true,
      })
      .withAutomaticReconnect()
      .build();

    conn
      .start()
      .then(() => {
        if (active) {
          setIsConnected(true);
          setConnection(conn);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          console.warn("SignalR connection error:", error);
        }
      });

    return () => {
      active = false;
      void conn.stop();
    };
  }, [hubPath]);

  return { connection, isConnected };
}
`;
