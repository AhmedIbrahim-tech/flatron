import { Component, input } from "@angular/core";
import { RouterLink } from "@angular/router";

export interface BreadcrumbItem {
  label: string;
  path?: string;
}

@Component({
  selector: "app-breadcrumbs",
  standalone: true,
  imports: [RouterLink],
  template: `
    <nav class="ui-crumbs" aria-label="Breadcrumb">
      <ol>
        @for (item of items(); track $index) {
          <li>
            @if (item.path && !$last) {
              <a [routerLink]="item.path">{{ item.label }}</a>
            } @else {
              <span aria-current="page">{{ item.label }}</span>
            }
          </li>
        }
      </ol>
    </nav>
  `,
})
export class BreadcrumbsComponent {
  readonly items = input.required<BreadcrumbItem[]>();
}
