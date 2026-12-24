import { isRealtimeClient, isNext, modulePaths } from '../modules-orchestrator-helpers.js';

export function planNotificationsReact(config, reactState = 'redux') {
  const paths = modulePaths(config.manifest);
  const mod = (...segments) => paths.reactModule('notifications', ...segments);
  const realtime = isRealtimeClient(config);
  const files = [
    { relativePath: mod('types', 'notification.types.ts'), contents: reactTypes() },
    { relativePath: mod('services', 'notifications.routes.ts'), contents: reactRoutes() },
    { relativePath: mod('services', 'notifications.service.ts'), contents: reactService() },
  ];

  if (reactState === 'redux') {
    files.push(
      {
        relativePath: mod('slices', 'thunks', 'getMyNotifications.thunk.ts'),
        contents: reactGetMyThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'getUnreadCount.thunk.ts'),
        contents: reactUnreadThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'markAsRead.thunk.ts'),
        contents: reactMarkAsReadThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'markAllAsRead.thunk.ts'),
        contents: reactMarkAllThunk(),
      },
      { relativePath: mod('slices', 'notifications.slice.ts'), contents: reactSlice(realtime) },
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactHook(realtime) },
    );
  } else if (reactState === 'zustand') {
    files.push(
      { relativePath: mod('store', 'useNotificationsStore.ts'), contents: reactZustandStore(realtime) },
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactZustandHook(realtime) },
    );
  } else {
    files.push(
      { relativePath: mod('hooks', 'useNotifications.ts'), contents: reactLocalHook(realtime) },
    );
  }

  files.push(
    { relativePath: mod('components', 'NotificationBell.tsx'), contents: reactBell() },
    { relativePath: mod('pages', 'NotificationsPage.tsx'), contents: reactPage() },
    { relativePath: mod('index.ts'), contents: reactIndex(reactState) },
  );

  if (realtime) {
    files.push({
      relativePath: mod('services', 'notifications.realtime.ts'),
      contents: reactRealtime(),
    });
  }

  if (isNext(config)) {
    files.push({
      relativePath: paths.client(
        'app',
        '(dashboard)',
        'dashboard',
        'notifications',
        'page.tsx',
      ),
      contents: 'export { default } from "@/modules/notifications/pages/NotificationsPage";\n',
    });
  }

  return files;
}

export function reactBellUpdate(config) {
  const paths = modulePaths(config.manifest);
  const importLine =
    'import { NotificationBell } from "@/modules/notifications/components/NotificationBell";';
  return {
    relativePath: isNext(config)
      ? paths.client('app', '(dashboard)', 'layout.tsx')
      : paths.client('app', 'layouts', 'DashboardLayout.tsx'),
    update: (existing) => {
      const anchor = /^( *)Link=\{AppLink\}$/m;
      if (!existing || existing.includes('NotificationBell') || !anchor.test(existing)) {
        return existing;
      }
      const imports = [...existing.matchAll(/^import [^;]*;$/gm)];
      const last = imports[imports.length - 1];
      const end = last.index + last[0].length;
      return `${existing.slice(0, end)}\n${importLine}${existing.slice(end)}`.replace(
        anchor,
        '$&\n$1notifications={<NotificationBell />}',
      );
    },
  };
}

function reactRealtime() {
  return `import * as signalR from "@microsoft/signalr";
import { getAccessToken } from "@/lib/api/access-token";
import { publicEnv } from "@/lib/config/env";

const HUB_URL = \`\${publicEnv.apiUrl}/hubs/notifications\`;
const FALLBACK_INTERVAL_MS = 60_000;

type Listener = () => void;

const listeners = new Set<Listener>();
let closeConnection: (() => void) | null = null;

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function openConnection() {
  const connection = new signalR.HubConnectionBuilder()
    .withUrl(HUB_URL, {
      accessTokenFactory: () => getAccessToken() ?? "",
      withCredentials: true,
    })
    .withAutomaticReconnect()
    .configureLogging(signalR.LogLevel.None)
    .build();
  let isClosed = false;

  const start = async () => {
    try {
      await connection.start();
    } catch {
      return;
    }
    if (!isClosed) {
      notifyListeners();
    }
  };

  connection.on("notificationReceived", notifyListeners);
  connection.onreconnected(notifyListeners);
  void start();

  const interval = window.setInterval(() => {
    if (connection.state === signalR.HubConnectionState.Connected) {
      return;
    }
    notifyListeners();
    if (connection.state === signalR.HubConnectionState.Disconnected) {
      void start();
    }
  }, FALLBACK_INTERVAL_MS);

  return () => {
    isClosed = true;
    window.clearInterval(interval);
    void connection.stop();
  };
}

export function subscribeToNotifications(listener: Listener): () => void {
  listeners.add(listener);
  closeConnection ??= openConnection();

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      closeConnection?.();
      closeConnection = null;
    }
  };
}
`;
}

