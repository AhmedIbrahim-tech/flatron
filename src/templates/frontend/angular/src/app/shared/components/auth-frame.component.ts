import { Component, input } from "@angular/core";
import { RouterLink } from "@angular/router";

@Component({
  selector: "app-auth-frame",
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="ui-auth">
      <a routerLink="/" class="ui-brand">__DISPLAY_NAME__</a>
      <section class="ui-auth-card">
        <h1>{{ title() }}</h1>
        @if (description()) {
          <p>{{ description() }}</p>
        }
        <ng-content />
      </section>
    </main>
  `,
})
export class AuthFrameComponent {
  readonly title = input.required<string>();
  readonly description = input<string>();
}
