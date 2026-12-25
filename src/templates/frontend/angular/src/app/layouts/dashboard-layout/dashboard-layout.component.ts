import { NgTemplateOutlet } from "@angular/common";
import { Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink, RouterOutlet } from "@angular/router";
import { filter, map } from "rxjs";
import { generatedDashboardNav } from "../../navigation/generated-dashboard-nav";
import { BreadcrumbsComponent, type BreadcrumbItem } from "../../shared/components/breadcrumbs.component";
import { IconComponent, type IconName } from "../../shared/components/icon.component";
import { ModalComponent } from "../../shared/components/modal.component";

const ICONS: Record<string, IconName> = {
  "/dashboard": "overview",
  "/dashboard/users": "users",
  "/dashboard/audit": "history",
  "/dashboard/notifications": "bell",
};

const ACTIONS: Record<string, string> = { create: "New", edit: "Edit" };

const OVERVIEW = { label: "Overview", path: "/dashboard" };

@Component({
  selector: "app-dashboard-layout",
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, RouterOutlet, BreadcrumbsComponent, IconComponent, ModalComponent],
  template: `
    <ng-template #navigation>
      <a routerLink="/dashboard" class="ui-sidebar-brand" (click)="mobileOpen.set(false)">
        <span class="ui-brand-mark" aria-hidden="true">{{ productName.charAt(0) }}</span>
        <span class="ui-side-label">{{ productName }}</span>
      </a>
      <nav class="ui-side-nav" aria-label="Dashboard">
        @for (item of navItems; track item.path) {
          <a
            [routerLink]="item.path"
            class="ui-side-link"
            [class.is-active]="item.path === activePath()"
            [attr.aria-label]="item.label"
            (click)="mobileOpen.set(false)"
          >
            <app-icon [name]="item.icon" />
            <span class="ui-side-label">{{ item.label }}</span>
          </a>
        }
      </nav>
      <div class="ui-side-foot">
        <a routerLink="/" class="ui-side-link" aria-label="Back to site" (click)="mobileOpen.set(false)">
          <app-icon class="ui-flip" name="back" />
          <span class="ui-side-label">Back to site</span>
        </a>
      </div>
    </ng-template>

    <div class="ui-dash">
      <a class="ui-skip" [href]="url() + '#content'">Skip to content</a>
      <aside class="ui-sidebar" [class.is-collapsed]="collapsed()">
        <ng-container [ngTemplateOutlet]="navigation" />
      </aside>
      @if (mobileOpen()) {
        <app-modal panelClass="ui-drawer" label="Navigation" (closed)="mobileOpen.set(false)">
          <ng-container [ngTemplateOutlet]="navigation" />
        </app-modal>
      }

      <div class="ui-dash-main">
        <header class="ui-topbar">
          <button
            type="button"
            class="ui-icon-btn ui-top-mobile"
            aria-label="Open navigation"
            (click)="mobileOpen.set(true)"
          >
            <app-icon name="menu" [size]="20" />
          </button>
          <button
            type="button"
            class="ui-icon-btn ui-top-desktop"
            [attr.aria-label]="collapsed() ? 'Expand sidebar' : 'Collapse sidebar'"
            (click)="collapsed.set(!collapsed())"
          >
            <app-icon class="ui-flip" name="panel" />
          </button>
          <app-breadcrumbs [items]="crumbs()" />
          <div class="ui-top-actions">
            <a routerLink="/login" class="ui-btn ui-btn-ghost">Sign in</a>
          </div>
        </header>
        <main id="content" class="ui-dash-content" tabindex="-1">
          <router-outlet />
        </main>
      </div>
    </div>
  `,
})
export class DashboardLayoutComponent {
  private readonly router = inject(Router);

  readonly productName = "__DISPLAY_NAME__";
  readonly navItems = [OVERVIEW, ...generatedDashboardNav].map(({ label, path }) => ({
    label,
    path,
    icon: ICONS[path] ?? "records",
  }));
  readonly collapsed = signal(false);
  readonly mobileOpen = signal(false);

  readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.readUrl()),
    ),
    { initialValue: this.readUrl() },
  );
  private readonly current = computed(() =>
    generatedDashboardNav.find(
      ({ path }) => this.url() === path || this.url().startsWith(`${path}/`),
    ),
  );
  readonly activePath = computed(() => this.current()?.path ?? this.url());
  readonly crumbs = computed<BreadcrumbItem[]>(() => {
    const current = this.current();
    if (!current) {
      return [OVERVIEW];
    }
    const action = this.url().slice(current.path.length).split("/").filter(Boolean).at(-1);
    return [
      OVERVIEW,
      { label: current.label, path: current.path },
      ...(action ? [{ label: ACTIONS[action] ?? "Details" }] : []),
    ];
  });

  private readUrl(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}
