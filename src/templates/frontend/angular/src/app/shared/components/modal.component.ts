import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from "@angular/core";

@Component({
  selector: "app-modal",
  standalone: true,
  template: `
    <dialog
      #dialog
      closedby="any"
      [class]="panelClass()"
      [attr.aria-label]="label()"
      [attr.aria-labelledby]="labelledBy()"
      (cancel)="dismiss($event)"
    >
      <ng-content />
    </dialog>
  `,
})
export class ModalComponent {
  readonly panelClass = input("ui-modal");
  readonly label = input<string>();
  readonly labelledBy = input<string>();
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>("dialog");

  constructor() {
    const opener = document.activeElement;
    afterNextRender(() => this.dialog().nativeElement.showModal());
    inject(DestroyRef).onDestroy(() => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    });
  }

  protected dismiss(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }
}
