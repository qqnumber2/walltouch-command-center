import { describe, expect, it, vi } from "vitest";
import { ScreenBrightnessService } from "./screenBrightness";

describe("screen brightness", () => {
  it("uses an honest software fallback when the monitor has no WMI support", async () => {
    const run = vi.fn<(script: string) => Promise<string>>(async () => "");
    const service = new ScreenBrightnessService(run, "win32");
    expect((await service.get()).mode).toBe("software");
    expect(await service.set(35)).toMatchObject({ mode: "software", percent: 35 });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("detects hardware without writing and writes only a validated explicit value", async () => {
    const run = vi.fn<(script: string) => Promise<string>>(async () => "70");
    const service = new ScreenBrightnessService(run, "win32");
    expect(await service.get()).toMatchObject({ mode: "hardware", percent: 70 });
    expect(run.mock.calls[0]?.[0]).not.toContain("Invoke-CimMethod");
    run.mockResolvedValueOnce("40");
    expect(await service.set(40)).toMatchObject({ mode: "hardware", percent: 40 });
    await expect(service.set(0)).rejects.toThrow("Invalid brightness");
    expect(run).toHaveBeenCalledTimes(2);
  });
  it("keeps the last successful brightness when a hardware write fails", async () => {
    const run = vi.fn<(script: string) => Promise<string>>(async () => "80");
    const service = new ScreenBrightnessService(run, "win32");
    await service.get();
    run.mockRejectedValueOnce(new Error("unsupported"));
    await expect(service.set(30)).rejects.toThrow();
    expect((await service.get()).percent).toBe(80);
  });
});
