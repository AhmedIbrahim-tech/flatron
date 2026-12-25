import { Component, signal } from "@angular/core";
import { RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { generatedPublicNav } from "../../navigation/generated-public-nav";
import { IconComponent } from "../../shared/components/icon.component";

@Component({
  selector: "app-website-layout",
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IconComponent],
  template: `
    <div class="ui-site">
      <header class="ui-nav">
        <div class="ui-nav-inner">
          <a routerLink="/" class="ui-brand" (click)="open.set(false)">__DISPLAY_NAME__</a>
          <nav class="ui-nav-links" aria-label="Primary">
            @for (item of links; track item.path) {
              <a [routerLink]="item.path" routerLinkActive="is-active" class="ui-nav-link">{{ item.label }}</a>
            }
          </nav>
          <div class="ui-nav-actions">
            <a routerLink="/login" class="ui-btn ui-btn-ghost">Sign in</a>
          </div>
          <button
            type="button"
            class="ui-menu-btn"
            [attr.aria-expanded]="open()"
            [attr.aria-label]="open() ? 'Close menu' : 'Open menu'"
            (click)="open.set(!open())"
          >
            <app-icon [name]="open() ? 'close' : 'menu'" [size]="20" />
          </button>
        </div>
        @if (open()) {
          <nav class="ui-mobile-panel is-open" aria-label="Menu">
            @for (item of links; track item.path) {
              <a [routerLink]="item.path" routerLinkActive="is-active" class="ui-nav-link" (click)="open.set(false)">
                {{ item.label }}
              </a>
            }
            <a routerLink="/login" class="ui-btn ui-btn-ghost" (click)="open.set(false)">Sign in</a>
          </nav>
        }
      </header>

      <main class="ui-site-main">
        <router-outlet />
      </main>

      <footer class="ui-footer">
        <div class="ui-footer-inner">
          <p>© {{ year }} __DISPLAY_NAME__</p>
          <ul class="ui-footer-links">
            @for (item of footerLinks; track item.path) {
              <li><a [routerLink]="item.path">{{ item.label }}</a></li>
            }
          </ul>
        </div>
      </footer>
    </div>
  `,
})
export class WebsiteLayoutComponent {
  readonly links = [...generatedPublicNav, { label: "Dashboard", path: "/dashboard" }];
  readonly footerLinks = [
    ...generatedPublicNav,
    { label: "Sign in", path: "/login" },
    { label: "Create account", path: "/register" },
  ];
  readonly open = signal(false);
  readonly year = new Date().getFullYear();
}
