import type { IncomingHttpHeaders } from "node:http";
import { request as nodeHttpsRequest } from "node:https";
import type { TLSSocket } from "node:tls";

const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BODY_BYTES = 1_048_576;

export interface HuePeerIdentity {
  readonly bridgeId: string;
  readonly address: string;
  readonly port: number;
  readonly certificateFingerprint256: string | null;
}

export interface HueTransport {
  request<T>(input: {
    readonly bridge: HuePeerIdentity;
    readonly method: "GET" | "POST" | "PUT";
    readonly path: string;
    readonly applicationKey?: string;
    readonly body?: unknown;
    readonly signal: AbortSignal;
  }): Promise<T>;
  openEventStream(input: {
    readonly bridge: HuePeerIdentity;
    readonly applicationKey: string;
    readonly signal: AbortSignal;
    readonly onEvent: (payload: unknown) => void;
  }): Promise<void>;
}

export interface HueHttpsRequest {
  readonly bridge: HuePeerIdentity;
  readonly url: URL;
  readonly method: "GET" | "POST" | "PUT";
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Uint8Array;
  readonly signal: AbortSignal;
}

export interface HueHttpsResponse {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly peerFingerprint256: string;
  readonly body: AsyncIterable<Uint8Array>;
}

export type HueHttpsPort = (input: HueHttpsRequest) => Promise<HueHttpsResponse>;

export interface BridgeScopedHueTransportOptions {
  readonly https?: HueHttpsPort;
  readonly requestTimeoutMs?: number;
  readonly maxBodyBytes?: number;
  readonly onTrust?: (peer: HuePeerIdentity) => void | Promise<void>;
}

type HueTransportErrorCode = "aborted" | "timeout" | "body-too-large" | "invalid-json" | "certificate-mismatch" | "untrusted-peer" | "invalid-path" | "http-error";

export class HueTransportError extends Error {
  constructor(
    readonly code: HueTransportErrorCode,
    message: string,
    readonly bridgeId?: string,
    readonly statusCode?: number
  ) {
    super(message);
    this.name = "HueTransportError";
  }
}

export class HueApiError extends Error {
  constructor(readonly errors: readonly unknown[]) {
    super("Hue bridge returned one or more API errors.");
    this.name = "HueApiError";
  }
}

/** CLIP v2 HTTPS transport with trust scoped to the supplied bridge identity. */
export class BridgeScopedHueTransport implements HueTransport {
  private readonly https: HueHttpsPort;
  private readonly requestTimeoutMs: number;
  private readonly maxBodyBytes: number;

  constructor(private readonly options: BridgeScopedHueTransportOptions = {}) {
    this.https = options.https ?? nodeHttpsPort;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  }

