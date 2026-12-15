import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer as createNetServer, type Server, type Socket } from "node:net";
import { TextDecoder } from "node:util";
import { z } from "zod";
import type { InterfaceBuildProfile } from "../shared/buildProfile";
import type { QualificationRoute } from "../shared/qualificationContracts";
import { visualThemeIdSchema, type VisualThemeId } from "../shared/themeContracts";

export const qualificationControlMaximumRequestBytes = 4_096;
export const qualificationControlMaximumResponseBytes = 64 * 1_024;
export const qualificationControlMaximumReplayEntries = 300_000;

const rootProcessIdSchema = z.number().int().positive().safe();
const positiveSafeIntegerSchema = z.number().int().positive().safe();
const nonNegativeSafeIntegerSchema = z.number().int().nonnegative().safe();
const motionLevelSchema = z.enum(["still", "cinematic"]);
const lowercaseHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const lowercaseUuidSchema = z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
const boundedCanonicalTextSchema = z.string().min(1).max(512).refine(
  (value) => [...value].every((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127),
  "Canonical text cannot contain control characters."
);
const pipeNameSchema = z.string().regex(/^walltouch-qualification-control-[a-f0-9]{32,64}$/);

const qualificationHardwareSchema = z.strictObject({
  id: boundedCanonicalTextSchema,
  cpuModel: boundedCanonicalTextSchema,
  logicalProcessorCount: positiveSafeIntegerSchema,
  osBuild: boundedCanonicalTextSchema,
  nativeResolution: z.strictObject({ width: positiveSafeIntegerSchema, height: positiveSafeIntegerSchema }),
  windowsScalePercent: z.union([z.literal(100), z.literal(125), z.literal(150)])
}).superRefine((hardware, context) => {
  if (!/\bIntel\b/i.test(hardware.cpuModel) || !/\bN100\b/i.test(hardware.cpuModel)) context.addIssue({ code: "custom", message: "Qualification CPU must be an Intel N100." });
  if (hardware.nativeResolution.height <= hardware.nativeResolution.width) context.addIssue({ code: "custom", message: "Qualification native resolution must be portrait." });
});

const safetyCountersSchema = z.strictObject({
  rendererCrashes: nonNegativeSafeIntegerSchema,
  unhandledRejections: nonNegativeSafeIntegerSchema,
  stuckPressedStates: nonNegativeSafeIntegerSchema,
  delayedAudioReplays: nonNegativeSafeIntegerSchema
});
const performanceSampleSchema = z.strictObject({
  themeId: visualThemeIdSchema,
  decodedThemeBytes: nonNegativeSafeIntegerSchema,
  liveAudioNodeCount: nonNegativeSafeIntegerSchema,
  cacheBytes: nonNegativeSafeIntegerSchema,
  safetyCounters: safetyCountersSchema
});

const requestBase = {
  schemaVersion: z.literal(2),
  traceSessionId: lowercaseUuidSchema,
  rootProcessId: rootProcessIdSchema,
  requestNonce: lowercaseHashSchema
};
const readyRequestSchema = z.strictObject({ ...requestBase, type: z.literal("ready") });
const setSceneRequestSchema = z.strictObject({ ...requestBase, type: z.literal("set-scene"), themeId: visualThemeIdSchema, motionLevel: motionLevelSchema });
const samplePerformanceRequestSchema = z.strictObject({ ...requestBase, type: z.literal("sample-performance") });
const invalidateInputRequestSchema = z.strictObject({ ...requestBase, type: z.literal("invalidate-input") });
const unsignedRequestSchema = z.discriminatedUnion("type", [readyRequestSchema, setSceneRequestSchema, samplePerformanceRequestSchema, invalidateInputRequestSchema]);
const authenticatedRequestSchema = z.discriminatedUnion("type", [
  readyRequestSchema.extend({ hmacSha256: lowercaseHashSchema }),
  setSceneRequestSchema.extend({ hmacSha256: lowercaseHashSchema }),
  samplePerformanceRequestSchema.extend({ hmacSha256: lowercaseHashSchema }),
  invalidateInputRequestSchema.extend({ hmacSha256: lowercaseHashSchema })
]);

const responseBase = {
  schemaVersion: z.literal(2),
  traceSessionId: lowercaseUuidSchema,
  rootProcessId: rootProcessIdSchema,
  requestNonce: lowercaseHashSchema
};
const readyResponseSchema = z.strictObject({
  ...responseBase,
  type: z.literal("ready"),
  profile: z.literal("qualification"),
  interfaceVersion: z.literal(2),
  route: z.literal("qualification-input"),
  qualificationHardware: qualificationHardwareSchema
});
const sceneAppliedResponseSchema = z.strictObject({
  ...responseBase,
  type: z.literal("scene-applied"),
  themeId: visualThemeIdSchema,
  motionLevel: motionLevelSchema
});
const performanceSampleResponseSchema = z.strictObject({
  ...responseBase,
  type: z.literal("performance-sample"),
  qpcTicks: positiveSafeIntegerSchema,
  renderer: performanceSampleSchema.omit({ safetyCounters: true }),
  safetyCounters: safetyCountersSchema
});
const inputInvalidatedResponseSchema = z.strictObject({ ...responseBase, type: z.literal("input-invalidated") });
const unsignedResponseSchema = z.discriminatedUnion("type", [readyResponseSchema, sceneAppliedResponseSchema, performanceSampleResponseSchema, inputInvalidatedResponseSchema]);

type UnsignedRequest = z.infer<typeof unsignedRequestSchema>;
type UnsignedResponse = z.infer<typeof unsignedResponseSchema>;
export type QualificationControlMotionLevel = z.infer<typeof motionLevelSchema>;
export type QualificationHardwareEvidence = z.infer<typeof qualificationHardwareSchema>;
export type QualificationRendererPerformanceSample = z.infer<typeof performanceSampleSchema>;

export function qualificationControlPipePath(pipeName: string): string {
  return "\\\\.\\pipe\\" + pipeNameSchema.parse(pipeName);
}

function authenticationLines(kind: "request" | "response", value: UnsignedRequest | UnsignedResponse): string[] {
  return [
    `walltouch-qualification-control-${kind}-v2`,
    `traceSessionId=${value.traceSessionId}`,
    `rootProcessId=${value.rootProcessId}`,
    `requestNonce=${value.requestNonce}`,
    `type=${value.type}`
  ];
}

export function qualificationControlRequestAuthenticationInput(value: unknown): string {
  const request = unsignedRequestSchema.parse(value);
  const lines = authenticationLines("request", request);
  if (request.type === "set-scene") lines.push(`themeId=${request.themeId}`, `motionLevel=${request.motionLevel}`);
  return `${lines.join("\n")}\n`;
}

export function qualificationControlResponseAuthenticationInput(value: unknown): string {
  const response = unsignedResponseSchema.parse(value);
  const lines = authenticationLines("response", response);
  switch (response.type) {
    case "ready":
      lines.push(
        `profile=${response.profile}`,
        `interfaceVersion=${response.interfaceVersion}`,
        `route=${response.route}`,
        `hardware.id=${response.qualificationHardware.id}`,
        `hardware.cpuModel=${response.qualificationHardware.cpuModel}`,
        `hardware.logicalProcessorCount=${response.qualificationHardware.logicalProcessorCount}`,
        `hardware.osBuild=${response.qualificationHardware.osBuild}`,
        `hardware.nativeWidth=${response.qualificationHardware.nativeResolution.width}`,
        `hardware.nativeHeight=${response.qualificationHardware.nativeResolution.height}`,
        `hardware.windowsScalePercent=${response.qualificationHardware.windowsScalePercent}`
      );
      break;
    case "scene-applied":
      lines.push(`themeId=${response.themeId}`, `motionLevel=${response.motionLevel}`);
      break;
    case "performance-sample":
      lines.push(
        `qpcTicks=${response.qpcTicks}`,
        `renderer.themeId=${response.renderer.themeId}`,
        `renderer.decodedThemeBytes=${response.renderer.decodedThemeBytes}`,
        `renderer.liveAudioNodeCount=${response.renderer.liveAudioNodeCount}`,
        `renderer.cacheBytes=${response.renderer.cacheBytes}`,
        `safety.rendererCrashes=${response.safetyCounters.rendererCrashes}`,
        `safety.unhandledRejections=${response.safetyCounters.unhandledRejections}`,
        `safety.stuckPressedStates=${response.safetyCounters.stuckPressedStates}`,
        `safety.delayedAudioReplays=${response.safetyCounters.delayedAudioReplays}`
      );
      break;
    case "input-invalidated":
      break;
  }
  return `${lines.join("\n")}\n`;
}

export interface QualificationControlBridge {
  start(): Promise<void>;
  close(): Promise<void>;
}

export interface QualificationControlBridgeOptions {
  profile: InterfaceBuildProfile;
  route: QualificationRoute | null;
  rootProcessId: number;
  pipeName: string;
  traceSessionId: string;
  controlSecret: Buffer;
  inputAuthenticationSecret: Buffer;
  sampleQpcTicks: () => number;
  ready: (signal: AbortSignal) => QualificationHardwareEvidence | Promise<QualificationHardwareEvidence>;
  setScene: (themeId: VisualThemeId, motionLevel: QualificationControlMotionLevel, signal: AbortSignal) => void | Promise<void>;
  samplePerformance: (signal: AbortSignal) => QualificationRendererPerformanceSample | Promise<QualificationRendererPerformanceSample>;
  invalidateInput: (signal: AbortSignal) => void | Promise<void>;
  createServer?: (handler: (socket: Socket) => void) => Server;
  requestTimeoutMs?: number;
  maximumRequestBytes?: number;
  maximumResponseBytes?: number;
}

function positiveBound(value: number | undefined, fallback: number, label: string): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved <= 0 || resolved > fallback) throw new Error(`${label} must be a positive safe integer no larger than its protocol bound.`);
  return resolved;
}

