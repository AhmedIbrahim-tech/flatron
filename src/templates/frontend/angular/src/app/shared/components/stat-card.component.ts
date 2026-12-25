import { Component, input } from "@angular/core";

@Component({
  selector: "app-stat-card",
  standalone: true,
  template: `
    <dl class="ui-stat">
      <dt>{{ label() }}</dt>
      <dd>{{ value() }}</dd>
      @if (hint()) {
        <dd class="ui-note">{{ hint() }}</dd>
      }
    </dl>
  `,
})
export class StatCardComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly hint = input<string>();
}
