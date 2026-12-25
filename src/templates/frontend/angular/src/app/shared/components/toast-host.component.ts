import { Component, inject } from "@angular/core";
import { ToastService } from "../../core/services/toast.service";

@Component({
  selector: "app-toast-host",
  standalone: true,
  template: `
    <div class="ui-toasts" role="status">
      @for (toast of toasts.messages(); track toast.id) {
        <p class="ui-toast" [class.is-error]="toast.type === 'error'">{{ toast.text }}</p>
      }
    </div>
  `,
})
export class ToastHostComponent {
  protected readonly toasts = inject(ToastService);
}