function assertLive(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Qualification control request was cancelled.");
}

export function createQualificationControlBridge(options: QualificationControlBridgeOptions): QualificationControlBridge {
  const sockets = new Map<Socket, AbortController>();
  const usedNonces = new Set<string>();
  let server: Server | null = null;
  let activeSocket: Socket | null = null;
  let closed = false;

  function zeroSecretBuffers(): void {
    if (Buffer.isBuffer(options.controlSecret)) options.controlSecret.fill(0);
    if (Buffer.isBuffer(options.inputAuthenticationSecret)) options.inputAuthenticationSecret.fill(0);
  }

  function authenticateRequest(value: unknown): UnsignedRequest {
    const authenticated = authenticatedRequestSchema.parse(value);
    const { hmacSha256, ...unsignedValue } = authenticated;
    const unsigned = unsignedRequestSchema.parse(unsignedValue);
    if (unsigned.traceSessionId !== options.traceSessionId) throw new Error("Trace session identity mismatch.");
    if (unsigned.rootProcessId !== options.rootProcessId) throw new Error("Root process identity mismatch.");
    const expected = createHmac("sha256", options.controlSecret).update(qualificationControlRequestAuthenticationInput(unsigned)).digest();
    const supplied = Buffer.from(hmacSha256, "hex");
    const authenticationMatches = (() => {
      try { return supplied.byteLength === expected.byteLength && timingSafeEqual(supplied, expected); }
      finally { expected.fill(0); supplied.fill(0); }
    })();
    if (!authenticationMatches) throw new Error("Qualification control authentication failed.");
    if (usedNonces.has(unsigned.requestNonce)) throw new Error("Qualification control request nonce was replayed.");
    if (usedNonces.size >= qualificationControlMaximumReplayEntries) throw new Error("Qualification control replay cache is exhausted.");
    usedNonces.add(unsigned.requestNonce);
    return unsigned;
  }

  function authenticateResponse(response: UnsignedResponse): Record<string, unknown> {
    const unsigned = unsignedResponseSchema.parse(response);
    const hmacSha256 = createHmac("sha256", options.controlSecret).update(qualificationControlResponseAuthenticationInput(unsigned)).digest("hex");
    return { ...unsigned, hmacSha256 };
  }

  async function dispatch(raw: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    const request = authenticateRequest(JSON.parse(raw));
    assertLive(signal);
    const responseBase = { schemaVersion: 2 as const, traceSessionId: options.traceSessionId, rootProcessId: options.rootProcessId, requestNonce: request.requestNonce };
    switch (request.type) {
      case "ready": {
        const hardware = qualificationHardwareSchema.parse(await options.ready(signal));
        assertLive(signal);
        return authenticateResponse(readyResponseSchema.parse({ ...responseBase, type: "ready", profile: "qualification", interfaceVersion: 2, route: "qualification-input", qualificationHardware: hardware }));
      }
      case "set-scene":
        await options.setScene(request.themeId, request.motionLevel, signal);
        assertLive(signal);
        return authenticateResponse(sceneAppliedResponseSchema.parse({ ...responseBase, type: "scene-applied", themeId: request.themeId, motionLevel: request.motionLevel }));
      case "sample-performance": {
        const evidence = performanceSampleSchema.parse(await options.samplePerformance(signal));
        assertLive(signal);
        const qpcTicks = positiveSafeIntegerSchema.parse(options.sampleQpcTicks());
        assertLive(signal);
        const { safetyCounters, ...renderer } = evidence;
        return authenticateResponse(performanceSampleResponseSchema.parse({ ...responseBase, type: "performance-sample", qpcTicks, renderer, safetyCounters }));
      }
      case "invalidate-input":
        await options.invalidateInput(signal);
        assertLive(signal);
        return authenticateResponse(inputInvalidatedResponseSchema.parse({ ...responseBase, type: "input-invalidated" }));
    }
  }

  const handleConnection = (socket: Socket) => {
    if (closed || options.profile !== "qualification" || options.route !== "qualification-input" || activeSocket !== null) {
      socket.destroy();
      return;
    }
    const maximumRequestBytes = positiveBound(options.maximumRequestBytes, qualificationControlMaximumRequestBytes, "Maximum request bytes");
    const maximumResponseBytes = positiveBound(options.maximumResponseBytes, qualificationControlMaximumResponseBytes, "Maximum response bytes");
    const requestTimeoutMs = positiveBound(options.requestTimeoutMs, 5_000, "Request timeout");
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const controller = new AbortController();
    const chunks: Buffer[] = [];
    let byteCount = 0;
    let handled = false;
    let responded = false;
    activeSocket = socket;
    sockets.set(socket, controller);
    const cancel = (reason: string) => {
      if (!controller.signal.aborted) controller.abort(new Error(reason));
    };
    const dispose = () => {
      sockets.delete(socket);
      if (activeSocket === socket) activeSocket = null;
      if (!responded) cancel("Qualification control connection closed before completion.");
    };
    const fail = (reason = "Qualification control request failed.") => {
      cancel(reason);
      if (!socket.destroyed) socket.destroy();
    };
    socket.once("close", dispose);
    socket.once("error", () => fail("Qualification control socket failed."));
    socket.setNoDelay(true);
    socket.setTimeout(requestTimeoutMs, () => fail("Qualification control request timed out."));
    socket.on("end", () => {
      if (!responded) fail("Qualification control peer disconnected before completion.");
    });
    socket.on("data", (chunk: Buffer | string) => {
      if (handled) {
        fail("Qualification control request contained an extra record.");
        return;
      }
      const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      if (bytes.includes(0x0d) || byteCount + bytes.byteLength > maximumRequestBytes + 1) {
        fail("Qualification control request exceeded its bound or contained CR.");
        return;
      }
      chunks.push(bytes);
      byteCount += bytes.byteLength;
      const newlineInChunk = bytes.indexOf(0x0a);
      if (newlineInChunk === -1) {
        if (byteCount > maximumRequestBytes) fail("Qualification control request exceeded its bound.");
        return;
      }
      const buffered = Buffer.concat(chunks, byteCount);
      const newlineAt = buffered.indexOf(0x0a);
      handled = true;
      if (newlineAt > maximumRequestBytes || newlineAt !== buffered.byteLength - 1 || buffered.lastIndexOf(0x0a) !== newlineAt) {
        fail("Qualification control request contained an invalid record boundary.");
        return;
      }
      let raw: string;
      try {
        raw = decoder.decode(buffered.subarray(0, newlineAt));
      } catch {
        fail("Qualification control request was not strict UTF-8.");
        return;
      }
      void dispatch(raw, controller.signal).then((response) => {
        if (socket.destroyed || controller.signal.aborted || closed) return;
        const serialized = JSON.stringify(response);
        if (Buffer.byteLength(serialized, "utf8") > maximumResponseBytes) {
          fail("Qualification control response exceeded its bound.");
          return;
        }
        responded = true;
        socket.setTimeout(0);
        socket.end(`${serialized}\n`);
      }).catch(() => fail());
    });
  };

  return {
    async start() {
      if (closed) throw new Error("Qualification control bridge is closed.");
      if (server) throw new Error("Qualification control bridge is already started.");
      try {
        if (!Buffer.isBuffer(options.controlSecret) || options.controlSecret.byteLength !== 32) throw new Error("Qualification control secret must be a dedicated 32-byte buffer.");
        if (!Buffer.isBuffer(options.inputAuthenticationSecret) || options.inputAuthenticationSecret.byteLength !== 32) throw new Error("Input authentication secret must be a 32-byte buffer.");
        if (timingSafeEqual(options.controlSecret, options.inputAuthenticationSecret)) throw new Error("Qualification control and input authentication secrets must be distinct.");
        options.inputAuthenticationSecret.fill(0);
        if (options.profile !== "qualification") throw new Error("Qualification control bridge requires the qualification profile.");
        if (options.route !== "qualification-input") throw new Error("Qualification control bridge requires the qualification input route.");
        rootProcessIdSchema.parse(options.rootProcessId);
        pipeNameSchema.parse(options.pipeName);
        lowercaseUuidSchema.parse(options.traceSessionId);
        if (typeof options.sampleQpcTicks !== "function") throw new Error("Qualification control QPC clock is missing.");
        positiveBound(options.maximumRequestBytes, qualificationControlMaximumRequestBytes, "Maximum request bytes");
        positiveBound(options.maximumResponseBytes, qualificationControlMaximumResponseBytes, "Maximum response bytes");
        positiveBound(options.requestTimeoutMs, 5_000, "Request timeout");
        const current = (options.createServer ?? createNetServer)(handleConnection);
        current.maxConnections = 1;
        server = current;
        await new Promise<void>((resolve, reject) => {
          current.once("error", reject);
          current.listen({ path: qualificationControlPipePath(options.pipeName), readableAll: false, writableAll: false }, () => {
            current.removeListener("error", reject);
            resolve();
          });
        });
      } catch (error) {
        server = null;
        closed = true;
        zeroSecretBuffers();
        throw error;
      }
    },
    async close() {
      closed = true;
      for (const [socket, controller] of sockets) {
        if (!controller.signal.aborted) controller.abort(new Error("Qualification control bridge closed."));
        socket.destroy();
      }
      sockets.clear();
      activeSocket = null;
      usedNonces.clear();
      const current = server;
      server = null;
      try {
        if (current) await new Promise<void>((resolve, reject) => current.close((error) => error ? reject(error) : resolve()));
      } finally {
        zeroSecretBuffers();
      }
    }
  };
}
