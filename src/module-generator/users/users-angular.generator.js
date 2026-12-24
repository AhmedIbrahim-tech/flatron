import { modulePaths } from '../modules-orchestrator-helpers.js';

export function planUsersAngular(config) {
  const paths = modulePaths(config.manifest);
  const base = (...segments) => paths.angularFeature('users', ...segments);
  return [
    { relativePath: base('models', 'user.model.ts'), contents: ngModel() },
    { relativePath: base('services', 'user.service.ts'), contents: ngService() },
    { relativePath: base('store', 'user.state.ts'), contents: ngState() },
    { relativePath: base('store', 'user.actions.ts'), contents: ngActions() },
    { relativePath: base('store', 'user.reducer.ts'), contents: ngReducer() },
    { relativePath: base('store', 'user.effects.ts'), contents: ngEffects() },
    { relativePath: base('store', 'user.selectors.ts'), contents: ngSelectors() },
    {
      relativePath: base('pages', 'users-page', 'users-page.component.ts'),
      contents: ngListPage(),
    },
    { relativePath: base('user.routes.ts'), contents: ngRoutes() },
  ];
}

function ngModel() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";

export interface UserSummary {
  id: string;
  userName: string;
  email: string;
  emailConfirmed: boolean;
  isActive: boolean;
  lockoutEndUtc: string | null;
  roles: string[];
}

export interface UserQuery {
  page: number;
  pageSize: number;
  searchTerm?: string | null;
  role?: string | null;
  isActive?: boolean | null;
}

export interface CreateUserInput {
  userName: string;
  email: string;
  password: string;
  roles: string[];
}

export interface UpdateUserInput {
  id: string;
  email: string;
  emailConfirmed: boolean;
  isActive: boolean;
}

export interface ChangeUserRolesInput {
  id: string;
  roles: string[];
}

export type UserPage = PaginationResult<UserSummary>;
`;
}

function ngService() {
  return `import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  ChangeUserRolesInput,
  CreateUserInput,
  UpdateUserInput,
  UserQuery,
  UserSummary,
} from "../models/user.model";

const basePath = "/api/v1/Users";

@Injectable({ providedIn: "root" })
export class UserService {
  private readonly http = inject(HttpClient);

