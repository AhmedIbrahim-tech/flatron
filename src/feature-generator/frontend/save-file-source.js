export const SAVE_FILE = `export function fileNameFrom(disposition: string | null): string | null {
  const encoded = /filename\\*=UTF-8''([^;]+)/i.exec(disposition ?? "");
  if (encoded) {
    return decodeURIComponent(encoded[1]);
  }
  return /filename="?([^";]+)"?/i.exec(disposition ?? "")?.[1] ?? null;
}

export function saveFile(content: Blob, fileName: string): void {
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
`;
