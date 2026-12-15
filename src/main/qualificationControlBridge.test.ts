import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  createQualificationControlBridge,
  qualificationControlPipePath,
  qualificationControlRequestAuthenticationInput,
  qualificationControlResponseAuthenticationInput
} from "./qualificationControlBridge";

class FakeSocket extends EventEmitter {
  destroyed = false;
  writes: string[] = [];
  timeout: { milliseconds: number; callback?: () => void } | null = null;

  setNoDelay() { return this; }
  setTimeout(milliseconds: number, callback?: () => void) {
    this.timeout = { milliseconds, callback };
    return this;
  }
  end(value?: string) {
    if (value !== undefined) this.writes.push(value);
    this.destroyed = true;
    this.emit("close");
    return this;
  }
  destroy() {
    if (this.destroyed) return this;
    this.destroyed = true;
    this.emit("close");
    return this;
  }
}

class FakeServer extends EventEmitter {
  maxConnections = 0;
  listen = vi.fn((_options: unknown, callback: () => void) => callback());
  close = vi.fn((callback?: (error?: Error) => void) => callback?.());
}

const rootProcessId = 321;
const pipeName = `walltouch-qualification-control-${"a".repeat(32)}`;
const traceSessionId = "12345678-1234-4234-8234-123456789abc";
const controlSecretHex = "11".repeat(32);
const inputSecretHex = "22".repeat(32);
const controlSecret = () => Buffer.from(controlSecretHex, "hex");
const inputSecret = () => Buffer.from(inputSecretHex, "hex");
const qualificationHardware = {
  id: "n100-wall",
  cpuModel: "Intel(R) N100",
  logicalProcessorCount: 4,
  osBuild: "Windows 11 26100",
  nativeResolution: { width: 1440, height: 2560 },
  windowsScalePercent: 100 as const
};
const sample = {
  themeId: "open-house" as const,
  decodedThemeBytes: 16 * 1024 * 1024,
  liveAudioNodeCount: 1,
  cacheBytes: 2 * 1024 * 1024,
  safetyCounters: {
    rendererCrashes: 0,
    unhandledRejections: 0,
    stuckPressedStates: 0,
    delayedAudioReplays: 0
  }
};

function signRequest(value: Record<string, unknown>, secretHex = controlSecretHex) {
  const unsigned = { ...value };
  const hmacSha256 = createHmac("sha256", Buffer.from(secretHex, "hex"))
    .update(qualificationControlRequestAuthenticationInput(unsigned))
    .digest("hex");
  return { ...unsigned, hmacSha256 };
}

function readyRequest(nonce = "33".repeat(32)) {
  return signRequest({ schemaVersion: 2, type: "ready", traceSessionId, rootProcessId, requestNonce: nonce });
}

function createHarness(overrides: Partial<Parameters<typeof createQualificationControlBridge>[0]> = {}) {
  const server = new FakeServer();
  let qpcTicks = 1_000_000;
  const callbacks = {
    ready: vi.fn(async (signal: AbortSignal) => { void signal; return qualificationHardware; }),
    setScene: vi.fn(async (themeId: string, motionLevel: string, signal: AbortSignal) => { void themeId; void motionLevel; void signal; }),
    samplePerformance: vi.fn(async (signal: AbortSignal) => { void signal; return sample; }),
    invalidateInput: vi.fn(async (signal: AbortSignal) => { void signal; })
  };
  const secret = controlSecret();
  const inputSecretBuffer = inputSecret();
  const bridge = createQualificationControlBridge({
    profile: "qualification",
    route: "qualification-input",
    rootProcessId,
    pipeName,
    traceSessionId,
    controlSecret: secret,
    inputAuthenticationSecret: inputSecretBuffer,
    sampleQpcTicks: () => qpcTicks++,
    ...callbacks,
    createServer: (handler) => {
      server.on("connection", handler);
      return server as never;
    },
    ...overrides
  });
  return { bridge, server, callbacks, secret, inputSecretBuffer };
}

async function request(server: FakeServer, value: unknown) {
  const socket = new FakeSocket();
  server.emit("connection", socket);
  socket.emit("data", Buffer.from(`${JSON.stringify(value)}\n`));
  await vi.waitFor(() => expect(socket.destroyed).toBe(true));
  return { socket, response: socket.writes.length === 0 ? undefined : JSON.parse(socket.writes.join("").trim()) };
}

function verifyResponse(response: Record<string, unknown>) {
  const { hmacSha256, ...unsigned } = response;
  expect(hmacSha256).toBe(createHmac("sha256", Buffer.from(controlSecretHex, "hex"))
    .update(qualificationControlResponseAuthenticationInput(unsigned))
    .digest("hex"));
}