  search(query: UserQuery): Observable<PaginationResult<UserSummary>> {
    return this.http.post<PaginationResult<UserSummary>>(\`\${basePath}/Search\`, query);
  }

  getById(id: string): Observable<UserSummary> {
    return this.http.get<UserSummary>(\`\${basePath}/\${id}\`);
  }

  create(input: CreateUserInput): Observable<UserSummary> {
    return this.http.post<UserSummary>(basePath, input);
  }

  update(input: UpdateUserInput): Observable<UserSummary> {
    return this.http.put<UserSummary>(\`\${basePath}/\${input.id}\`, input);
  }

  changeRoles(input: ChangeUserRolesInput): Observable<UserSummary> {
    return this.http.put<UserSummary>(\`\${basePath}/\${input.id}/Roles\`, input);
  }
}
`;
}

function ngState() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";
import type { UserSummary } from "../models/user.model";

export const usersFeatureKey = "users";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

export interface UsersState {
  items: UserSummary[];
  selected: UserSummary | null;
  pagination: PaginationResult<UserSummary> | null;
  status: RequestStatus;
  error: string | null;
}

export const initialUsersState: UsersState = {
  items: [],
  selected: null,
  pagination: null,
  status: "idle",
  error: null,
};
`;
}

function ngActions() {
  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  ChangeUserRolesInput,
  CreateUserInput,
  UpdateUserInput,
  UserQuery,
  UserSummary,
} from "../models/user.model";

export const UserActions = createActionGroup({
  source: "Users",
  events: {
    "Load Users": props<{ query: UserQuery }>(),
    "Load Users Success": props<{ result: PaginationResult<UserSummary> }>(),
    "Load Users Failure": props<{ error: string }>(),
    "Create User": props<{ input: CreateUserInput }>(),
    "Create User Success": props<{ user: UserSummary }>(),
    "Create User Failure": props<{ error: string }>(),
    "Update User": props<{ input: UpdateUserInput }>(),
    "Update User Success": props<{ user: UserSummary }>(),
    "Update User Failure": props<{ error: string }>(),
    "Change Roles": props<{ input: ChangeUserRolesInput }>(),
    "Change Roles Success": props<{ user: UserSummary }>(),
    "Change Roles Failure": props<{ error: string }>(),
    "Clear Error": emptyProps(),
  },
});
`;
}

function ngReducer() {
  return `import { createReducer, on } from "@ngrx/store";
import type { UserSummary } from "../models/user.model";
import { UserActions } from "./user.actions";
import { initialUsersState } from "./user.state";

function upsert(items: UserSummary[], user: UserSummary): UserSummary[] {
  return items.some((item) => item.id === user.id)
    ? items.map((item) => (item.id === user.id ? user : item))
    : [user, ...items];
}

export const usersReducer = createReducer(
  initialUsersState,
  on(UserActions.loadUsers, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(UserActions.loadUsersSuccess, (state, { result }) => ({
    ...state,
    status: "succeeded" as const,
    items: result.data,
    pagination: result,
  })),
  on(UserActions.loadUsersFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  })),
  on(
    UserActions.createUserSuccess,
    UserActions.updateUserSuccess,
    UserActions.changeRolesSuccess,
    (state, { user }) => ({
      ...state,
      status: "succeeded" as const,
      selected: user,
      items: upsert(state.items, user),
    }),
  ),
  on(
    UserActions.createUserFailure,
    UserActions.updateUserFailure,
    UserActions.changeRolesFailure,
    (state, { error }) => ({
      ...state,
      status: "failed" as const,
      error,
    }),
  ),
  on(UserActions.clearError, (state) => ({ ...state, error: null })),
);
`;
}

function ngEffects() {
  return `import { Injectable, inject } from "@angular/core";
import { Actions, createEffect, ofType } from "@ngrx/effects";
import { catchError, map, of, switchMap } from "rxjs";
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import { UserService } from "../services/user.service";
import { UserActions } from "./user.actions";

@Injectable()
export class UserEffects {
  private readonly actions$ = inject(Actions);
  private readonly userService = inject(UserService);

  loadUsers$ = createEffect(() =>
    this.actions$.pipe(
      ofType(UserActions.loadUsers),
      switchMap(({ query }) =>
        this.userService.search(query).pipe(
          map((result) => UserActions.loadUsersSuccess({ result })),
          catchError((error: unknown) =>
            of(UserActions.loadUsersFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  createUser$ = createEffect(() =>
    this.actions$.pipe(
      ofType(UserActions.createUser),
      switchMap(({ input }) =>
        this.userService.create(input).pipe(
          map((user) => UserActions.createUserSuccess({ user })),
          catchError((error: unknown) =>
            of(UserActions.createUserFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  updateUser$ = createEffect(() =>
    this.actions$.pipe(
      ofType(UserActions.updateUser),
      switchMap(({ input }) =>
        this.userService.update(input).pipe(
          map((user) => UserActions.updateUserSuccess({ user })),
          catchError((error: unknown) =>
            of(UserActions.updateUserFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  changeRoles$ = createEffect(() =>
    this.actions$.pipe(
      ofType(UserActions.changeRoles),
      switchMap(({ input }) =>
        this.userService.changeRoles(input).pipe(
          map((user) => UserActions.changeRolesSuccess({ user })),
          catchError((error: unknown) =>
            of(UserActions.changeRolesFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );
}
`;
}

function ngSelectors() {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { usersFeatureKey, type UsersState } from "./user.state";

export const selectUsersState = createFeatureSelector<UsersState>(usersFeatureKey);

export const selectUsers = createSelector(selectUsersState, (state) => state.items);
export const selectSelectedUser = createSelector(
  selectUsersState,
  (state) => state.selected,
);
export const selectUsersStatus = createSelector(
  selectUsersState,
  (state) => state.status,
);
export const selectUsersError = createSelector(
  selectUsersState,
  (state) => state.error,
);
export const selectUsersPagination = createSelector(
  selectUsersState,
  (state) => state.pagination,
);
`;
}

function ngListPage() {
  return `import { Component, OnInit, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Store } from "@ngrx/store";
import { UserActions } from "../../store/user.actions";
import {
  selectUsers,
  selectUsersError,
  selectUsersPagination,
} from "../../store/user.selectors";
import type { UserSummary } from "../../models/user.model";

const AVAILABLE_ROLES = ["Admin", "Editor", "User"];

@Component({
  selector: "app-users-page",
  standalone: true,
  imports: [FormsModule],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 class="text-3xl font-semibold text-zinc-900">Users</h1>
        <p class="mt-1 text-sm text-zinc-600">
          Search users, manage roles, and enable or disable accounts.
        </p>
      </header>

      <form class="flex flex-wrap items-end gap-3" (ngSubmit)="applySearch()">
        <label class="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm text-zinc-800">
          Search
          <input
            type="search"
            class="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
            placeholder="Search users..."
            [ngModel]="term()"
            (ngModelChange)="term.set($event)"
            name="search"
          />
        </label>
        <button
          type="submit"
          class="rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm text-zinc-900"
        >
          Apply
        </button>
      </form>

      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }

      @if (users().length === 0) {
        <p class="rounded-md border border-dashed border-zinc-300 px-4 py-8 text-center text-sm text-zinc-600">
          No users found.
        </p>
      } @else {
        <div class="overflow-x-auto rounded-md border border-zinc-200">
          <table class="min-w-full divide-y divide-zinc-200 text-sm">
            <thead class="bg-zinc-50 text-zinc-700">
              <tr>
                <th class="px-3 py-2 text-left font-medium">User</th>
                <th class="px-3 py-2 text-left font-medium">Email</th>
                <th class="px-3 py-2 text-left font-medium">Roles</th>
                <th class="px-3 py-2 text-left font-medium">Status</th>
                <th class="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-zinc-100 bg-white text-zinc-900">
              @for (user of users(); track user.id) {
                <tr>
                  <td class="px-3 py-2">{{ user.userName }}</td>
                  <td class="px-3 py-2">{{ user.email }}</td>
                  <td class="px-3 py-2">{{ user.roles.join(", ") || "—" }}</td>
                  <td class="px-3 py-2">
                    <span [class]="user.isActive ? 'text-green-700' : 'text-red-700'">
                      {{ user.isActive ? "Active" : "Disabled" }}
                    </span>
                  </td>
                  <td class="px-3 py-2">
                    <div class="flex justify-end gap-3">
                      <button
                        type="button"
                        class="text-sm text-zinc-900 underline"
                        (click)="openRoles(user)"
                      >
                        Roles
                      </button>
                      <button
                        type="button"
                        class="text-sm text-zinc-700 underline"
                        (click)="toggleActive(user)"
                      >
                        {{ user.isActive ? "Disable" : "Enable" }}
                      </button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (rolesTarget(); as target) {
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div class="w-full max-w-md rounded-md bg-white p-6 shadow-lg">
            <h2 class="text-lg font-semibold text-zinc-900">
              Roles for {{ target.userName }}
            </h2>
            <div class="mt-4 flex flex-col gap-2">
              @for (role of availableRoles; track role) {
                <label class="flex items-center gap-2 text-sm text-zinc-800">
                  <input
                    type="checkbox"
                    class="h-4 w-4 rounded border-zinc-300"
                    [checked]="draftRoles().includes(role)"
                    (change)="toggleRole(role)"
                  />
                  {{ role }}
                </label>
              }
            </div>
            <div class="mt-6 flex justify-end gap-3">
              <button
                type="button"
                class="rounded-md border border-zinc-300 px-4 py-2 text-sm text-zinc-800"
                (click)="closeRoles()"
              >
                Cancel
              </button>
              <button
                type="button"
                class="rounded-md bg-zinc-900 px-4 py-2 text-sm text-white"
                (click)="saveRoles()"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      }
    </main>
  \`,
})
export class UsersPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly users = this.store.selectSignal(selectUsers);
  readonly pagination = this.store.selectSignal(selectUsersPagination);
  readonly error = this.store.selectSignal(selectUsersError);

  readonly term = signal("");
  readonly rolesTarget = signal<UserSummary | null>(null);
  readonly draftRoles = signal<string[]>([]);
  readonly availableRoles = AVAILABLE_ROLES;

  private page = 1;
  private readonly pageSize = 10;

  ngOnInit(): void {
    this.load();
  }

  applySearch(): void {
    this.page = 1;
    this.load();
  }

  toggleActive(user: UserSummary): void {
    this.store.dispatch(
      UserActions.updateUser({
        input: {
          id: user.id,
          email: user.email,
          emailConfirmed: user.emailConfirmed,
          isActive: !user.isActive,
        },
      }),
    );
  }

  openRoles(user: UserSummary): void {
    this.rolesTarget.set(user);
    this.draftRoles.set([...user.roles]);
  }

  closeRoles(): void {
    this.rolesTarget.set(null);
  }

  toggleRole(role: string): void {
    this.draftRoles.update((roles) =>
      roles.includes(role)
        ? roles.filter((item) => item !== role)
        : [...roles, role],
    );
  }

  saveRoles(): void {
    const target = this.rolesTarget();
    if (!target) {
      return;
    }

    this.store.dispatch(
      UserActions.changeRoles({ input: { id: target.id, roles: this.draftRoles() } }),
    );
    this.closeRoles();
  }

  private load(): void {
    this.store.dispatch(
      UserActions.loadUsers({
        query: {
          page: this.page,
          pageSize: this.pageSize,
          searchTerm: this.term().trim() || null,
        },
      }),
    );
  }
}
`;
}

function ngRoutes() {
  return `import { Routes } from "@angular/router";
import { provideEffects } from "@ngrx/effects";
import { provideState } from "@ngrx/store";
import { UsersPageComponent } from "./pages/users-page/users-page.component";
import { UserEffects } from "./store/user.effects";
import { usersReducer } from "./store/user.reducer";
import { usersFeatureKey } from "./store/user.state";

export const usersRoutes: Routes = [
  {
    path: "",
    providers: [
      provideState(usersFeatureKey, usersReducer),
      provideEffects(UserEffects),
    ],
    children: [{ path: "", component: UsersPageComponent }],
  },
];
`;
}
