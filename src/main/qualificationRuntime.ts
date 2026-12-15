import { timingSafeEqual } from "node:crypto";
import type { InterfaceBuildProfile } from "../shared/buildProfile";
import {
  parseQualificationLaunchRoute,
  type QualificationRoute
} from "../shared/qualificationContracts";
import type {
  InputWorkloadDipRectangle,
  InputWorkloadDisplaySnapshot,
  InputWorkloadDriverIdentity,
  InputWorkloadWindowSnapshot
} from "./inputWorkloadBridge";
import { defaultInputWorkloadLeaseDurationMs } from "./inputWorkloadBridge";

const secretPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const inputPipeNamePattern = /^walltouch-input-workload-[a-f0-9]{32,64}$/;
const controlPipeNamePattern = /^walltouch-qualification-control-[a-f0-9]{32,64}$/;
const nanosecondsPerSecond = 1_000_000_000;

export type QualificationRuntimeConfig =
  | Readonly<{ route: null }>
  | Readonly<{ route: "qualification-touch" }>
  | Readonly<{
    route: "qualification-input";
    authenticationToken: string;
    driverExecutableSha256: string;
    inputPipeName: string;
    controlPipeName: string;
    controlSecret: string;
    qpcFrequencyHz: number;
    inputLeaseDurationMs: number;
    traceSessionId: string;
  }>;

export interface QualificationRuntimeEnvironment {
  WALLTOUCH_INPUT_AUTH_TOKEN?: string;
  WALLTOUCH_INPUT_DRIVER_SHA256?: string;
  WALLTOUCH_INPUT_PIPE_NAME?: string;
  WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME?: string;
  WALLTOUCH_QUALIFICATION_CONTROL_SECRET?: string;
  WALLTOUCH_QPC_FREQUENCY_HZ?: string;
  WALLTOUCH_INPUT_LEASE_DURATION_MS?: string;
  WALLTOUCH_TRACE_SESSION_ID?: string;
}

export interface QualificationShellSnapshotSource {
  readonly webContentsId: number;
  readonly contentBounds: InputWorkloadDipRectangle;
  readonly display: InputWorkloadDisplaySnapshot;
  readonly devicePixelRatio?: number;
  readonly layoutVersion: number;
  readonly zoomFactor: number;
  readonly visible: boolean;
  readonly focused: boolean;
}

export function parseQualificationRuntimeConfig(
  profile: InterfaceBuildProfile,
  argv: readonly string[],
  environment: QualificationRuntimeEnvironment
): QualificationRuntimeConfig {
  const route = parseQualificationLaunchRoute(profile, argv);
  if (route !== "qualification-input") {
    if (environment.WALLTOUCH_INPUT_AUTH_TOKEN !== undefined || environment.WALLTOUCH_INPUT_DRIVER_SHA256 !== undefined
      || environment.WALLTOUCH_INPUT_PIPE_NAME !== undefined
      || environment.WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME !== undefined || environment.WALLTOUCH_QUALIFICATION_CONTROL_SECRET !== undefined
      || environment.WALLTOUCH_QPC_FREQUENCY_HZ !== undefined || environment.WALLTOUCH_INPUT_LEASE_DURATION_MS !== undefined
      || environment.WALLTOUCH_TRACE_SESSION_ID !== undefined) {
      throw new Error("Input workload authority is valid only for the qualification input route.");
    }
    return { route };
  }
  const authenticationToken = environment.WALLTOUCH_INPUT_AUTH_TOKEN;
  const driverExecutableSha256 = environment.WALLTOUCH_INPUT_DRIVER_SHA256;
  const inputPipeName = environment.WALLTOUCH_INPUT_PIPE_NAME;
  const controlPipeName = environment.WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME;
  const controlSecret = environment.WALLTOUCH_QUALIFICATION_CONTROL_SECRET;
  const qpcFrequencyHz = Number(environment.WALLTOUCH_QPC_FREQUENCY_HZ);
  const inputLeaseDurationMs = environment.WALLTOUCH_INPUT_LEASE_DURATION_MS === undefined
    ? defaultInputWorkloadLeaseDurationMs
    : Number(environment.WALLTOUCH_INPUT_LEASE_DURATION_MS);
  const traceSessionId = environment.WALLTOUCH_TRACE_SESSION_ID;
  if (!authenticationToken || !driverExecutableSha256
    || !secretPattern.test(authenticationToken) || !secretPattern.test(driverExecutableSha256)
    || typeof inputPipeName !== "string" || !inputPipeNamePattern.test(inputPipeName)
    || typeof controlPipeName !== "string" || !controlPipeNamePattern.test(controlPipeName)
    || typeof controlSecret !== "string" || !secretPattern.test(controlSecret)
    || !Number.isSafeInteger(qpcFrequencyHz) || qpcFrequencyHz < 1
    || !Number.isSafeInteger(inputLeaseDurationMs) || inputLeaseDurationMs < defaultInputWorkloadLeaseDurationMs || inputLeaseDurationMs > 9_000_000
    || typeof traceSessionId !== "string" || !uuidPattern.test(traceSessionId)) {
    throw new Error("The qualification input route requires exact transient driver authority.");
  }
  if (timingSafeEqual(Buffer.from(authenticationToken, "hex"), Buffer.from(controlSecret, "hex"))) {
    throw new Error("Qualification control and input authentication secrets must be distinct.");
  }
  return { route, authenticationToken, driverExecutableSha256, inputPipeName, controlPipeName, controlSecret, qpcFrequencyHz, inputLeaseDurationMs, traceSessionId };
}

