import { Component, inject, OnInit } from "@angular/core";
import { RouterLink } from "@angular/router";
import { Store } from "@ngrx/store";
import { CategoryCardComponent } from "../components/category-card.component";
import { CategoryActions } from "../store/category.actions";
import {
  selectCategoryError,
  selectCategoryItems,
  selectCategoryStatus,
} from "../store/category.selectors";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { EmptyStateComponent } from "../../../shared/components/empty-state.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";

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
  private readonly store = inject(Store);

  readonly items = this.store.selectSignal(selectCategoryItems);
  readonly status = this.store.selectSignal(selectCategoryStatus);
  readonly error = this.store.selectSignal(selectCategoryError);

  ngOnInit() {
    this.load();
  }

  load() {
    this.store.dispatch(CategoryActions.loadCategories({ query: { page: 1, pageSize: 50 } }));
  }
}
