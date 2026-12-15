import type { OfficialApplicationResult } from "../shared/applications";
import type { ResourceManifest, ResourceManifestFile } from "./provisioning/resourceManifest";
import { TRAFFIC_LAB_URL, type TrafficLabServerReceipt } from "./trafficLabServer";

interface TrafficLabServerPort {
  start(): Promise<TrafficLabServerReceipt>;
  stop(): Promise<void>;
}

export interface TrafficLabRuntimeOptions {
  loadVerifiedManifest(): Promise<ResourceManifest>;
  createServer(manifest: ResourceManifest): TrafficLabServerPort;
  verifyHealth(url: typeof TRAFFIC_LAB_URL, indexFile: ResourceManifestFile): Promise<boolean>;
}

export class TrafficLabRuntime {
  private server: TrafficLabServerPort | undefined;
  private launchReceipt: TrafficLabServerReceipt | undefined;
  private generation = 0;
  private latestStopGeneration = 0;
  private transition: Promise<void> = Promise.resolve();

  constructor(private readonly options: TrafficLabRuntimeOptions) {}

  getLaunchUrl(): typeof TRAFFIC_LAB_URL | undefined {
    return this.launchReceipt?.url;
  }

  verify(): Promise<OfficialApplicationResult> {
    const generation = ++this.generation;
    this.launchReceipt = undefined;
    const pending = this.transition.then(() => this.verifyGeneration(generation));
    this.transition = pending.then(() => undefined, () => undefined);
    return pending;
  }

  stop(): Promise<void> {
    const generation = ++this.generation;
    this.latestStopGeneration = generation;
    this.launchReceipt = undefined;
    const pending = this.transition.then(async () => {
      this.launchReceipt = undefined;
      if (this.server) await this.server.stop();
    });
    this.transition = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private async verifyGeneration(generation: number): Promise<OfficialApplicationResult> {
    if (this.wasStoppedAfter(generation)) return serverUnavailableResult();
    let manifest: ResourceManifest;
    try {
      manifest = await this.options.loadVerifiedManifest();
    } catch {
      await this.stopInvalidServer();
      return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid" };
    }
    if (this.wasStoppedAfter(generation)) return serverUnavailableResult();
    const indexFile = manifest.files.find((file) => file.path === "traffic-lab/app/index.html");
    if (!indexFile) {
      await this.stopInvalidServer();
      return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid" };
    }

    let receipt: TrafficLabServerReceipt;
    try {
      this.server ??= this.options.createServer(manifest);
      receipt = await this.server.start();
    } catch (error) {
      await this.stopInvalidServer();
      const portInUse = error instanceof Error && error.message === "TRAFFIC_LAB_PORT_IN_USE";
      return {
        id: "trafficResearchLab",
        status: "needsUser",
        code: portInUse ? "traffic-research-lab-port-in-use" : "traffic-research-lab-server-unavailable"
      };
    }
    if (this.wasStoppedAfter(generation)) return serverUnavailableResult();

    let healthy: boolean;
    try {
      healthy = await this.options.verifyHealth(receipt.url, indexFile);
    } catch {
      healthy = false;
    }
    if (this.wasStoppedAfter(generation)) return serverUnavailableResult();
    if (!healthy) {
      await this.stopInvalidServer();
      return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable" };
    }
    if (this.generation === generation) this.launchReceipt = receipt;
    return { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified" };
  }

  private wasStoppedAfter(generation: number): boolean {
    return this.latestStopGeneration > generation;
  }

  private async stopInvalidServer(): Promise<void> {
    this.launchReceipt = undefined;
    try {
      await this.server?.stop();
    } catch {
      // Verification remains fail-closed when owned-server cleanup also fails.
    }
  }
}

function serverUnavailableResult(): OfficialApplicationResult {
  return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable" };
}
