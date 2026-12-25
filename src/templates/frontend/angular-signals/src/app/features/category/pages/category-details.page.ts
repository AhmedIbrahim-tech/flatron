import { DatePipe } from "@angular/common";
import { Component, inject, OnInit, signal } from "@angular/core";
import { ActivatedRoute, RouterLink } from "@angular/router";
import type { Category } from "../models/category.model";
import { CategoryService } from "../services/category.service";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";
import { getErrorMessage } from "../../../shared/utils/get-error-message";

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
  private readonly categoryService = inject(CategoryService);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";
  readonly selected = signal<Category | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit() {
    this.categoryService.getById(this.id).subscribe({
      next: (category) => this.selected.set(category),
      error: (cause: unknown) => this.error.set(getErrorMessage(cause)),
    });
  }
}
