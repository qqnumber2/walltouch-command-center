import { waitForStartupSmokeReadiness } from "./startupSmoke";

describe("startup smoke readiness", () => {
  it("waits for provisioning persistence before validating the shell preload", async () => {
    let resolveProvisioning!: () => void;
    const provisioning = new Promise<void>((resolve) => { resolveProvisioning = resolve; });
    const checkPreload = vi.fn(async () => true);

    const readiness = waitForStartupSmokeReadiness({ provisioning, checkPreload });
    await Promise.resolve();
    expect(checkPreload).not.toHaveBeenCalled();

    resolveProvisioning();
    await expect(readiness).resolves.toBeUndefined();
    expect(checkPreload).toHaveBeenCalledTimes(1);
  });

  it("rejects when the shell preload bridge is unavailable after provisioning", async () => {
    await expect(waitForStartupSmokeReadiness({
      provisioning: Promise.resolve(),
      checkPreload: async () => false
    })).rejects.toThrow("The shell preload bridge was not exposed.");
  });
});