function reactUpdatesEffect(realtime) {
  if (realtime) {
    return `  useEffect(() => {
    if (!userId) {
      return;
    }

    const refresh = () => {
      if (tracksUnread) {
        refreshUnread();
      }
      reload();
    };

    if (tracksUnread) {
      refreshUnread();
    }
    return subscribeToNotifications(refresh);
  }, [userId, tracksUnread, refreshUnread, reload]);`;
  }

  return `  useEffect(() => {
    if (!tracksUnread) {
      return;
    }

    refreshUnread();
    const interval = window.setInterval(refreshUnread, 60_000);
    return () => window.clearInterval(interval);
  }, [tracksUnread, refreshUnread]);`;
}

const REACT_REALTIME_IMPORTS = `import { useAuth } from "@/modules/auth/hooks/useAuth";
`;

const REACT_REALTIME_SETUP = `  const userId = useAuth().user?.id;
`;

function reactTypes() {
  return `export type AppNotification = {
  id: string;
  type: string;
  title: string;
  message: string;
  targetUrl: string | null;
  isRead: boolean;
  readAtUtc: string | null;
  createdAtUtc: string;
};

export type MyNotificationsRequest = {
  page: number;
  pageSize: number;
  unreadOnly?: boolean;
};
`;
}

function reactRoutes() {
  return `export const notificationsApiRoutes = {
  mine: "/api/v1/Notifications/Mine",
  unreadCount: "/api/v1/Notifications/UnreadCount",
  read: (id: string) => \`/api/v1/Notifications/\${id}/Read\`,
  readAll: "/api/v1/Notifications/ReadAll",
  send: "/api/v1/Notifications/Send",
} as const;

export const notificationsAppRoutes = {
  dashboard: {
    list: "/dashboard/notifications",
  },
} as const;
`;
}

function reactService() {
  return `import { apiClient } from "@/lib/api/api-client";
import {
  normalizePagination,
  type PaginationResult,
} from "@/shared/state/pagination/pagination.types";
import { notificationsApiRoutes } from "./notifications.routes";
import type {
  AppNotification,
  MyNotificationsRequest,
} from "../types/notification.types";

export const notificationsService = {
  async getMine(
    request: MyNotificationsRequest,
  ): Promise<PaginationResult<AppNotification>> {
    const response = await apiClient.get<PaginationResult<AppNotification>>(
      notificationsApiRoutes.mine,
      { params: request },
    );
    return normalizePagination(response.data);
  },

  async getUnreadCount(): Promise<number> {
    const response = await apiClient.get<number>(notificationsApiRoutes.unreadCount);
    return response.data;
  },

  async markAsRead(id: string): Promise<void> {
    await apiClient.post(notificationsApiRoutes.read(id));
  },

  async markAllAsRead(): Promise<number> {
    const response = await apiClient.post<number>(notificationsApiRoutes.readAll);
    return response.data;
  },
};
`;
}

function reactGetMyThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { notificationsService } from "../../services/notifications.service";
import type {
  AppNotification,
  MyNotificationsRequest,
} from "../../types/notification.types";

export const getMyNotifications = createAsyncThunk<
  PaginationResult<AppNotification>,
  MyNotificationsRequest,
  { rejectValue: string }
