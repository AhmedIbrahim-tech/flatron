import { getFrontendFilePath } from '../../../utils/project-paths.js';
import { SAVE_FILE } from '../save-file-source.js';

/**
 * Plan the shared Angular form controls and support models used by generated
 * features (relationship lookups, enum selects, and media uploads).
 *
 * Every entry uses `writeMode: 'ifMissing'` so re-running the feature generator
 * never clobbers a shared control the user may have customised.
 *
 * @param {object} [config]
 * @returns {{ relativePath: string, contents: string, writeMode: 'ifMissing' }[]}
 */
export function planSharedAngularControls(config = {}) {
  const formsDir = (...segments) =>
    getFrontendFilePath(config, 'src', 'app', 'shared', 'components', 'forms', ...segments);
  const sharedDir = (...segments) =>
    getFrontendFilePath(config, 'src', 'app', 'shared', ...segments);
  const modelsDir = (...segments) => sharedDir('models', ...segments);

  return [
    {
      relativePath: modelsDir('lookup.model.ts'),
      contents: renderLookupModel(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: modelsDir('stored-file.model.ts'),
      contents: renderStoredFileModel(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: formsDir('multi-lookup-select.component.ts'),
      contents: renderMultiLookupSelect(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: formsDir('file-upload-field.component.ts'),
      contents: renderFileUploadField(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: formsDir('image-upload-field.component.ts'),
      contents: renderImageUploadField(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: formsDir('multi-file-upload-field.component.ts'),
      contents: renderMultiFileUploadField(),
      writeMode: 'ifMissing',
    },
    {
      relativePath: sharedDir('components', 'stored-image.component.ts'),
      contents: STORED_IMAGE,
      writeMode: 'ifMissing',
    },
    {
      relativePath: sharedDir('components', 'stored-file-link.component.ts'),
      contents: STORED_FILE_LINK,
      writeMode: 'ifMissing',
    },
    {
      relativePath: sharedDir('utils', 'save-file.ts'),
      contents: SAVE_FILE,
      writeMode: 'ifMissing',
    },
    {
      relativePath: sharedDir('services', 'lookup.service.ts'),
      contents: LOOKUP_SERVICE,
      writeMode: 'ifMissing',
    },
    {
      relativePath: sharedDir('utils', 'date-time-input.ts'),
      contents: DATE_TIME_INPUT,
      writeMode: 'ifMissing',
    },
  ];
}

function renderLookupModel() {
  return `export interface LookupOption {
  value: string;
  label: string;
}
`;
}

function renderStoredFileModel() {
  return `export interface StoredFile {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
}
`;
}

function renderMultiLookupSelect() {
  return `import { Component, forwardRef, input, signal } from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import type { LookupOption } from "../../models/lookup.model";

@Component({
  selector: "app-multi-lookup-select",
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => MultiLookupSelectComponent),
      multi: true,
    },
  ],
  template: \`
    <div class="flex flex-col gap-2 rounded-md border border-zinc-300 bg-white p-3">
      @if (options().length === 0) {
        <p class="text-sm text-zinc-500">No options available.</p>
      }
      @for (option of options(); track option.value) {
        <label class="flex items-center gap-2 text-sm text-zinc-800">
          <input
            type="checkbox"
            class="h-4 w-4 rounded border-zinc-300"
            [checked]="isSelected(option.value)"
            [disabled]="disabled()"
            (change)="toggle(option.value, $any($event.target).checked)"
          />
          {{ option.label }}
        </label>
      }
    </div>
  \`,
})
export class MultiLookupSelectComponent implements ControlValueAccessor {
  readonly options = input<LookupOption[]>([]);

  protected readonly selected = signal<string[]>([]);
  protected readonly disabled = signal(false);

  private onChange: (value: string[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string[] | null): void {
    this.selected.set(value ?? []);
  }

  registerOnChange(fn: (value: string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected isSelected(value: string): boolean {
    return this.selected().includes(value);
  }

  protected toggle(value: string, checked: boolean): void {
    const set = new Set(this.selected());
    if (checked) {
      set.add(value);
    } else {
      set.delete(value);
    }
    const next = Array.from(set);
    this.selected.set(next);
    this.onChange(next);
    this.onTouched();
  }
}
`;
}

function renderFileUploadField() {
  return `import { HttpClient } from "@angular/common/http";
import { Component, forwardRef, inject, input, signal } from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import type { StoredFile } from "../../models/stored-file.model";
import { getErrorMessage } from "../../utils/get-error-message";
import { StoredFileLinkComponent } from "../stored-file-link.component";

const FILES_ENDPOINT = "/api/v1/Files";

@Component({
  selector: "app-file-upload-field",
  standalone: true,
  imports: [StoredFileLinkComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => FileUploadFieldComponent),
      multi: true,
    },
  ],
  template: \`
    <div class="flex flex-col gap-2">
      <input
        [id]="inputId()"
        type="file"
        class="block w-full text-sm text-zinc-700 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:text-white"
        [accept]="accept()"
        [disabled]="disabled() || uploading()"
        (change)="onFileSelected($event)"
        (blur)="handleBlur()"
      />
      @if (uploading()) {
        <p class="text-sm text-zinc-500">Uploading...</p>
      } @else if (value(); as fileId) {
        <app-stored-file-link [fileId]="fileId" [label]="fileName() ?? 'Saved file'" />
      }
      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }
    </div>
  \`,
})
export class FileUploadFieldComponent implements ControlValueAccessor {
  readonly inputId = input("");
  readonly accept = input<string>("*/*");

  private readonly http = inject(HttpClient);

  protected readonly value = signal<string | null>(null);
  protected readonly fileName = signal<string | null>(null);
  protected readonly uploading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly disabled = signal(false);

  private onChange: (value: string | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    if (value !== this.value()) {
      this.fileName.set(null);
    }
    this.value.set(value ?? null);
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected handleBlur(): void {
    this.onTouched();
  }

  protected onFileSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) {
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    this.error.set(null);
    this.uploading.set(true);

    this.http.post<StoredFile>(FILES_ENDPOINT, formData).subscribe({
      next: (stored) => {
        this.value.set(stored.id);
        this.fileName.set(stored.fileName);
        this.uploading.set(false);
        this.onChange(stored.id);
        this.onTouched();
      },
      error: (cause: unknown) => {
        this.error.set(getErrorMessage(cause));
        this.uploading.set(false);
      },
    });
  }
}
`;
}

function renderImageUploadField() {
  return `import { HttpClient } from "@angular/common/http";
import { Component, forwardRef, inject, input, signal } from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import type { StoredFile } from "../../models/stored-file.model";
import { StoredImageComponent } from "../stored-image.component";
import { getErrorMessage } from "../../utils/get-error-message";

const FILES_ENDPOINT = "/api/v1/Files";

@Component({
  selector: "app-image-upload-field",
  standalone: true,
  imports: [StoredImageComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => ImageUploadFieldComponent),
      multi: true,
    },
  ],
  template: \`
    <div class="flex flex-col gap-3">
      @if (value(); as fileId) {
        <app-stored-image
          class="block h-32 w-32 overflow-hidden rounded-md border border-zinc-200"
          [fileId]="fileId"
        />
      }
      <input
        [id]="inputId()"
        type="file"
        accept="image/*"
        class="block w-full text-sm text-zinc-700 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:text-white"
        [disabled]="disabled() || uploading()"
        (change)="onFileSelected($event)"
        (blur)="handleBlur()"
      />
      @if (uploading()) {
        <p class="text-sm text-zinc-500">Uploading...</p>
      }
      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }
    </div>
  \`,
})
export class ImageUploadFieldComponent implements ControlValueAccessor {
  readonly inputId = input("");

  private readonly http = inject(HttpClient);

  protected readonly value = signal<string | null>(null);
  protected readonly uploading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly disabled = signal(false);

  private onChange: (value: string | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: string | null): void {
    this.value.set(value ?? null);
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected handleBlur(): void {
    this.onTouched();
  }

  protected onFileSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) {
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    this.error.set(null);
    this.uploading.set(true);

    this.http.post<StoredFile>(FILES_ENDPOINT, formData).subscribe({
      next: (stored) => {
        this.value.set(stored.id);
        this.uploading.set(false);
        this.onChange(stored.id);
        this.onTouched();
      },
      error: (cause: unknown) => {
        this.error.set(getErrorMessage(cause));
        this.uploading.set(false);
      },
    });
  }
}
`;
}

function renderMultiFileUploadField() {
  return `import { HttpClient } from "@angular/common/http";
import { Component, computed, forwardRef, inject, input, signal } from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import { concatMap, from } from "rxjs";
import type { StoredFile } from "../../models/stored-file.model";
import { StoredFileLinkComponent } from "../stored-file-link.component";
import { StoredImageComponent } from "../stored-image.component";
import { getErrorMessage } from "../../utils/get-error-message";

const FILES_ENDPOINT = "/api/v1/Files";

@Component({
  selector: "app-multi-file-upload-field",
  standalone: true,
  imports: [StoredFileLinkComponent, StoredImageComponent],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => MultiFileUploadFieldComponent),
      multi: true,
    },
  ],
  template: \`
    <div class="flex flex-col gap-3">
      <input
        [id]="inputId()"
        type="file"
        multiple
        class="block w-full text-sm text-zinc-700 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-2 file:text-sm file:text-white"
        [accept]="images() ? 'image/*' : '*/*'"
        [disabled]="disabled() || uploading()"
        (change)="onFilesSelected($event)"
        (blur)="onTouched()"
      />
      @if (uploading()) {
        <p class="text-sm text-zinc-500">Uploading...</p>
      }
      @if (error(); as message) {
        <p class="text-sm text-red-600" role="alert">{{ message }}</p>
      }
      <ul class="flex flex-wrap gap-3">
        @for (file of files(); track file.id) {
          <li class="flex items-center gap-2 text-sm text-zinc-800">
            @if (images()) {
              <app-stored-image
                class="block h-20 w-20 overflow-hidden rounded-md border border-zinc-200"
                [fileId]="file.id"
              />
            } @else {
              <app-stored-file-link [fileId]="file.id" [label]="file.name" />
            }
            <button
              type="button"
              class="text-xs text-red-600 underline"
              [disabled]="disabled()"
              (click)="remove(file.id)"
            >
              Remove
            </button>
          </li>
        }
      </ul>
    </div>
  \`,
})
export class MultiFileUploadFieldComponent implements ControlValueAccessor {
  readonly inputId = input("");
  readonly images = input(false);
  readonly maxFiles = input<number | null>(null);

  private readonly http = inject(HttpClient);
  private readonly ids = signal<string[]>([]);
  private readonly names = signal<Record<string, string>>({});

  protected readonly uploading = signal(false);
  protected readonly disabled = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Files saved earlier are listed without a name because only their ids are loaded. */
  protected readonly files = computed(() =>
    this.ids().map((id) => ({ id, name: this.names()[id] ?? "Saved file" })),
  );

  private onChange: (value: string[]) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  writeValue(value: string[] | null): void {
    this.ids.set(value ?? []);
  }

  registerOnChange(fn: (value: string[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected remove(id: string): void {
    this.update(this.ids().filter((item) => item !== id));
  }

  protected onFilesSelected(event: Event): void {
    const target = event.target as HTMLInputElement;
    const selected = Array.from(target.files ?? []);
    target.value = "";
    if (selected.length === 0) {
      return;
    }

    const limit = this.maxFiles();
    if (limit !== null && this.ids().length + selected.length > limit) {
      this.error.set("You can attach at most " + limit + " files.");
      return;
    }

    this.error.set(null);
    this.uploading.set(true);
    from(selected)
      .pipe(
        concatMap((file) => {
          const formData = new FormData();
          formData.append("file", file);
          return this.http.post<StoredFile>(FILES_ENDPOINT, formData);
        }),
      )
      .subscribe({
        next: (stored) => {
          this.names.update((names) => ({ ...names, [stored.id]: stored.fileName }));
          this.update([...this.ids(), stored.id]);
        },
        error: (cause: unknown) => {
          this.error.set(getErrorMessage(cause));
          this.uploading.set(false);
        },
        complete: () => this.uploading.set(false),
      });
  }

  private update(ids: string[]): void {
    this.ids.set(ids);
    this.onChange(ids);
    this.onTouched();
  }
}
`;
}

const STORED_IMAGE = `import { HttpClient } from "@angular/common/http";
import { Component, effect, inject, input, signal } from "@angular/core";

/**
 * Shows an uploaded image. The files endpoint requires the signed-in user, which
 * a plain image URL cannot provide, so the image is loaded through HttpClient.
 */
@Component({
  selector: "app-stored-image",
  standalone: true,
  template: \`
    @if (url(); as source) {
      <img [src]="source" [alt]="alt()" class="h-full w-full object-cover" />
    } @else if (failed()) {
      <span class="text-xs text-zinc-500">Image unavailable</span>
    }
  \`,
})
export class StoredImageComponent {
  readonly fileId = input.required<string>();
  readonly alt = input("");

  private readonly http = inject(HttpClient);
  protected readonly url = signal<string | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    effect((onCleanup) => {
      let objectUrl: string | null = null;
      this.url.set(null);
      this.failed.set(false);
      const request = this.http
        .get("/api/v1/Files/" + this.fileId(), { responseType: "blob" })
        .subscribe({
          next: (blob) => {
            objectUrl = URL.createObjectURL(blob);
            this.url.set(objectUrl);
          },
          error: () => this.failed.set(true),
        });

      onCleanup(() => {
        request.unsubscribe();
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      });
    });
  }
}
`;

const STORED_FILE_LINK = `import { HttpClient } from "@angular/common/http";
import { Component, inject, input, signal } from "@angular/core";
import { fileNameFrom, saveFile } from "../utils/save-file";

/**
 * Downloads an uploaded file. The files endpoint requires the signed-in user,
 * which a plain link cannot provide, so the file is fetched through HttpClient.
 */
@Component({
  selector: "app-stored-file-link",
  standalone: true,
  template: \`
    <button
      type="button"
      class="text-sm text-zinc-900 underline disabled:opacity-60"
      [disabled]="loading()"
      (click)="download()"
    >
      {{ failed() ? "Download failed, try again" : label() }}
    </button>
  \`,
})
export class StoredFileLinkComponent {
  readonly fileId = input.required<string>();
  readonly label = input("Download");

  private readonly http = inject(HttpClient);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);

  protected download(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.http
      .get("/api/v1/Files/" + this.fileId(), { observe: "response", responseType: "blob" })
      .subscribe({
        next: ({ body, headers }) => {
          this.loading.set(false);
          if (body) {
            const fileName = fileNameFrom(headers.get("content-disposition"));
            saveFile(body, fileName ?? "file-" + this.fileId().slice(0, 8));
          }
        },
        error: () => {
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }
}
`;

const LOOKUP_SERVICE = `import { HttpClient } from "@angular/common/http";
import { Injectable, Signal, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, map, of } from "rxjs";
import type { LookupOption } from "../models/lookup.model";

interface LookupItem {
  id: string;
  displayName: string;
}

@Injectable({ providedIn: "root" })
export class LookupService {
  private readonly http = inject(HttpClient);

  /** Loads the options of a relationship. Call it from an injection context. */
  options(endpoint: string): Signal<LookupOption[]> {
    return toSignal(
      this.http.get<LookupItem[]>(endpoint).pipe(
        map((items) => items.map(({ id, displayName }) => ({ value: id, label: displayName }))),
        catchError((error: unknown) => {
          console.error("Unable to load options from " + endpoint, error);
          return of([]);
        }),
      ),
      { initialValue: [] },
    );
  }
}
`;

const DATE_TIME_INPUT = `/** Converts an API timestamp to the local format of a datetime-local input. */
export function toDateTimeInput(value: string | null): string | null {
  if (!value) {
    return null;
  }

  // The API stores UTC; timestamps without an offset are UTC as well.
  const hasOffset = /(?:Z|[+-]\\d{2}:\\d{2})$/i.test(value);
  const date = new Date(hasOffset ? value : value + "Z");
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** Converts the local value of a datetime-local input to a UTC timestamp. */
export function fromDateTimeInput(value: string | null): string | null {
  return value ? new Date(value).toISOString() : null;
}
`;
