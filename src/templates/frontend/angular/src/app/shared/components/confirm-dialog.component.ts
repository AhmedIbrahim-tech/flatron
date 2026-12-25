import { Component, input, output } from "@angular/core";
import { ModalComponent } from "./modal.component";

@Component({
  selector: "app-confirm-dialog",
  standalone: true,
  imports: [ModalComponent],
  template: `
    @if (open()) {
      <app-modal labelledBy="confirm-dialog-title" (closed)="cancelled.emit()">
        <h2 id="confirm-dialog-title">{{ title() }}</h2>
        <p>{{ message() }}</p>
        <div class="ui-modal-actions">
          <button type="button" class="ui-btn ui-btn-ghost" (click)="cancelled.emit()">
            {{ cancelLabel() }}
          </button>
          <button type="button" class="ui-btn ui-btn-danger" (click)="confirm.emit()">
            {{ confirmLabel() }}
          </button>
        </div>
      </app-modal>
    }
  `,
})
export class ConfirmDialogComponent {
  readonly open = input(false);
  readonly title = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input("Confirm");
  readonly cancelLabel = input("Cancel");
  readonly confirm = output<void>();
  readonly cancelled = output<void>();
}