>("notifications/getMyNotifications", async (request, { rejectWithValue }) => {
  try {
    return await notificationsService.getMine(request);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactUnreadThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const getUnreadCount = createAsyncThunk<
  number,
  void,
  { rejectValue: string }
>("notifications/getUnreadCount", async (_arg, { rejectWithValue }) => {
  try {
    return await notificationsService.getUnreadCount();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactMarkAsReadThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const markAsRead = createAsyncThunk<
  string,
  string,
  { rejectValue: string }
>("notifications/markAsRead", async (id, { rejectWithValue }) => {
  try {
    await notificationsService.markAsRead(id);
    return id;
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactMarkAllThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notificationsService } from "../../services/notifications.service";

export const markAllAsRead = createAsyncThunk<
  number,
  void,
  { rejectValue: string }
>("notifications/markAllAsRead", async (_arg, { rejectWithValue }) => {
  try {
    return await notificationsService.markAllAsRead();
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactSlice(realtime) {
  return `import { createSlice } from "@reduxjs/toolkit";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";
import { getMyNotifications } from "./thunks/getMyNotifications.thunk";
import { getUnreadCount } from "./thunks/getUnreadCount.thunk";
import { markAsRead } from "./thunks/markAsRead.thunk";
import { markAllAsRead } from "./thunks/markAllAsRead.thunk";

type NotificationsState = {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  query: MyNotificationsRequest | null;\n' : ''}  isLoading: boolean;
  error: string | null;
};

const initialState: NotificationsState = {
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  isLoading: false,
  error: null,
};

const notificationsSlice = createSlice({
  name: "notifications",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(getMyNotifications.pending, (state${realtime ? ', action' : ''}) => {
        state.isLoading = true;
        state.error = null;
${realtime ? '        state.query = action.meta.arg;\n' : ''}      })
      .addCase(getMyNotifications.fulfilled, (state, action) => {
        state.isLoading = false;
        state.items = action.payload.data;
        state.pagination = action.payload;
      })
      .addCase(getMyNotifications.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load notifications";
      })
      .addCase(getUnreadCount.fulfilled, (state, action) => {
        state.unreadCount = action.payload;
      })
      .addCase(markAsRead.fulfilled, (state, action) => {
        const wasUnread = state.items.some(
          (item) => item.id === action.payload && !item.isRead,
        );
        state.items = state.items.map((item) =>
          item.id === action.payload
            ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
            : item,
        );
        if (wasUnread) {
          state.unreadCount = Math.max(0, state.unreadCount - 1);
        }
      })
      .addCase(markAllAsRead.fulfilled, (state) => {
        state.items = state.items.map((item) => ({
          ...item,
          isRead: true,
          readAtUtc: item.readAtUtc ?? new Date().toISOString(),
        }));
        state.unreadCount = 0;
      });
  },
});

export default notificationsSlice.reducer;
`;
}

function reactHook(realtime) {
  return `"use client";

import { useCallback, useEffect } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import { useAppDispatch, useAppSelector${realtime ? ', useAppStore' : ''} } from "@/store/hooks";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { getMyNotifications } from "../slices/thunks/getMyNotifications.thunk";
import { getUnreadCount } from "../slices/thunks/getUnreadCount.thunk";
import { markAsRead } from "../slices/thunks/markAsRead.thunk";
import { markAllAsRead } from "../slices/thunks/markAllAsRead.thunk";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
  const dispatch = useAppDispatch();
${realtime ? `  const store = useAppStore();\n${REACT_REALTIME_SETUP}` : ''}  const { items, pagination, unreadCount, isLoading, error } = useAppSelector(
    (state) => state.notifications,
  );

  const load = useCallback(
    (page = 1, unreadOnly = false) => {
      void dispatch(getMyNotifications({ page, pageSize: 20, unreadOnly }));
    },
    [dispatch],
  );

${
    realtime
      ? `  const reload = useCallback(() => {
    const { query } = store.getState().notifications;
    if (query) {
      void dispatch(getMyNotifications(query));
    }
  }, [dispatch, store]);

`
      : ''
  }  const refreshUnread = useCallback(() => {
    void dispatch(getUnreadCount());
  }, [dispatch]);

  const read = useCallback(
    (id: string) => {
      void dispatch(markAsRead(id));
    },
    [dispatch],
  );

  const readAll = useCallback(() => {
    void dispatch(markAllAsRead());
  }, [dispatch]);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactBell() {
  return `"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import { useNotifications } from "../hooks/useNotifications";

export function NotificationBell() {
  const { items, unreadCount, load, read, readAll } = useNotifications({
    pollUnread: true,
  });
  const [open, setOpen] = useState(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      load(1);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        className="relative rounded-full p-2 text-zinc-700 hover:bg-zinc-100"
        aria-label="Notifications"
        onClick={toggle}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1 text-xs font-medium text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 rounded-md border border-zinc-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2">
            <span className="text-sm font-medium text-zinc-900">Notifications</span>
            <button
              type="button"
              className="text-xs text-zinc-600 underline"
              onClick={readAll}
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-96 divide-y divide-zinc-100 overflow-auto">
            {items.length === 0 ? (
              <li className="px-4 py-6 text-center text-sm text-zinc-500">
                You&apos;re all caught up.
              </li>
            ) : (
              items.map((item) => (
                <li
                  key={item.id}
                  className={
                    item.isRead
                      ? "px-4 py-3"
                      : "bg-zinc-50 px-4 py-3"
                  }
                >
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => read(item.id)}
                  >
                    <p className="text-sm font-medium text-zinc-900">{item.title}</p>
                    <p className="mt-0.5 text-xs text-zinc-600">{item.message}</p>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
`;
}

function reactPage() {
  return `"use client";

import { useEffect } from "react";
import { useNotifications } from "../hooks/useNotifications";

export default function NotificationsPage() {
  const { items, pagination, isLoading, error, load, read, readAll } =
    useNotifications();

  useEffect(() => {
    void load(1);
  }, [load]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-zinc-900">Notifications</h1>
          <p className="mt-1 text-sm text-zinc-600">Your recent notifications.</p>
        </div>
        <button
          type="button"
          className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-900"
          onClick={readAll}
        >
          Mark all read
        </button>
      </header>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {isLoading && items.length === 0 ? (
        <p className="text-sm text-zinc-600">Loading notifications...</p>
      ) : items.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
          You have no notifications.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className={
                item.isRead
                  ? "rounded-md border border-zinc-200 px-4 py-3"
                  : "rounded-md border border-zinc-300 bg-zinc-50 px-4 py-3"
              }
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-zinc-900">{item.title}</p>
                  <p className="mt-0.5 text-sm text-zinc-600">{item.message}</p>
                  {item.targetUrl ? (
                    <a
                      href={item.targetUrl}
                      className="mt-1 inline-block text-xs text-zinc-900 underline"
                    >
                      Open
                    </a>
                  ) : null}
                </div>
                {!item.isRead ? (
                  <button
                    type="button"
                    className="text-xs text-zinc-700 underline"
                    onClick={() => read(item.id)}
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between gap-3 text-sm text-zinc-700">
          <p>
            Page {pagination.currentPage} of {pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasPreviousPage || isLoading}
              onClick={() => load(pagination.currentPage - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasNextPage || isLoading}
              onClick={() => load(pagination.currentPage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
`;
}

function reactZustandStore(realtime) {
  return `import { create } from "zustand";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";

type NotificationsStoreState = {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  query: MyNotificationsRequest | null;\n' : ''}  isLoading: boolean;
  error: string | null;
  setPageResult: (result: PaginationResult<AppNotification>) => void;
  setUnreadCount: (count: number) => void;
  markReadLocal: (id: string) => void;
  markAllReadLocal: () => void;
${realtime ? '  setQuery: (query: MyNotificationsRequest) => void;\n' : ''}  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
};

export const useNotificationsStore = create<NotificationsStoreState>((set) => ({
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  isLoading: false,
  error: null,
  setPageResult: (result) =>
    set({ items: result.data, pagination: result, isLoading: false, error: null }),
  setUnreadCount: (unreadCount) => set({ unreadCount }),
  markReadLocal: (id) =>
    set((state) => ({
      items: state.items.map((item) =>
        item.id === id
          ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
          : item,
      ),
      unreadCount: state.items.some((item) => item.id === id && !item.isRead)
        ? Math.max(0, state.unreadCount - 1)
        : state.unreadCount,
    })),
  markAllReadLocal: () =>
    set((state) => ({
      items: state.items.map((item) => ({
        ...item,
        isRead: true,
        readAtUtc: item.readAtUtc ?? new Date().toISOString(),
      })),
      unreadCount: 0,
    })),
${realtime ? '  setQuery: (query) => set({ query }),\n' : ''}  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error, isLoading: false }),
}));
`;
}

function reactZustandHook(realtime) {
  return `"use client";

import { useCallback, useEffect } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import { getErrorMessage } from "@/shared/utils/get-error-message";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { notificationsService } from "../services/notifications.service";
import { useNotificationsStore } from "../store/useNotificationsStore";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
${realtime ? REACT_REALTIME_SETUP : ''}  const items = useNotificationsStore((s) => s.items);
  const pagination = useNotificationsStore((s) => s.pagination);
  const unreadCount = useNotificationsStore((s) => s.unreadCount);
  const isLoading = useNotificationsStore((s) => s.isLoading);
  const error = useNotificationsStore((s) => s.error);
  const setPageResult = useNotificationsStore((s) => s.setPageResult);
  const setUnreadCount = useNotificationsStore((s) => s.setUnreadCount);
  const markReadLocal = useNotificationsStore((s) => s.markReadLocal);
  const markAllReadLocal = useNotificationsStore((s) => s.markAllReadLocal);
${realtime ? '  const setQuery = useNotificationsStore((s) => s.setQuery);\n' : ''}  const setLoading = useNotificationsStore((s) => s.setLoading);
  const setError = useNotificationsStore((s) => s.setError);

  const load = useCallback(
    async (page = 1, unreadOnly = false) => {
      const query = { page, pageSize: 20, unreadOnly };
${realtime ? '      setQuery(query);\n' : ''}      setLoading(true);
      setError(null);
      try {
        const result = await notificationsService.getMine(query);
        setPageResult(result);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [setError, setLoading, setPageResult${realtime ? ', setQuery' : ''}],
  );
${
    realtime
      ? `
  const reload = useCallback(() => {
    const { query } = useNotificationsStore.getState();
    if (query) {
      void load(query.page, query.unreadOnly);
    }
  }, [load]);
`
      : ''
  }
  const refreshUnread = useCallback(() => {
    notificationsService
      .getUnreadCount()
      .then((count) => setUnreadCount(count))
      .catch(() => undefined);
  }, [setUnreadCount]);

  const read = useCallback(
    async (id: string) => {
      try {
        await notificationsService.markAsRead(id);
        markReadLocal(id);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [markReadLocal, setError],
  );

  const readAll = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      markAllReadLocal();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [markAllReadLocal, setError]);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactLocalHook(realtime) {
  return `"use client";

import { useCallback, useEffect${realtime ? ', useRef' : ''}, useState } from "react";
${realtime ? REACT_REALTIME_IMPORTS : ''}import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { getErrorMessage } from "@/shared/utils/get-error-message";
${realtime ? 'import { subscribeToNotifications } from "../services/notifications.realtime";\n' : ''}import { notificationsService } from "../services/notifications.service";
import type { ${realtime ? 'AppNotification, MyNotificationsRequest' : 'AppNotification'} } from "../types/notification.types";

export function useNotifications(options?: { pollUnread?: boolean }) {
  const tracksUnread = options?.pollUnread === true;
${realtime ? `${REACT_REALTIME_SETUP}  const queryRef = useRef<MyNotificationsRequest | null>(null);\n` : ''}  const [items, setItems] = useState<AppNotification[]>([]);
  const [pagination, setPagination] = useState<PaginationResult<AppNotification> | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (page = 1, unreadOnly = false) => {
    const query = { page, pageSize: 20, unreadOnly };
${realtime ? '    queryRef.current = query;\n' : ''}    setIsLoading(true);
    setError(null);
    try {
      const result = await notificationsService.getMine(query);
      setItems(result.data);
      setPagination(result);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

${
    realtime
      ? `  const reload = useCallback(() => {
    if (queryRef.current) {
      void load(queryRef.current.page, queryRef.current.unreadOnly);
    }
  }, [load]);

`
      : ''
  }  const refreshUnread = useCallback(() => {
    notificationsService
      .getUnreadCount()
      .then((count) => setUnreadCount(count))
      .catch(() => undefined);
  }, []);

  const read = useCallback(async (id: string) => {
    try {
      await notificationsService.markAsRead(id);
      setItems((current) =>
        current.map((item) =>
          item.id === id
            ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
            : item,
        ),
      );
      refreshUnread();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, [refreshUnread]);

  const readAll = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      setItems((current) =>
        current.map((item) => ({
          ...item,
          isRead: true,
          readAtUtc: item.readAtUtc ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

${reactUpdatesEffect(realtime)}

  return { items, pagination, unreadCount, isLoading, error, load, refreshUnread, read, readAll };
}
`;
}

function reactIndex(reactState = 'redux') {
  const stateExport =
    reactState === 'redux'
      ? 'export { default as notificationsReducer } from "./slices/notifications.slice";\n'
      : reactState === 'zustand'
        ? 'export { useNotificationsStore } from "./store/useNotificationsStore";\n'
        : '';
  return `${stateExport}export { default as NotificationsPage } from "./pages/NotificationsPage";
export { NotificationBell } from "./components/NotificationBell";
export { useNotifications } from "./hooks/useNotifications";
export { notificationsService } from "./services/notifications.service";
export type { AppNotification } from "./types/notification.types";
`;
}
