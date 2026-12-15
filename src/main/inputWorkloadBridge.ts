import { z } from "zod";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import type { IpcMain } from "electron";
import type { InterfaceBuildProfile } from "../shared/buildProfile";
import {
  inputWorkloadAcknowledgeRequestSchema,
  inputWorkloadActionSchema,
  inputWorkloadArmedRequestSchema,
  inputWorkloadElectronMarksSchema,
  inputWorkloadInvalidationReasonSchema,
  inputWorkloadRegisterRequestSchema,
  inputWorkloadRegisterResultSchema,
  inputWorkloadStateSchema,
  type InputWorkloadAcknowledgeRequest,
  type InputWorkloadAction,
  type InputWorkloadElectronMarks,
  type InputWorkloadInvalidationReason,
  type InputWorkloadRegisterRequest,
  type InputWorkloadRegisterResult,
  type InputWorkloadState,
  type InputWorkloadViewportCssSize
} from "../shared/inputWorkloadContracts";

export const inputWorkloadRoute = "qualification-input";
export const defaultInputWorkloadLeaseDurationMs = 120_000;
const maxRetainedInputAcknowledgements = 1024;

export interface InputWorkloadPoint {
  readonly x: number;
  readonly y: number;
}

export interface InputWorkloadDipRectangle extends InputWorkloadPoint {
  readonly width: number;
  readonly height: number;
}

export interface InputWorkloadDisplaySnapshot {
  readonly id: number;
  readonly scaleFactor: number;
  readonly bounds: InputWorkloadDipRectangle;
}

export interface InputWorkloadWindowSnapshot {
  readonly webContentsId: number;
  readonly activeRoute: string;
  readonly contentBounds: InputWorkloadDipRectangle;
  readonly viewportCssSize: InputWorkloadViewportCssSize;
  readonly display: InputWorkloadDisplaySnapshot;
  readonly devicePixelRatio: number;
  readonly layoutVersion: number;
  readonly visible: boolean;
  readonly focused: boolean;
}

export interface InputWorkloadPhysicalRectangle {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface InputWorkloadDriverIdentity {
  readonly executableSha256: string;
  readonly authenticationToken: string;
}

export interface InputWorkloadDriverClaim {
  readonly leaseId: string;
  readonly runNonce: string;
  readonly expiresAtMs: number;
}

export interface InputWorkloadDriverChallenge extends InputWorkloadDriverClaim {
  readonly traceSessionId: string;
  readonly rootProcessId: number;
  readonly serverNonce: string;
  readonly driverExecutableSha256: string;
  readonly serverHmacSha256: string;
}

export interface InputWorkloadPhysicalContactPlan {
  readonly startX: number;
  readonly endX: number;
  readonly y: number;
}

export interface InputWorkloadDriverAction {
  readonly leaseId: string;
  readonly runNonce: string;
  readonly sequenceId: number;
  readonly action: InputWorkloadAction;
}

export interface InputWorkloadBridgeDependencies {
  readonly profile: InterfaceBuildProfile;
  readonly trustedShellId: () => number | undefined;
  readonly snapshot: () => InputWorkloadWindowSnapshot | null;
  readonly dipToScreenPoint: (point: InputWorkloadPoint) => InputWorkloadPoint;
  readonly sendState: (state: InputWorkloadState) => void;
  readonly cancelInjection: (reason: InputWorkloadInvalidationReason) => void;
  readonly authenticationSecret: Buffer;
  readonly recordAcknowledgement?: (acknowledgement: InputWorkloadAcknowledgeRequest) => void;
  readonly authenticateDriver: (identity: InputWorkloadDriverIdentity) => boolean;
  readonly qualificationPid?: number;
  readonly qpcClock?: {
    readonly domain: "qpc";
    readonly frequencyHz: number;
    readonly traceSessionId: string;
    readonly sampleTicks: () => number;
  };
  readonly correlation?: {
    readonly maxPointerToAcknowledgementMs: number;
    readonly maxAcknowledgementToPresentMs: number;
  };
  readonly now?: () => number;
  readonly randomUuid?: () => string;
  readonly leaseDurationMs?: number;
  readonly scheduleExpiry?: (callback: () => void, delayMs: number) => () => void;
}

const driverIdentitySchema = z.strictObject({
  executableSha256: z.string().regex(/^[a-f0-9]{64}$/),
  authenticationToken: z.string().regex(/^[a-f0-9]{64}$/)
});
const executableSha256Schema = z.string().regex(/^[a-f0-9]{64}$/);
const authenticationHmacSchema = z.string().regex(/^[a-f0-9]{64}$/);
const driverActionSchema = z.strictObject({
  leaseId: z.uuid(),
  runNonce: z.uuid(),
  sequenceId: z.number().int().positive().safe(),
  action: inputWorkloadActionSchema
});
const emptyPayloadSchema = z.strictObject({});
const driverChallengeMessageSchema = z.strictObject({
  type: z.literal("challenge"),
  executableSha256: executableSha256Schema,
  clientNonce: z.uuid()
});
const driverClaimMessageSchema = z.strictObject({
  type: z.literal("claim"),
  leaseId: z.uuid(),
  runNonce: z.uuid(),
  clientNonce: z.uuid(),
  serverNonce: z.uuid(),
  authenticationHmacSha256: authenticationHmacSchema
});
const driverActionMessageSchema = driverActionSchema.extend({ type: z.literal("action") });
const driverCompleteMessageSchema = z.strictObject({ type: z.literal("complete"), leaseId: z.uuid(), runNonce: z.uuid() });
const driverMessageSchema = z.discriminatedUnion("type", [driverChallengeMessageSchema, driverClaimMessageSchema, driverActionMessageSchema, driverCompleteMessageSchema]);
const qpcClockAuthoritySchema = z.strictObject({
  domain: z.literal("qpc"),
  frequencyHz: z.number().int().positive().safe(),
  traceSessionId: z.uuid(),
  sampleTicks: z.custom<() => number>((value) => typeof value === "function")
});
const correlationAuthoritySchema = z.strictObject({
  maxPointerToAcknowledgementMs: z.number().int().positive().safe(),
  maxAcknowledgementToPresentMs: z.number().int().positive().safe()
});

interface PendingAction {
  readonly sequenceId: number;
  readonly action: InputWorkloadAction;
  armed: boolean;
  readonly resolveArmed: (contact: InputWorkloadPhysicalContactPlan) => void;
  readonly rejectArmed: (error: Error) => void;
}

interface PendingCompletion {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

interface ActiveLease {
  readonly leaseId: string;
  readonly runNonce: string;
  readonly expiresAtMs: number;
  readonly senderId: number;
  readonly snapshot: InputWorkloadWindowSnapshot;
  physicalTarget: InputWorkloadPhysicalRectangle | null;
  pendingDriverChallenge: {
    readonly executableSha256: string;
    readonly clientNonce: string;
    readonly serverNonce: string;
  } | null;
  driverClaimed: boolean;
  lastPublishedSequence: number;
  lastAcknowledgedSequence: number;
  lastVisualStateVersion: number;
  pendingAction: PendingAction | null;
  pendingCompletion: PendingCompletion | null;
  completionRequested: boolean;
  readonly marks: InputWorkloadElectronMarks["acknowledgements"];
}

export interface InputWorkloadPipeSessionOptions {
  readonly maxLineBytes?: number;
  readonly close?: () => void;
}

export class InputWorkloadPipeSession {
  readonly #bridge: InputWorkloadBridge;
  readonly #write: (line: string) => void;
  readonly #maxLineBytes: number;
  readonly #close: () => void;
  #buffer = "";
  #claimed = false;
  #challenged = false;
  #closed = false;
  #awaitingResponse = false;

