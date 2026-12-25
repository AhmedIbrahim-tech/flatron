import { isRealtimeClient, isNext, modulePaths, sharedReactFiles } from '../modules-orchestrator-helpers.js';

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
    ...sharedReactFiles(config, 'components/Pager.tsx', 'hooks/use-popover.ts'),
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

import { Bell } from "lucide-react";
import { usePopover } from "@/shared/hooks/use-popover";
import { useNotifications } from "../hooks/useNotifications";

export function NotificationBell() {
  const { items, unreadCount, load, read, readAll } = useNotifications({
    pollUnread: true,
  });
  const { ref, open, setOpen } = usePopover();

  const toggle = () => {
    if (!open) {
      load(1);
    }
    setOpen(!open);
  };

  return (
    <div className="ui-relative" ref={ref}>
      <button
        type="button"
        className="ui-icon-btn"
        aria-label={unreadCount > 0 ? \`Notifications, \${unreadCount} unread\` : "Notifications"}
        aria-expanded={open}
        onClick={toggle}
      >
        <Bell size={18} />
        {unreadCount > 0 ? (
          <span className="ui-count" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="ui-popover">
          <div className="ui-popover-header">
            <strong>Notifications</strong>
            {unreadCount > 0 ? (
              <button type="button" className="ui-link" onClick={readAll}>
                Mark all read
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="ui-note">Nothing new.</p>
          ) : (
            <ul className="ui-feed">
              {items.map((item) => (
                <li key={item.id} className={item.isRead ? undefined : "is-unread"}>
                  <button type="button" onClick={() => read(item.id)}>
                    <strong>{item.title}</strong>
                    <span className="ui-note">{item.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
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
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { Pager } from "@/shared/components/Pager";
import { useNotifications } from "../hooks/useNotifications";

export default function NotificationsPage() {
  const { items, pagination, isLoading, error, load, read, readAll } =
    useNotifications();

  useEffect(() => {
    void load(1);
  }, [load]);

  return (
    <div className="ui-page">
      <PageHeader
        title="Notifications"
        actions={
          items.some((item) => !item.isRead) ? (
            <button type="button" className="ui-btn ui-btn-ghost" onClick={readAll}>
              Mark all read
            </button>
          ) : null
        }
      />
      {error ? (
        <p className="ui-alert" role="alert">
          {error}
        </p>
      ) : null}
      {!pagination && !error ? (
        <p className="ui-loading" role="status">
          Loading notifications…
        </p>
      ) : items.length > 0 ? (
        <ul className="ui-feed" aria-busy={isLoading}>
          {items.map((item) => (
            <li key={item.id} className={item.isRead ? undefined : "is-unread"}>
              <div>
                <strong>{item.title}</strong>
                <p className="ui-note">{item.message}</p>
              </div>
              <div className="ui-row-actions">
                {item.targetUrl ? (
                  <a href={item.targetUrl} className="ui-link">
                    Open
                  </a>
                ) : null}
                {item.isRead ? null : (
                  <button type="button" className="ui-link" onClick={() => read(item.id)}>
                    Mark read
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : error ? null : (
        <EmptyState title="No notifications" description="New notifications will be listed here." />
      )}
      {pagination ? (
        <Pager pagination={pagination} disabled={isLoading} onPageChange={load} />
      ) : null}
    </div>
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
