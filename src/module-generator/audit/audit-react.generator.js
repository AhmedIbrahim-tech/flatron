import { isNext, modulePaths, sharedReactFiles } from '../modules-orchestrator-helpers.js';

export function planAuditReact(config, reactState = 'redux') {
  const paths = modulePaths(config.manifest);
  const mod = (...segments) => paths.reactModule('audit', ...segments);
  const files = [
    { relativePath: mod('types', 'auditLog.types.ts'), contents: reactAuditTypes() },
    { relativePath: mod('services', 'auditLogs.routes.ts'), contents: reactAuditRoutes() },
    { relativePath: mod('services', 'auditLogs.service.ts'), contents: reactAuditService() },
  ];

  if (reactState === 'redux') {
    files.push(
      {
        relativePath: mod('slices', 'thunks', 'getAuditLogs.thunk.ts'),
        contents: reactAuditListThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'getAuditLogById.thunk.ts'),
        contents: reactAuditByIdThunk(),
      },
      { relativePath: mod('slices', 'auditLogs.slice.ts'), contents: reactAuditSlice() },
      { relativePath: mod('hooks', 'useAuditLogsController.ts'), contents: reactAuditController() },
    );
  } else if (reactState === 'zustand') {
    files.push(
      { relativePath: mod('store', 'useAuditLogsStore.ts'), contents: reactAuditZustandStore() },
      { relativePath: mod('hooks', 'useAuditLogsController.ts'), contents: reactAuditZustandController() },
    );
  } else {
    files.push(
      { relativePath: mod('hooks', 'useAuditLogsController.ts'), contents: reactAuditLocalController() },
    );
  }

  files.push(
    { relativePath: mod('pages', 'AuditDashboardPage.tsx'), contents: reactAuditPage() },
    ...sharedReactFiles(config, 'components/Modal.tsx', 'components/Pager.tsx', 'utils/format.ts'),
    { relativePath: mod('index.ts'), contents: reactAuditIndex(reactState) },
  );

  if (isNext(config)) {
    files.push({
      relativePath: paths.client('app', '(dashboard)', 'dashboard', 'audit', 'page.tsx'),
      contents: 'export { default } from "@/modules/audit/pages/AuditDashboardPage";\n',
    });
  }

  return files;
}

function reactAuditTypes() {
  return `export type AuditLog = {
  id: string;
  entityName: string;
  entityId: string;
  action: string;
  changesJson: string;
  userId: string | null;
  createdAtUtc: string;
};

export type AuditLogSearchRequest = {
  page: number;
  pageSize: number;
  searchTerm?: string | null;
  entityName?: string | null;
  action?: string | null;
  userId?: string | null;
  fromUtc?: string | null;
  toUtc?: string | null;
};
`;
}

function reactAuditRoutes() {
  return `export const auditLogsApiRoutes = {
  search: "/api/v1/AuditLogs/Search",
  byId: (id: string) => \`/api/v1/AuditLogs/\${id}\`,
} as const;
`;
}

function reactAuditService() {
  return `import { apiClient } from "@/lib/api/api-client";
import {
  normalizePagination,
  type PaginationResult,
} from "@/shared/state/pagination/pagination.types";
import { auditLogsApiRoutes } from "./auditLogs.routes";
import type { AuditLog, AuditLogSearchRequest } from "../types/auditLog.types";

export const auditLogsService = {
  async search(
    request: AuditLogSearchRequest,
  ): Promise<PaginationResult<AuditLog>> {
    const response = await apiClient.post<PaginationResult<AuditLog>>(
      auditLogsApiRoutes.search,
      request,
    );
    return normalizePagination(response.data);
  },

  async getById(id: string): Promise<AuditLog> {
    const response = await apiClient.get<AuditLog>(auditLogsApiRoutes.byId(id));
    return response.data;
  },
};
`;
}

function reactAuditListThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { auditLogsService } from "../../services/auditLogs.service";
import type {
  AuditLog,
  AuditLogSearchRequest,
} from "../../types/auditLog.types";

export const getAuditLogs = createAsyncThunk<
  PaginationResult<AuditLog>,
  AuditLogSearchRequest,
  { rejectValue: string }
