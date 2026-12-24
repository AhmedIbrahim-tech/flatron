/**
 * The feature store of Angular projects without NgRx: a service that holds the
 * list, the opened record and the request status in signals.
 *
 * @param {{ Singular: string, kebab: string, camel: string, ops: Record<string, boolean> }} ctx
 */
export function renderSignalStore({ Singular, kebab, ops }) {
  const writes = ops.create || ops.update;
  /** @type {string[]} */
  const methods = [
    `  load(query: ${Singular}Query): void {
    // Only the latest search may fill the list.
    this.search?.unsubscribe();
    this.search = this.run(this.service.search(query), (result) => {
      this.items.set(result.data);
      this.pagination.set(result);
    });
  }`,
  ];

  if (ops.getById) {
    methods.push(`  loadById(id: string): void {
    this.run(this.service.getById(id), (item) => this.selected.set(item));
  }`);
  }
  if (ops.create) {
    methods.push(`  create(input: Create${Singular}Input): void {
    this.run(this.service.create(input), (item) => {
      this.items.update((items) => [item, ...items]);
      this.saved$.next();
    });
  }`);
  }
  if (ops.update) {
    methods.push(`  update(input: Update${Singular}Input): void {
    this.run(this.service.update(input), (item) => {
      this.selected.set(item);
      this.items.update((items) => items.map((current) => (current.id === item.id ? item : current)));
      this.saved$.next();
    });
  }`);
  }
  if (ops.delete) {
    methods.push(`  delete(id: string): void {
    this.run(this.service.delete(id), () => {
      this.items.update((items) => items.filter((item) => item.id !== id));
    });
  }`);
  }
  if (ops.restore) {
    methods.push(`  restore(id: string): void {
    this.run(this.service.restore(id), (item) => {
      this.items.update((items) =>
        items.some((current) => current.id === item.id)
          ? items.map((current) => (current.id === item.id ? item : current))
          : [item, ...items],
      );
    });
  }`);
  }
  methods.push(`  clearError(): void {
    this.error.set(null);
  }`);

  const types = [Singular, `${Singular}Query`];
  if (ops.create) types.push(`Create${Singular}Input`);
  if (ops.update) types.push(`Update${Singular}Input`);

  return `import { Injectable, inject, signal } from "@angular/core";
import { type Observable, ${writes ? 'Subject, ' : ''}type Subscription } from "rxjs";
import type { PaginationResult } from "../../../shared/models/pagination";
import { getErrorMessage } from "../../../shared/utils/get-error-message";
import type {
  ${types.join(',\n  ')},
} from "../models/${kebab}.model";
import { ${Singular}Service } from "../services/${kebab}.service";

export type RequestStatus = "idle" | "loading" | "succeeded" | "failed";

@Injectable()
export class ${Singular}Store {
  private readonly service = inject(${Singular}Service);
  private search?: Subscription;

  readonly items = signal<${Singular}[]>([]);
  readonly selected = signal<${Singular} | null>(null);
  readonly pagination = signal<PaginationResult<${Singular}> | null>(null);
  readonly status = signal<RequestStatus>("idle");
  readonly error = signal<string | null>(null);
${writes ? '\n  /** Emits after a record was created or updated. */\n  readonly saved$ = new Subject<void>();\n' : ''}
${methods.join('\n\n')}

  private run<T>(request: Observable<T>, onSuccess: (value: T) => void): Subscription {
    this.status.set("loading");
    this.error.set(null);
    return request.subscribe({
      next: (value) => {
        this.status.set("succeeded");
        onSuccess(value);
      },
      error: (error: unknown) => {
        this.status.set("failed");
        this.error.set(getErrorMessage(error));
      },
    });
  }
}
`;
}
