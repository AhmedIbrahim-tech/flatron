import { Component, inject, OnInit, signal } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import type { Category } from "../models/category.model";
import { CategoryService } from "../services/category.service";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";
import { getErrorMessage } from "../../../shared/utils/get-error-message";

@Component({
  selector: "app-edit-category-page",
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    PageHeaderComponent,
    ErrorStateComponent,
    LoadingStateComponent,
  ],
  template: `
    <div class="ui-page ui-sample">
      <app-page-header title="Edit category">
        <a routerLink="/dashboard/category" class="ui-btn ui-btn-ghost">Back to categories</a>
      </app-page-header>

      @if (error(); as message) {
        <app-error-state [description]="message" />
      }
      @if (selected()) {
        <form class="ui-form" [formGroup]="form" (ngSubmit)="save()">
          <label class="ui-field">
            Name
            <input class="ui-input" formControlName="name" />
          </label>
          <label class="ui-field">
            <span>Description <small>(optional)</small></span>
            <textarea class="ui-input" rows="3" formControlName="description"></textarea>
          </label>
          <div class="ui-form-actions">
            <button type="submit" class="ui-btn ui-btn-primary" [disabled]="status() === 'loading'">
              Save changes
            </button>
          </div>
        </form>
      } @else if (!error()) {
        <app-loading-state title="Loading category…" />
      }
    </div>
  `,
})
export class EditCategoryPageComponent implements OnInit {
  private readonly categoryService = inject(CategoryService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";
  readonly selected = signal<Category | null>(null);
  readonly status = signal<"loading" | "succeeded" | "failed" | "idle">("idle");
  readonly error = signal<string | null>(null);

  readonly form = this.formBuilder.nonNullable.group({
    name: ["", [Validators.required, Validators.maxLength(200)]],
    description: ["", [Validators.maxLength(2000)]],
  });

  ngOnInit() {
    this.categoryService.getById(this.id).subscribe({
      next: (category) => {
        this.selected.set(category);
        this.form.reset({ name: category.name, description: category.description });
      },
      error: (cause: unknown) => this.error.set(getErrorMessage(cause)),
    });
  }

  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.status.set("loading");
    this.error.set(null);
    this.categoryService.update({ id: this.id, ...this.form.getRawValue() }).subscribe({
      next: () => void this.router.navigate(["/dashboard/category"]),
      error: (cause: unknown) => {
        this.status.set("failed");
        this.error.set(getErrorMessage(cause));
      },
    });
  }
}
