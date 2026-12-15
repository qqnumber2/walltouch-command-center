import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { robinhoodMcpEndpoint } from "../shared/robinhood";
import { RobinhoodMcpClient } from "./robinhoodMcpClient";
import {
  RobinhoodAuthorizationRequiredError,
  RobinhoodOAuthProvider
} from "./robinhoodOAuthProvider";
import type { RobinhoodLoopback, RobinhoodLoopbackSession, RobinhoodSession, RobinhoodSessionFactory } from "./robinhoodService";
import type { RobinhoodTokenStorePort } from "./robinhoodTokenStore";

export const robinhoodOAuthCallbackPath = "/robinhood/callback" as const;

export interface SdkRobinhoodSessionFactoryOptions {
  readonly tokenStore: RobinhoodTokenStorePort;
  readonly request?: typeof fetch;
  readonly now?: () => Date;
}

export class SdkRobinhoodSessionFactory implements RobinhoodSessionFactory {
  constructor(private readonly options: SdkRobinhoodSessionFactoryOptions) {}

  create(sessionOptions: Parameters<RobinhoodSessionFactory["create"]>[0]): RobinhoodSession {
    return new SdkRobinhoodSession({ ...this.options, ...sessionOptions });
  }
}

interface SdkRobinhoodSessionOptions extends SdkRobinhoodSessionFactoryOptions {
  readonly interactive: boolean;
  readonly redirectUri: string | null;
  readonly openExternal: (url: string) => Promise<void>;
}

class SdkRobinhoodSession implements RobinhoodSession {
  private readonly provider: RobinhoodOAuthProvider;
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;

  constructor(private readonly options: SdkRobinhoodSessionOptions) {
    this.provider = new RobinhoodOAuthProvider({
      store: options.tokenStore,
      redirectUri: options.redirectUri,
      interactive: options.interactive,
      openExternal: options.openExternal,
      ...(options.now === undefined ? {} : { now: options.now })
    });
  }

  async connect(signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw new Error("cancelled");
    if (!this.client || !this.transport) this.buildClient();
    try {
      await this.client!.connect(this.transport!, { signal });
    } catch (error) {
      if (error instanceof UnauthorizedError || error instanceof RobinhoodAuthorizationRequiredError) {
        throw new RobinhoodAuthorizationRequiredError();
      }
      throw error;
    }
  }

  async finishAuthorization(callback: URL, signal: AbortSignal): Promise<void> {
    if (signal.aborted || !this.transport || !this.provider.callbackIsValid(callback)) {
      throw new RobinhoodAuthorizationRequiredError();
    }
    const code = callback.searchParams.get("code");
    if (!code || callback.searchParams.has("error")) throw new RobinhoodAuthorizationRequiredError();
    await this.transport.finishAuth(code);
    await this.client?.close().catch(() => undefined);
    this.client = null;
    this.transport = null;
  }

  async loadPortfolio(signal: AbortSignal) {
    if (!this.client || signal.aborted) throw new Error("Robinhood MCP session is unavailable");
    return new RobinhoodMcpClient({
      listTools: () => this.client!.listTools(undefined, { signal }),
      callTool: (request) => this.client!.callTool(request, undefined, { signal })
    }, this.options.now).loadPortfolio();
  }

  async close(): Promise<void> {
    const client = this.client;
    const transport = this.transport;
    this.client = null;
    this.transport = null;
    if (client) await client.close().catch(() => undefined);
    else if (transport) await transport.close().catch(() => undefined);
  }

  private buildClient(): void {
    this.client = new Client({ name: "WallTouch", version: "0.4.6" });
    this.transport = new StreamableHTTPClientTransport(new URL(robinhoodMcpEndpoint), {
      authProvider: this.provider,
      ...(this.options.request === undefined ? {} : { fetch: this.options.request })
    });
  }
}

export function createNodeRobinhoodOAuthLoopback(): RobinhoodLoopback {
  return {
    bind: () => new Promise<RobinhoodLoopbackSession>((resolve, reject) => {
      let resolveCallback!: (url: URL) => void;
      const callback = new Promise<URL>((resolveUrl) => { resolveCallback = resolveUrl; });
      let accepted = false;
      const server = createServer((request, response) => {
        const address = server.address();
        if (!address || typeof address === "string") {
          response.writeHead(503).end("Robinhood callback listener is unavailable.");
          return;
        }
        const origin = `http://127.0.0.1:${address.port}`;
        let url: URL;
        try { url = new URL(request.url ?? "", origin); } catch {
          response.writeHead(400).end("Invalid Robinhood callback.");
          return;
        }
        if (url.pathname !== robinhoodOAuthCallbackPath || accepted) {
          response.writeHead(404).end("Not found.");
          return;
        }
        accepted = true;
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Robinhood connected</title><p>You can return to WallTouch.</p>");
        resolveCallback(url);
      });
      const close = (): Promise<void> => new Promise((resolveClose) => {
        if (!server.listening) return resolveClose();
        server.close(() => resolveClose());
      });
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const address = server.address() as AddressInfo;
        resolve({
          redirectUri: `http://127.0.0.1:${address.port}${robinhoodOAuthCallbackPath}`,
          callback,
          close
        });
      });
    })
  };
}