  constructor(bridge: InputWorkloadBridge, write: (line: string) => void, options: InputWorkloadPipeSessionOptions = {}) {
    this.#bridge = bridge;
    this.#write = write;
    this.#maxLineBytes = options.maxLineBytes ?? 4096;
    this.#close = options.close ?? (() => undefined);
    if (!Number.isSafeInteger(this.#maxLineBytes) || this.#maxLineBytes < 256 || this.#maxLineBytes > 65_536) {
      throw new Error("Invalid input workload pipe line limit");
    }
  }

  get authenticated(): boolean {
    return this.#claimed;
  }

  get closed(): boolean {
    return this.#closed;
  }

  receive(chunk: string): void {
    if (this.#closed) throw new Error("Input workload pipe session is closed");
    if (this.#awaitingResponse) {
      this.#failClosed();
      throw new Error("Input workload pipe command arrived before the prior response");
    }
    try {
      if (Buffer.byteLength(chunk, "utf8") > this.#maxLineBytes) throw new Error("Input workload pipe line exceeds limit");
      this.#buffer += chunk;
      if (Buffer.byteLength(this.#buffer, "utf8") > this.#maxLineBytes) throw new Error("Input workload pipe line exceeds limit");
      for (;;) {
        const newline = this.#buffer.indexOf("\n");
        if (newline < 0) return;
        const line = this.#buffer.slice(0, newline);
        this.#buffer = this.#buffer.slice(newline + 1);
        if (Buffer.byteLength(line, "utf8") > this.#maxLineBytes) throw new Error("Input workload pipe line exceeds limit");
        if (!line || line.includes("\r")) throw new Error("Invalid input workload pipe record");
        this.#handleLine(line);
        if (this.#closed) {
          if (this.#buffer.length !== 0) throw new Error("Input workload pipe contains data after completion");
          return;
        }
        if (this.#awaitingResponse) {
          if (this.#buffer.length !== 0) throw new Error("Input workload pipe contains pipelined commands");
          return;
        }
        if (Buffer.byteLength(this.#buffer, "utf8") > this.#maxLineBytes) throw new Error("Input workload pipe line exceeds limit");
      }
    } catch (error) {
      this.#failClosed();
      throw error;
    }
  }

  disconnect(): void {
    this.#failClosed();
  }

  #handleLine(line: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      throw new Error("Invalid input workload pipe JSON");
    }
    const message = driverMessageSchema.parse(raw);
    if (message.type === "challenge") {
      if (this.#challenged || this.#claimed) throw new Error("Input workload pipe authentication has already started");
      const challenge = this.#bridge.beginDriverChallenge({
        executableSha256: message.executableSha256,
        clientNonce: message.clientNonce
      });
      this.#challenged = true;
      this.#write(`${JSON.stringify({ status: "challenge", ...challenge })}\n`);
      return;
    }
    if (message.type === "claim") {
      if (!this.#challenged || this.#claimed) throw new Error("Input workload pipe requires one fresh challenge");
      const claim = this.#bridge.claimDriver({
        leaseId: message.leaseId,
        runNonce: message.runNonce,
        clientNonce: message.clientNonce,
        serverNonce: message.serverNonce,
        authenticationHmacSha256: message.authenticationHmacSha256
      });
      this.#claimed = true;
      this.#write(`${JSON.stringify({ status: "claimed", ...claim })}\n`);
      return;
    }
    if (!this.#claimed) throw new Error("Input workload pipe must authenticate before commands");
    if (message.type === "action") {
      this.#awaitingResponse = true;
      void this.#bridge.beginAction({
        leaseId: message.leaseId,
        runNonce: message.runNonce,
        sequenceId: message.sequenceId,
        action: message.action
      }).then((contact) => {
        if (this.#closed) return;
        this.#write(`${JSON.stringify({ status: "armed", sequenceId: message.sequenceId, contact })}\n`);
        this.#awaitingResponse = false;
      }).catch(() => this.#failClosed());
      return;
    }
    this.#awaitingResponse = true;
    void this.#bridge.complete({ leaseId: message.leaseId, runNonce: message.runNonce }).then((marks) => {
      if (this.#closed) return;
      this.#write(`${JSON.stringify({ status: "completed", marks })}\n`);
      this.#closed = true;
      this.#awaitingResponse = false;
      this.#buffer = "";
      this.#close();
    }).catch(() => this.#failClosed());
  }

  #failClosed(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#awaitingResponse = false;
    this.#buffer = "";
    try { this.#bridge.invalidate("pipe-disconnect"); }
    catch { /* The session is already closed and must not surface teardown failures asynchronously. */ }
  }

  cancel(reason: InputWorkloadInvalidationReason): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#awaitingResponse = false;
    this.#buffer = "";
    this.#write(`${JSON.stringify({ status: "cancelled", reason })}\n`);
    this.#close();
  }
}

export interface InputWorkloadPipeServer {
  readonly server: Server;
  cancel(reason: InputWorkloadInvalidationReason): void;
  close(): Promise<void>;
}

export function startInputWorkloadPipeServer(bridge: InputWorkloadBridge, pipeName: string): InputWorkloadPipeServer {
  bridge.assertQualificationAvailable();
  if (!/^walltouch-input-workload-[a-f0-9]{32,64}$/.test(pipeName)) throw new Error("Invalid input workload pipe name");
  let activeSocket: Socket | null = null;
  let activeSession: InputWorkloadPipeSession | null = null;
  const cancel = (reason: InputWorkloadInvalidationReason) => {
    activeSession?.cancel(reason);
    if (activeSocket && !activeSocket.destroyed) activeSocket.end();
  };
  const server = createServer({ allowHalfOpen: false }, (socket) => {
    if (activeSocket) {
      socket.destroy();
      return;
    }
    activeSocket = socket;
    socket.setEncoding("utf8");
    socket.setNoDelay(true);
    socket.setTimeout(2000, () => {
      if (!activeSession?.authenticated) socket.destroy(new Error("Input workload driver authentication timed out"));
    });
    activeSession = new InputWorkloadPipeSession(bridge, (line) => {
      if (!socket.destroyed) socket.write(line, "utf8");
    }, { close: () => socket.end() });
    socket.on("data", (chunk: Buffer | string) => {
      try {
        activeSession?.receive(typeof chunk === "string" ? chunk : chunk.toString("utf8"));
        if (activeSession?.authenticated) socket.setTimeout(0);
        if (activeSession?.closed) socket.end();
      } catch {
        socket.destroy();
      }
    });
    socket.on("error", () => undefined);
    socket.on("close", () => {
      activeSession?.disconnect();
      activeSession = null;
      activeSocket = null;
    });
  });
  server.maxConnections = 1;
  server.listen({ path: String.raw`\\.\pipe\${pipeName}`, readableAll: false, writableAll: false });
  return {
    server,
    cancel,
    close: () => new Promise((resolve, reject) => {
      activeSession?.disconnect();
      activeSocket?.destroy();
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

export class InputWorkloadBridge {
  readonly #dependencies: Required<Pick<InputWorkloadBridgeDependencies, "now" | "randomUuid">> & InputWorkloadBridgeDependencies;
  readonly #qualificationPid: number;
  readonly #qpcClock: NonNullable<InputWorkloadBridgeDependencies["qpcClock"]>;
  readonly #correlation: NonNullable<InputWorkloadBridgeDependencies["correlation"]>;
  readonly #acknowledgements: InputWorkloadAcknowledgeRequest[] = [];
  readonly #invalidationListeners = new Set<(reason: InputWorkloadInvalidationReason) => void>();
  #active: ActiveLease | null = null;
  #cancelExpiry: (() => void) | null = null;
  readonly #authenticationSecret: Buffer;
  #suppressInjectionCancellation = false;

  constructor(dependencies: InputWorkloadBridgeDependencies) {
    this.#dependencies = {
      ...dependencies,
      now: dependencies.now ?? Date.now,
      randomUuid: dependencies.randomUuid ?? crypto.randomUUID
    };
    this.#qualificationPid = z.number().int().positive().safe().parse(dependencies.qualificationPid);
    this.#qpcClock = qpcClockAuthoritySchema.parse(dependencies.qpcClock);
    this.#correlation = correlationAuthoritySchema.parse(dependencies.correlation);
    if (!Buffer.isBuffer(dependencies.authenticationSecret) || dependencies.authenticationSecret.length !== 32) {
      throw new Error("Input workload authentication secret must contain exactly 32 bytes");
    }
    this.#authenticationSecret = Buffer.from(dependencies.authenticationSecret);
  }

  registerTarget(senderId: number, rawRequest: unknown): InputWorkloadRegisterResult {
    this.#assertQualification();
    this.#assertTrustedShell(senderId);
    if (this.#active) this.invalidate("replaced");
    const request = inputWorkloadRegisterRequestSchema.parse(rawRequest);
    const snapshot = this.#requireCurrentSnapshot(senderId);
    assertRegistrationMatchesSnapshot(request, snapshot);
    const physicalTarget = mapTargetToPhysicalRectangle(request, snapshot, this.#dependencies.dipToScreenPoint);

    const leaseId = this.#dependencies.randomUuid();
    const runNonce = this.#dependencies.randomUuid();
    const expiresAtMs = this.#dependencies.now() + (this.#dependencies.leaseDurationMs ?? defaultInputWorkloadLeaseDurationMs);
    const result = inputWorkloadRegisterResultSchema.parse({ leaseId, expiresAtMs });
    this.#active = {
      leaseId,
      runNonce,
      expiresAtMs,
      senderId,
      snapshot: structuredClone(snapshot),
      physicalTarget,
      pendingDriverChallenge: null,
      driverClaimed: false,
      lastPublishedSequence: 0,
      lastAcknowledgedSequence: 0,
      lastVisualStateVersion: 0,
      pendingAction: null,
      pendingCompletion: null,
      completionRequested: false,
      marks: []
    };
    this.#scheduleExpiration(expiresAtMs);
    this.#sendState({ status: "ready", leaseId, expiresAtMs });
    return result;
  }

  beginDriverChallenge(rawRequest: unknown): InputWorkloadDriverChallenge {
    this.#assertQualification();
    const request = driverChallengeMessageSchema.omit({ type: true }).parse(rawRequest);
    const identity = driverIdentitySchema.parse({
      executableSha256: request.executableSha256,
      authenticationToken: this.#authenticationSecret.toString("hex")
    });
    if (!this.#dependencies.authenticateDriver(identity)) throw new Error("Untrusted input workload driver");
    this.#requireActiveLease();
    if (!this.validateSnapshot()) throw new Error("Input workload snapshot changed");
    const current = this.#requireActiveLease();
    if (current.driverClaimed || current.pendingDriverChallenge || !current.physicalTarget) {
      throw new Error("Input workload driver authentication has already started");
    }
    const serverNonce = this.#dependencies.randomUuid();
    current.pendingDriverChallenge = {
      executableSha256: request.executableSha256,
      clientNonce: request.clientNonce,
      serverNonce
    };
    const challenge = {
      leaseId: current.leaseId,
      runNonce: current.runNonce,
      expiresAtMs: current.expiresAtMs,
      traceSessionId: this.#qpcClock.traceSessionId,
      rootProcessId: this.#qualificationPid,
      serverNonce,
      driverExecutableSha256: request.executableSha256
    };
    return Object.freeze({
      ...challenge,
      serverHmacSha256: this.#authenticationHmac("server", challenge, request.clientNonce)
    });
  }

  claimDriver(rawProof: unknown): InputWorkloadDriverClaim {
    this.#assertQualification();
    const proof = driverClaimMessageSchema.omit({ type: true }).parse(rawProof);
    const current = this.#requireActiveLease();
    if (!this.validateSnapshot()) throw new Error("Input workload snapshot changed");
    const challenge = current.pendingDriverChallenge;
    if (!challenge
      || proof.leaseId !== current.leaseId
      || proof.runNonce !== current.runNonce
      || proof.clientNonce !== challenge.clientNonce
      || proof.serverNonce !== challenge.serverNonce) {
      throw new Error("Stale input workload authentication challenge");
    }
    const binding = {
      leaseId: current.leaseId,
      runNonce: current.runNonce,
      expiresAtMs: current.expiresAtMs,
      traceSessionId: this.#qpcClock.traceSessionId,
      rootProcessId: this.#qualificationPid,
      serverNonce: challenge.serverNonce,
      driverExecutableSha256: challenge.executableSha256
    };
    const expected = Buffer.from(this.#authenticationHmac("driver", binding, challenge.clientNonce), "hex");
    const actual = Buffer.from(proof.authenticationHmacSha256, "hex");
    if (!timingSafeEqual(actual, expected)) throw new Error("Input workload driver authentication HMAC is invalid");
    current.pendingDriverChallenge = null;
    current.driverClaimed = true;
    return Object.freeze({
      leaseId: current.leaseId,
      runNonce: current.runNonce,
      expiresAtMs: current.expiresAtMs
    });
  }

  beginAction(rawAction: unknown): Promise<InputWorkloadPhysicalContactPlan> {
    this.#assertQualification();
    const action = driverActionSchema.parse(rawAction);
    this.#requireActiveLease();
    if (!this.validateSnapshot()) throw new Error("Input workload snapshot changed");
    const current = this.#requireActiveLease();
    if (!current.driverClaimed || action.leaseId !== current.leaseId || action.runNonce !== current.runNonce) {
      throw new Error("Stale input workload driver authority");
    }
    if (current.completionRequested) throw new Error("Input workload completion has already started");
    if (action.sequenceId <= current.lastPublishedSequence) throw new Error("Input workload sequence must increase monotonically");
    if (current.pendingAction) throw new Error("The prior input workload action is still unacknowledged");
    current.lastPublishedSequence = action.sequenceId;
    return new Promise<InputWorkloadPhysicalContactPlan>((resolveArmed, rejectArmed) => {
      current.pendingAction = { sequenceId: action.sequenceId, action: action.action, armed: false, resolveArmed, rejectArmed };
      try {
        this.#sendState({
          status: "action",
          leaseId: current.leaseId,
          sequenceId: action.sequenceId,
          action: action.action
        });
      } catch (error) {
        this.invalidate("protocol-error");
        throw error;
      }
    });
  }

  armAction(senderId: number, rawRequest: unknown): void {
    this.#assertQualification();
    this.#assertTrustedShell(senderId);
    try {
      const request = inputWorkloadArmedRequestSchema.parse(rawRequest);
      this.#requireActiveLease();
      if (!this.validateSnapshot()) throw new Error("Input workload snapshot changed");
      const current = this.#requireActiveLease();
      const pending = current.pendingAction;
      if (request.leaseId !== current.leaseId || senderId !== current.senderId) throw new Error("Stale input workload lease");
      if (!pending || request.sequenceId !== pending.sequenceId || pending.armed) {
        throw new Error("Duplicate or stale input workload armed acknowledgement");
      }
      pending.armed = true;
      if (!current.physicalTarget) throw new Error("Input workload physical target is unavailable");
      pending.resolveArmed(createPhysicalContactPlan(current.physicalTarget, pending.action));
    } catch (error) {
      if (this.#active?.senderId === senderId) this.invalidate("protocol-error");
      throw error;
    }
  }

  acknowledge(senderId: number, rawRequest: unknown): void {
    this.#assertQualification();
    this.#assertTrustedShell(senderId);
    try {
      const request = inputWorkloadAcknowledgeRequestSchema.parse(rawRequest);
      this.#requireActiveLease();
      if (!this.validateSnapshot()) throw new Error("Input workload snapshot changed");
      const current = this.#requireActiveLease();
      const pending = current.pendingAction;
      if (request.leaseId !== current.leaseId || senderId !== current.senderId) throw new Error("Stale input workload lease");
      if (!pending?.armed
        || pending.sequenceId !== request.sequenceId
        || request.sequenceId <= current.lastAcknowledgedSequence
        || request.visualStateVersion <= current.lastVisualStateVersion) {
        throw new Error("Input workload acknowledgement requires the exact armed action and monotonic state");
      }
      const acknowledgedQpcTicks = z.number().int().positive().safe().parse(this.#qpcClock.sampleTicks());
      const previousMark = current.marks.at(-1);
      if (previousMark && acknowledgedQpcTicks <= previousMark.acknowledgedQpcTicks) {
        throw new Error("Input workload QPC acknowledgement marks must increase monotonically");
      }
      current.pendingAction = null;
      current.lastAcknowledgedSequence = request.sequenceId;
      current.lastVisualStateVersion = request.visualStateVersion;
      current.marks.push({
        sequenceId: request.sequenceId,
        acknowledgementIdSha256: createHash("sha256")
          .update(current.runNonce).update("\0").update(current.leaseId).update("\0").update(String(request.sequenceId)).digest("hex"),
        acknowledgedQpcTicks,
        visualStateVersion: request.visualStateVersion
      });
      if (this.#acknowledgements.length >= maxRetainedInputAcknowledgements) this.#acknowledgements.shift();
      this.#acknowledgements.push(structuredClone(request));
      this.#dependencies.recordAcknowledgement?.(structuredClone(request));
      current.pendingCompletion?.resolve();
    } catch (error) {
      if (this.#active?.senderId === senderId) this.invalidate("protocol-error");
      throw error;
    }
  }

  unsubscribe(senderId: number): void {
    this.#assertTrustedShell(senderId);
    if (this.#active?.senderId === senderId) this.invalidate("unsubscribe");
  }

  async complete(rawAuthority: unknown): Promise<InputWorkloadElectronMarks> {
    this.#assertQualification();
    const authority = z.strictObject({ leaseId: z.uuid(), runNonce: z.uuid() }).parse(rawAuthority);
    const lease = this.#requireActiveLease();
    if (authority.leaseId !== lease.leaseId || authority.runNonce !== lease.runNonce) throw new Error("Stale input workload completion");
    if (lease.completionRequested) throw new Error("Duplicate input workload completion");
    lease.completionRequested = true;
    if (lease.pendingAction) {
      await new Promise<void>((resolve, reject) => {
        lease.pendingCompletion = { resolve, reject };
      });
    }
    const current = this.#requireActiveLease();
    if (current !== lease || current.pendingAction) throw new Error("Input workload completion lost its lease authority");
    const marks = inputWorkloadElectronMarksSchema.parse({
      schemaVersion: 2,
      qualificationPid: this.#qualificationPid,
      clock: {
        domain: this.#qpcClock.domain,
        frequencyHz: this.#qpcClock.frequencyHz,
        traceSessionId: this.#qpcClock.traceSessionId
      },
      correlation: structuredClone(this.#correlation),
      acknowledgements: structuredClone(current.marks)
    });
    this.#suppressInjectionCancellation = true;
    try { this.invalidate("completed"); }
    finally { this.#suppressInjectionCancellation = false; }
    return marks;
  }

  invalidate(rawReason: InputWorkloadInvalidationReason): void {
    const reason = inputWorkloadInvalidationReasonSchema.parse(rawReason);
    if (!this.#active) {
      this.#dependencies.cancelInjection(reason);
      return;
    }
    this.#cancelExpiry?.();
    this.#cancelExpiry = null;
    const active = this.#active;
    const invalidationError = new Error(`Input workload invalidated: ${reason}`);
    active.pendingAction?.rejectArmed(invalidationError);
    active.pendingCompletion?.reject(invalidationError);
    active.pendingAction = null;
    active.pendingCompletion = null;
    active.marks.splice(0);
    active.physicalTarget = null;
    active.pendingDriverChallenge = null;
    this.#active = null;
    let failure: unknown;
    for (const listener of this.#invalidationListeners) {
      try { listener(reason); }
      catch (error) { failure ??= error; }
    }
    if (!this.#suppressInjectionCancellation) {
      try { this.#dependencies.cancelInjection(reason); }
      catch (error) { failure ??= error; }
    }
    try { this.#sendState({ status: "invalidated", reason }); }
    catch (error) { failure ??= error; }
    if (failure !== undefined) throw failure;
  }

  validateSnapshot(): boolean {
    const active = this.#active;
    if (!active) return false;
    if (this.#dependencies.now() >= active.expiresAtMs) {
      this.invalidate("expired");
      return false;
    }
    const current = this.#dependencies.snapshot();
    if (!current || !snapshotsEqual(current, active.snapshot)) {
      this.invalidate("snapshot-mismatch");
      return false;
    }
    return true;
  }

  hasActiveLease(): boolean {
    return this.validateSnapshot();
  }

  acknowledgements(): readonly InputWorkloadAcknowledgeRequest[] {
    return this.#acknowledgements.map((value) => structuredClone(value));
  }

  onInvalidated(listener: (reason: InputWorkloadInvalidationReason) => void): () => void {
    this.#invalidationListeners.add(listener);
    let subscribed = true;
    return () => {
      if (!subscribed) return;
      subscribed = false;
      this.#invalidationListeners.delete(listener);
    };
  }

  assertQualificationAvailable(): void {
    this.#assertQualification();
  }

  disposeAuthenticationSecret(): void {
    this.#authenticationSecret.fill(0);
  }

  #authenticationHmac(
    role: "server" | "driver",
    binding: {
      readonly traceSessionId: string;
      readonly rootProcessId: number;
      readonly leaseId: string;
      readonly runNonce: string;
      readonly expiresAtMs: number;
      readonly serverNonce: string;
      readonly driverExecutableSha256: string;
    },
    clientNonce: string
  ): string {
    return createHmac("sha256", this.#authenticationSecret).update([
      `walltouch-input-${role}-v1`,
      `traceSessionId=${binding.traceSessionId}`,
      `rootProcessId=${binding.rootProcessId}`,
      `leaseId=${binding.leaseId}`,
      `runNonce=${binding.runNonce}`,
      `expiresAtMs=${binding.expiresAtMs}`,
      `clientNonce=${clientNonce}`,
      `serverNonce=${binding.serverNonce}`,
      `driverExecutableSha256=${binding.driverExecutableSha256}`
    ].join("\n")).digest("hex");
  }

  invalidateTrustedRendererProtocol(senderId: number): void {
    this.#assertTrustedShell(senderId);
    if (this.#active?.senderId === senderId) this.invalidate("protocol-error");
  }

  #assertQualification(): void {
    if (this.#dependencies.profile !== "qualification") throw new Error("Input workload bridge requires the qualification profile");
  }

  #assertTrustedShell(senderId: number): void {
    const trustedShellId = this.#dependencies.trustedShellId();
    if (trustedShellId === undefined || senderId !== trustedShellId) throw new Error("Input workload IPC requires the trusted shell sender");
  }

  #requireCurrentSnapshot(senderId: number): InputWorkloadWindowSnapshot {
    const snapshot = this.#dependencies.snapshot();
    if (!snapshot || snapshot.webContentsId !== senderId) throw new Error("Missing trusted input workload window snapshot");
    if (snapshot.activeRoute !== inputWorkloadRoute) throw new Error("Input workload requires one active qualification route");
    if (!snapshot.visible || !snapshot.focused) throw new Error("Input workload requires a visible focused shell");
    return snapshot;
  }

  #requireActiveLease(): ActiveLease {
    if (!this.#active) throw new Error("No active input workload lease");
    if (this.#dependencies.now() >= this.#active.expiresAtMs) {
      this.invalidate("expired");
      throw new Error("Input workload lease expired");
    }
    return this.#active;
  }

  #sendState(rawState: InputWorkloadState): void {
    this.#dependencies.sendState(inputWorkloadStateSchema.parse(rawState));
  }

  #scheduleExpiration(expiresAtMs: number): void {
    this.#cancelExpiry?.();
    const delayMs = Math.max(0, expiresAtMs - this.#dependencies.now());
    if (this.#dependencies.scheduleExpiry) {
      this.#cancelExpiry = this.#dependencies.scheduleExpiry(() => this.invalidate("expired"), delayMs);
      return;
    }
    const timer = setTimeout(() => this.invalidate("expired"), delayMs);
    timer.unref?.();
    this.#cancelExpiry = () => clearTimeout(timer);
  }
}

export function registerInputWorkloadIpcHandlers(
  ipc: Pick<IpcMain, "handle" | "on">,
  bridge: InputWorkloadBridge
): void {
  bridge.assertQualificationAvailable();
  ipc.handle("qualification-input:register-target", (event, ...rawArguments) => {
    if (rawArguments.length !== 1) throw new Error("Qualification IPC requires exactly one payload envelope");
    return bridge.registerTarget(event.sender.id, rawArguments[0]);
  });
  ipc.handle("qualification-input:acknowledge", (event, ...rawArguments) => {
    if (rawArguments.length !== 1) throw new Error("Qualification IPC requires exactly one payload envelope");
    bridge.acknowledge(event.sender.id, rawArguments[0]);
    return {};
  });
  ipc.on("qualification-input:armed", (event, ...rawArguments) => {
    try {
      if (rawArguments.length !== 1) throw new Error("Qualification IPC requires exactly one payload envelope");
      bridge.armAction(event.sender.id, rawArguments[0]);
    } catch (error) {
      bridge.invalidateTrustedRendererProtocol(event.sender.id);
      throw error;
    }
  });
  ipc.on("qualification-input:unsubscribe", (event, ...rawArguments) => {
    try {
      if (rawArguments.length !== 1) throw new Error("Qualification IPC requires exactly one payload envelope");
      emptyPayloadSchema.parse(rawArguments[0]);
      bridge.unsubscribe(event.sender.id);
    } catch (error) {
      bridge.invalidateTrustedRendererProtocol(event.sender.id);
      throw error;
    }
  });
}

export function mapTargetToPhysicalRectangle(
  request: InputWorkloadRegisterRequest,
  snapshot: InputWorkloadWindowSnapshot,
  dipToScreenPoint: (point: InputWorkloadPoint) => InputWorkloadPoint
): InputWorkloadPhysicalRectangle {
  const xRatio = snapshot.contentBounds.width / snapshot.viewportCssSize.width;
  const yRatio = snapshot.contentBounds.height / snapshot.viewportCssSize.height;
  const topLeftDip = {
    x: snapshot.contentBounds.x + request.cssRect.x * xRatio,
    y: snapshot.contentBounds.y + request.cssRect.y * yRatio
  };
  const bottomRightDip = {
    x: snapshot.contentBounds.x + (request.cssRect.x + request.cssRect.width) * xRatio,
    y: snapshot.contentBounds.y + (request.cssRect.y + request.cssRect.height) * yRatio
  };
  assertDipPointWithin(topLeftDip, snapshot.contentBounds);
  assertDipPointWithin(bottomRightDip, snapshot.contentBounds);
  assertDipPointWithin(topLeftDip, snapshot.display.bounds);
  assertDipPointWithin(bottomRightDip, snapshot.display.bounds);

  const target = rectangleFromConvertedCorners(topLeftDip, bottomRightDip, dipToScreenPoint);
  const content = rectangleFromConvertedCorners(
    { x: snapshot.contentBounds.x, y: snapshot.contentBounds.y },
    { x: snapshot.contentBounds.x + snapshot.contentBounds.width, y: snapshot.contentBounds.y + snapshot.contentBounds.height },
    dipToScreenPoint
  );
  const display = rectangleFromConvertedCorners(
    { x: snapshot.display.bounds.x, y: snapshot.display.bounds.y },
    { x: snapshot.display.bounds.x + snapshot.display.bounds.width, y: snapshot.display.bounds.y + snapshot.display.bounds.height },
    dipToScreenPoint
  );
  if (!rectangleContains(content, target) || !rectangleContains(display, target)) {
    throw new Error("Converted input workload target exceeds authoritative bounds");
  }
  return target;
}

function createPhysicalContactPlan(
  target: InputWorkloadPhysicalRectangle,
  action: InputWorkloadAction
): InputWorkloadPhysicalContactPlan {
  const centerX = Math.round((target.left + target.right) / 2);
  const y = Math.round((target.top + target.bottom) / 2);
  if (action === "tap") return { startX: centerX, endX: centerX, y };
  const distance = Math.round((target.right - target.left) * 0.25);
  const halfDistance = Math.floor(distance / 2);
  return action === "swipe-right"
    ? { startX: centerX - halfDistance, endX: centerX + halfDistance, y }
    : { startX: centerX + halfDistance, endX: centerX - halfDistance, y };
}

function assertRegistrationMatchesSnapshot(request: InputWorkloadRegisterRequest, snapshot: InputWorkloadWindowSnapshot): void {
  assertFinitePositiveRectangle(snapshot.contentBounds, "content bounds");
  assertFinitePositiveRectangle(snapshot.display.bounds, "display bounds");
  if (!Number.isSafeInteger(snapshot.display.id) || !Number.isSafeInteger(snapshot.layoutVersion)) throw new Error("Invalid authoritative display snapshot");
  if (!Number.isFinite(snapshot.devicePixelRatio) || snapshot.devicePixelRatio <= 0) throw new Error("Invalid authoritative device-pixel ratio");
  if (request.displayId !== snapshot.display.id) throw new Error("Stale authoritative display ID");
  if (request.layoutVersion !== snapshot.layoutVersion) throw new Error("Stale layout version");
  if (request.scaleFactor !== snapshot.display.scaleFactor) throw new Error("Authoritative display scale mismatch");
  if (Math.abs(request.devicePixelRatio - snapshot.devicePixelRatio) > 0.01 + Number.EPSILON * Math.max(request.devicePixelRatio, snapshot.devicePixelRatio)) {
    throw new Error("Device-pixel ratio mismatch");
  }
  if (Math.abs(request.scaleFactor - request.devicePixelRatio) > 0.01 + Number.EPSILON * Math.max(request.scaleFactor, request.devicePixelRatio)) {
    throw new Error("Display scale and device-pixel ratio disagree");
  }
  if (request.viewportCssSize.width !== snapshot.viewportCssSize.width
    || request.viewportCssSize.height !== snapshot.viewportCssSize.height) {
    throw new Error("Viewport snapshot mismatch");
  }
  if (request.cssRect.x + request.cssRect.width > request.viewportCssSize.width
    || request.cssRect.y + request.cssRect.height > request.viewportCssSize.height) {
    throw new Error("CSS target exceeds the viewport");
  }
}

function rectangleFromConvertedCorners(
  topLeftDip: InputWorkloadPoint,
  bottomRightDip: InputWorkloadPoint,
  convert: (point: InputWorkloadPoint) => InputWorkloadPoint
): InputWorkloadPhysicalRectangle {
  const topLeft = convert(topLeftDip);
  const bottomRight = convert(bottomRightDip);
  for (const value of [topLeft.x, topLeft.y, bottomRight.x, bottomRight.y]) {
    if (!Number.isSafeInteger(value)) throw new Error("Physical target conversion must yield finite integer coordinates");
  }
  if (bottomRight.x <= topLeft.x || bottomRight.y <= topLeft.y) throw new Error("Converted input workload corner ordering is inconsistent");
  return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
}

function assertDipPointWithin(point: InputWorkloadPoint, rectangle: InputWorkloadDipRectangle): void {
  if (point.x < rectangle.x || point.y < rectangle.y
    || point.x > rectangle.x + rectangle.width || point.y > rectangle.y + rectangle.height) {
    throw new Error("Input workload target exceeds authoritative DIP bounds");
  }
}

function rectangleContains(outer: InputWorkloadPhysicalRectangle, inner: InputWorkloadPhysicalRectangle): boolean {
  return inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom;
}

function assertFinitePositiveRectangle(rectangle: InputWorkloadDipRectangle, label: string): void {
  if (![rectangle.x, rectangle.y, rectangle.width, rectangle.height].every(Number.isFinite)
    || rectangle.width <= 0 || rectangle.height <= 0) throw new Error(`Invalid ${label}`);
}

function snapshotsEqual(left: InputWorkloadWindowSnapshot, right: InputWorkloadWindowSnapshot): boolean {
  return left.webContentsId === right.webContentsId
    && left.activeRoute === right.activeRoute
    && left.visible === right.visible
    && left.focused === right.focused
    && left.devicePixelRatio === right.devicePixelRatio
    && left.layoutVersion === right.layoutVersion
    && left.viewportCssSize.width === right.viewportCssSize.width
    && left.viewportCssSize.height === right.viewportCssSize.height
    && rectanglesEqual(left.contentBounds, right.contentBounds)
    && left.display.id === right.display.id
    && left.display.scaleFactor === right.display.scaleFactor
    && rectanglesEqual(left.display.bounds, right.display.bounds);
}

function rectanglesEqual(left: InputWorkloadDipRectangle, right: InputWorkloadDipRectangle): boolean {
  return left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height;
}