export function createCompatibleNodeQpcClock(
  frequencyHz: number,
  traceSessionId: string,
  hrtimeNanoseconds: () => bigint = process.hrtime.bigint
): { readonly domain: "qpc"; readonly frequencyHz: number; readonly traceSessionId: string; readonly sampleTicks: () => number } {
  if (!Number.isSafeInteger(frequencyHz) || frequencyHz < 1 || nanosecondsPerSecond % frequencyHz !== 0) {
    throw new Error("The Windows QPC frequency is not exactly compatible with Node's nanosecond clock scaling.");
  }
  if (!uuidPattern.test(traceSessionId)) throw new Error("The trace session identity is invalid.");
  const nanosecondsPerTick = BigInt(nanosecondsPerSecond / frequencyHz);
  return Object.freeze({
    domain: "qpc" as const,
    frequencyHz,
    traceSessionId,
    sampleTicks: () => {
      const nanoseconds = hrtimeNanoseconds();
      if (nanoseconds <= 0n || nanoseconds % nanosecondsPerTick !== 0n) {
        throw new Error("Node high-resolution time does not round-trip exactly to raw QPC ticks.");
      }
      const ticks = nanoseconds / nanosecondsPerTick;
      if (ticks > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("QPC ticks exceed the safe integer range.");
      return Number(ticks);
    }
  });
}

export function qualificationDriverMatches(
  identity: InputWorkloadDriverIdentity,
  expectedAuthenticationToken: string,
  expectedDriverExecutableSha256: string
): boolean {
  if (![identity.authenticationToken, identity.executableSha256, expectedAuthenticationToken, expectedDriverExecutableSha256]
    .every((value) => secretPattern.test(value))) return false;
  return timingSafeEqual(Buffer.from(identity.authenticationToken, "hex"), Buffer.from(expectedAuthenticationToken, "hex"))
    && timingSafeEqual(Buffer.from(identity.executableSha256, "hex"), Buffer.from(expectedDriverExecutableSha256, "hex"));
}

export function createInputWorkloadSnapshot(
  route: QualificationRoute | null,
  source: QualificationShellSnapshotSource
): InputWorkloadWindowSnapshot | null {
  if (route !== "qualification-input") return null;
  if (source.zoomFactor !== 1) throw new Error("Qualification input requires an exact shell zoom factor of one.");
  return {
    webContentsId: source.webContentsId,
    activeRoute: route,
    contentBounds: { ...source.contentBounds },
    viewportCssSize: { width: source.contentBounds.width, height: source.contentBounds.height },
    display: {
      id: source.display.id,
      scaleFactor: source.display.scaleFactor,
      bounds: { ...source.display.bounds }
    },
    devicePixelRatio: source.devicePixelRatio ?? source.display.scaleFactor,
    layoutVersion: source.layoutVersion,
    visible: source.visible,
    focused: source.focused
  };
}
