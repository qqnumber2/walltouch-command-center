import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { ResourceManifest } from "./provisioning/resourceManifest";
import { TRAFFIC_LAB_URL } from "./trafficLabServer";
import { TrafficLabRuntime } from "./trafficLabRuntime";

const index = Buffer.from("index");
const manifest: ResourceManifest = {
  version: 1,
  files: [{
    path: "traffic-lab/app/index.html",
    bytes: index.byteLength,
    mediaType: "text/html; charset=utf-8",
    sha256: createHash("sha256").update(index).digest("hex")
  }]
};

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

describe("TrafficLabRuntime", () => {
  it("clears an earlier launch capability and stops its server when a later repair recheck fails", async () => {
    let resourcesValid = true;
    let healthValid = true;
    let healthThrows = false;
    const server = {
      start: vi.fn(async () => ({ url: TRAFFIC_LAB_URL })),
      stop: vi.fn(async () => undefined)
    };
    const runtime = new TrafficLabRuntime({
      loadVerifiedManifest: vi.fn(async () => {
        if (!resourcesValid) throw new Error("invalid resources");
        return manifest;
      }),
      createServer: vi.fn(() => server),
      verifyHealth: vi.fn(async () => {
        if (healthThrows) throw new Error("health unavailable");
        return healthValid;
      })
    });

    await expect(runtime.verify()).resolves.toEqual({
      id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified"
    });
    expect(runtime.getLaunchUrl()).toBe(TRAFFIC_LAB_URL);

    resourcesValid = false;
    await expect(runtime.verify()).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid"
    });
    expect(runtime.getLaunchUrl()).toBeUndefined();
    expect(server.stop).toHaveBeenCalledTimes(1);

    resourcesValid = true;
    healthValid = false;
    await expect(runtime.verify()).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable"
    });
    expect(runtime.getLaunchUrl()).toBeUndefined();
    expect(server.stop).toHaveBeenCalledTimes(2);

    healthValid = true;
    healthThrows = true;
    await expect(runtime.verify()).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable"
    });
    expect(runtime.getLaunchUrl()).toBeUndefined();
    expect(server.stop).toHaveBeenCalledTimes(3);
  });

  it("does not publish an older successful verification after a newer verification fails", async () => {
    const firstHealth = deferred<boolean>();
    const server = {
      start: vi.fn(async () => ({ url: TRAFFIC_LAB_URL })),
      stop: vi.fn(async () => undefined)
    };
    const verifyHealth = vi.fn()
      .mockImplementationOnce(() => firstHealth.promise)
      .mockResolvedValueOnce(false);
    const runtime = new TrafficLabRuntime({
      loadVerifiedManifest: vi.fn(async () => manifest),
      createServer: vi.fn(() => server),
      verifyHealth
    });

    const older = runtime.verify();
    await vi.waitFor(() => expect(verifyHealth).toHaveBeenCalledTimes(1));
    const newer = runtime.verify();
    firstHealth.resolve(true);

    await expect(older).resolves.toEqual({
      id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified"
    });
    await expect(newer).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable"
    });
    expect(runtime.getLaunchUrl()).toBeUndefined();
  });

  it("prevents an in-flight verification from starting or publishing after stop invalidates it", async () => {
    const loaded = deferred<ResourceManifest>();
    const loadStarted = deferred<void>();
    const server = {
      start: vi.fn(async () => ({ url: TRAFFIC_LAB_URL })),
      stop: vi.fn(async () => undefined)
    };
    const runtime = new TrafficLabRuntime({
      loadVerifiedManifest: vi.fn(() => {
        loadStarted.resolve();
        return loaded.promise;
      }),
      createServer: vi.fn(() => server),
      verifyHealth: vi.fn(async () => true)
    });

    const verifying = runtime.verify();
    await loadStarted.promise;
    const stopping = runtime.stop();
    loaded.resolve(manifest);

    await expect(verifying).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable"
    });
    await stopping;
    expect(server.start).not.toHaveBeenCalled();
    expect(runtime.getLaunchUrl()).toBeUndefined();
  });

  it("settles concurrent successful verifications in invocation order on one shared server", async () => {
    const events: string[] = [];
    let verification = 0;
    const server = {
      start: vi.fn(async () => {
        events.push(`start-${verification}`);
        return { url: TRAFFIC_LAB_URL };
      }),
      stop: vi.fn(async () => undefined)
    };
    const runtime = new TrafficLabRuntime({
      loadVerifiedManifest: vi.fn(async () => {
        verification += 1;
        events.push(`load-${verification}`);
        return manifest;
      }),
      createServer: vi.fn(() => server),
      verifyHealth: vi.fn(async () => {
        events.push(`health-${verification}`);
        return true;
      })
    });

    const first = runtime.verify();
    const second = runtime.verify();
    await expect(Promise.all([first, second])).resolves.toEqual([
      { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified" },
      { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified" }
    ]);

    expect(events).toEqual(["load-1", "start-1", "health-1", "load-2", "start-2", "health-2"]);
    expect(runtime.getLaunchUrl()).toBe(TRAFFIC_LAB_URL);
  });
});
