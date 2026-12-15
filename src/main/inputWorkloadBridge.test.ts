import { describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  InputWorkloadBridge,
  InputWorkloadPipeSession,
  registerInputWorkloadIpcHandlers,
  type InputWorkloadWindowSnapshot
} from "./inputWorkloadBridge";
import type { InputWorkloadInvalidationReason } from "../shared/inputWorkloadContracts";

const request = {
  cssRect: { x: 100, y: 200, width: 400, height: 300 },
  viewportCssSize: { width: 1000, height: 800 },
  displayId: 9,
  scaleFactor: 1.25,
  devicePixelRatio: 1.25,
  layoutVersion: 3
};

describe("InputWorkloadBridge", () => {
  it("mutually authenticates the server and driver before releasing one active-contact plan", async () => {
    const { bridge } = harness();
    bridge.registerTarget(42, request);
    const writes: string[] = [];
    const session = new InputWorkloadPipeSession(bridge, (line) => writes.push(line), { maxLineBytes: 4096 });
    const clientNonce = "123e4567-e89b-42d3-a456-000000000099";

    session.receive(`${JSON.stringify({
      type: "challenge",
      executableSha256: "a".repeat(64),
      clientNonce
    })}\n`);

    const challenge = JSON.parse(writes[0] ?? "null") as {
      status: string;
      leaseId: string;
      runNonce: string;
      expiresAtMs: number;
      traceSessionId: string;
      rootProcessId: number;
      serverNonce: string;
      driverExecutableSha256: string;
      serverHmacSha256: string;
    };
    expect(challenge).toMatchObject({
      status: "challenge",
      traceSessionId: "01234567-89ab-4cde-8fab-0123456789ab",
      rootProcessId: 4242
    });
    expect(challenge).not.toHaveProperty("target");
    expect(challenge.serverHmacSha256).toBe(authenticationHmac("server", challenge, clientNonce));

    session.receive(`${JSON.stringify({
      type: "claim",
      leaseId: challenge.leaseId,
      runNonce: challenge.runNonce,
      clientNonce,
      serverNonce: challenge.serverNonce,
      authenticationHmacSha256: authenticationHmac("driver", challenge, clientNonce)
    })}\n`);
    expect(JSON.parse(writes[1] ?? "null")).toEqual({
      status: "claimed",
      leaseId: challenge.leaseId,
      runNonce: challenge.runNonce,
      expiresAtMs: challenge.expiresAtMs
    });

    session.receive(`${JSON.stringify({
      type: "action",
      leaseId: challenge.leaseId,
      runNonce: challenge.runNonce,
      sequenceId: 1,
      action: "swipe-right"
    })}\n`);
    bridge.armAction(42, { leaseId: challenge.leaseId, sequenceId: 1 });
    await waitForMicrotask();
    expect(JSON.parse(writes[2] ?? "null")).toEqual({
      status: "armed",
      sequenceId: 1,
      contact: { startX: 1313, endX: 1437, y: 2438 }
    });
  });

  it("rejects a forged server-bound driver HMAC and invalidates the lease", () => {
    const { bridge } = harness();
    bridge.registerTarget(42, request);
    const writes: string[] = [];
    const session = new InputWorkloadPipeSession(bridge, (line) => writes.push(line));
    const clientNonce = "123e4567-e89b-42d3-a456-000000000099";
    session.receive(`${JSON.stringify({ type: "challenge", executableSha256: "a".repeat(64), clientNonce })}\n`);
    const challenge = JSON.parse(writes[0] ?? "null");
    expect(() => session.receive(`${JSON.stringify({
      type: "claim", leaseId: challenge.leaseId, runNonce: challenge.runNonce,
      clientNonce, serverNonce: challenge.serverNonce, authenticationHmacSha256: "0".repeat(64)
    })}\n`)).toThrow(/authentication/i);
    expect(bridge.hasActiveLease()).toBe(false);
  });
  it("rejects untrusted senders, nonqualification profiles, and inactive routes", () => {
    const { bridge, snapshot } = harness();
    expect(() => bridge.registerTarget(41, request)).toThrow("trusted shell");
    expect(() => harness({ profile: "release" }).bridge.registerTarget(42, request)).toThrow("qualification");
    mutableSnapshot(snapshot).activeRoute = "settings";
    expect(() => bridge.registerTarget(42, request)).toThrow("route");
  });

  it.each([1, 1.25, 1.5])("maps CSS corners through content DIP and Electron conversion at scale %s", async (scaleFactor) => {
    const { bridge, snapshot, dipToScreenPoint } = harness();
    mutableSnapshot(snapshot).display.scaleFactor = scaleFactor;
    mutableSnapshot(snapshot).devicePixelRatio = scaleFactor;
    const result = bridge.registerTarget(42, { ...request, scaleFactor, devicePixelRatio: scaleFactor });
    expect(result).not.toHaveProperty("physicalRect");
    const claimed = authenticateDriver(bridge);
    expect(await armContact(bridge, claimed, "tap")).toEqual({ startX: 1375, endX: 1375, y: 2438 });
    expect(claimed).toMatchObject({ leaseId: result.leaseId });
    expect(dipToScreenPoint).toHaveBeenCalledWith({ x: 125, y: 250 });
    expect(dipToScreenPoint).toHaveBeenCalledWith({ x: 625, y: 625 });
  });

  it("supports nonzero display origins and rejects malformed or out-of-authority geometry", () => {
    const { bridge } = harness();
    for (const candidate of [
      { ...request, cssRect: { ...request.cssRect, x: -1 } },
      { ...request, cssRect: { x: 900, y: 700, width: 200, height: 200 } },
      { ...request, viewportCssSize: { width: 999, height: 800 } },
      { ...request, displayId: 10 },
      { ...request, layoutVersion: 2 },
      { ...request, scaleFactor: 1.5 },
      { ...request, devicePixelRatio: 1.2601 }
    ]) expect(() => bridge.registerTarget(42, candidate)).toThrow();
  });

  it("preserves Electron's deterministic rounding for fractional CSS corners", async () => {
    const { bridge, dipToScreenPoint } = harness();
    bridge.registerTarget(42, { ...request, cssRect: { x: 100.4, y: 200.4, width: 399.2, height: 299.2 } });
    expect(dipToScreenPoint).toHaveBeenCalledWith({ x: 125.5, y: 250.5 });
    const claimed = authenticateDriver(bridge);
    expect(await armContact(bridge, claimed, "tap")).toEqual({ startX: 1376, endX: 1376, y: 2438 });
  });

  it("rejects reversed converted corners and conversions outside display or content bounds", () => {
    const reversed = harness({ dipToScreenPoint: ({ x, y }) => ({ x: -x, y }) });
    expect(() => reversed.bridge.registerTarget(42, request)).toThrow("corner");
    const outside = harness({ dipToScreenPoint: ({ x, y }) => x === 125 || x === 625 ? ({ x: x + 10000, y }) : ({ x, y }) });
    expect(() => outside.bridge.registerTarget(42, request)).toThrow("bounds");
  });

  it("replaces leases, authenticates one driver claim, and acknowledges only current monotonic actions", () => {
    const { bridge, sent } = harness();
    const first = bridge.registerTarget(42, request);
    const second = bridge.registerTarget(42, request);
    expect(first.leaseId).not.toBe(second.leaseId);
    expect(() => bridge.beginDriverChallenge({ executableSha256: "b".repeat(64), clientNonce: "123e4567-e89b-42d3-a456-000000000099" })).toThrow("driver");
    const claim = authenticateDriver(bridge);
    expect(() => bridge.beginDriverChallenge({ executableSha256: "a".repeat(64), clientNonce: "123e4567-e89b-42d3-a456-000000000098" })).toThrow();
    void bridge.beginAction({ leaseId: claim.leaseId, runNonce: claim.runNonce, sequenceId: 1, action: "tap" });
    bridge.armAction(42, { leaseId: claim.leaseId, sequenceId: 1 });
    bridge.acknowledge(42, { leaseId: claim.leaseId, sequenceId: 1, rendererEventTimestampMs: 10, visualStateVersion: 1 });
    expect(sent).toContainEqual({ status: "action", leaseId: claim.leaseId, sequenceId: 1, action: "tap" });
    expect(() => bridge.acknowledge(42, { leaseId: claim.leaseId, sequenceId: 1, rendererEventTimestampMs: 11, visualStateVersion: 2 })).toThrow();
    expect(bridge.acknowledgements()).toEqual([{ leaseId: claim.leaseId, sequenceId: 1, rendererEventTimestampMs: 10, visualStateVersion: 1 }]);
    expect(JSON.stringify(bridge.acknowledgements())).not.toMatch(/left|right|top|bottom|screen|physical/i);
  });

  it("does not arm or acknowledge an action until the exact trusted callback-return signal arrives", async () => {
    const { bridge } = harness();
    bridge.registerTarget(42, request);
    const claim = authenticateDriver(bridge);
    let armed = false;
    const pendingArm = bridge.beginAction({ leaseId: claim.leaseId, runNonce: claim.runNonce, sequenceId: 1, action: "tap" })
      .then(() => { armed = true; });
    await Promise.resolve();
    expect(armed).toBe(false);
    expect(() => bridge.acknowledge(42, { leaseId: claim.leaseId, sequenceId: 1, rendererEventTimestampMs: 10, visualStateVersion: 1 })).toThrow("armed");

    const fresh = harness();
    fresh.bridge.registerTarget(42, request);
    const freshClaim = authenticateDriver(fresh.bridge);
    const freshArm = fresh.bridge.beginAction({ leaseId: freshClaim.leaseId, runNonce: freshClaim.runNonce, sequenceId: 1, action: "tap" });
    fresh.bridge.armAction(42, { leaseId: freshClaim.leaseId, sequenceId: 1 });
    await expect(freshArm).resolves.toEqual({ startX: 1375, endX: 1375, y: 2438 });
    expect(() => fresh.bridge.armAction(42, { leaseId: freshClaim.leaseId, sequenceId: 1 })).toThrow("Duplicate");
    void pendingArm.catch(() => undefined);
  });

  it.each([
    "completed", "layout-change", "display-change", "dpi-change", "viewport-change", "navigation",
    "blur", "visibility-loss", "lock", "suspend", "renderer-teardown", "pipe-disconnect", "snapshot-mismatch", "unsubscribe"
  ] as const)("clears all sensitive lease state on %s", (reason) => {
    const { bridge, cancelled } = harness();
    bridge.registerTarget(42, request);
    authenticateDriver(bridge);
    bridge.invalidate(reason);
    expect(bridge.hasActiveLease()).toBe(false);
    expect(cancelled).toHaveBeenCalledWith(reason);
    expect(() => authenticateDriver(bridge)).toThrow();
  });

  it("notifies each pipe-lifecycle subscriber once and supports idempotent teardown", () => {
    const { bridge } = harness();
    const listener = vi.fn();
    const unsubscribe = bridge.onInvalidated(listener);
    bridge.registerTarget(42, request);
    bridge.invalidate("lock");
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith("lock");
    unsubscribe();
    unsubscribe();
    bridge.registerTarget(42, request);
    bridge.invalidate("suspend");
    expect(listener).toHaveBeenCalledOnce();
  });

  it("invalidates when the live snapshot changes or the lease expires", () => {
    let now = 100;
    const { bridge, snapshot } = harness({ now: () => now, leaseDurationMs: 50 });
    bridge.registerTarget(42, request);
    mutableSnapshot(snapshot).focused = false;
    expect(bridge.validateSnapshot()).toBe(false);
    mutableSnapshot(snapshot).focused = true;
    bridge.registerTarget(42, request);
    now = 151;
    expect(bridge.hasActiveLease()).toBe(false);
  });

  it("defers pipe action and completion responses until renderer arming and acknowledgement, then exports only QPC marks", async () => {
    const { bridge, cancelled } = harness();
    bridge.registerTarget(42, request);
    const writes: string[] = [];
    const session = new InputWorkloadPipeSession(bridge, (line) => writes.push(line), { maxLineBytes: 1024 });
    const claimed = authenticateSession(session, writes);
    expect(claimed).toMatchObject({ status: "claimed" });
    expect(claimed).not.toHaveProperty("target");
    const { leaseId, runNonce } = claimed as { leaseId: string; runNonce: string };
    session.receive(`${JSON.stringify({ type: "action", leaseId, runNonce, sequenceId: 1, action: "tap" })}\n`);
    expect(writes).toHaveLength(2);
    bridge.armAction(42, { leaseId, sequenceId: 1 });
    await waitForMicrotask();
    expect(JSON.parse(writes[2] ?? "null")).toEqual({
      status: "armed", sequenceId: 1, contact: { startX: 1375, endX: 1375, y: 2438 }
    });
    session.receive(`${JSON.stringify({ type: "complete", leaseId, runNonce })}\n`);
    expect(writes).toHaveLength(3);
    bridge.acknowledge(42, { leaseId, sequenceId: 1, rendererEventTimestampMs: 10, visualStateVersion: 1 });
    await waitForMicrotask();
    const completion = JSON.parse(writes[3] ?? "null");
    expect(completion).toMatchObject({
      status: "completed",
      marks: {
        schemaVersion: 2,
        qualificationPid: 4242,
        clock: { domain: "qpc", frequencyHz: 10_000_000, traceSessionId: "01234567-89ab-4cde-8fab-0123456789ab" },
        acknowledgements: [{ sequenceId: 1, acknowledgedQpcTicks: 1_000_001, visualStateVersion: 1 }]
      }
    });
    expect(completion.marks.acknowledgements[0].acknowledgementIdSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(completion.marks)).not.toMatch(/"(?:runNonce|leaseId|left|right|top|bottom|rendererEventTimestampMs)"\s*:/i);
    session.disconnect();
    expect(cancelled).not.toHaveBeenCalled();

    const disconnected = harness();
    disconnected.bridge.registerTarget(42, request);
    const disconnectWrites: string[] = [];
    const disconnectSession = new InputWorkloadPipeSession(disconnected.bridge, (line) => disconnectWrites.push(line));
    authenticateSession(disconnectSession, disconnectWrites);
    disconnectSession.disconnect();
    expect(disconnected.cancelled).toHaveBeenCalledWith("pipe-disconnect");

    const another = harness();
    another.bridge.registerTarget(42, request);
    const bounded = new InputWorkloadPipeSession(another.bridge, vi.fn(), { maxLineBytes: 256 });
    expect(() => bounded.receive("x".repeat(257))).toThrow("limit");
    expect(another.bridge.hasActiveLease()).toBe(false);
  });

  it("registers exact IPC envelopes only in qualification and fails closed on malformed current-sender traffic", () => {
    const { bridge } = harness();
    type IpcTestHandler = (event: { sender: { id: number } }, ...args: unknown[]) => unknown;
    const handlers = new Map<string, IpcTestHandler>();
    const listeners = new Map<string, IpcTestHandler>();
    const ipc = {
      handle: vi.fn((channel: string, handler: IpcTestHandler) => handlers.set(channel, handler)),
      on: vi.fn((channel: string, handler: IpcTestHandler) => listeners.set(channel, handler))
    };
    registerInputWorkloadIpcHandlers(ipc as never, bridge);
    expect([...handlers.keys()].sort()).toEqual(["qualification-input:acknowledge", "qualification-input:register-target"]);
    expect([...listeners.keys()].sort()).toEqual(["qualification-input:armed", "qualification-input:unsubscribe"]);
    const event = { sender: { id: 42 } };
    const registered = handlers.get("qualification-input:register-target")?.(event, request) as { leaseId: string };
    expect(registered.leaseId).toMatch(/^[a-f0-9-]{36}$/);
    expect(() => listeners.get("qualification-input:unsubscribe")?.(event, { extra: true })).toThrow();
    expect(bridge.hasActiveLease()).toBe(false);

    const release = harness({ profile: "release" }).bridge;
    const releaseIpc = { handle: vi.fn(), on: vi.fn() };
    expect(() => registerInputWorkloadIpcHandlers(releaseIpc as never, release)).toThrow("qualification");
    expect(releaseIpc.handle).not.toHaveBeenCalled();
    expect(releaseIpc.on).not.toHaveBeenCalled();
  });
});

