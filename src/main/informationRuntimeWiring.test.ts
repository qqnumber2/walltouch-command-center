import { describe, expect, it, vi } from "vitest";
import { createInformationRefreshLifecycle } from "./informationRuntimeWiring";

describe("createInformationRefreshLifecycle", () => {
  it("reprojects local Today sources before checking the resume refresh age", async () => {
    const calls: string[] = [];
    const scheduler = {
      setForeground: vi.fn((active: boolean) => calls.push(active ? "foreground" : "background")),
      notifyResume: vi.fn(() => calls.push("resume")),
      stop: vi.fn(() => calls.push("stop"))
    };
    const lifecycle = createInformationRefreshLifecycle({
      scheduler,
      reprojectLocalSources: async () => { calls.push("reproject"); }
    });

    lifecycle.setForeground(false);
    lifecycle.setForeground(true);
    await lifecycle.resume();

    expect(calls).toEqual(["background", "foreground", "reproject", "resume"]);
  });

  it("stops scheduling and suppresses a resume check when disposed during reprojection", async () => {
    let finishReprojection!: () => void;
    const scheduler = {
      setForeground: vi.fn(),
      notifyResume: vi.fn(),
      stop: vi.fn()
    };
    const lifecycle = createInformationRefreshLifecycle({
      scheduler,
      reprojectLocalSources: () => new Promise<void>((resolve) => { finishReprojection = resolve; })
    });

    const resume = lifecycle.resume();
    lifecycle.dispose();
    finishReprojection();
    await resume;

    expect(scheduler.stop).toHaveBeenCalledTimes(1);
    expect(scheduler.notifyResume).not.toHaveBeenCalled();
  });
});
