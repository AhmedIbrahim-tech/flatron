import { modulePaths, sharedAngularFiles } from '../modules-orchestrator-helpers.js';

export function planAuditAngular(config) {
  const paths = modulePaths(config.manifest);
  const base = (...segments) => paths.angularFeature('audit', ...segments);
  return [
    ...sharedAngularFiles(
      config,
      'components/modal.component.ts',
      'components/pager.component.ts',
      'utils/format.ts',
    ),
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
export const selectAuditLogsStatus = createSelector(
  selectAuditLogsState,
  (state) => state.status,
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
  return `import { Component, OnInit, computed, inject, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Store } from "@ngrx/store";
import { EmptyStateComponent } from "../../../../shared/components/empty-state.component";
import { ModalComponent } from "../../../../shared/components/modal.component";
import { PageHeaderComponent } from "../../../../shared/components/page-header.component";
import { PagerComponent } from "../../../../shared/components/pager.component";
import { formatDate } from "../../../../shared/utils/format";
import { AuditLogActions } from "../../store/audit-log.actions";
import {
  selectAuditLogs,
  selectAuditLogsError,
  selectAuditLogsPagination,
  selectAuditLogsStatus,
  selectSelectedAuditLog,
} from "../../store/audit-log.selectors";

const ACTIONS = ["", "Created", "Updated", "Deleted", "Restored"];

@Component({
  selector: "app-audit-dashboard-page",
  standalone: true,
  imports: [FormsModule, EmptyStateComponent, ModalComponent, PageHeaderComponent, PagerComponent],
  template: \`
    <div class="ui-page">
      <app-page-header title="Audit trail" description="Sensitive values are hidden before they are recorded." />
      <form class="ui-toolbar" (ngSubmit)="applyFilters(1)">
        <label class="ui-field">
          Entity
          <input
            type="text"
            name="entityName"
            class="ui-input"
            placeholder="Product"
            [ngModel]="entityName()"
            (ngModelChange)="entityName.set($event)"
          />
        </label>
        <label class="ui-field">
          Action
          <select name="action" class="ui-input" [ngModel]="action()" (ngModelChange)="action.set($event)">
            @for (value of actions; track value) {
              <option [value]="value">{{ value || "All actions" }}</option>
            }
          </select>
        </label>
        <button type="submit" class="ui-btn ui-btn-ghost">Apply</button>
      </form>
      @if (error(); as message) {
        <p class="ui-alert" role="alert">{{ message }}</p>
      }
      @if (logs().length > 0) {
        <div class="ui-table-wrap" [attr.aria-busy]="loading()">
          <table class="ui-table">
            <thead>
              <tr>
                <th scope="col">Entity</th>
                <th scope="col">Record</th>
                <th scope="col">Action</th>
                <th scope="col">User</th>
                <th scope="col">When</th>
                <th scope="col"><span class="ui-sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>
              @for (log of logs(); track log.id) {
                <tr>
                  <td data-label="Entity">{{ log.entityName }}</td>
                  <td data-label="Record"><span [title]="log.entityId">{{ log.entityId.slice(0, 8) }}</span></td>
                  <td data-label="Action"><span class="ui-tag">{{ log.action }}</span></td>
                  <td data-label="User">
                    <span [title]="log.userId ?? ''">{{ log.userId?.slice(0, 8) ?? "—" }}</span>
                  </td>
                  <td data-label="When" class="ui-nowrap">{{ formatDate(log.createdAtUtc) }}</td>
                  <td class="ui-cell-actions">
                    <div class="ui-row-actions">
                      <button type="button" class="ui-link" (click)="view(log.id)">View</button>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (loading() || (!pagination() && !error())) {
        <p class="ui-loading" role="status">Loading the audit trail…</p>
      } @else if (!error()) {
        <app-empty-state title="No changes recorded" description="Changes that match these filters will appear here." />
      }
      <app-pager [pagination]="pagination()" [disabled]="loading()" (pageChange)="applyFilters($event)" />

      @if (selected(); as detail) {
        <app-modal labelledBy="audit-detail" (closed)="close()">
          <h2 id="audit-detail">{{ detail.entityName }}: {{ detail.action.toLowerCase() }}</h2>
          <pre class="ui-modal-body ui-code" tabindex="0">{{ formatChanges(detail.changesJson) }}</pre>
          <div class="ui-modal-actions">
            <button type="button" class="ui-btn ui-btn-ghost" (click)="close()">Close</button>
          </div>
        </app-modal>
      }
    </div>
  \`,
})
export class AuditDashboardPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly logs = this.store.selectSignal(selectAuditLogs);
  readonly pagination = this.store.selectSignal(selectAuditLogsPagination);
  readonly error = this.store.selectSignal(selectAuditLogsError);
  readonly selected = this.store.selectSignal(selectSelectedAuditLog);
  private readonly status = this.store.selectSignal(selectAuditLogsStatus);
  readonly loading = computed(() => this.status() === "loading");
  protected readonly formatDate = formatDate;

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
    children: [{ path: "", title: "Audit trail", component: AuditDashboardPageComponent }],
  },
];
`;
}