  async request<T>(input: {
    readonly bridge: HuePeerIdentity;
    readonly method: "GET" | "POST" | "PUT";
    readonly path: string;
    readonly applicationKey?: string;
    readonly body?: unknown;
    readonly signal: AbortSignal;
  }): Promise<T> {
    throwIfTransportAborted(input.signal, input.bridge.bridgeId);
    return this.withDeadline(input.bridge, input.signal, async (signal) => {
      const response = await this.https(this.httpsInput(input, signal, "application/json"));
      await this.verifyPeer(input.bridge, response.peerFingerprint256);
      const bytes = await readBoundedBody(response.body, this.maxBodyBytes, input.bridge.bridgeId);
      const payload = parseJsonBody(bytes, response.headers["content-type"], input.bridge.bridgeId);
      const hueErrors = errorsFrom(payload, input.path);
      if (hueErrors.length > 0) throw new HueApiError(hueErrors);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new HueTransportError("http-error", `Hue bridge returned HTTP ${response.statusCode}.`, input.bridge.bridgeId, response.statusCode);
      }
      return payload as T;
    });
  }

  async openEventStream(input: {
    readonly bridge: HuePeerIdentity;
    readonly applicationKey: string;
    readonly signal: AbortSignal;
    readonly onEvent: (payload: unknown) => void;
  }): Promise<void> {
    throwIfTransportAborted(input.signal, input.bridge.bridgeId);
    const linked = linkAbortSignal(input.signal);
    try {
      const response = await deadline(
        () => this.https(this.httpsInput({
          bridge: input.bridge,
          method: "GET",
          path: "/eventstream/clip/v2",
          applicationKey: input.applicationKey
        }, linked.controller.signal, "text/event-stream")),
        this.requestTimeoutMs,
        linked.controller,
        input.bridge.bridgeId
      );
      await this.verifyPeer(input.bridge, response.peerFingerprint256);
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new HueTransportError("http-error", `Hue event stream returned HTTP ${response.statusCode}.`, input.bridge.bridgeId, response.statusCode);
      }
      const contentType = headerValue(response.headers["content-type"]);
      if (!contentType.toLowerCase().includes("text/event-stream")) {
        throw new HueTransportError("invalid-json", "Hue event stream did not return text/event-stream.", input.bridge.bridgeId);
      }
      await parseEventStream(response.body, this.maxBodyBytes, input.bridge.bridgeId, input.onEvent, linked.controller.signal);
    } catch (error) {
      if (input.signal.aborted && !(error instanceof HueTransportError)) {
        throw new HueTransportError("aborted", "Hue event stream was aborted.", input.bridge.bridgeId);
      }
      throw error;
    } finally {
      linked.dispose();
    }
  }

  private httpsInput(
    input: {
      readonly bridge: HuePeerIdentity;
      readonly method: "GET" | "POST" | "PUT";
      readonly path: string;
      readonly applicationKey?: string;
      readonly body?: unknown;
    },
    signal: AbortSignal,
    accept: string
  ): HueHttpsRequest {
    const headers: Record<string, string> = { accept };
    if (input.applicationKey) headers["hue-application-key"] = input.applicationKey;
    const body = input.body === undefined ? undefined : Buffer.from(JSON.stringify(input.body), "utf8");
    if (body) headers["content-type"] = "application/json";
    return {
      bridge: input.bridge,
      url: bridgeUrl(input.bridge, input.path),
      method: input.method,
      headers,
      ...(body ? { body } : {}),
      signal
    };
  }

  private async verifyPeer(bridge: HuePeerIdentity, presentedFingerprint: string): Promise<void> {
    const presented = normalizeFingerprint(presentedFingerprint);
    if (!presented) throw new HueTransportError("certificate-mismatch", "Hue bridge did not present a certificate fingerprint.", bridge.bridgeId);
    if (bridge.certificateFingerprint256 !== null) {
      if (normalizeFingerprint(bridge.certificateFingerprint256) !== presented) {
        throw new HueTransportError("certificate-mismatch", "Hue bridge certificate fingerprint changed.", bridge.bridgeId);
      }
      return;
    }
    if (!this.options.onTrust) {
      throw new HueTransportError("untrusted-peer", "Hue bridge trust-on-first-use requires a persistence callback.", bridge.bridgeId);
    }
    await this.options.onTrust({ ...bridge, certificateFingerprint256: presentedFingerprint });
  }

  private async withDeadline<T>(bridge: HuePeerIdentity, signal: AbortSignal, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    throwIfTransportAborted(signal, bridge.bridgeId);
    const linked = linkAbortSignal(signal);
    try {
      return await deadline(() => operation(linked.controller.signal), this.requestTimeoutMs, linked.controller, bridge.bridgeId);
    } catch (error) {
      if (signal.aborted && !(error instanceof HueTransportError)) {
        throw new HueTransportError("aborted", "Hue request was aborted.", bridge.bridgeId);
      }
      throw error;
    } finally {
      linked.dispose();
    }
  }
}

const nodeHttpsPort: HueHttpsPort = (input) => new Promise<HueHttpsResponse>((resolve, reject) => {
  let completed = false;
  const request = nodeHttpsRequest(input.url, {
    method: input.method,
    headers: input.headers,
    signal: input.signal,
    agent: false,
    rejectUnauthorized: false
  }, (response) => {
    const socket = response.socket as TLSSocket;
    const fingerprint = socket.getPeerCertificate().fingerprint256 ?? "";
    completed = true;
    resolve({
      statusCode: response.statusCode ?? 0,
      headers: response.headers as IncomingHttpHeaders,
      peerFingerprint256: fingerprint,
      body: response
    });
  });
  request.once("error", reject);
  request.once("socket", (socket) => {
    const tlsSocket = socket as TLSSocket;
    const sendAfterTrustCheck = () => {
      if (completed || request.destroyed) return;
      const presented = tlsSocket.getPeerCertificate().fingerprint256 ?? "";
      const expected = input.bridge.certificateFingerprint256;
      if (expected !== null && normalizeFingerprint(expected) !== normalizeFingerprint(presented)) {
        request.destroy(new HueTransportError(
          "certificate-mismatch",
          "Hue bridge certificate fingerprint changed.",
          input.bridge.bridgeId
        ));
        return;
      }
      request.end(input.body);
    };
    if (tlsSocket.encrypted && !tlsSocket.connecting) sendAfterTrustCheck();
    else tlsSocket.once("secureConnect", sendAfterTrustCheck);
  });
});

