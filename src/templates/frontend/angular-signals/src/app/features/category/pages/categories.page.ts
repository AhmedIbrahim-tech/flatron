import { Component, inject, OnInit, signal } from "@angular/core";
import { RouterLink } from "@angular/router";
import { CategoryCardComponent } from "../components/category-card.component";
import type { Category } from "../models/category.model";
import { CategoryService } from "../services/category.service";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { EmptyStateComponent } from "../../../shared/components/empty-state.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";
import { getErrorMessage } from "../../../shared/utils/get-error-message";

@Component({
  selector: "app-categories-page",
  standalone: true,
  imports: [
    RouterLink,
    CategoryCardComponent,
    PageHeaderComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    LoadingStateComponent,
  ],
  template: `
    <div class="ui-page ui-sample">
      <app-page-header title="Categories">
        <a routerLink="/dashboard/category/create" class="ui-btn ui-btn-primary">Create category</a>
      </app-page-header>

      @if (error(); as message) {
        <app-error-state title="Categories could not be loaded" [description]="message">
          <button type="button" class="ui-btn ui-btn-ghost" (click)="load()">Try again</button>
        </app-error-state>
      } @else if (items().length > 0) {
        <ul class="ui-records">
          @for (item of items(); track item.id) {
            <li>
              <app-category-card [category]="item">
                <a [routerLink]="['/dashboard/category', item.id]" class="ui-link">Details</a>
                <a [routerLink]="['/dashboard/category', item.id, 'edit']" class="ui-link">Edit</a>
              </app-category-card>
            </li>
          }
        </ul>
      } @else if (status() === "succeeded") {
        <app-empty-state
          title="No categories yet"
          description="Create the first category to start this list."
        />
      } @else {
        <app-loading-state title="Loading categories…" />
      }
    </div>
  `,
})
export class CategoriesPageComponent implements OnInit {
  private readonly categoryService = inject(CategoryService);

  readonly items = signal<Category[]>([]);
  readonly status = signal<"loading" | "succeeded" | "failed" | "idle">("idle");
  readonly error = signal<string | null>(null);

  ngOnInit() {
    this.load();
  }

  load() {
    this.status.set("loading");
    this.error.set(null);
    this.categoryService.search({ page: 1, pageSize: 50 }).subscribe({
      next: (result) => {
        this.items.set(result.data);
        this.status.set("succeeded");
      },
      error: (cause: unknown) => {
        this.status.set("failed");
        this.error.set(getErrorMessage(cause));
      },
    });
  }
}
