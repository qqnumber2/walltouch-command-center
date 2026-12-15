import { describe, expect, it, vi } from "vitest";
import {
  BridgeScopedHueTransport,
  HueApiError,
  type HueHttpsPort,
  type HueHttpsResponse,
  type HuePeerIdentity
} from "./hueTransport";

const BRIDGE_A: HuePeerIdentity = {
  bridgeId: "001788fffe111111",
  address: "192.168.1.20",
  port: 443,
  certificateFingerprint256: "AA:11"
};

describe("BridgeScopedHueTransport", () => {
  it("times out a request and aborts only that bridge-scoped operation", async () => {
    vi.useFakeTimers();
    try {
      let operationSignal: AbortSignal | undefined;
      const https: HueHttpsPort = ({ signal }) => {
        operationSignal = signal;
        return new Promise(() => undefined);
      };
      const transport = new BridgeScopedHueTransport({ https, requestTimeoutMs: 25 });

      const pending = transport.request({ bridge: BRIDGE_A, method: "GET", path: "/clip/v2/resource", signal: new AbortController().signal });
      const rejection = expect(pending).rejects.toMatchObject({ code: "timeout" });
      await vi.advanceTimersByTimeAsync(25);

      await rejection;
      expect(operationSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not start HTTPS I/O for a pre-aborted request", async () => {
    const https = vi.fn<HueHttpsPort>();
    const controller = new AbortController();
    controller.abort();
    const transport = new BridgeScopedHueTransport({ https });

    await expect(transport.request({ bridge: BRIDGE_A, method: "GET", path: "/clip/v2/resource", signal: controller.signal }))
      .rejects.toMatchObject({ code: "aborted" });
    expect(https).not.toHaveBeenCalled();
  });

  it("rejects a JSON response as soon as its configured body-size cap is exceeded", async () => {
    const transport = new BridgeScopedHueTransport({
      https: responsePort({ chunks: ["{\"data\":", "[1,2,3]}"], fingerprint: "AA:11" }),
      maxBodyBytes: 10
    });

    await expect(transport.request({ bridge: BRIDGE_A, method: "GET", path: "/clip/v2/resource", signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: "body-too-large" });
  });

  it("rejects a successful non-JSON response rather than treating it as Hue data", async () => {
    const transport = new BridgeScopedHueTransport({
      https: responsePort({ chunks: ["bridge ready"], fingerprint: "AA:11", contentType: "text/plain" })
    });

    await expect(transport.request({ bridge: BRIDGE_A, method: "GET", path: "/api/config", signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: "invalid-json" });
  });

  it("surfaces non-empty Hue errors envelopes with their structured errors", async () => {
    const errors = [{ description: "resource not available" }];
    const transport = new BridgeScopedHueTransport({
      https: responsePort({ chunks: [JSON.stringify({ errors, data: [] })], fingerprint: "AA:11" })
    });

    const pending = transport.request({ bridge: BRIDGE_A, method: "GET", path: "/clip/v2/resource", signal: new AbortController().signal });
    await expect(pending).rejects.toBeInstanceOf(HueApiError);
    await expect(pending).rejects.toMatchObject({ errors });
  });

  it("rejects a certificate fingerprint mismatch for one bridge without changing another bridge's trust", async () => {
    const bridgeB: HuePeerIdentity = {
      bridgeId: "001788fffe222222",
      address: "192.168.1.21",
      port: 443,
      certificateFingerprint256: "BB:22"
    };
    const https: HueHttpsPort = async ({ url }) => syntheticResponse({
      chunks: ["{\"data\":[]}"],
      fingerprint: url.hostname === "192.168.1.20" ? "CC:33" : "BB:22"
    });
    const transport = new BridgeScopedHueTransport({ https });

    await expect(transport.request({ bridge: BRIDGE_A, method: "GET", path: "/clip/v2/resource", signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: "certificate-mismatch", bridgeId: BRIDGE_A.bridgeId });
    await expect(transport.request({ bridge: bridgeB, method: "GET", path: "/clip/v2/resource", signal: new AbortController().signal }))
      .resolves.toEqual({ data: [] });
  });

  it("binds a trust-on-first-use fingerprint to the discovered bridge ID", async () => {
    const trusted: HuePeerIdentity[] = [];
    const unpinned: HuePeerIdentity = { ...BRIDGE_A, certificateFingerprint256: null };
    const transport = new BridgeScopedHueTransport({
      https: responsePort({ chunks: ["{\"success\":true}"], fingerprint: "DD:44" }),
      onTrust: (peer) => { trusted.push(peer); }
    });

    await expect(transport.request({ bridge: unpinned, method: "POST", path: "/api", body: {}, signal: new AbortController().signal }))
      .resolves.toEqual({ success: true });
    expect(trusted).toEqual([{ ...unpinned, certificateFingerprint256: "DD:44" }]);
  });

  it("parses SSE JSON events when fields and UTF-8 input are split across chunks", async () => {
    const onEvent = vi.fn();
    const https: HueHttpsPort = vi.fn(async () => syntheticResponse({
      chunks: [
        "event: update\nda",
        "ta: [{\"type\":\"update\",\"data\":[{\"id\":\"light-1\",\"name\":\"Caf",
        new Uint8Array([0xc3]),
        new Uint8Array([0xa9]),
        "\"}]}]\n\n"
      ],
      fingerprint: "AA:11",
      contentType: "text/event-stream"
    }));
    const transport = new BridgeScopedHueTransport({ https });

    await transport.openEventStream({
      bridge: BRIDGE_A,
      applicationKey: "test-application-key",
      signal: new AbortController().signal,
      onEvent
    });

    expect(onEvent).toHaveBeenCalledWith([{ type: "update", data: [{ id: "light-1", name: "Café" }] }]);
  });

  it("does not start HTTPS I/O for a pre-aborted event stream", async () => {
    const https = vi.fn<HueHttpsPort>();
    const controller = new AbortController();
    controller.abort();
    const transport = new BridgeScopedHueTransport({ https });

    await expect(transport.openEventStream({
      bridge: BRIDGE_A,
      applicationKey: "test-application-key",
      signal: controller.signal,
      onEvent: vi.fn()
    })).rejects.toMatchObject({ code: "aborted" });
    expect(https).not.toHaveBeenCalled();
  });
});

function responsePort(input: SyntheticResponseInput): HueHttpsPort {
  return async () => syntheticResponse(input);
}

interface SyntheticResponseInput {
  readonly chunks: readonly (string | Uint8Array)[];
  readonly fingerprint: string;
  readonly contentType?: string;
  readonly statusCode?: number;
}

function syntheticResponse(input: SyntheticResponseInput): HueHttpsResponse {
  return {
    statusCode: input.statusCode ?? 200,
    headers: { "content-type": input.contentType ?? "application/json" },
    peerFingerprint256: input.fingerprint,
    body: chunks(input.chunks)
  };
}

async function* chunks(values: readonly (string | Uint8Array)[]): AsyncIterable<Uint8Array> {
  for (const value of values) yield typeof value === "string" ? new TextEncoder().encode(value) : value;
}
