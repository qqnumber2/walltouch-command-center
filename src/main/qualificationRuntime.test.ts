import { describe, expect, it } from "vitest";
import { qualificationLaunchArgument } from "../shared/qualificationContracts";
import {
  createInputWorkloadSnapshot,
  createCompatibleNodeQpcClock,
  parseQualificationRuntimeConfig,
  qualificationDriverMatches,
  type QualificationShellSnapshotSource
} from "./qualificationRuntime";

const token = "a".repeat(64);
const driverHash = "b".repeat(64);
const traceSessionId = "01234567-89ab-4cde-8fab-0123456789ab";
const inputPipeName = `walltouch-input-workload-${"c".repeat(32)}`;
const controlPipeName = `walltouch-qualification-control-${"d".repeat(32)}`;
const controlSecret = "e".repeat(64);

describe("qualification runtime", () => {
  it("requires exact transient driver authority only for the input route", () => {
    expect(parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], {
      WALLTOUCH_INPUT_AUTH_TOKEN: token,
      WALLTOUCH_INPUT_DRIVER_SHA256: driverHash,
      WALLTOUCH_INPUT_PIPE_NAME: inputPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: controlPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_SECRET: controlSecret,
      WALLTOUCH_QPC_FREQUENCY_HZ: "10000000",
      WALLTOUCH_INPUT_LEASE_DURATION_MS: "9000000",
      WALLTOUCH_TRACE_SESSION_ID: traceSessionId
    })).toEqual({ route: "qualification-input", authenticationToken: token, driverExecutableSha256: driverHash, inputPipeName, controlPipeName, controlSecret, qpcFrequencyHz: 10_000_000, inputLeaseDurationMs: 9_000_000, traceSessionId });
    expect(() => parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], {})).toThrow(/authority/i);
    expect(() => parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], {
      WALLTOUCH_INPUT_AUTH_TOKEN: token,
      WALLTOUCH_INPUT_DRIVER_SHA256: driverHash,
      WALLTOUCH_INPUT_PIPE_NAME: "walltouch-input-workload",
      WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: controlPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_SECRET: controlSecret,
      WALLTOUCH_QPC_FREQUENCY_HZ: "10000000",
      WALLTOUCH_TRACE_SESSION_ID: traceSessionId
    })).toThrow(/authority/i);
    expect(() => parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], {
      WALLTOUCH_INPUT_AUTH_TOKEN: token,
      WALLTOUCH_INPUT_DRIVER_SHA256: driverHash,
      WALLTOUCH_INPUT_PIPE_NAME: inputPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: controlPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_SECRET: token,
      WALLTOUCH_QPC_FREQUENCY_HZ: "10000000",
      WALLTOUCH_TRACE_SESSION_ID: traceSessionId
    })).toThrow(/distinct/i);
    expect(parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-touch")], {})).toEqual({ route: "qualification-touch" });
    expect(parseQualificationRuntimeConfig("qualification", [], {})).toEqual({ route: null });
  });

  it("accepts only a bounded interaction-soak lease override and defaults ordinary qualification to two minutes", () => {
    const base = {
      WALLTOUCH_INPUT_AUTH_TOKEN: token, WALLTOUCH_INPUT_DRIVER_SHA256: driverHash, WALLTOUCH_INPUT_PIPE_NAME: inputPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: controlPipeName, WALLTOUCH_QUALIFICATION_CONTROL_SECRET: controlSecret,
      WALLTOUCH_QPC_FREQUENCY_HZ: "10000000", WALLTOUCH_TRACE_SESSION_ID: traceSessionId
    };
    expect(parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], base)).toMatchObject({ inputLeaseDurationMs: 120_000 });
    expect(() => parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-input")], { ...base, WALLTOUCH_INPUT_LEASE_DURATION_MS: "9000001" })).toThrow(/lease|authority/i);
    expect(() => parseQualificationRuntimeConfig("qualification", [qualificationLaunchArgument("qualification-touch")], { WALLTOUCH_INPUT_LEASE_DURATION_MS: "9000000" })).toThrow(/input route/i);
  });

  it("rejects qualification authority outside its immutable profile and compares both secrets exactly", () => {
    expect(() => parseQualificationRuntimeConfig("release", [qualificationLaunchArgument("qualification-input")], {
      WALLTOUCH_INPUT_AUTH_TOKEN: token,
      WALLTOUCH_INPUT_DRIVER_SHA256: driverHash,
      WALLTOUCH_INPUT_PIPE_NAME: inputPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: controlPipeName,
      WALLTOUCH_QUALIFICATION_CONTROL_SECRET: controlSecret,
      WALLTOUCH_QPC_FREQUENCY_HZ: "10000000",
      WALLTOUCH_TRACE_SESSION_ID: traceSessionId
    })).toThrow(/qualification profile/i);
    expect(qualificationDriverMatches({ authenticationToken: token, executableSha256: driverHash }, token, driverHash)).toBe(true);
    expect(qualificationDriverMatches({ authenticationToken: "c".repeat(64), executableSha256: driverHash }, token, driverHash)).toBe(false);
    expect(qualificationDriverMatches({ authenticationToken: token, executableSha256: "c".repeat(64) }, token, driverHash)).toBe(false);
  });

  it("derives raw QPC ticks from Node hrtime only when the scaling round-trip is exact", () => {
    const clock = createCompatibleNodeQpcClock(10_000_000, traceSessionId, () => 123_456_700n);
    expect(clock).toMatchObject({ domain: "qpc", frequencyHz: 10_000_000, traceSessionId });
    expect(clock.sampleTicks()).toBe(1_234_567);
    expect(() => createCompatibleNodeQpcClock(3_000_000, traceSessionId, () => 1n)).toThrow(/compatible|divisible/i);
    const inexact = createCompatibleNodeQpcClock(10_000_000, traceSessionId, () => 123_456_701n);
    expect(() => inexact.sampleTicks()).toThrow(/round-trip/i);
  });

  it("builds an authoritative focused shell snapshot without renderer-supplied authority", () => {
    const source: QualificationShellSnapshotSource = {
      webContentsId: 42,
      contentBounds: { x: -1440, y: 0, width: 1440, height: 2560 },
      display: { id: 8, scaleFactor: 1.25, bounds: { x: -1440, y: 0, width: 1440, height: 2560 } },
      layoutVersion: 7,
      zoomFactor: 1,
      visible: true,
      focused: true
    };
    expect(createInputWorkloadSnapshot("qualification-input", source)).toEqual({
      webContentsId: 42,
      activeRoute: "qualification-input",
      contentBounds: source.contentBounds,
      viewportCssSize: { width: 1440, height: 2560 },
      display: source.display,
      devicePixelRatio: 1.25,
      layoutVersion: 7,
      visible: true,
      focused: true
    });
    expect(createInputWorkloadSnapshot("qualification-touch", source)).toBeNull();
    expect(createInputWorkloadSnapshot(null, source)).toBeNull();
    expect(() => createInputWorkloadSnapshot("qualification-input", { ...source, zoomFactor: 1.1 })).toThrow(/zoom/i);
  });
});
