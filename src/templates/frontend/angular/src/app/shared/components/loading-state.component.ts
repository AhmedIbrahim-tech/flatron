import { Component, input } from "@angular/core";

@Component({
  selector: "app-loading-state",
  standalone: true,
  template: `
    <p class="ui-loading" role="status">{{ title() }}</p>
  `,
})
export class LoadingStateComponent {
  readonly title = input("Loading…");
}
