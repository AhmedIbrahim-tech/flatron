function getServerApiBaseUrl(): string {
  return (
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:5000"
  );
}

export class ServerApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Server API request failed with status ${status}.`);
    this.name = "ServerApiError";
    this.status = status;
  }
}

export async function serverApi<T>(path: string, init?: RequestInit): Promise<T> {
  const url = new URL(path, getServerApiBaseUrl());
  const response = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...init?.headers,
    },
    cache: init?.cache ?? "no-store",
  });

  if (!response.ok) {
    throw new ServerApiError(response.status);
  }

  return (await response.json()) as T;
}
