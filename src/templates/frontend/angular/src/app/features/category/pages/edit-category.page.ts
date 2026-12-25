import { Component, computed, effect, inject, OnInit } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { Actions, ofType } from "@ngrx/effects";
import { Store } from "@ngrx/store";
import { CategoryActions } from "../store/category.actions";
import {
  selectCategoryError,
  selectCategoryStatus,
  selectSelectedCategory,
} from "../store/category.selectors";
import { PageHeaderComponent } from "../../../shared/components/page-header.component";
import { ErrorStateComponent } from "../../../shared/components/error-state.component";
import { LoadingStateComponent } from "../../../shared/components/loading-state.component";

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
  private readonly store = inject(Store);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  private readonly stored = this.store.selectSignal(selectSelectedCategory);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get("id") ?? "";
  readonly selected = computed(() => (this.stored()?.id === this.id ? this.stored() : null));
  readonly status = this.store.selectSignal(selectCategoryStatus);
  readonly error = this.store.selectSignal(selectCategoryError);

  readonly form = this.formBuilder.nonNullable.group({
    name: ["", [Validators.required, Validators.maxLength(200)]],
    description: ["", [Validators.maxLength(2000)]],
  });

  constructor() {
    effect(() => {
      const category = this.selected();
      if (category) {
        this.form.reset({ name: category.name, description: category.description });
      }
    });
    inject(Actions)
      .pipe(ofType(CategoryActions.updateCategorySuccess), takeUntilDestroyed())
      .subscribe(() => void this.router.navigate(["/dashboard/category"]));
  }

  ngOnInit() {
    this.store.dispatch(CategoryActions.loadCategoryById({ id: this.id }));
  }

  save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.store.dispatch(
      CategoryActions.updateCategory({ input: { id: this.id, ...this.form.getRawValue() } }),
    );
  }
}
