import { readFileSync } from 'node:fs';
import path from 'node:path';
import { templatesRoot } from '../../../utils/filesystem.js';
import { getFrontendFilePath } from '../../../utils/project-paths.js';
import { usesFetchClient } from '../../feature-profile.js';
import { frontendSourceName } from '../emit-language.js';
import { SAVE_FILE } from '../save-file-source.js';

/**
 * Plan the shared, reusable React form controls used by generated feature
 * modules. Every file is written only when it does not already exist so that
 * user customizations survive regeneration.
 *
 * @param {object} [config]
 * @returns {{ relativePath: string, contents: string, writeMode: 'ifMissing' }[]}
 */
export function planSharedReactControls(config = {}) {
  const formsBase = (...segments) =>
    getFrontendFilePath(config, 'src', 'shared', 'components', 'forms', ...segments);
  const componentsBase = (...segments) =>
    getFrontendFilePath(config, 'src', 'shared', 'components', ...segments);
  const typesBase = (...segments) =>
    getFrontendFilePath(config, 'src', 'shared', 'types', ...segments);

  const hooksBase = (...segments) =>
    getFrontendFilePath(config, 'src', 'shared', 'hooks', ...segments);

  return [
    [typesBase('stored-file.types.ts'), STORED_FILE_TYPES],
    [typesBase('lookup.types.ts'), LOOKUP_TYPES],
    [componentsBase('StoredImage.tsx'), STORED_IMAGE],
    [componentsBase('StoredFileLink.tsx'), renderStoredFileLink(usesFetchClient(config))],
    [getFrontendFilePath(config, 'src', 'shared', 'utils', 'save-file.ts'), SAVE_FILE],
    [hooksBase('use-confirm-dialog.tsx'), readConfirmDialogHook()],
    [hooksBase('use-lookup-options.ts'), USE_LOOKUP_OPTIONS],
    [hooksBase('use-file-upload.ts'), USE_FILE_UPLOAD],
    [formsBase('EnumSelect.tsx'), ENUM_SELECT],
    [formsBase('DateTimeField.tsx'), DATE_TIME_FIELD],
    [formsBase('LookupSelect.tsx'), LOOKUP_SELECT],
    [formsBase('MultiLookupSelect.tsx'), MULTI_LOOKUP_SELECT],
    [formsBase('FileUploadField.tsx'), renderUploadField('FileUploadField')],
    [formsBase('ImageUploadField.tsx'), renderUploadField('ImageUploadField')],
  ].map(([relativePath, contents]) => ({
    relativePath: frontendSourceName(config, relativePath),
    contents,
    writeMode: 'ifMissing',
  }));
}

/**
 * The scaffold ships this hook, but projects created by earlier versions do not
 * have it yet, so features bring it along from the same template.
 */
function readConfirmDialogHook() {
  return readFileSync(
    path.join(
      templatesRoot(),
      'frontend/react/common/src/shared/hooks/use-confirm-dialog.tsx',
    ),
    'utf8',
  );
}

const STORED_FILE_TYPES = `export type StoredFileDto = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
};
`;

const STORED_IMAGE = `"use client";

import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/api-client";

type StoredImageProps = {
  fileId: string;
  alt?: string;
  className?: string;
};

type LoadedImage = {
  fileId: string;
  url: string | null;
};

/**
 * Shows an uploaded image. The files endpoint requires the signed-in user, which
 * a plain image URL cannot provide, so the image is loaded through the API client.
 */
export function StoredImage({ fileId, alt = "", className }: StoredImageProps) {
  const [loaded, setLoaded] = useState<LoadedImage | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiClient
      .get<Blob>("/api/v1/Files/" + fileId, { responseType: "blob" })
      .then((response) => {
        if (active) {
          objectUrl = URL.createObjectURL(response.data);
          setLoaded({ fileId, url: objectUrl });
        }
      })
      .catch(() => {
        if (active) {
          setLoaded({ fileId, url: null });
        }
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileId]);

  const image = loaded?.fileId === fileId ? loaded : null;
  if (!image?.url) {
    return (
      <span className="text-xs text-zinc-500">
        {image ? "Image unavailable" : "Loading..."}
      </span>
    );
  }
  return <img src={image.url} alt={alt} className={className} />;
}
`;

/**
 * @param {boolean} usesFetch
 */
function renderStoredFileLink(usesFetch) {
  const disposition = usesFetch
    ? 'response.headers.get("content-disposition")'
    : 'String(response.headers["content-disposition"] ?? "")';
  return `"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api/api-client";
import { fileNameFrom, saveFile } from "@/shared/utils/save-file";

type StoredFileLinkProps = {
  fileId: string;
  label?: string;
};

/**
 * Downloads an uploaded file. The files endpoint requires the signed-in user,
 * which a plain link cannot provide, so the file is fetched through the API client.
 */
export function StoredFileLink({ fileId, label = "Download" }: StoredFileLinkProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const download = async () => {
    setIsLoading(true);
    setFailed(false);
    try {
      const response = await apiClient.get<Blob>("/api/v1/Files/" + fileId, {
        responseType: "blob",
      });
      const fileName = fileNameFrom(${disposition});
      saveFile(response.data, fileName ?? "file-" + fileId.slice(0, 8));
    } catch {
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <button
      type="button"
      className="text-sm text-zinc-900 underline disabled:opacity-60"
      disabled={isLoading}
      onClick={() => void download()}
    >
      {failed ? "Download failed, try again" : label}
    </button>
  );
}
`;
}

