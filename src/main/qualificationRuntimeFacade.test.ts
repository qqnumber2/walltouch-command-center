import { describe, expect, it, vi } from "vitest";
import { createQualificationRuntimeFacade } from "./qualificationRuntimeFacade";
import type { QualificationControlBridgeOptions } from "./qualificationControlBridge";

const traceSessionId = "01234567-89ab-4cde-8fab-0123456789ab";
const environment = () => ({
  WALLTOUCH_INPUT_AUTH_TOKEN: "a".repeat(64),
  WALLTOUCH_INPUT_DRIVER_SHA256: "b".repeat(64),
  WALLTOUCH_INPUT_PIPE_NAME: `walltouch-input-workload-${"c".repeat(32)}`,
  WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME: `walltouch-qualification-control-${"d".repeat(32)}`,
  WALLTOUCH_QUALIFICATION_CONTROL_SECRET: "e".repeat(64),
  WALLTOUCH_QPC_FREQUENCY_HZ: "10000000",
  WALLTOUCH_TRACE_SESSION_ID: traceSessionId
});

describe("qualification runtime facade", () => {
  it("starts both randomized authenticated qualification pipes and delegates only narrow evidence callbacks", async () => {
    const inputServer = { server: {} as never, cancel: vi.fn(), close: vi.fn(async () => undefined) };
    const startInputPipe = vi.fn(() => inputServer);
    const control = { start: vi.fn(async () => undefined), close: vi.fn(async () => undefined) };
    const createControl = vi.fn((options: QualificationControlBridgeOptions) => {
      void options;
      return control;
    });
    const ready = vi.fn(async () => ({
      id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11",
      nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 as const
    }));
    const setScene = vi.fn(async () => undefined);
    const samplePerformance = vi.fn(async () => ({
      themeId: "open-house" as const, decodedThemeBytes: 24, liveAudioNodeCount: 0, cacheBytes: 0,
      safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 }
    }));
    const invalidateInput = vi.fn(async () => undefined);
    const runtimeEnvironment = environment();
    const facade = createQualificationRuntimeFacade({
      profile: "qualification",
      argv: ["--walltouch-qualification-route=qualification-input"],
      environment: runtimeEnvironment,
      qualificationPid: 321,
      trustedShellId: () => 42,
      shellSnapshotSource: () => null,
      dipToScreenPoint: (point) => point,
      sendInputState: vi.fn(),
      ready,
      setScene,
      samplePerformance,
      invalidateInput,
      startInputPipe,
      createControl
    });

    await facade.start();

    const shellQuery = new URLSearchParams("safe=1");
    facade.configureShellQuery(shellQuery);
    expect(shellQuery.toString()).toContain("safe=1");
    expect(shellQuery.toString()).toContain("qualificationRoute=qualification-input");

    expect(startInputPipe).toHaveBeenCalledWith(expect.anything(), `walltouch-input-workload-${"c".repeat(32)}`);
    expect(createControl).toHaveBeenCalledOnce();
    const controlOptions = createControl.mock.calls[0]![0];
    expect(controlOptions).toMatchObject({
      profile: "qualification", route: "qualification-input", rootProcessId: 321,
      pipeName: `walltouch-qualification-control-${"d".repeat(32)}`, traceSessionId
    });
    expect(controlOptions.controlSecret).toEqual(Buffer.from("e".repeat(64), "hex"));
    expect(controlOptions.inputAuthenticationSecret).toEqual(Buffer.from("a".repeat(64), "hex"));
    await expect(controlOptions.ready(new AbortController().signal)).resolves.toMatchObject({ cpuModel: "Intel N100" });
    await controlOptions.setScene("open-house", "cinematic", new AbortController().signal);
    await expect(controlOptions.samplePerformance(new AbortController().signal)).resolves.toMatchObject({ decodedThemeBytes: 24 });
    await controlOptions.invalidateInput(new AbortController().signal);
    expect(setScene).toHaveBeenCalledWith("open-house", "cinematic", expect.any(AbortSignal));
    expect(samplePerformance).toHaveBeenCalledOnce();
    expect(invalidateInput).toHaveBeenCalledOnce();
    expect(runtimeEnvironment).not.toHaveProperty("WALLTOUCH_INPUT_AUTH_TOKEN");
    expect(runtimeEnvironment).not.toHaveProperty("WALLTOUCH_QUALIFICATION_CONTROL_SECRET");

    await facade.close();
    expect(inputServer.close).toHaveBeenCalledOnce();
    expect(control.close).toHaveBeenCalledOnce();
  });

  it("closes the input pipe and control authority when control startup fails", async () => {
    const inputServer = { server: {} as never, cancel: vi.fn(), close: vi.fn(async () => undefined) };
    const control = { start: vi.fn(async () => { throw new Error("control failed"); }), close: vi.fn(async () => undefined) };
    const runtimeEnvironment = environment();
    const facade = createQualificationRuntimeFacade({
      profile: "qualification", argv: ["--walltouch-qualification-route=qualification-input"], environment: runtimeEnvironment,
      qualificationPid: 321, trustedShellId: () => 42, shellSnapshotSource: () => null, dipToScreenPoint: (point) => point,
      sendInputState: vi.fn(),
      ready: vi.fn() as never, setScene: vi.fn(), samplePerformance: vi.fn() as never, invalidateInput: vi.fn(),
      startInputPipe: () => inputServer,
      createControl: () => control
    });

    await expect(facade.start()).rejects.toThrow("control failed");
    expect(inputServer.close).toHaveBeenCalledOnce();
    expect(control.close).toHaveBeenCalledOnce();
    await expect(facade.start()).rejects.toThrow(/closed/i);
  });

  it("routes every runtime invalidation to the authenticated input pipe cancellation channel", async () => {
    const inputServer = {
      server: {} as never,
      cancel: vi.fn(),
      close: vi.fn(async () => undefined)
    };
    const facade = createQualificationRuntimeFacade({
      profile: "qualification", argv: ["--walltouch-qualification-route=qualification-input"], environment: environment(),
      qualificationPid: 321, trustedShellId: () => 42, shellSnapshotSource: () => null, dipToScreenPoint: (point) => point,
      sendInputState: vi.fn(), ready: vi.fn() as never, setScene: vi.fn(), samplePerformance: vi.fn() as never,
      invalidateInput: vi.fn(), startInputPipe: () => inputServer,
      createControl: () => ({ start: vi.fn(async () => undefined), close: vi.fn(async () => undefined) })
    });
    await facade.start();

    facade.invalidate("lock");

    expect(inputServer.cancel).toHaveBeenCalledOnce();
    expect(inputServer.cancel).toHaveBeenCalledWith("lock");
  });
});