function bridgeUrl(bridge: HuePeerIdentity, path: string): URL {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new HueTransportError("invalid-path", "Hue paths must be bridge-relative.", bridge.bridgeId);
  }
  const host = bridge.address.includes(":") && !bridge.address.startsWith("[") ? `[${bridge.address}]` : bridge.address;
  const base = new URL(`https://${host}:${bridge.port}/`);
  const url = new URL(path, base);
  if (url.origin !== base.origin) throw new HueTransportError("invalid-path", "Hue paths must remain on the selected bridge.", bridge.bridgeId);
  return url;
}

function deadline<T>(operation: () => Promise<T>, timeoutMs: number, controller: AbortController, bridgeId: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (controller.signal.aborted) {
      reject(new HueTransportError("aborted", "Hue request was aborted.", bridgeId));
      return;
    }
    const timer = setTimeout(() => {
      controller.abort();
      reject(new HueTransportError("timeout", "Hue request timed out.", bridgeId));
    }, Math.max(1, timeoutMs));
    try {
      operation().then(
        (value) => { clearTimeout(timer); resolve(value); },
        (error) => { clearTimeout(timer); reject(error); }
      );
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

function throwIfTransportAborted(signal: AbortSignal, bridgeId: string): void {
  if (signal.aborted) throw new HueTransportError("aborted", "Hue request was aborted.", bridgeId);
}

function linkAbortSignal(signal: AbortSignal): { controller: AbortController; dispose: () => void } {
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  if (signal.aborted) onAbort();
  else signal.addEventListener("abort", onAbort, { once: true });
  return { controller, dispose: () => signal.removeEventListener("abort", onAbort) };
}

async function readBoundedBody(body: AsyncIterable<Uint8Array>, maximum: number, bridgeId: string): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of body) {
    length += chunk.byteLength;
    if (length > maximum) throw new HueTransportError("body-too-large", "Hue response exceeded the configured body-size cap.", bridgeId);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), length);
}

function parseJsonBody(bytes: Uint8Array, contentType: string | readonly string[] | undefined, bridgeId: string): unknown {
  if (!headerValue(contentType).toLowerCase().match(/(?:application\/json|\+json)(?:\s*;|$)/)) {
    throw new HueTransportError("invalid-json", "Hue bridge returned a non-JSON response.", bridgeId);
  }
  try {
    return JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new HueTransportError("invalid-json", "Hue bridge returned malformed JSON.", bridgeId);
  }
}

function errorsFrom(payload: unknown, path: string): readonly unknown[] {
  if (isRecord(payload) && Array.isArray(payload.errors)) return payload.errors;
  if (path === "/api") return [];
  if (!Array.isArray(payload)) return [];
  return payload.flatMap((entry) => isRecord(entry) && entry.error !== undefined ? [entry.error] : []);
}

async function parseEventStream(
  body: AsyncIterable<Uint8Array>,
  maximumEventBytes: number,
  bridgeId: string,
  onEvent: (payload: unknown) => void,
  signal: AbortSignal
): Promise<void> {
  const decoder = new TextDecoder();
  let buffered = "";
  let dataLines: string[] = [];
  const dispatch = () => {
    if (dataLines.length === 0) return;
    const data = dataLines.join("\n");
    dataLines = [];
    try {
      onEvent(JSON.parse(data));
    } catch {
      throw new HueTransportError("invalid-json", "Hue event stream returned malformed JSON.", bridgeId);
    }
  };
  const consumeLine = (rawLine: string) => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line === "") {
      dispatch();
      return;
    }
    if (!line.startsWith("data:")) return;
    const value = line.slice(5).replace(/^ /, "");
    dataLines.push(value);
    if (Buffer.byteLength(dataLines.join("\n"), "utf8") > maximumEventBytes) {
      throw new HueTransportError("body-too-large", "Hue event exceeded the configured body-size cap.", bridgeId);
    }
  };

  for await (const chunk of body) {
    if (signal.aborted) throw new HueTransportError("aborted", "Hue event stream was aborted.", bridgeId);
    buffered += decoder.decode(chunk, { stream: true });
    let newline = buffered.indexOf("\n");
    while (newline >= 0) {
      consumeLine(buffered.slice(0, newline));
      buffered = buffered.slice(newline + 1);
      newline = buffered.indexOf("\n");
    }
    if (Buffer.byteLength(buffered, "utf8") > maximumEventBytes) {
      throw new HueTransportError("body-too-large", "Hue event exceeded the configured body-size cap.", bridgeId);
    }
  }
  buffered += decoder.decode();
  if (buffered) consumeLine(buffered);
  dispatch();
}

function normalizeFingerprint(value: string): string {
  return value.trim().toLowerCase().replace(/[^0-9a-f]/g, "");
}

function headerValue(value: string | readonly string[] | undefined): string {
  return typeof value === "string" ? value : value?.join(", ") ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
