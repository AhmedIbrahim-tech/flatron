import { Component, computed, input, output } from "@angular/core";

interface Pagination {
  currentPage: number;
  pageSize: number;
  totalCount: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

@Component({
  selector: "app-pager",
  standalone: true,
  template: `
    @if (pagination(); as page) {
      @if (page.totalCount > 0) {
        <nav class="ui-pager" aria-label="Pages">
          @if (page.totalCount > page.pageSize) {
            <p>{{ first() }}–{{ last() }} of {{ page.totalCount }}</p>
            <svg
              class="ui-range"
              [attr.viewBox]="'0 0 ' + page.totalCount + ' 1'"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect [attr.x]="first() - 1" [attr.width]="last() - first() + 1" height="1" />
            </svg>
            <div class="ui-pager-actions">
              <button
                type="button"
                class="ui-btn ui-btn-ghost"
                [disabled]="!page.hasPreviousPage || disabled()"
                (click)="pageChange.emit(page.currentPage - 1)"
              >
                Previous
              </button>
              <button
                type="button"
                class="ui-btn ui-btn-ghost"
                [disabled]="!page.hasNextPage || disabled()"
                (click)="pageChange.emit(page.currentPage + 1)"
              >
                Next
              </button>
            </div>
          } @else {
            <p>{{ page.totalCount }} total</p>
          }
        </nav>
      }
    }
  `,
})
export class PagerComponent {
  readonly pagination = input.required<Pagination | null>();
  readonly disabled = input(false);
  readonly pageChange = output<number>();

  protected readonly first = computed(() => {
    const page = this.pagination();
    return page ? Math.min((page.currentPage - 1) * page.pageSize + 1, page.totalCount) : 0;
  });
  protected readonly last = computed(() => {
    const page = this.pagination();
    return page ? Math.min(page.currentPage * page.pageSize, page.totalCount) : 0;
  });
}