describe("authenticated qualification control bridge", () => {
  it("fails before server allocation outside qualification-input or with invalid authority", async () => {
    const invalidCases = [
      { profile: "release" as const },
      { route: "qualification-touch" as const },
      { pipeName: "walltouch-qualification-control" },
      { traceSessionId: "not-a-uuid" },
      { controlSecret: Buffer.alloc(31) },
      { controlSecret: inputSecret() }
    ];
    for (const override of invalidCases) {
      const createServer = vi.fn();
      const { bridge } = createHarness({ ...override, createServer });
      await expect(bridge.start()).rejects.toThrow();
      expect(createServer).not.toHaveBeenCalled();
    }
  });

  it("listens only on the unpredictable caller-supplied pipe with non-world flags", async () => {
    const { bridge, server, inputSecretBuffer } = createHarness();
    await bridge.start();
    expect(inputSecretBuffer.equals(Buffer.alloc(32))).toBe(true);
    expect(server.maxConnections).toBe(1);
    expect(server.listen).toHaveBeenCalledWith({
      path: qualificationControlPipePath(pipeName),
      readableAll: false,
      writableAll: false
    }, expect.any(Function));
  });

  it("authenticates ready, validates N100 portrait hardware, and binds it into the response HMAC", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const result = await request(server, readyRequest());
    expect(callbacks.ready).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(result.response).toMatchObject({
      schemaVersion: 2,
      type: "ready",
      traceSessionId,
      rootProcessId,
      requestNonce: "33".repeat(32),
      profile: "qualification",
      interfaceVersion: 2,
      route: "qualification-input",
      qualificationHardware
    });
    verifyResponse(result.response);
    const changedHardware = { ...result.response, qualificationHardware: { ...qualificationHardware, windowsScalePercent: 125 } };
    expect(() => verifyResponse(changedHardware)).toThrow();
  });

  it.each([
    { ...qualificationHardware, cpuModel: "Intel Core i9" },
    { ...qualificationHardware, cpuModel: "Generic N100" },
    { ...qualificationHardware, nativeResolution: { width: 0, height: 2560 } },
    { ...qualificationHardware, nativeResolution: { width: 2560, height: 1440 } },
    { ...qualificationHardware, windowsScalePercent: 175 }
  ])("rejects unqualified or malformed hardware without readiness", async (hardware) => {
    const { bridge, server } = createHarness({ ready: vi.fn(async () => hardware as never) });
    await bridge.start();
    expect((await request(server, readyRequest())).socket.writes).toEqual([]);
  });

  it("zeros both dedicated secret buffers when startup fails", async () => {
    const { bridge, secret, inputSecretBuffer } = createHarness({ profile: "release" });
    await expect(bridge.start()).rejects.toThrow(/qualification profile/i);
    expect(secret.equals(Buffer.alloc(32))).toBe(true);
    expect(inputSecretBuffer.equals(Buffer.alloc(32))).toBe(true);
  });

  it("authenticates set-scene and passes a live AbortSignal to the callback", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const payload = signRequest({
      schemaVersion: 2,
      type: "set-scene",
      traceSessionId,
      rootProcessId,
      requestNonce: "44".repeat(32),
      themeId: "living-canopy",
      motionLevel: "cinematic"
    });
    const result = await request(server, payload);
    expect(callbacks.setScene).toHaveBeenCalledWith("living-canopy", "cinematic", expect.any(AbortSignal));
    expect(callbacks.setScene.mock.calls[0]?.[2].aborted).toBe(false);
    expect(result.response).toMatchObject({ type: "scene-applied", themeId: "living-canopy", motionLevel: "cinematic" });
    verifyResponse(result.response);
  });

  it("returns only authoritative QPC renderer evidence and safety counters from sample-performance", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const result = await request(server, signRequest({
      schemaVersion: 2,
      type: "sample-performance",
      traceSessionId,
      rootProcessId,
      requestNonce: "55".repeat(32)
    }));
    expect(callbacks.samplePerformance).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(result.response).toEqual(expect.objectContaining({
      schemaVersion: 2,
      type: "performance-sample",
      traceSessionId,
      rootProcessId,
      requestNonce: "55".repeat(32),
      qpcTicks: 1_000_000,
      renderer: {
        themeId: "open-house",
        decodedThemeBytes: 16 * 1024 * 1024,
        liveAudioNodeCount: 1,
        cacheBytes: 2 * 1024 * 1024
      },
      safetyCounters: sample.safetyCounters
    }));
    expect(JSON.stringify(result.response)).not.toMatch(/"report"|coordinate|leaseId|runNonce/i);
    verifyResponse(result.response);
  });

  it("authenticates invalidation and never exposes the control secret", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const result = await request(server, signRequest({
      schemaVersion: 2,
      type: "invalidate-input",
      traceSessionId,
      rootProcessId,
      requestNonce: "66".repeat(32)
    }));
    expect(callbacks.invalidateInput).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(result.response).toMatchObject({ type: "input-invalidated" });
    expect(JSON.stringify(result.response)).not.toContain(controlSecretHex);
    verifyResponse(result.response);
  });

  it("rejects replay, wrong secret, tampering, wrong session, wrong PID, invalid nonce, and unknown fields", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const accepted = readyRequest("77".repeat(32));
    await request(server, accepted);
    const tamperedType = { ...readyRequest("88".repeat(32)), type: "invalidate-input" };
    const wrongSecret = signRequest({ schemaVersion: 2, type: "ready", traceSessionId, rootProcessId, requestNonce: "99".repeat(32) }, inputSecretHex);
    const wrongPid = { ...readyRequest("aa".repeat(32)), rootProcessId: rootProcessId + 1 };
    const wrongSession = signRequest({ schemaVersion: 2, type: "ready", traceSessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", rootProcessId, requestNonce: "bb".repeat(32) });
    const invalidNonce = { ...readyRequest("cc".repeat(32)), requestNonce: "short" };
    const unknown = { ...readyRequest("dd".repeat(32)), coordinate: 10 };
    for (const payload of [accepted, tamperedType, wrongSecret, wrongPid, wrongSession, invalidNonce, unknown]) {
      expect((await request(server, payload)).socket.writes).toEqual([]);
    }
    expect(callbacks.ready).toHaveBeenCalledTimes(1);
    expect(callbacks.invalidateInput).not.toHaveBeenCalled();
  });

  it("aborts an in-flight callback on timeout, disconnect, and bridge close, with no late response", async () => {
    for (const reason of ["timeout", "disconnect", "close"] as const) {
      let release!: () => void;
      let observedSignal!: AbortSignal;
      const ready = vi.fn((signal: AbortSignal) => new Promise<typeof qualificationHardware>((resolve) => {
        observedSignal = signal;
        release = () => resolve(qualificationHardware);
      }));
      const { bridge, server } = createHarness({ ready });
      await bridge.start();
      const socket = new FakeSocket();
      const nonceByte = reason === "timeout" ? "d1" : reason === "disconnect" ? "d2" : "d3";
      server.emit("connection", socket);
      socket.emit("data", Buffer.from(`${JSON.stringify(readyRequest(nonceByte.repeat(32)))}\n`));
      await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
      if (reason === "timeout") socket.timeout?.callback?.();
      else if (reason === "disconnect") socket.destroy();
      else await bridge.close();
      expect(observedSignal.aborted).toBe(true);
      release();
      await Promise.resolve();
      await Promise.resolve();
      expect(socket.writes).toEqual([]);
      if (reason !== "close") await bridge.close();
    }
  });

  it("handles incremental strict UTF-8 and rejects CR, extra records, malformed UTF-8, and oversized records", async () => {
    const { bridge, server, callbacks } = createHarness();
    await bridge.start();
    const valid = `${JSON.stringify(readyRequest("e1".repeat(32)))}\n`;
    const incremental = new FakeSocket();
    server.emit("connection", incremental);
    for (const byte of Buffer.from(valid)) incremental.emit("data", Buffer.of(byte));
    await vi.waitFor(() => expect(incremental.writes).toHaveLength(1));

    for (const payload of [
      `${JSON.stringify(readyRequest("e2".repeat(32)))}\r\n`,
      `${JSON.stringify(readyRequest("e3".repeat(32)))}\n{}\n`,
      Buffer.from([0xc3, 0x28, 0x0a]),
      Buffer.concat([Buffer.alloc(4_097, 0x61), Buffer.of(0x0a)])
    ]) {
      const socket = new FakeSocket();
      server.emit("connection", socket);
      socket.emit("data", typeof payload === "string" ? Buffer.from(payload) : payload);
      await vi.waitFor(() => expect(socket.destroyed).toBe(true));
      expect(socket.writes).toEqual([]);
    }
    expect(callbacks.ready).toHaveBeenCalledTimes(1);
  });

  it("rejects response overflow and callback evidence with unknown or forbidden fields", async () => {
    const oversized = createHarness({ maximumResponseBytes: 1 });
    await oversized.bridge.start();
    expect((await request(oversized.server, readyRequest("f1".repeat(32)))).socket.writes).toEqual([]);

    const malformed = createHarness({ samplePerformance: vi.fn(async () => ({ ...sample, coordinate: 20 })) });
    await malformed.bridge.start();
    expect((await request(malformed.server, signRequest({
      schemaVersion: 2,
      type: "sample-performance",
      traceSessionId,
      rootProcessId,
      requestNonce: "f2".repeat(32)
    }))).socket.writes).toEqual([]);
  });

  it("zeros its owned secret buffer and destroys every active resource on close", async () => {
    const { bridge, server, secret, inputSecretBuffer } = createHarness();
    await bridge.start();
    const pending = new FakeSocket();
    server.emit("connection", pending);
    await bridge.close();
    expect(pending.destroyed).toBe(true);
    expect(server.close).toHaveBeenCalledOnce();
    expect(secret.equals(Buffer.alloc(32))).toBe(true);
    expect(inputSecretBuffer.equals(Buffer.alloc(32))).toBe(true);
    await expect(bridge.start()).rejects.toThrow(/closed/i);
  });
});
