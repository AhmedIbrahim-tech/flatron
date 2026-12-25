import { isRealtimeClient, modulePaths, sharedAngularFiles } from '../modules-orchestrator-helpers.js';

export function planNotificationsAngular(config) {
  const paths = modulePaths(config.manifest);
  const base = (...segments) => paths.angularFeature('notifications', ...segments);
  const realtime = isRealtimeClient(config);
  return [
    ...sharedAngularFiles(
      config,
      'components/icon.component.ts',
      'components/pager.component.ts',
      'directives/dismiss.directive.ts',
    ),
    { relativePath: base('models', 'notification.model.ts'), contents: ngModel() },
    { relativePath: base('services', 'notification.service.ts'), contents: ngService() },
    { relativePath: base('store', 'notification.state.ts'), contents: ngState(realtime) },
    { relativePath: base('store', 'notification.actions.ts'), contents: ngActions() },
    { relativePath: base('store', 'notification.reducer.ts'), contents: ngReducer(realtime) },
    { relativePath: base('store', 'notification.effects.ts'), contents: ngEffects(realtime) },
    { relativePath: base('store', 'notification.selectors.ts'), contents: ngSelectors() },
    {
      relativePath: base('components', 'notification-bell', 'notification-bell.component.ts'),
      contents: ngBell(),
    },
    {
      relativePath: base('pages', 'notifications-page', 'notifications-page.component.ts'),
      contents: ngPage(),
    },
    { relativePath: base('notification.providers.ts'), contents: ngProviders() },
    { relativePath: base('notification.routes.ts'), contents: ngRoutes() },
    ...(realtime
      ? [
          {
            relativePath: base('services', 'notification-realtime.service.ts'),
            contents: ngRealtimeService(),
          },
        ]
      : []),
  ];
}