const LOOKUP_TYPES = `export type LookupOption = {
  id: string;
  displayName: string;
};
`;

const USE_LOOKUP_OPTIONS = `"use client";

import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/api-client";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { LookupOption } from "@/shared/types/lookup.types";

type LookupState = {
  endpoint: string | null;
  options: LookupOption[];
  error: string | null;
};

const emptyState: LookupState = { endpoint: null, options: [], error: null };

/** Loads the options behind a lookup endpoint, reloading when it changes. */
export function useLookupOptions(endpoint: string) {
  const [state, setState] = useState<LookupState>(emptyState);

  useEffect(() => {
    let active = true;
    apiClient
      .get<LookupOption[]>(endpoint)
      .then((response) => {
        if (active) {
          setState({ endpoint, options: response.data, error: null });
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setState({ endpoint, options: [], error: getErrorMessage(cause) });
        }
      });

    return () => {
      active = false;
    };
  }, [endpoint]);

  const isLoading = state.endpoint !== endpoint;
  const { options, error } = isLoading ? emptyState : state;
  return { options, error, isLoading };
}
`;

const USE_FILE_UPLOAD = `"use client";

import { useState } from "react";
import { apiClient } from "@/lib/api/api-client";
import { getErrorMessage } from "@/shared/utils/get-error-message";
import type { StoredFileDto } from "@/shared/types/stored-file.types";

type UseFileUploadOptions = {
  ids: string[];
  onChange: (ids: string[]) => void;
  multiple: boolean;
  maxFiles?: number;
  maxSizeBytes?: number;
};

async function uploadFile(file: File): Promise<StoredFileDto> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await apiClient.post<StoredFileDto>("/api/v1/Files", formData);
  return response.data;
}

/**
 * Uploads files and keeps the selected ids in sync with the form. Files that
 * were saved earlier are listed by id because their details are not loaded.
 */
export function useFileUpload({
  ids,
  onChange,
  multiple,
  maxFiles,
  maxSizeBytes,
}: UseFileUploadOptions) {
  const [uploaded, setUploaded] = useState<StoredFileDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const upload = async (selected: File[]) => {
    if (selected.length === 0) {
      return;
    }

    const oversized = selected.find((file) => maxSizeBytes && file.size > maxSizeBytes);
    if (oversized) {
      setError(oversized.name + " exceeds the maximum file size.");
      return;
    }
    if (multiple && maxFiles && ids.length + selected.length > maxFiles) {
      setError("You can attach at most " + maxFiles + " files.");
      return;
    }

    setError(null);
    setIsUploading(true);
    try {
      const files: StoredFileDto[] = [];
      for (const file of selected) {
        files.push(await uploadFile(file));
      }
      const newIds = files.map((file) => file.id);
      setUploaded((current) => [...current, ...files]);
      onChange(multiple ? [...ids, ...newIds] : newIds.slice(0, 1));
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setIsUploading(false);
    }
  };

  const remove = (id: string) => onChange(ids.filter((item) => item !== id));

  const entries = ids.map((id) => ({
    id,
    file: uploaded.find((item) => item.id === id) ?? null,
  }));

  return { entries, error, isUploading, upload, remove };
}
`;

const ENUM_SELECT = `"use client";

type EnumSelectOption = {
  value: number;
  label: string;
};

type EnumSelectProps = {
  value: number | null;
  onChange: (value: number | null) => void;
  options: readonly EnumSelectOption[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
};

export function EnumSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  id,
  disabled,
}: EnumSelectProps) {
  return (
    <select
      id={id}
      disabled={disabled}
      value={value ?? ""}
      onChange={(event) =>
        onChange(event.target.value === "" ? null : Number(event.target.value))
      }
      className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
`;

const DATE_TIME_FIELD = `"use client";

type DateTimeFieldProps = {
  /** ISO 8601 timestamp. */
  value: string | null;
  onChange: (value: string | null) => void;
  id?: string;
  disabled?: boolean;
};

/** Converts an API timestamp to the local format of a datetime-local input. */
function toInputValue(value: string | null) {
  if (!value) {
    return "";
  }

  // The API stores UTC; timestamps without an offset are UTC as well.
  const hasOffset = /(?:Z|[+-]\\d{2}:\\d{2})$/i.test(value);
  const date = new Date(hasOffset || !value.includes("T") ? value : value + "Z");
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function DateTimeField({ value, onChange, id, disabled }: DateTimeFieldProps) {
  return (
    <input
      id={id}
      type="datetime-local"
      disabled={disabled}
      className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-zinc-900"
      value={toInputValue(value)}
      onChange={(event) =>
        onChange(event.target.value ? new Date(event.target.value).toISOString() : null)
      }
    />
  );
}
`;