interface DependencyOverrides {
  snapshot?: InputWorkloadWindowSnapshot;
  sent?: unknown[];
  cancelled?: (reason: InputWorkloadInvalidationReason) => void;
  dipToScreenPoint?: (point: { x: number; y: number }) => { x: number; y: number };
  profile?: "legacy" | "qualification" | "release";
  now?: () => number;
  leaseDurationMs?: number;
  qpcTicks?: () => number;
}

function harness(overrides: DependencyOverrides = {}) {
  const snapshot = baseSnapshot();
  const sent: unknown[] = [];
  const cancelled = vi.fn<(reason: InputWorkloadInvalidationReason) => void>();
  const dipToScreenPoint = vi.fn(({ x, y }: { x: number; y: number }) => ({ x: Math.round(x + 1000), y: Math.round(y + 2000) }));
  const dependencies = createDependencies({ snapshot, sent, cancelled, dipToScreenPoint, ...overrides });
  return { bridge: new InputWorkloadBridge(dependencies), snapshot, sent, cancelled, dipToScreenPoint };
}

function createDependencies(overrides: DependencyOverrides = {}) {
  const snapshot = overrides.snapshot ?? baseSnapshot();
  return {
    profile: overrides.profile ?? "qualification",
    trustedShellId: () => 42,
    snapshot: () => structuredClone(snapshot),
    dipToScreenPoint: overrides.dipToScreenPoint ?? ((point) => point),
    sendState: (state: unknown) => overrides.sent?.push(state),
    cancelInjection: overrides.cancelled ?? vi.fn<(reason: InputWorkloadInvalidationReason) => void>(),
    authenticationSecret: Buffer.from("c".repeat(64), "hex"),
    authenticateDriver: (identity: { executableSha256: string; authenticationToken: string }) => identity.executableSha256 === "a".repeat(64)
      && identity.authenticationToken === "c".repeat(64),
    now: overrides.now ?? (() => 100),
    randomUuid: sequenceUuid(),
    leaseDurationMs: overrides.leaseDurationMs,
    qualificationPid: 4242,
    qpcClock: {
      domain: "qpc" as const,
      frequencyHz: 10_000_000,
      traceSessionId: "01234567-89ab-4cde-8fab-0123456789ab",
      sampleTicks: overrides.qpcTicks ?? monotonicTicks()
    },
    correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 }
  };
}

