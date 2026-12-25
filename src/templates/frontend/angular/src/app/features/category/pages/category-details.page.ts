import { DatePipe } from "@angular/common";
import { Component, computed, inject, OnInit } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { Store } from "@ngrx/store";
import { CategoryActions } from "../store/category.actions";
import { selectCategoryError, selectSelectedCategory } from "../store/category.selectors";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";

@Component({
  selector: "app-category-details-page",
  standalone: true,
  imports: [
    DatePipe,
    RouterLink,
    PageHeaderComponent,
    ErrorStateComponent,
    LoadingStateComponent,
  ],
  template: `
    <div class="ui-page ui-sample">
      <app-page-header [title]="selected()?.name ?? 'Category'">
        <a [routerLink]="['/dashboard/category', id, 'edit']" class="ui-btn ui-btn-ghost">Edit category</a>
      </app-page-header>

      @if (error(); as message) {
        <app-error-state title="This category could not be loaded" [description]="message">
          <a routerLink="/dashboard/category" class="ui-btn ui-btn-ghost">Back to categories</a>
        </app-error-state>
      } @else if (selected(); as category) {
        <dl class="ui-facts">
          <div>
            <dt>Description</dt>
            <dd>{{ category.description || "—" }}</dd>
          </div>
          <div>
            <dt>Added</dt>
            <dd>{{ category.createdAtUtc | date: "mediumDate" }}</dd>
          </div>
        </dl>
      } @else {
        <app-loading-state title="Loading category…" />
      }
    </div>
  `,
})
export class CategoryDetailsPageComponent implements OnInit {
  private readonly store = inject(Store);
  private readonly stored = this.store.selectSignal(selectSelectedCategory);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";
  readonly selected = computed(() => (this.stored()?.id === this.id ? this.stored() : null));
  readonly error = this.store.selectSignal(selectCategoryError);

  ngOnInit() {
    this.store.dispatch(CategoryActions.loadCategoryById({ id: this.id }));
  }
}
