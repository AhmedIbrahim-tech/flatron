import { isNext, modulePaths } from '../modules-orchestrator-helpers.js';

export function planUsersReact(config, reactState = 'redux') {
  const paths = modulePaths(config.manifest);
  const mod = (...segments) => paths.reactModule('users', ...segments);
  const files = [
    { relativePath: mod('types', 'user.types.ts'), contents: reactTypes() },
    { relativePath: mod('services', 'users.routes.ts'), contents: reactRoutes() },
    { relativePath: mod('services', 'users.service.ts'), contents: reactService() },
  ];

  if (reactState === 'redux') {
    files.push(
      { relativePath: mod('slices', 'thunks', 'getUsers.thunk.ts'), contents: reactGetUsersThunk() },
      {
        relativePath: mod('slices', 'thunks', 'getUserById.thunk.ts'),
        contents: reactGetByIdThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'createUser.thunk.ts'),
        contents: reactCreateThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'updateUser.thunk.ts'),
        contents: reactUpdateThunk(),
      },
      {
        relativePath: mod('slices', 'thunks', 'changeUserRoles.thunk.ts'),
        contents: reactChangeRolesThunk(),
      },
      { relativePath: mod('slices', 'users.slice.ts'), contents: reactSlice() },
      { relativePath: mod('hooks', 'useUsersController.ts'), contents: reactController() },
    );
  } else if (reactState === 'zustand') {
    files.push(
      { relativePath: mod('store', 'useUsersStore.ts'), contents: reactZustandStore() },
      { relativePath: mod('hooks', 'useUsersController.ts'), contents: reactZustandController() },
    );
  } else {
    files.push(
      { relativePath: mod('hooks', 'useUsersController.ts'), contents: reactLocalController() },
    );
  }

  files.push(
    { relativePath: mod('components', 'UserTable.tsx'), contents: reactTable() },
    { relativePath: mod('components', 'UserRolesDialog.tsx'), contents: reactRolesDialog() },
    { relativePath: mod('pages', 'UsersPage.tsx'), contents: reactListPage() },
    { relativePath: mod('index.ts'), contents: reactIndex(reactState) },
  );

  if (isNext(config)) {
    files.push({
      relativePath: paths.client('app', '(dashboard)', 'dashboard', 'users', 'page.tsx'),
      contents: 'export { default } from "@/modules/users/pages/UsersPage";\n',
    });
  }

  return files;
}

function reactTypes() {
  return `export type UserSummary = {
  id: string;
  userName: string;
  email: string;
  emailConfirmed: boolean;
  isActive: boolean;
  lockoutEndUtc: string | null;
  roles: string[];
};

export type UserSearchRequest = {
  page: number;
  pageSize: number;
  searchTerm?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  sortBy?: string | null;
  sortDirection?: string | null;
};

export type CreateUserRequest = {
  userName: string;
  email: string;
  password: string;
  roles: string[];
};

export type UpdateUserRequest = {
  id: string;
  email: string;
  emailConfirmed: boolean;
  isActive: boolean;
};

export type ChangeUserRolesRequest = {
  id: string;
  roles: string[];
};
`;
}

function reactRoutes() {
  return `export const usersApiRoutes = {
  root: "/api/v1/Users",
  search: "/api/v1/Users/Search",
  byId: (id: string) => \`/api/v1/Users/\${id}\`,
  roles: (id: string) => \`/api/v1/Users/\${id}/Roles\`,
} as const;

export const usersAppRoutes = {
  dashboard: {
    list: "/dashboard/users",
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
import { usersApiRoutes } from "./users.routes";
import type {
  ChangeUserRolesRequest,
  CreateUserRequest,
  UpdateUserRequest,
  UserSearchRequest,
  UserSummary,
} from "../types/user.types";

export const usersService = {
  async search(
    request: UserSearchRequest,
  ): Promise<PaginationResult<UserSummary>> {
    const response = await apiClient.post<PaginationResult<UserSummary>>(
      usersApiRoutes.search,
      request,
    );
    return normalizePagination(response.data);
  },

  async getById(id: string): Promise<UserSummary> {
    const response = await apiClient.get<UserSummary>(usersApiRoutes.byId(id));
    return response.data;
  },

  async create(input: CreateUserRequest): Promise<UserSummary> {
    const response = await apiClient.post<UserSummary>(usersApiRoutes.root, input);
    return response.data;
  },

  async update(input: UpdateUserRequest): Promise<UserSummary> {
    const response = await apiClient.put<UserSummary>(
      usersApiRoutes.byId(input.id),
      input,
    );
    return response.data;
  },

  async changeRoles(input: ChangeUserRolesRequest): Promise<UserSummary> {
    const response = await apiClient.put<UserSummary>(
      usersApiRoutes.roles(input.id),
      input,
    );
    return response.data;
  },
};
`;
}

function reactGetUsersThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { usersService } from "../../services/users.service";
import type {
  UserSearchRequest,
  UserSummary,
} from "../../types/user.types";

export const getUsers = createAsyncThunk<
  PaginationResult<UserSummary>,
  UserSearchRequest,
  { rejectValue: string }
>("users/getUsers", async (request, { rejectWithValue }) => {
  try {
    return await usersService.search(request);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactGetByIdThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { usersService } from "../../services/users.service";
import type { UserSummary } from "../../types/user.types";

export const getUserById = createAsyncThunk<
  UserSummary,
  string,
  { rejectValue: string }
>("users/getUserById", async (id, { rejectWithValue }) => {
  try {
    return await usersService.getById(id);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactCreateThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { usersService } from "../../services/users.service";
import type {
  CreateUserRequest,
  UserSummary,
} from "../../types/user.types";

export const createUser = createAsyncThunk<
  UserSummary,
  CreateUserRequest,
  { rejectValue: string }
>("users/createUser", async (input, { rejectWithValue }) => {
  try {
    return await usersService.create(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactUpdateThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { usersService } from "../../services/users.service";
import type {
  UpdateUserRequest,
  UserSummary,
} from "../../types/user.types";

export const updateUser = createAsyncThunk<
  UserSummary,
  UpdateUserRequest,
  { rejectValue: string }
>("users/updateUser", async (input, { rejectWithValue }) => {
  try {
    return await usersService.update(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactChangeRolesThunk() {
  return `import { createAsyncThunk } from "@reduxjs/toolkit";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { usersService } from "../../services/users.service";
import type {
  ChangeUserRolesRequest,
  UserSummary,
} from "../../types/user.types";

export const changeUserRoles = createAsyncThunk<
  UserSummary,
  ChangeUserRolesRequest,
  { rejectValue: string }
>("users/changeUserRoles", async (input, { rejectWithValue }) => {
  try {
    return await usersService.changeRoles(input);
  } catch (error) {
    return rejectWithValue(getErrorMessage(error));
  }
});
`;
}

function reactSlice() {
  return `import { createSlice } from "@reduxjs/toolkit";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { UserSummary } from "../types/user.types";
import { getUsers } from "./thunks/getUsers.thunk";
import { getUserById } from "./thunks/getUserById.thunk";
import { createUser } from "./thunks/createUser.thunk";
import { updateUser } from "./thunks/updateUser.thunk";
import { changeUserRoles } from "./thunks/changeUserRoles.thunk";

type UsersState = {
  items: UserSummary[];
  selected: UserSummary | null;
  pagination: PaginationResult<UserSummary> | null;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
};

const initialState: UsersState = {
  items: [],
  selected: null,
  pagination: null,
  isLoading: false,
  isSubmitting: false,
  error: null,
};

function upsert(state: UsersState, user: UserSummary) {
  state.selected = user;
  const exists = state.items.some((item) => item.id === user.id);
  state.items = exists
    ? state.items.map((item) => (item.id === user.id ? user : item))
    : [user, ...state.items];
}

const usersSlice = createSlice({
  name: "users",
  initialState,
  reducers: {
    clearUsersError(state) {
      state.error = null;
    },
    clearSelectedUser(state) {
      state.selected = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(getUsers.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(getUsers.fulfilled, (state, action) => {
        state.isLoading = false;
        state.items = action.payload.data;
        state.pagination = action.payload;
      })
      .addCase(getUsers.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload ?? "Unable to load users";
      })
      .addCase(getUserById.fulfilled, (state, action) => {
        state.selected = action.payload;
      })
      .addCase(createUser.pending, (state) => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(createUser.fulfilled, (state, action) => {
        state.isSubmitting = false;
        upsert(state, action.payload);
      })
      .addCase(createUser.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = action.payload ?? "Unable to create user";
      })
      .addCase(updateUser.fulfilled, (state, action) => {
        upsert(state, action.payload);
      })
      .addCase(changeUserRoles.fulfilled, (state, action) => {
        upsert(state, action.payload);
      });
  },
});

export const { clearUsersError, clearSelectedUser } = usersSlice.actions;
export default usersSlice.reducer;
`;
}

function reactController() {
  return `"use client";

import { useCallback } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { notify } from "@/shared/utils/toast";
import { getUsers } from "../slices/thunks/getUsers.thunk";
import { createUser } from "../slices/thunks/createUser.thunk";
import { updateUser } from "../slices/thunks/updateUser.thunk";
import { changeUserRoles } from "../slices/thunks/changeUserRoles.thunk";
import type {
  ChangeUserRolesRequest,
  CreateUserRequest,
  UpdateUserRequest,
  UserSearchRequest,
} from "../types/user.types";

export function useUsersController() {
  const dispatch = useAppDispatch();
  const { items, selected, pagination, isLoading, isSubmitting, error } =
    useAppSelector((state) => state.users);

  const load = useCallback(
    (request: UserSearchRequest) => {
      void dispatch(getUsers(request));
    },
    [dispatch],
  );

  const create = useCallback(
    async (input: CreateUserRequest) => {
      const result = await dispatch(createUser(input));
      if (createUser.fulfilled.match(result)) {
        notify.success("User created");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to create user");
      return null;
    },
    [dispatch],
  );

  const update = useCallback(
    async (input: UpdateUserRequest) => {
      const result = await dispatch(updateUser(input));
      if (updateUser.fulfilled.match(result)) {
        notify.success("User updated");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to update user");
      return null;
    },
    [dispatch],
  );

  const setRoles = useCallback(
    async (input: ChangeUserRolesRequest) => {
      const result = await dispatch(changeUserRoles(input));
      if (changeUserRoles.fulfilled.match(result)) {
        notify.success("Roles updated");
        return result.payload;
      }
      notify.error(result.payload ?? "Unable to update roles");
      return null;
    },
    [dispatch],
  );

  return {
    items,
    selected,
    pagination,
    isLoading,
    isSubmitting,
    error,
    load,
    create,
    update,
    setRoles,
  };
}
`;
}

function reactTable() {
  return `"use client";

import type { UserSummary } from "../types/user.types";

type UserTableProps = {
  items: UserSummary[];
  onEditRoles?: (user: UserSummary) => void;
  onToggleActive?: (user: UserSummary) => void;
};

export function UserTable({ items, onEditRoles, onToggleActive }: UserTableProps) {
  if (items.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
        No users found.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border border-zinc-200">
      <table className="min-w-full divide-y divide-zinc-200 text-sm">
        <thead className="bg-zinc-50 text-zinc-700">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">User</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Email</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Roles</th>
            <th scope="col" className="px-3 py-2 text-left font-medium">Status</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 bg-white text-zinc-900">
          {items.map((user) => (
            <tr key={user.id}>
              <td className="px-3 py-2">{user.userName}</td>
              <td className="px-3 py-2">{user.email}</td>
              <td className="px-3 py-2">{user.roles.join(", ") || "—"}</td>
              <td className="px-3 py-2">
                <span
                  className={
                    user.isActive ? "text-green-700" : "text-red-700"
                  }
                >
                  {user.isActive ? "Active" : "Disabled"}
                </span>
              </td>
              <td className="px-3 py-2">
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    className="text-sm text-zinc-900 underline"
                    onClick={() => onEditRoles?.(user)}
                  >
                    Roles
                  </button>
                  <button
                    type="button"
                    className="text-sm text-zinc-700 underline"
                    onClick={() => onToggleActive?.(user)}
                  >
                    {user.isActive ? "Disable" : "Enable"}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
`;
}

function reactRolesDialog() {
  return `"use client";

import { useState } from "react";
import type { UserSummary } from "../types/user.types";

type UserRolesDialogProps = {
  user: UserSummary;
  availableRoles: string[];
  onClose: () => void;
  onSave: (roles: string[]) => void | Promise<void>;
};

export function UserRolesDialog({
  user,
  availableRoles,
  onClose,
  onSave,
}: UserRolesDialogProps) {
  const [roles, setRoles] = useState<string[]>(user.roles);

  const toggle = (role: string) => {
    setRoles((current) =>
      current.includes(role)
        ? current.filter((item) => item !== role)
        : [...current, role],
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-md bg-white p-6 shadow-lg">
        <h2 className="text-lg font-semibold text-zinc-900">
          Roles for {user.userName}
        </h2>
        <div className="mt-4 flex flex-col gap-2">
          {availableRoles.map((role) => (
            <label key={role} className="flex items-center gap-2 text-sm text-zinc-800">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-zinc-300"
                checked={roles.includes(role)}
                onChange={() => toggle(role)}
              />
              {role}
            </label>
          ))}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-800"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
            onClick={() => {
              void onSave(roles);
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
`;
}

function reactListPage() {
  return `"use client";

import { useEffect, useState } from "react";
import { UserTable } from "../components/UserTable";
import { UserRolesDialog } from "../components/UserRolesDialog";
import { useUsersController } from "../hooks/useUsersController";
import type { UserSummary } from "../types/user.types";

const AVAILABLE_ROLES = ["Admin", "Editor", "User"];
const PAGE_SIZE = 10;

export default function UsersPage() {
  const { items, pagination, isLoading, error, load, update, setRoles } =
    useUsersController();
  const [searchTerm, setSearchTerm] = useState("");
  const [query, setQuery] = useState({ page: 1, searchTerm: "" });
  const [rolesTarget, setRolesTarget] = useState<UserSummary | null>(null);

  useEffect(() => {
    void load({
      page: query.page,
      pageSize: PAGE_SIZE,
      searchTerm: query.searchTerm || null,
    });
  }, [load, query]);

  const goToPage = (page: number) => setQuery((current) => ({ ...current, page }));

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 className="text-3xl font-semibold text-zinc-900">Users</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Search users, manage roles, and enable or disable accounts.
        </p>
      </header>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ page: 1, searchTerm: searchTerm.trim() });
        }}
      >
        <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm text-zinc-800">
          Search
          <input
            type="search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search users..."
            className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
          />
        </label>
        <button
          type="submit"
          className="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900"
        >
          Apply
        </button>
      </form>

      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-zinc-600">Loading users...</p>
      ) : (
        <UserTable
          items={items}
          onEditRoles={setRolesTarget}
          onToggleActive={(user) => {
            void update({
              id: user.id,
              email: user.email,
              emailConfirmed: user.emailConfirmed,
              isActive: !user.isActive,
            });
          }}
        />
      )}

      {pagination ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-700">
          <p>
            Page {pagination.currentPage} of {pagination.totalPages} ·{" "}
            {pagination.totalCount} total
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasPreviousPage || isLoading}
              onClick={() => goToPage(Math.max(1, query.page - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              disabled={!pagination.hasNextPage || isLoading}
              onClick={() => goToPage(query.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      {rolesTarget ? (
        <UserRolesDialog
          key={rolesTarget.id}
          user={rolesTarget}
          availableRoles={AVAILABLE_ROLES}
          onClose={() => setRolesTarget(null)}
          onSave={async (roles) => {
            await setRoles({ id: rolesTarget.id, roles });
            setRolesTarget(null);
          }}
        />
      ) : null}
    </main>
  );
}
`;
}

function reactZustandStore() {
  return `import { create } from "zustand";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import type { UserSummary } from "../types/user.types";

type UsersStoreState = {
  items: UserSummary[];
  selected: UserSummary | null;
  pagination: PaginationResult<UserSummary> | null;
  isLoading: boolean;
  isSubmitting: boolean;
  error: string | null;
  setPageResult: (result: PaginationResult<UserSummary>) => void;
  setSelected: (user: UserSummary | null) => void;
  upsertUser: (user: UserSummary) => void;
  setLoading: (loading: boolean) => void;
  setSubmitting: (submitting: boolean) => void;
  setError: (error: string | null) => void;
};

export const useUsersStore = create<UsersStoreState>((set) => ({
  items: [],
  selected: null,
  pagination: null,
  isLoading: false,
  isSubmitting: false,
  error: null,
  setPageResult: (result) =>
    set({ items: result.data, pagination: result, isLoading: false, error: null }),
  setSelected: (selected) => set({ selected }),
  upsertUser: (user) =>
    set((state) => ({
      selected: user,
      isSubmitting: false,
      error: null,
      items: state.items.some((item) => item.id === user.id)
        ? state.items.map((item) => (item.id === user.id ? user : item))
        : [user, ...state.items],
    })),
  setLoading: (isLoading) => set({ isLoading }),
  setSubmitting: (isSubmitting) => set({ isSubmitting }),
  setError: (error) => set({ error, isLoading: false, isSubmitting: false }),
}));
`;
}

function reactZustandController() {
  return `"use client";

import { useCallback } from "react";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notify } from "@/shared/utils/toast";
import { usersService } from "../services/users.service";
import { useUsersStore } from "../store/useUsersStore";
import type {
  ChangeUserRolesRequest,
  CreateUserRequest,
  UpdateUserRequest,
  UserSearchRequest,
} from "../types/user.types";

export function useUsersController() {
  const items = useUsersStore((s) => s.items);
  const selected = useUsersStore((s) => s.selected);
  const pagination = useUsersStore((s) => s.pagination);
  const isLoading = useUsersStore((s) => s.isLoading);
  const isSubmitting = useUsersStore((s) => s.isSubmitting);
  const error = useUsersStore((s) => s.error);
  const setPageResult = useUsersStore((s) => s.setPageResult);
  const upsertUser = useUsersStore((s) => s.upsertUser);
  const setLoading = useUsersStore((s) => s.setLoading);
  const setSubmitting = useUsersStore((s) => s.setSubmitting);
  const setError = useUsersStore((s) => s.setError);

  const load = useCallback(
    async (request: UserSearchRequest) => {
      setLoading(true);
      setError(null);
      try {
        const result = await usersService.search(request);
        setPageResult(result);
      } catch (err) {
        setError(getErrorMessage(err));
      }
    },
    [setError, setLoading, setPageResult],
  );

  const create = useCallback(
    async (input: CreateUserRequest) => {
      setSubmitting(true);
      setError(null);
      try {
        const created = await usersService.create(input);
        upsertUser(created);
        notify.success("User created");
        return created;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      }
    },
    [setError, setSubmitting, upsertUser],
  );

  const update = useCallback(
    async (input: UpdateUserRequest) => {
      setSubmitting(true);
      setError(null);
      try {
        const updated = await usersService.update(input);
        upsertUser(updated);
        notify.success("User updated");
        return updated;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      }
    },
    [setError, setSubmitting, upsertUser],
  );

  const setRoles = useCallback(
    async (input: ChangeUserRolesRequest) => {
      setSubmitting(true);
      setError(null);
      try {
        const updated = await usersService.changeRoles(input);
        upsertUser(updated);
        notify.success("Roles updated");
        return updated;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      }
    },
    [setError, setSubmitting, upsertUser],
  );

  return {
    items,
    selected,
    pagination,
    isLoading,
    isSubmitting,
    error,
    load,
    create,
    update,
    setRoles,
  };
}
`;
}

function reactLocalController() {
  return `"use client";

import { useCallback, useState } from "react";
import type { PaginationResult } from "@/shared/state/pagination/pagination.types";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import { notify } from "@/shared/utils/toast";
import { usersService } from "../services/users.service";
import type {
  ChangeUserRolesRequest,
  CreateUserRequest,
  UpdateUserRequest,
  UserSearchRequest,
  UserSummary,
} from "../types/user.types";

export function useUsersController() {
  const [items, setItems] = useState<UserSummary[]>([]);
  const [selected, setSelected] = useState<UserSummary | null>(null);
  const [pagination, setPagination] = useState<PaginationResult<UserSummary> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upsert = useCallback((user: UserSummary) => {
    setSelected(user);
    setItems((current) =>
      current.some((item) => item.id === user.id)
        ? current.map((item) => (item.id === user.id ? user : item))
        : [user, ...current],
    );
  }, []);

  const load = useCallback(async (request: UserSearchRequest) => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await usersService.search(request);
      setItems(result.data);
      setPagination(result);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const create = useCallback(
    async (input: CreateUserRequest) => {
      setIsSubmitting(true);
      setError(null);
      try {
        const created = await usersService.create(input);
        upsert(created);
        notify.success("User created");
        return created;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [upsert],
  );

  const update = useCallback(
    async (input: UpdateUserRequest) => {
      setIsSubmitting(true);
      setError(null);
      try {
        const updated = await usersService.update(input);
        upsert(updated);
        notify.success("User updated");
        return updated;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [upsert],
  );

  const setRoles = useCallback(
    async (input: ChangeUserRolesRequest) => {
      setIsSubmitting(true);
      setError(null);
      try {
        const updated = await usersService.changeRoles(input);
        upsert(updated);
        notify.success("Roles updated");
        return updated;
      } catch (err) {
        const message = getErrorMessage(err);
        setError(message);
        notify.error(message);
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [upsert],
  );

  return {
    items,
    selected,
    pagination,
    isLoading,
    isSubmitting,
    error,
    load,
    create,
    update,
    setRoles,
  };
}
`;
}

function reactIndex(reactState = 'redux') {
  const stateExport =
    reactState === 'redux'
      ? 'export { default as usersReducer } from "./slices/users.slice";\n'
      : reactState === 'zustand'
        ? 'export { useUsersStore } from "./store/useUsersStore";\n'
        : '';
  return `${stateExport}export { default as UsersPage } from "./pages/UsersPage";
export { useUsersController } from "./hooks/useUsersController";
export { usersService } from "./services/users.service";
export { usersApiRoutes, usersAppRoutes } from "./services/users.routes";
export type { UserSummary } from "./types/user.types";
`;
}
