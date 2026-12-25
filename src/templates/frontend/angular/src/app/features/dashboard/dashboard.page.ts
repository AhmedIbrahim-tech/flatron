import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";
import { generatedDashboardNav } from "../../navigation/generated-dashboard-nav";
import { EmptyStateComponent } from "../../shared/components/empty-state.component";
import { IconComponent } from "../../shared/components/icon.component";
import { PageHeaderComponent } from "../../shared/components/page-header.component";

@Component({
  selector: "app-dashboard-page",
  standalone: true,
  imports: [RouterLink, PageHeaderComponent, EmptyStateComponent, IconComponent],
  template: `
    <div class="ui-page">
      <app-page-header title="Overview" description="Everything you can manage in __DISPLAY_NAME__." />
      @if (items.length > 0) {
        <ul class="ui-index ui-index-columns">
          @for (item of items; track item.path) {
            <li>
              <a [routerLink]="item.path">
                <span>{{ item.label }}</span>
                <app-icon class="ui-flip" name="forward" [size]="16" />
              </a>
            </li>
          }
        </ul>
      } @else {
        <app-empty-state
          title="Nothing to manage yet"
          description="Generate a feature and it will be listed here."
        />
      }
    </div>
  `,
})
export class DashboardPageComponent {
  readonly items = generatedDashboardNav;
}
