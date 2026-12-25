import { Directive, ElementRef, inject, output } from "@angular/core";

@Directive({
  selector: "[appDismiss]",
  standalone: true,
  host: {
    "(document:pointerdown)": "closeOutside($event)",
    "(keydown.escape)": "closeOnEscape()",
  },
})
export class DismissDirective {
  readonly appDismiss = output<void>();

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected closeOutside(event: Event): void {
    if (event.target instanceof Node && !this.element.contains(event.target)) {
      this.appDismiss.emit();
    }
  }

  protected closeOnEscape(): void {
    this.appDismiss.emit();
    this.element.querySelector("button")?.focus();
  }
}
