import { Component, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { I18nService } from "../../core/services/i18n.service";
import { generatedPublicNav } from "../../navigation/generated-public-nav";
import { IconComponent } from "../../shared/components/icon.component";

@Component({
  selector: "app-home-page",
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    <div class="ui-container ui-home">
      <section>
        <h1>{{ i18n.translate("home.title") }}</h1>
        <p class="ui-lead">{{ i18n.translate("home.description") }}</p>
        <div class="ui-actions">
          <a routerLink="/dashboard" class="ui-btn ui-btn-primary">{{ i18n.translate("home.ctaPrimary") }}</a>
          <a routerLink="/login" class="ui-btn ui-btn-ghost">{{ i18n.translate("home.ctaSecondary") }}</a>
        </div>
      </section>
      @if (links.length > 0) {
        <section aria-labelledby="home-browse">
          <h2 id="home-browse">{{ i18n.translate("home.browse") }}</h2>
          <ul class="ui-index">
            @for (item of links; track item.path) {
              <li>
                <a [routerLink]="item.path">
                  <span>{{ item.label }}</span>
                  <app-icon class="ui-flip" name="forward" [size]="16" />
                </a>
              </li>
            }
          </ul>
        </section>
      }
    </div>
  `,
})
export class HomePageComponent {
  readonly i18n = inject(I18nService);
  readonly links = generatedPublicNav;
}
