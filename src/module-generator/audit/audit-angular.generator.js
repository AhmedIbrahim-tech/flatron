import { modulePaths } from '../modules-orchestrator-helpers.js';

export function planAuditAngular(config) {
  const paths = modulePaths(config.manifest);
  const base = (...segments) => paths.angularFeature('audit', ...segments);
  return [
    { relativePath: base('models', 'audit-log.model.ts'), contents: ngAuditModel() },
    { relativePath: base('services', 'audit-log.service.ts'), contents: ngAuditService() },
    { relativePath: base('store', 'audit-log.state.ts'), contents: ngAuditState() },
    { relativePath: base('store', 'audit-log.actions.ts'), contents: ngAuditActions() },
    { relativePath: base('store', 'audit-log.reducer.ts'), contents: ngAuditReducer() },
    { relativePath: base('store', 'audit-log.effects.ts'), contents: ngAuditEffects() },
    { relativePath: base('store', 'audit-log.selectors.ts'), contents: ngAuditSelectors() },
    {
      relativePath: base('pages', 'audit-dashboard-page', 'audit-dashboard-page.component.ts'),
      contents: ngAuditPage(),
    },
    { relativePath: base('audit-log.routes.ts'), contents: ngAuditRoutes() },
  ];
}

function ngAuditModel() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";

export interface AuditLog {
  id: string;
  entityName: string;
  entityId: string;
  action: string;
  changesJson: string;
  userId: string | null;
  createdAtUtc: string;
}

export interface AuditLogQuery {
  page: number;
  pageSize: number;
  searchTerm?: string | null;
  entityName?: string | null;
  action?: string | null;
  userId?: string | null;
  fromUtc?: string | null;
  toUtc?: string | null;
}

export type AuditLogPage = PaginationResult<AuditLog>;
`;
}

function ngAuditService() {
  return `import { HttpClient } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type { AuditLog, AuditLogQuery } from "../models/audit-log.model";

const basePath = "/api/v1/AuditLogs";

@Injectable({ providedIn: "root" })
export class AuditLogService {
  private readonly http = inject(HttpClient);