const LOOKUP_SELECT = `"use client";

import { useLookupOptions } from "@/shared/hooks/use-lookup-options";

type LookupSelectProps = {
  value: string | null;
  onChange: (value: string | null) => void;
  endpoint: string;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
};

export function LookupSelect({
  value,
  onChange,
  endpoint,
  placeholder = "Select...",
  id,
  disabled,
}: LookupSelectProps) {
  const { options, error, isLoading } = useLookupOptions(endpoint);

  return (
    <div className="flex flex-col gap-1">
      <select
        id={id}
        disabled={disabled || isLoading}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
      >
        <option value="">{isLoading ? "Loading..." : placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.displayName}
          </option>
        ))}
      </select>
      {error ? (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
`;

const MULTI_LOOKUP_SELECT = `"use client";

import { useLookupOptions } from "@/shared/hooks/use-lookup-options";

type MultiLookupSelectProps = {
  value: string[];
  onChange: (value: string[]) => void;
  endpoint: string;
  disabled?: boolean;
};

export function MultiLookupSelect({
  value,
  onChange,
  endpoint,
  disabled,
}: MultiLookupSelectProps) {
  const { options, error, isLoading } = useLookupOptions(endpoint);

  const toggle = (id: string) => {
    if (value.includes(id)) {
      onChange(value.filter((item) => item !== id));
    } else {
      onChange([...value, id]);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {isLoading ? <p className="text-xs text-zinc-500">Loading...</p> : null}
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const checked = value.includes(option.id);
          return (
            <label
              key={option.id}
              className={
                checked
                  ? "flex cursor-pointer items-center gap-2 rounded-md border border-zinc-900 bg-zinc-900 px-3 py-1.5 text-sm text-white"
                  : "flex cursor-pointer items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-800"
              }
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(option.id)}
              />
              {option.displayName}
            </label>
          );
        })}
      </div>
      {error ? (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
`;

/**
 * File and image uploads share their behaviour and only differ in how the
 * selected files are listed.
 *
 * @param {'FileUploadField' | 'ImageUploadField'} name
 */
function renderUploadField(name) {
  const isImage = name === 'ImageUploadField';
  const list = isImage
    ? `        <div className="flex flex-wrap gap-3">
          {entries.map(({ id, file }) => (
            <div key={id} className="flex flex-col items-center gap-1">
              <StoredImage
                fileId={id}
                alt={file?.fileName}
                className="h-20 w-20 rounded-md border border-zinc-200 object-cover"
              />
              <button
                type="button"
                className="text-xs text-red-600 underline"
                onClick={() => remove(id)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>`
    : `        <ul className="flex flex-col gap-1">
          {entries.map(({ id, file }) => (
            <li
              key={id}
              className="flex items-center justify-between rounded-md border border-zinc-200 px-3 py-1.5 text-sm text-zinc-800"
            >
              <StoredFileLink fileId={id} label={file?.fileName ?? "Saved file"} />
              <button
                type="button"
                className="text-xs text-red-600 underline"
                onClick={() => remove(id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>`;

  return `"use client";

${
    isImage
      ? 'import { StoredImage } from "@/shared/components/StoredImage";'
      : 'import { StoredFileLink } from "@/shared/components/StoredFileLink";'
  }
import { useFileUpload } from "@/shared/hooks/use-file-upload";

type BaseUploadProps = {
  accept?: string;
  maxFiles?: number;
  maxSizeBytes?: number;
  disabled?: boolean;
};

type SingleUploadProps = BaseUploadProps & {
  multiple?: false;
  value: string | null;
  onChange: (value: string | null) => void;
};

type MultiUploadProps = BaseUploadProps & {
  multiple: true;
  value: string[];
  onChange: (value: string[]) => void;
};

type ${name}Props = SingleUploadProps | MultiUploadProps;

function selectedIds(props: ${name}Props) {
  if (props.multiple) {
    return props.value;
  }
  return props.value ? [props.value] : [];
}

export function ${name}(props: ${name}Props) {
  const { accept${isImage ? ' = "image/*"' : ''}, maxFiles, maxSizeBytes, disabled } = props;
  const { entries, error, isUploading, upload, remove } = useFileUpload({
    ids: selectedIds(props),
    multiple: props.multiple === true,
    maxFiles,
    maxSizeBytes,
    onChange: (ids) => {
      if (props.multiple) {
        props.onChange(ids);
      } else {
        props.onChange(ids[0] ?? null);
      }
    },
  });

  return (
    <div className="flex flex-col gap-2">
      <input
        type="file"
        accept={accept}
        multiple={props.multiple}
        disabled={disabled || isUploading}
        onChange={(event) => {
          void upload(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
        className="block text-sm text-zinc-700 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-sm file:text-white"
      />
      {isUploading ? (
        <p className="text-xs text-zinc-500">Uploading...</p>
      ) : null}
      {entries.length > 0 ? (
${list}
      ) : null}
      {error ? (
        <p className="text-xs text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
`;
}