export function ngAppConfigUpdate(existing) {
  if (!existing || existing.includes('provideNotifications()')) {
    return existing;
  }
  return `import { provideNotifications } from "./features/notifications/notification.providers";\n${existing}`.replace(
    /(providers:\s*\[(?:\r?\n\s*\.\.\.provideAuth\(\),)?)(\r?\n)/,
    '$1$2    provideNotifications(),$2',
  );
}

export function ngBellUpdate(existing) {
  const placeholder = /<div class="ui-relative">\s*<button[^>]*\(click\)="notifyOpen[\s\S]*?\n {12}<\/div>/;
  const actions = /^( *)<div class="ui-top-actions">\r?\n/m;
  if (!existing || existing.includes('NotificationBellComponent') || !actions.test(existing)) {
    return existing;
  }
  const withBell = placeholder.test(existing)
    ? existing.replace(placeholder, '<app-notification-bell />')
    : existing.replace(actions, (line, indent) => `${line}${indent}  <app-notification-bell />\n`);
  return `import { NotificationBellComponent } from "../../features/notifications/components/notification-bell/notification-bell.component";\n${withBell}`
    .replace(/^ *readonly notifyOpen = signal\(false\);\r?\n/m, '')
    .replace(/imports: \[/, 'imports: [NotificationBellComponent, ');
}

function ngProviders() {
  return `import { type EnvironmentProviders, makeEnvironmentProviders } from "@angular/core";
import { provideEffects } from "@ngrx/effects";
import { provideState } from "@ngrx/store";
import { NotificationEffects } from "./store/notification.effects";
import { notificationsReducer } from "./store/notification.reducer";
import { notificationsFeatureKey } from "./store/notification.state";

export function provideNotifications(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideState(notificationsFeatureKey, notificationsReducer),
    provideEffects(NotificationEffects),
  ]);
}
`;
}

function ngRealtimeService() {
  return `import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import { APP_CONFIG_TOKEN } from "../../../core/config/app-config.token";
import { ACCESS_TOKEN_PROVIDER } from "../../../core/services/access-token.provider";

const FALLBACK_INTERVAL_MS = 60_000;

@Injectable({ providedIn: "root" })
export class NotificationRealtimeService {
  private readonly hubUrl = \`\${inject(APP_CONFIG_TOKEN).apiUrl}/hubs/notifications\`;
  private readonly readAccessToken = inject(ACCESS_TOKEN_PROVIDER);

  changes(): Observable<void> {
    return new Observable<void>((subscriber) => {
      let stop: (() => void) | null = null;

      void import("@microsoft/signalr").then(
        (signalR) => {
          if (!subscriber.closed) {
            stop = this.connect(signalR, () => subscriber.next());
          }
        },
        () => {
          if (!subscriber.closed) {
            const interval = setInterval(() => subscriber.next(), FALLBACK_INTERVAL_MS);
            stop = () => clearInterval(interval);
          }
        },
      );

      return () => stop?.();
    });
  }

  private connect(signalR: typeof import("@microsoft/signalr"), notify: () => void): () => void {
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(this.hubUrl, {
        accessTokenFactory: () => this.readAccessToken() ?? "",
        withCredentials: true,
      })
      .withAutomaticReconnect()
      .configureLogging(signalR.LogLevel.None)
      .build();

    const start = async (): Promise<void> => {
      try {
        await connection.start();
      } catch {
        return;
      }
      notify();
    };

    connection.on("notificationReceived", notify);
    connection.onreconnected(notify);
    void start();

    const interval = setInterval(() => {
      if (connection.state === signalR.HubConnectionState.Connected) {
        return;
      }
      notify();
      if (connection.state === signalR.HubConnectionState.Disconnected) {
        void start();
      }
    }, FALLBACK_INTERVAL_MS);

    return () => {
      clearInterval(interval);
      void connection.stop();
    };
  }
}
`;
}

function ngModel() {
  return `import type { PaginationResult } from "../../../shared/models/pagination";

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  targetUrl: string | null;
  isRead: boolean;
  readAtUtc: string | null;
  createdAtUtc: string;
}

export interface MyNotificationsQuery {
  page: number;
  pageSize: number;
  unreadOnly?: boolean;
}

export type NotificationPage = PaginationResult<AppNotification>;
`;
}

function ngService() {
  return `import { HttpClient, HttpParams } from "@angular/common/http";
import { Injectable, inject } from "@angular/core";
import { Observable } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  AppNotification,
  MyNotificationsQuery,
} from "../models/notification.model";

const basePath = "/api/v1/Notifications";

@Injectable({ providedIn: "root" })
export class NotificationService {
  private readonly http = inject(HttpClient);

  getMine(query: MyNotificationsQuery): Observable<PaginationResult<AppNotification>> {
    let params = new HttpParams()
      .set("page", String(query.page))
      .set("pageSize", String(query.pageSize));

    if (query.unreadOnly) {
      params = params.set("unreadOnly", "true");
    }

    return this.http.get<PaginationResult<AppNotification>>(\`\${basePath}/Mine\`, {
      params,
    });
  }

  getUnreadCount(): Observable<number> {
    return this.http.get<number>(\`\${basePath}/UnreadCount\`);
  }

  markAsRead(id: string): Observable<void> {
    return this.http.post<void>(\`\${basePath}/\${id}/Read\`, {});
  }

  markAllAsRead(): Observable<number> {
    return this.http.post<number>(\`\${basePath}/ReadAll\`, {});
  }
}
`;
}

function ngState(realtime) {
  return `import type { PaginationResult } from "../../../shared/models/pagination";
import type { ${realtime ? 'AppNotification, MyNotificationsQuery' : 'AppNotification'} } from "../models/notification.model";

export const notificationsFeatureKey = "notifications";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

export interface NotificationsState {
  items: AppNotification[];
  pagination: PaginationResult<AppNotification> | null;
  unreadCount: number;
${realtime ? '  query: MyNotificationsQuery | null;\n' : ''}  status: RequestStatus;
  error: string | null;
}

export const initialNotificationsState: NotificationsState = {
  items: [],
  pagination: null,
  unreadCount: 0,
${realtime ? '  query: null,\n' : ''}  status: "idle",
  error: null,
};
`;
}

function ngActions() {
  return `import { createActionGroup, emptyProps, props } from "@ngrx/store";
import type { PaginationResult } from "../../../shared/models/pagination";
import type {
  AppNotification,
  MyNotificationsQuery,
} from "../models/notification.model";

export const NotificationActions = createActionGroup({
  source: "Notifications",
  events: {
    "Load Mine": props<{ query: MyNotificationsQuery }>(),
    "Load Mine Success": props<{ result: PaginationResult<AppNotification> }>(),
    "Load Mine Failure": props<{ error: string }>(),
    "Load Unread Count": emptyProps(),
    "Load Unread Count Success": props<{ count: number }>(),
    "Mark As Read": props<{ id: string }>(),
    "Mark As Read Success": props<{ id: string }>(),
    "Mark All As Read": emptyProps(),
    "Mark All As Read Success": emptyProps(),
  },
});
`;
}

function ngReducer(realtime) {
  return `import { createReducer, on } from "@ngrx/store";
import { NotificationActions } from "./notification.actions";
import { initialNotificationsState } from "./notification.state";

export const notificationsReducer = createReducer(
  initialNotificationsState,
  on(NotificationActions.loadMine, (state${realtime ? ', { query }' : ''}) => ({
    ...state,
${realtime ? '    query,\n' : ''}    status: "loading" as const,
    error: null,
  })),
  on(NotificationActions.loadMineSuccess, (state, { result }) => ({
    ...state,
    status: "succeeded" as const,
    items: result.data,
    pagination: result,
  })),
  on(NotificationActions.loadMineFailure, (state, { error }) => ({
    ...state,
    status: "failed" as const,
    error,
  })),
  on(NotificationActions.loadUnreadCountSuccess, (state, { count }) => ({
    ...state,
    unreadCount: count,
  })),
  on(NotificationActions.markAsReadSuccess, (state, { id }) => ({
    ...state,
    items: state.items.map((item) =>
      item.id === id
        ? { ...item, isRead: true, readAtUtc: new Date().toISOString() }
        : item,
    ),
    unreadCount: state.items.some((item) => item.id === id && !item.isRead)
      ? Math.max(0, state.unreadCount - 1)
      : state.unreadCount,
  })),
  on(NotificationActions.markAllAsReadSuccess, (state) => ({
    ...state,
    items: state.items.map((item) => ({
      ...item,
      isRead: true,
      readAtUtc: item.readAtUtc ?? new Date().toISOString(),
    })),
    unreadCount: 0,
  })),
);
`;
}

function ngEffects(realtime) {
  return `import { Injectable, inject } from "@angular/core";
import { Actions, createEffect, ofType } from "@ngrx/effects";
${
    realtime
      ? 'import { Store } from "@ngrx/store";\nimport {\n  EMPTY,\n  catchError,\n  distinctUntilChanged,\n  map,\n  of,\n  switchMap,\n  withLatestFrom,\n} from "rxjs";\nimport { selectAuthUser } from "../../../core/auth/auth.selectors";'
      : 'import { EMPTY, catchError, map, of, switchMap } from "rxjs";'
  }
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import { NotificationService } from "../services/notification.service";
import { NotificationActions } from "./notification.actions";
${realtime ? 'import { NotificationRealtimeService } from "../services/notification-realtime.service";\nimport { selectNotificationsState } from "./notification.selectors";\n' : ''}
@Injectable()
export class NotificationEffects {
  private readonly actions$ = inject(Actions);
  private readonly notificationService = inject(NotificationService);

${
    realtime
      ? `  private readonly store = inject(Store);
  private readonly realtime = inject(NotificationRealtimeService);

  live$ = createEffect(() =>
    this.store.select(selectAuthUser).pipe(
      map((user) => user?.id ?? null),
      distinctUntilChanged(),
      switchMap((userId) => (userId ? this.realtime.changes() : EMPTY)),
      withLatestFrom(this.store.select(selectNotificationsState)),
      switchMap(([, { query }]) => [
        NotificationActions.loadUnreadCount(),
        ...(query ? [NotificationActions.loadMine({ query })] : []),
      ]),
    ),
  );

`
      : ''
  }  loadMine$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.loadMine),
      switchMap(({ query }) =>
        this.notificationService.getMine(query).pipe(
          map((result) => NotificationActions.loadMineSuccess({ result })),
          catchError((error: unknown) =>
            of(NotificationActions.loadMineFailure({ error: getErrorMessage(error) })),
          ),
        ),
      ),
    ),
  );

  loadUnreadCount$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.loadUnreadCount),
      switchMap(() =>
        this.notificationService.getUnreadCount().pipe(
          map((count) => NotificationActions.loadUnreadCountSuccess({ count })),
          catchError(() => EMPTY),
        ),
      ),
    ),
  );

  markAsRead$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.markAsRead),
      switchMap(({ id }) =>
        this.notificationService.markAsRead(id).pipe(
          map(() => NotificationActions.markAsReadSuccess({ id })),
          catchError(() => of(NotificationActions.markAsReadSuccess({ id }))),
        ),
      ),
    ),
  );

  markAllAsRead$ = createEffect(() =>
    this.actions$.pipe(
      ofType(NotificationActions.markAllAsRead),
      switchMap(() =>
        this.notificationService.markAllAsRead().pipe(
          map(() => NotificationActions.markAllAsReadSuccess()),
          catchError(() => of(NotificationActions.markAllAsReadSuccess())),
        ),
      ),
    ),
  );
}
`;
}

function ngSelectors() {
  return `import { createFeatureSelector, createSelector } from "@ngrx/store";
import { notificationsFeatureKey, type NotificationsState } from "./notification.state";

export const selectNotificationsState =
  createFeatureSelector<NotificationsState>(notificationsFeatureKey);

export const selectNotifications = createSelector(
  selectNotificationsState,
  (state) => state.items,
);
export const selectUnreadCount = createSelector(
  selectNotificationsState,
  (state) => state.unreadCount,
);
export const selectNotificationsError = createSelector(
  selectNotificationsState,
  (state) => state.error,
);
export const selectNotificationsPagination = createSelector(
  selectNotificationsState,
  (state) => state.pagination,
);
`;
}

function ngBell() {
  return `import { Component, OnInit, inject, signal } from "@angular/core";
import { Store } from "@ngrx/store";
import { IconComponent } from "../../../../shared/components/icon.component";
import { DismissDirective } from "../../../../shared/directives/dismiss.directive";
import { NotificationActions } from "../../store/notification.actions";
import {
  selectNotifications,
  selectUnreadCount,
} from "../../store/notification.selectors";

@Component({
  selector: "app-notification-bell",
  standalone: true,
  imports: [DismissDirective, IconComponent],
  template: \`
    <div class="ui-relative" (appDismiss)="open.set(false)">
      <button
        type="button"
        class="ui-icon-btn"
        [attr.aria-label]="unreadCount() > 0 ? 'Notifications, ' + unreadCount() + ' unread' : 'Notifications'"
        [attr.aria-expanded]="open()"
        (click)="toggle()"
      >
        <app-icon name="bell" />
        @if (unreadCount() > 0) {
          <span class="ui-count" aria-hidden="true">{{ unreadCount() > 99 ? "99+" : unreadCount() }}</span>
        }
      </button>

      @if (open()) {
        <div class="ui-popover">
          <div class="ui-popover-header">
            <strong>Notifications</strong>
            @if (unreadCount() > 0) {
              <button type="button" class="ui-link" (click)="readAll()">Mark all read</button>
            }
          </div>
          @if (items().length === 0) {
            <p class="ui-note">Nothing new.</p>
          } @else {
            <ul class="ui-feed">
              @for (item of items(); track item.id) {
                <li [class.is-unread]="!item.isRead">
                  <button type="button" (click)="read(item.id)">
                    <strong>{{ item.title }}</strong>
                    <span class="ui-note">{{ item.message }}</span>
                  </button>
                </li>
              }
            </ul>
          }
        </div>
      }
    </div>
  \`,
})
export class NotificationBellComponent implements OnInit {
  private readonly store = inject(Store);

  readonly items = this.store.selectSignal(selectNotifications);
  readonly unreadCount = this.store.selectSignal(selectUnreadCount);
  readonly open = signal(false);

  ngOnInit(): void {
    this.store.dispatch(NotificationActions.loadUnreadCount());
  }

  toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.store.dispatch(
        NotificationActions.loadMine({ query: { page: 1, pageSize: 20 } }),
      );
    }
  }

  read(id: string): void {
    this.store.dispatch(NotificationActions.markAsRead({ id }));
  }

  readAll(): void {
    this.store.dispatch(NotificationActions.markAllAsRead());
  }
}
`;
}

function ngPage() {
  return `import { Component, OnInit, computed, inject } from "@angular/core";
import { Store } from "@ngrx/store";
import { EmptyStateComponent } from "../../../../shared/components/empty-state.component";
import { PageHeaderComponent } from "../../../../shared/components/page-header.component";
import { PagerComponent } from "../../../../shared/components/pager.component";
import { NotificationActions } from "../../store/notification.actions";
import {
  selectNotifications,
  selectNotificationsError,
  selectNotificationsPagination,
} from "../../store/notification.selectors";

@Component({
  selector: "app-notifications-page",
  standalone: true,
  imports: [EmptyStateComponent, PageHeaderComponent, PagerComponent],
  template: \`
    <div class="ui-page">
      <app-page-header title="Notifications">
        @if (hasUnread()) {
          <button type="button" class="ui-btn ui-btn-ghost" (click)="readAll()">Mark all read</button>
        }
      </app-page-header>
      @if (error(); as message) {
        <p class="ui-alert" role="alert">{{ message }}</p>
      }
      @if (items().length > 0) {
        <ul class="ui-feed">
          @for (item of items(); track item.id) {
            <li [class.is-unread]="!item.isRead">
              <div>
                <strong>{{ item.title }}</strong>
                <p class="ui-note">{{ item.message }}</p>
              </div>
              <div class="ui-row-actions">
                @if (item.targetUrl) {
                  <a [href]="item.targetUrl" class="ui-link">Open</a>
                }
                @if (!item.isRead) {
                  <button type="button" class="ui-link" (click)="read(item.id)">Mark read</button>
                }
              </div>
            </li>
          }
        </ul>
      } @else if (pagination()) {
        <app-empty-state title="No notifications" description="New notifications will appear here." />
      } @else if (!error()) {
        <p class="ui-loading" role="status">Loading notifications…</p>
      }
      <app-pager [pagination]="pagination()" (pageChange)="load($event)" />
    </div>
  \`,
})
export class NotificationsPageComponent implements OnInit {
  private readonly store = inject(Store);

  readonly items = this.store.selectSignal(selectNotifications);
  readonly pagination = this.store.selectSignal(selectNotificationsPagination);
  readonly error = this.store.selectSignal(selectNotificationsError);
  readonly hasUnread = computed(() => this.items().some((item) => !item.isRead));

  ngOnInit(): void {
    this.load(1);
  }

  load(page: number): void {
    this.store.dispatch(
      NotificationActions.loadMine({ query: { page, pageSize: 20 } }),
    );
  }

  read(id: string): void {
    this.store.dispatch(NotificationActions.markAsRead({ id }));
  }

  readAll(): void {
    this.store.dispatch(NotificationActions.markAllAsRead());
  }
}
`;
}

function ngRoutes() {
  return `import { Routes } from "@angular/router";
import { NotificationsPageComponent } from "./pages/notifications-page/notifications-page.component";

export const notificationsRoutes: Routes = [
  { path: "", title: "Notifications", component: NotificationsPageComponent },
];
`;
}
