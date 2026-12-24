/**
 * Bridge between the in-memory access token and code that cannot use the HTTP
 * interceptor. Written by the SignalR overlay and by the auth module.
 */
export const ANGULAR_ACCESS_TOKEN_PROVIDER = `import { InjectionToken } from "@angular/core";

/**
 * Reads the current access token. The token only ever lives in memory; the auth
 * module overrides this provider, and anonymous apps return null.
 */
export const ACCESS_TOKEN_PROVIDER = new InjectionToken<() => string | null>(
  "ACCESS_TOKEN_PROVIDER",
  { providedIn: "root", factory: () => () => null },
);
`;

export const ANGULAR_SIGNALR_SERVICE = `import { Injectable, inject } from "@angular/core";
import * as signalR from "@microsoft/signalr";
import { BehaviorSubject, type Observable } from "rxjs";
import { APP_CONFIG_TOKEN } from "../config/app-config.token";
import { ACCESS_TOKEN_PROVIDER } from "./access-token.provider";

@Injectable({ providedIn: "root" })
export class SignalRService {
  private readonly config = inject(APP_CONFIG_TOKEN);
  private readonly readAccessToken = inject(ACCESS_TOKEN_PROVIDER);
  private readonly isConnectedSubject = new BehaviorSubject<boolean>(false);
  private hubConnection: signalR.HubConnection | null = null;

  readonly isConnected$: Observable<boolean> = this.isConnectedSubject.asObservable();

  startConnection(hubPath = "/hubs/app"): void {
    const url = hubPath.startsWith("http") ? hubPath : \`\${this.config.apiUrl}\${hubPath}\`;
    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl(url, {
        accessTokenFactory: () => this.readAccessToken() ?? "",
        withCredentials: true,
      })
      .withAutomaticReconnect()
      .build();

    this.hubConnection
      .start()
      .then(() => this.isConnectedSubject.next(true))
      .catch((error: unknown) => {
        console.warn("SignalR connection error:", error);
      });
  }

  stopConnection(): void {
    if (this.hubConnection) {
      void this.hubConnection.stop();
      this.isConnectedSubject.next(false);
    }
  }
}
`;
