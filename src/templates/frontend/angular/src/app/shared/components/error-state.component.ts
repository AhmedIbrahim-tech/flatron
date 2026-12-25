import { Component, input } from "@angular/core";

@Component({
  selector: "app-error-state",
  standalone: true,
  template: `
    <div class="ui-error" role="alert">
      <h2>{{ title() }}</h2>
      <p>{{ description() }}</p>
      <ng-content />
    </div>
  `,
})
export class ErrorStateComponent {
  readonly title = input("Something went wrong");
  readonly description = input.required<string>();
}