  search(query: AuditLogQuery): Observable<PaginationResult<AuditLog>> {
    return this.http.post<PaginationResult<AuditLog>>(\`\${basePath}/Search\`, query);
  }

  getById(id: string): Observable<AuditLog> {
    return this.http.get<AuditLog>(\`\${basePath}/\${id}\`);
  }
}
`;
}

function ngAuditState() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";
import type { AuditLog } from "../models/audit-log.model";

export const auditLogsFeatureKey = "auditLogs";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

export interface AuditLogsState {
  items: AuditLog[];
  selected: AuditLog | null;
  pagination: PaginationResult<AuditLog> | null;
  status: RequestStatus;
  error: string | null;
}

export const initialAuditLogsState: AuditLogsState = {
  items: [],
  selected: null,
  pagination: null,
  status: "idle",
  error: null,
};
`;
}

function ngAuditActions() {
  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type { PaginationResult } from "../../../shared/models/pagination";
import type { AuditLog, AuditLogQuery } from "../models/audit-log.model";

export const AuditLogActions = createActionGroup({
  source: "AuditLogs",
  events: {
    "Load Audit Logs": props<{ query: AuditLogQuery }>(),
    "Load Audit Logs Success": props<{ result: PaginationResult<AuditLog> }>(),
    "Load Audit Logs Failure": props<{ error: string }>(),
    "Load Audit Log By Id": props<{ id: string }>(),
    "Load Audit Log By Id Success": props<{ auditLog: AuditLog }>(),
    "Load Audit Log By Id Failure": props<{ error: string }>(),
    "Clear Selected": emptyProps(),
  },
});
`;
}

function ngAuditReducer() {
  return `import { createReducer, on } from "@ngrx/store";
import { AuditLogActions } from "./audit-log.actions";
import { initialAuditLogsState } from "./audit-log.state";

export const auditLogsReducer = createReducer(
  initialAuditLogsState,
  on(AuditLogActions.loadAuditLogs, (state) => ({
    ...state,
    status: "loading" as const,
    error: null,
  })),
  on(AuditLogActions.loadAuditLogsSuccess, (state, { result }) => ({
    ...state,
    status: "succeeded" as const,
    items: result.data,
    pagination: result,
  })),
  on(AuditLogActions.loadAuditLogsFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  })),
  on(AuditLogActions.loadAuditLogByIdSuccess, (state, { auditLog }) => ({
    ...state,
    selected: auditLog,
  })),
  on(AuditLogActions.clearSelected, (state) => ({ ...state, selected: null })),
);
`;
}

function ngAuditEffects() {
  return `import { Injectable, inject } from "@angular/core";
import { Actions, createEffect, ofType } from "@ngrx/effects";
import { catchError, map, of, switchMap } from "rxjs";
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import { AuditLogService } from "../services/audit-log.service";
import { AuditLogActions } from "./audit-log.actions";

@Injectable()
export class AuditLogEffects {
  private readonly actions$ = inject(Actions);
  private readonly auditLogService = inject(AuditLogService);

  loadAuditLogs$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuditLogActions.loadAuditLogs),
      switchMap(({ query }) =>
        this.auditLogService.search(query).pipe(
          map((result) => AuditLogActions.loadAuditLogsSuccess({ result })),
          catchError((error: unknown) =>
            of(AuditLogActions.loadAuditLogsFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  loadAuditLogById$ = createEffect(() =>
    this.actions$.pipe(
      ofType(AuditLogActions.loadAuditLogById),
      switchMap(({ id }) =>
        this.auditLogService.getById(id).pipe(
          map((auditLog) => AuditLogActions.loadAuditLogByIdSuccess({ auditLog })),
          catchError((error: unknown) =>
            of(AuditLogActions.loadAuditLogByIdFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );
}
`;
}

function ngAuditSelectors() {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { auditLogsFeatureKey, type AuditLogsState } from "./audit-log.state";

export const selectAuditLogsState =
  createFeatureSelector<AuditLogsState>(auditLogsFeatureKey);

export const selectAuditLogs = createSelector(
  selectAuditLogsState,
  (state) => state.items,
);
export const selectSelectedAuditLog = createSelector(
  selectAuditLogsState,
  (state) => state.selected,
);
export const selectAuditLogsError = createSelector(
  selectAuditLogsState,
  (state) => state.error,
);
export const selectAuditLogsPagination = createSelector(
  selectAuditLogsState,
  (state) => state.pagination,
);
`;
}

function ngAuditPage() {
  return `import { Component, OnInit, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Store } from "@ngrx/store";
import { AuditLogActions } from "../../store/audit-log.actions";
import {
  selectAuditLogs,
  selectAuditLogsError,
  selectAuditLogsPagination,
  selectSelectedAuditLog,
} from "../../store/audit-log.selectors";

const ACTIONS = ["", "Created", "Updated", "Deleted", "Restored"];

@Component({
  selector: "app-audit-dashboard-page",
  standalone: true,
  imports: [FormsModule],
  template: \`
    <main class="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 px-6 py-10">
      <header>
        <h1 class="text-3xl font-semibold text-zinc-900">Audit trail</h1>
        <p class="mt-1 text-sm text-zinc-600">
          Review entity changes. Sensitive values are redacted at capture time.
        </p>
      </header>

      <form class="flex flex-wrap items-end gap-3" (ngSubmit)="applyFilters(1)">
        <label class="flex flex-col gap-1 text-sm text-zinc-800">
          Entity
          <input
            type="text"
            class="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
            placeholder="e.g. Product"
            [ngModel]="entityName()"
            (ngModelChange)="entityName.set($event)"
            name="entityName"
          />
        </label>
        <label class="flex flex-col gap-1 text-sm text-zinc-800">
          Action
          <select
            class="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
            [ngModel]="action()"
            (ngModelChange)="action.set($event)"
            name="action"
          >
            @for (value of actions; track value) {
              <option [value]="value">{{ value || "All" }}</option>
            }
          </select>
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

      <div class="overflow-x-auto rounded-md border border-zinc-200">
        <table class="min-w-full divide-y divide-zinc-200 text-sm">
          <thead class="bg-zinc-50 text-zinc-700">
            <tr>
              <th class="px-3 py-2 text-left font-medium">When</th>
              <th class="px-3 py-2 text-left font-medium">Entity</th>
              <th class="px-3 py-2 text-left font-medium">Entity Id</th>
              <th class="px-3 py-2 text-left font-medium">Action</th>
              <th class="px-3 py-2 text-left font-medium">User</th>
              <th class="px-3 py-2 text-right font-medium">Details</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-100 bg-white text-zinc-900">
            @for (log of logs(); track log.id) {
              <tr>
                <td class="px-3 py-2">{{ log.createdAtUtc }}</td>
                <td class="px-3 py-2">{{ log.entityName }}</td>
                <td class="px-3 py-2">{{ log.entityId }}</td>
                <td class="px-3 py-2">{{ log.action }}</td>
                <td class="px-3 py-2">{{ log.userId ?? "—" }}</td>
                <td class="px-3 py-2 text-right">
                  <button
                    type="button"
                    class="text-sm text-zinc-900 underline"
                    (click)="view(log.id)"
                  >
                    View
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (pagination(); as page) {
        <div class="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-700">
          <p>Page {{ page.currentPage }} of {{ page.totalPages }} · {{ page.totalCount }} total</p>
          <div class="flex gap-2">
            <button
              type="button"
              class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              [disabled]="!page.hasPreviousPage"
              (click)="applyFilters(page.currentPage - 1)"
            >
              Previous
            </button>
            <button
              type="button"
              class="rounded-md border border-zinc-300 px-3 py-1.5 disabled:opacity-50"
              [disabled]="!page.hasNextPage"
              (click)="applyFilters(page.currentPage + 1)"
            >
              Next
            </button>
          </div>
        </div>
      }

      @if (selected(); as detail) {
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div class="w-full max-w-2xl rounded-md bg-white p-6 shadow-lg">
            <div class="flex items-center justify-between">
              <h2 class="text-lg font-semibold text-zinc-900">
                {{ detail.entityName }} · {{ detail.action }}
              </h2>
              <button
                type="button"
                class="text-sm text-zinc-600 underline"
                (click)="close()"
              >
                Close
              </button>
            </div>
            <pre class="mt-4 max-h-96 overflow-auto rounded-md bg-zinc-50 p-4 text-xs text-zinc-800">{{ formatChanges(detail.changesJson) }}</pre>
          </div>
        </div>
      }
    </main>
  \`,
})
export class AuditDashboardPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly logs = this.store.selectSignal(selectAuditLogs);
  readonly pagination = this.store.selectSignal(selectAuditLogsPagination);
  readonly error = this.store.selectSignal(selectAuditLogsError);
  readonly selected = this.store.selectSignal(selectSelectedAuditLog);

  readonly entityName = signal("");
  readonly action = signal("");
  readonly actions = ACTIONS;

  private readonly pageSize = 20;

  ngOnInit(): void {
    this.applyFilters(1);
  }

  applyFilters(page: number): void {
    if (page < 1) {
      return;
    }

    this.store.dispatch(
      AuditLogActions.loadAuditLogs({
        query: {
          page,
          pageSize: this.pageSize,
          entityName: this.entityName().trim() || null,
          action: this.action() || null,
        },
      }),
    );
  }

  view(id: string): void {
    this.store.dispatch(AuditLogActions.loadAuditLogById({ id }));
  }

  close(): void {
    this.store.dispatch(AuditLogActions.clearSelected());
  }

  formatChanges(json: string): string {
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  }
}
`;
}

function ngAuditRoutes() {
  return `import { Routes } from "@angular/router";
import { provideEffects } from "@ngrx/effects";
import { provideState } from "@ngrx/store";
import { AuditDashboardPageComponent } from "./pages/audit-dashboard-page/audit-dashboard-page.component";
import { AuditLogEffects } from "./store/audit-log.effects";
import { auditLogsReducer } from "./store/audit-log.reducer";
import { auditLogsFeatureKey } from "./store/audit-log.state";

export const auditLogsRoutes: Routes = [
  {
    path: "",
    providers: [
      provideState(auditLogsFeatureKey, auditLogsReducer),
      provideEffects(AuditLogEffects),
    ],
    children: [{ path: "", component: AuditDashboardPageComponent }],
  },
];
`;
}
