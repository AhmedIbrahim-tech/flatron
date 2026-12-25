import { modulePaths, sharedAngularFiles } from '../modules-orchestrator-helpers.js';

export function planUsersAngular(config) {
  const paths = modulePaths(config.manifest);
  const base = (...segments) => paths.angularFeature('users', ...segments);
  return [
    ...sharedAngularFiles(config, 'components/modal.component.ts', 'components/pager.component.ts'),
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
  return `import { Component, OnInit, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Store } from "@ngrx/store";
import { EmptyStateComponent } from "../../../../shared/components/empty-state.component";
import { ModalComponent } from "../../../../shared/components/modal.component";
import { PageHeaderComponent } from "../../../../shared/components/page-header.component";
import { PagerComponent } from "../../../../shared/components/pager.component";
import { UserActions } from "../../store/user.actions";
import {
  selectUsers,
  selectUsersError,
  selectUsersPagination,
  selectUsersStatus,
} from "../../store/user.selectors";
import type { UserSummary } from "../../models/user.model";

const AVAILABLE_ROLES = ["Admin", "Editor", "User"];
const PAGE_SIZE = 10;

@Component({
  selector: "app-users-page",
  standalone: true,
  imports: [FormsModule, EmptyStateComponent, ModalComponent, PageHeaderComponent, PagerComponent],
  template: \`
    <div class="ui-page">
      <app-page-header title="Users" />
      <form class="ui-toolbar" role="search" (ngSubmit)="goTo(1)">
        <div class="ui-searchbox">
          <input
            type="search"
            name="search"
            class="ui-input"
            aria-label="Search users"
            placeholder="Search users"
            [ngModel]="term()"
            (ngModelChange)="term.set($event)"
          />
          <button type="submit" class="ui-btn ui-btn-ghost">Search</button>
        </div>
      </form>
      @if (error(); as message) {
        <p class="ui-alert" role="alert">{{ message }}</p>
      }
      @if (users().length > 0) {
        <div class="ui-table-wrap" [attr.aria-busy]="loading()">
          <table class="ui-table">
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Email</th>
                <th scope="col">Roles</th>
                <th scope="col">Status</th>
                <th scope="col"><span class="ui-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              @for (user of users(); track user.id) {
                <tr>
                  <td data-label="User">{{ user.userName }}</td>
                  <td data-label="Email">{{ user.email }}</td>
                  <td data-label="Roles">{{ user.roles.join(", ") || "—" }}</td>
                  <td data-label="Status">
                    <span [class]="user.isActive ? 'ui-tag-ok' : 'ui-tag-danger'">
                      {{ user.isActive ? "Active" : "Disabled" }}
                    </span>
                  </td>
                  <td class="ui-cell-actions">
                    <div class="ui-row-actions">
                      <button type="button" class="ui-link" (click)="openRoles(user)">Roles</button>
                      <button
                        type="button"
                        [class]="user.isActive ? 'ui-link-danger' : 'ui-link'"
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
      } @else if (loading() || (!pagination() && !error())) {
        <p class="ui-loading" role="status">Loading users…</p>
      } @else if (!error()) {
        <app-empty-state title="No users found" description="Try a different name or email address." />
      }
      <app-pager [pagination]="pagination()" [disabled]="loading()" (pageChange)="goTo($event)" />

      @if (rolesTarget(); as target) {
        <app-modal labelledBy="user-roles" (closed)="closeRoles()">
          <h2 id="user-roles">Roles for {{ target.userName }}</h2>
          <div class="ui-modal-body">
            @for (role of availableRoles; track role) {
              <label class="ui-check">
                <input type="checkbox" [checked]="draftRoles().includes(role)" (change)="toggleRole(role)" />
                {{ role }}
              </label>
            }
          </div>
          <div class="ui-modal-actions">
            <button type="button" class="ui-btn ui-btn-ghost" (click)="closeRoles()">Cancel</button>
            <button type="button" class="ui-btn ui-btn-primary" (click)="saveRoles()">Save roles</button>
          </div>
        </app-modal>
      }
    </div>
  \`,
})
export class UsersPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly users = this.store.selectSignal(selectUsers);
  readonly pagination = this.store.selectSignal(selectUsersPagination);
  readonly error = this.store.selectSignal(selectUsersError);
  private readonly status = this.store.selectSignal(selectUsersStatus);
  readonly loading = computed(() => this.status() === "loading");

  readonly term = signal("");
  readonly rolesTarget = signal<UserSummary | null>(null);
  readonly draftRoles = signal<string[]>([]);
  readonly availableRoles = AVAILABLE_ROLES;

  ngOnInit(): void {
    this.goTo(1);
  }

  goTo(page: number): void {
    this.store.dispatch(
      UserActions.loadUsers({
        query: { page, pageSize: PAGE_SIZE, searchTerm: this.term().trim() || null },
      }),
    );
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
    children: [{ path: "", title: "Users", component: UsersPageComponent }],
  },
];
`;
}
