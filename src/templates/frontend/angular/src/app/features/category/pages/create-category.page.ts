import { Component, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { Router, RouterLink } from "@angular/router";
import { Actions, ofType } from "@ngrx/effects";
import { Store } from "@ngrx/store";
import { CategoryActions } from "../store/category.actions";
import { selectCategoryError, selectCategoryStatus } from "../store/category.selectors";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";

@Component({
  selector: "app-create-category-page",
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    PageHeaderComponent,
    ErrorStateComponent,
  ],
  template: `
    <div class="ui-page ui-sample">
      <app-page-header title="Create category">
        <a routerLink="/dashboard/category" class="ui-btn ui-btn-ghost">Back to categories</a>
      </app-page-header>

      @if (error(); as message) {
        <app-error-state [description]="message" />
      }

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
            Save category
          </button>
        </div>
      </form>
    </div>
  `,
})
export class CreateCategoryPageComponent {
  private readonly store = inject(Store);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);

  readonly status = this.store.selectSignal(selectCategoryStatus);
  readonly error = this.store.selectSignal(selectCategoryError);

  readonly form = this.formBuilder.nonNullable.group({
    name: ["", [Validators.required, Validators.maxLength(200)]],
    description: ["", [Validators.maxLength(2000)]],
  });

  constructor() {
    this.store.dispatch(CategoryActions.clearError());
    inject(Actions)
      .pipe(ofType(CategoryActions.createCategorySuccess), takeUntilDestroyed())
      .subscribe(() => void this.router.navigate(["/dashboard/category"]));
  }

  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.store.dispatch(CategoryActions.createCategory({ input: this.form.getRawValue() }));
  }
}