function baseSnapshot(): InputWorkloadWindowSnapshot {
  return {
    webContentsId: 42,
    activeRoute: "qualification-input",
    contentBounds: { x: 0, y: 0, width: 1250, height: 1000 },
    viewportCssSize: { width: 1000, height: 800 },
    display: { id: 9, scaleFactor: 1.25, bounds: { x: -500, y: -500, width: 3000, height: 3000 } },
    devicePixelRatio: 1.25,
    layoutVersion: 3,
    visible: true,
    focused: true
  };
}

function sequenceUuid() {
  let value = 0;
  return () => `123e4567-e89b-42d3-a456-${String(++value).padStart(12, "0")}`;
}

function authenticateDriver(bridge: InputWorkloadBridge) {
  const clientNonce = "123e4567-e89b-42d3-a456-000000000099";
  const challenge = bridge.beginDriverChallenge({ executableSha256: "a".repeat(64), clientNonce });
  return bridge.claimDriver({
    leaseId: challenge.leaseId,
    runNonce: challenge.runNonce,
    clientNonce,
    serverNonce: challenge.serverNonce,
    authenticationHmacSha256: authenticationHmac("driver", challenge, clientNonce)
  });
}

function authenticateSession(session: InputWorkloadPipeSession, writes: string[]) {
  const clientNonce = "123e4567-e89b-42d3-a456-000000000099";
  session.receive(`${JSON.stringify({ type: "challenge", executableSha256: "a".repeat(64), clientNonce })}\n`);
  const challenge = JSON.parse(writes.at(-1) ?? "null");
  session.receive(`${JSON.stringify({
    type: "claim",
    leaseId: challenge.leaseId,
    runNonce: challenge.runNonce,
    clientNonce,
    serverNonce: challenge.serverNonce,
    authenticationHmacSha256: authenticationHmac("driver", challenge, clientNonce)
  })}\n`);
  return JSON.parse(writes.at(-1) ?? "null") as Record<string, unknown>;
}