>("auditLogs/getAuditLogs", async (request, { rejectWithValue }) => {
  try {
    return await auditLogsService.search(request);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactAuditByIdThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { auditLogsService } from "../../services/auditLogs.service";
import type { AuditLog } from "../../types/auditLog.types";

export const getAuditLogById = createAsyncThunk<
  AuditLog,
  string,
  { rejectValue: string }
>("auditLogs/getAuditLogById", async (id, { rejectWithValue }) => {
  try {
    return await auditLogsService.getById(id);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactAuditSlice() {
  return `import { createSlice } from "@reduxjs/toolkit";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { AuditLog } from "../types/auditLog.types";
import { getAuditLogs } from "./thunks/getAuditLogs.thunk";
import { getAuditLogById } from "./thunks/getAuditLogById.thunk";

type AuditLogsState = {
  items: AuditLog[];
  selected: AuditLog | null;
  pagination: PaginationResult<AuditLog> | null;
  isLoading: boolean;
  error: string | null;
};

const initialState: AuditLogsState = {
  items: [],
  selected: null,
  pagination: null,
  isLoading: false,
  error: null,
};

const auditLogsSlice = createSlice({
  name: "auditLogs",
  initialState,
  reducers: {
    clearSelectedAuditLog(state) {
      state.selected = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(getAuditLogs.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(getAuditLogs.fulfilled, (state, action) => {
        state.isLoading = false;
        state.items = action.payload.data;
        state.pagination = action.payload;
      })
      .addCase(getAuditLogs.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load audit logs";
      })
      .addCase(getAuditLogById.fulfilled, (state, action) => {
        state.selected = action.payload;
      });
  },
});

export const { clearSelectedAuditLog } = auditLogsSlice.actions;
export default auditLogsSlice.reducer;
`;
}

function reactAuditController() {
  return `"use client";

import { useCallback } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getAuditLogs } from "../slices/thunks/getAuditLogs.thunk";
import { getAuditLogById } from "../slices/thunks/getAuditLogById.thunk";
import { clearSelectedAuditLog } from "../slices/auditLogs.slice";
import type { AuditLogSearchRequest } from "../types/auditLog.types";

export function useAuditLogsController() {
  const dispatch = useAppDispatch();
  const { items, selected, pagination, isLoading, error } = useAppSelector(
    (state) => state.auditLogs,
  );

  const load = useCallback(
    (request: AuditLogSearchRequest) => {
      void dispatch(getAuditLogs(request));
    },
    [dispatch],
  );

  const loadById = useCallback(
    (id: string) => {
      void dispatch(getAuditLogById(id));
    },
    [dispatch],
  );

  const clearSelected = useCallback(() => {
    dispatch(clearSelectedAuditLog());
  }, [dispatch]);

  return { items, selected, pagination, isLoading, error, load, loadById, clearSelected };
}
`;
}

function reactAuditPage() {
  return `"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
import { Modal } from "@/shared/components/Modal";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { Pager } from "@/shared/components/Pager";
import { formatDate } from "@/shared/utils/format";
import { useAuditLogsController } from "../hooks/useAuditLogsController";

const PAGE_SIZE = 20;
const ACTIONS = ["", "Created", "Updated", "Deleted", "Restored"];

function formatChanges(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

function shortId(id: string | null | undefined) {
  return id ? id.slice(0, 8) : "—";
}

export default function AuditDashboardPage() {
  const { items, selected, pagination, isLoading, error, load, loadById, clearSelected } =
    useAuditLogsController();
  const [entityName, setEntityName] = useState("");
  const [action, setAction] = useState("");
  const [query, setQuery] = useState({ page: 1, entityName: "", action: "" });

  useEffect(() => {
    void load({
      page: query.page,
      pageSize: PAGE_SIZE,
      entityName: query.entityName || null,
      action: query.action || null,
    });
  }, [load, query]);

  return (
    <div className="ui-page">
      <PageHeader title="Audit trail" description="Sensitive values are redacted before they are stored." />
      <form
        className="ui-toolbar"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ page: 1, entityName: entityName.trim(), action });
        }}
      >
        <label className="ui-field">
          Entity
          <input
            type="text"
            value={entityName}
            onChange={(event) => setEntityName(event.target.value)}
            placeholder="Product"
            className="ui-input"
          />
        </label>
        <label className="ui-field">
          Action
          <select
            value={action}
            onChange={(event) => setAction(event.target.value)}
            className="ui-input"
          >
            {ACTIONS.map((value) => (
              <option key={value || "all"} value={value}>
                {value || "All"}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="ui-btn ui-btn-ghost">
          Filter
        </button>
      </form>
      {error ? (
        <p className="ui-alert" role="alert">
          {error}
        </p>
      ) : null}
      {!pagination && !error ? (
        <p className="ui-loading" role="status">
          Loading the audit trail…
        </p>
      ) : items.length > 0 ? (
        <div className="ui-table-wrap" aria-busy={isLoading}>
          <table className="ui-table">
            <thead>
              <tr>
                <th scope="col">Entity</th>
                <th scope="col">Action</th>
                <th scope="col">When</th>
                <th scope="col">Record</th>
                <th scope="col">User</th>
                <th scope="col">
                  <span className="ui-sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((log) => (
                <tr key={log.id}>
                  <td data-label="Entity">{log.entityName}</td>
                  <td data-label="Action">
                    <span className={log.action === "Deleted" ? "ui-tag-danger" : "ui-tag"}>
                      {log.action}
                    </span>
                  </td>
                  <td data-label="When" className="ui-nowrap">{formatDate(log.createdAtUtc)}</td>
                  <td data-label="Record" title={log.entityId}>{shortId(log.entityId)}</td>
                  <td data-label="User" title={log.userId ?? undefined}>{shortId(log.userId)}</td>
                  <td className="ui-cell-actions">
                    <div className="ui-row-actions">
                      <button
                        type="button"
                        className="ui-link"
                        onClick={() => void loadById(log.id)}
                      >
                        View
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : error ? null : (
        <EmptyState
          title="No changes recorded"
          description="Creating, editing or deleting a record adds an entry here."
        />
      )}
      {pagination ? (
        <Pager
          pagination={pagination}
          disabled={isLoading}
          onPageChange={(page) => setQuery((current) => ({ ...current, page }))}
        />
      ) : null}
      <Modal open={selected !== null} onClose={clearSelected} labelledBy="audit-entry-title">
        <h2 id="audit-entry-title">
          {selected?.entityName} {selected?.action.toLowerCase()}
        </h2>
        <p>{formatDate(selected?.createdAtUtc)}</p>
        <pre className="ui-modal-body ui-code">{formatChanges(selected?.changesJson ?? "")}</pre>
        <div className="ui-modal-actions">
          <button type="button" className="ui-btn ui-btn-ghost" onClick={clearSelected}>
            Close
          </button>
        </div>
      </Modal>
    </div>
  );
}
`;
}

function reactAuditZustandStore() {
  return `import { create } from "zustand";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { AuditLog } from "../types/auditLog.types";

type AuditLogsStoreState = {
  items: AuditLog[];
  selected: AuditLog | null;
  pagination: PaginationResult<AuditLog> | null;
  isLoading: boolean;
  error: string | null;
  setPageResult: (result: PaginationResult<AuditLog>) => void;
  setSelected: (item: AuditLog | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
};

export const useAuditLogsStore = create<AuditLogsStoreState>((set) => ({
  items: [],
  selected: null,
  pagination: null,
  isLoading: false,
  error: null,
  setPageResult: (result) =>
    set({ items: result.data, pagination: result, isLoading: false, error: null }),
  setSelected: (selected) => set({ selected }),
  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error, isLoading: false }),
}));
`;
}

function reactAuditZustandController() {
  return `"use client";

import { useCallback } from "react";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { auditLogsService } from "../services/auditLogs.service";
import { useAuditLogsStore } from "../store/useAuditLogsStore";
import type { AuditLogSearchRequest } from "../types/auditLog.types";

export function useAuditLogsController() {
  const items = useAuditLogsStore((s) => s.items);
  const selected = useAuditLogsStore((s) => s.selected);
  const pagination = useAuditLogsStore((s) => s.pagination);
  const isLoading = useAuditLogsStore((s) => s.isLoading);
  const error = useAuditLogsStore((s) => s.error);
  const setPageResult = useAuditLogsStore((s) => s.setPageResult);
  const setSelected = useAuditLogsStore((s) => s.setSelected);
  const setLoading = useAuditLogsStore((s) => s.setLoading);
  const setError = useAuditLogsStore((s) => s.setError);

  const load = useCallback(
    async (request: AuditLogSearchRequest) => {
      setLoading(true);
      setError(null);
      try {
        const result = await auditLogsService.search(request);
        setPageResult(result);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [setError, setLoading, setPageResult],
  );

  const loadById = useCallback(
    async (id: string) => {
      try {
        const detail = await auditLogsService.getById(id);
        setSelected(detail);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [setError, setSelected],
  );

  const clearSelected = useCallback(() => {
    setSelected(null);
  }, [setSelected]);

  return { items, selected, pagination, isLoading, error, load, loadById, clearSelected };
}
`;
}

function reactAuditLocalController() {
  return `"use client";

import { useCallback, useState } from "react";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { auditLogsService } from "../services/auditLogs.service";
import type { AuditLog, AuditLogSearchRequest } from "../types/auditLog.types";

export function useAuditLogsController() {
  const [items, setItems] = useState<AuditLog[]>([]);
  const [selected, setSelected] = useState<AuditLog | null>(null);
  const [pagination, setPagination] = useState<PaginationResult<AuditLog> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (request: AuditLogSearchRequest) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await auditLogsService.search(request);
      setItems(result.data);
      setPagination(result);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadById = useCallback(async (id: string) => {
    try {
      const detail = await auditLogsService.getById(id);
      setSelected(detail);
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

  const clearSelected = useCallback(() => {
    setSelected(null);
  }, []);

  return { items, selected, pagination, isLoading, error, load, loadById, clearSelected };
}
`;
}

function reactAuditIndex(reactState = 'redux') {
  const stateExport =
    reactState === 'redux'
      ? 'export { default as auditLogsReducer } from "./slices/auditLogs.slice";\n'
      : reactState === 'zustand'
        ? 'export { useAuditLogsStore } from "./store/useAuditLogsStore";\n'
        : '';
  return `${stateExport}export { default as AuditDashboardPage } from "./pages/AuditDashboardPage";
export { useAuditLogsController } from "./hooks/useAuditLogsController";
export { auditLogsService } from "./services/auditLogs.service";
export type { AuditLog } from "./types/auditLog.types";
`;
}
