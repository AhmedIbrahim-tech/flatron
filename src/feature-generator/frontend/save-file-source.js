/** Source of `shared/utils/save-file.ts`, used by the React and Angular controls. */
export const SAVE_FILE = `/** Reads the file name of a Content-Disposition header, when the API exposes it. */
export function fileNameFrom(disposition: string | null): string | null {
  const encoded = /filename\\*=UTF-8''([^;]+)/i.exec(disposition ?? "");
  if (encoded) {
    return decodeURIComponent(encoded[1]);
  }
  return /filename="?([^";]+)"?/i.exec(disposition ?? "")?.[1] ?? null;
}

/** Hands downloaded content to the browser's own download handling. */
export function saveFile(content: Blob, fileName: string): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
`;