async function armContact(
  bridge: InputWorkloadBridge,
  claim: ReturnType<InputWorkloadBridge["claimDriver"]>,
  action: "tap" | "swipe-right" | "swipe-left"
) {
  const pending = bridge.beginAction({ leaseId: claim.leaseId, runNonce: claim.runNonce, sequenceId: 1, action });
  bridge.armAction(42, { leaseId: claim.leaseId, sequenceId: 1 });
  return pending;
}

function authenticationHmac(
  role: "server" | "driver",
  challenge: {
    traceSessionId: string;
    rootProcessId: number;
    leaseId: string;
    runNonce: string;
    expiresAtMs: number;
    serverNonce: string;
    driverExecutableSha256: string;
  },
  clientNonce: string
) {
  return createHmac("sha256", Buffer.from("c".repeat(64), "hex"))
    .update([
      `walltouch-input-${role}-v1`,
      `traceSessionId=${challenge.traceSessionId}`,
      `rootProcessId=${challenge.rootProcessId}`,
      `leaseId=${challenge.leaseId}`,
      `runNonce=${challenge.runNonce}`,
      `expiresAtMs=${challenge.expiresAtMs}`,
      `clientNonce=${clientNonce}`,
      `serverNonce=${challenge.serverNonce}`,
      `driverExecutableSha256=${challenge.driverExecutableSha256}`
    ].join("\n"))
    .digest("hex");
}

function monotonicTicks() {
  let ticks = 1_000_000;
  return () => ++ticks;
}

async function waitForMicrotask(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function mutableSnapshot(snapshot: InputWorkloadWindowSnapshot): {
  activeRoute: string;
  devicePixelRatio: number;
  focused: boolean;
  display: { scaleFactor: number };
} {
  return snapshot as unknown as {
    activeRoute: string;
    devicePixelRatio: number;
    focused: boolean;
    display: { scaleFactor: number };
  };
}
