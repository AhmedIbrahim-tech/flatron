import { Component, input } from "@angular/core";
import { Category } from "../models/category.model";

@Component({
  selector: "app-category-card",
  standalone: true,
  template: `
    <div>
      <h2>{{ category().name }}</h2>
      @if (category().description) {
        <p class="ui-note">{{ category().description }}</p>
      }
    </div>
    <div class="ui-row-actions">
      <ng-content />
    </div>
  `,
  styles: ":host { display: contents; }",
})
export class CategoryCardComponent {
  readonly category = input.required<Category>();
}
