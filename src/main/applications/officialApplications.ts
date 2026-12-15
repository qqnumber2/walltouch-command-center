import {
  officialApplicationResultSchema,
  type OfficialApplicationId,
  type OfficialApplicationResult
} from "../../shared/applications";
import type { AuthenticodeEvidence, InstallablePackageId, WindowsPackageManager } from "./windowsPackageManager";

const supportedEdgePaths = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
] as const;
const microsoftPublisher = "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US";
const openAiPublisher = "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B";

const chatGptIdentities = [
  { packageName: "OpenAI.Codex", family: "OpenAI.Codex_2p2nqsd0c76g0", appUserModelId: "OpenAI.Codex_2p2nqsd0c76g0!App" },
  { packageName: "OpenAI.ChatGPT-Desktop", family: "OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0", appUserModelId: "OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!App" }
] as const;
const trafficResearchLabCodes: ReadonlySet<OfficialApplicationResult["code"]> = new Set([
  "traffic-research-lab-verified",
  "traffic-research-lab-install-required",
  "traffic-research-lab-owner-action-required",
  "traffic-research-lab-timeout",
  "traffic-research-lab-failed",
  "traffic-research-lab-resource-invalid",
  "traffic-research-lab-server-unavailable",
  "traffic-research-lab-port-in-use"
]);

export interface InstalledApplicationEvidence {
  packageName: string;
  family: string;
  publisher: string;
  signatureKind: string;
  signatureStatus: string;
  appUserModelIds: readonly string[];
  displayName?: string;
}

export interface TrafficResearchLabVerificationPort {
  check(): Promise<OfficialApplicationResult>;
  ensure(): Promise<OfficialApplicationResult>;
}

export interface OfficialApplicationsOptions {
  packageManager: Pick<WindowsPackageManager, "ensure">;
  applicationInventory: {
    listPackages(): Promise<readonly InstalledApplicationEvidence[]>;
  };
  authenticode: {
    inspect(executablePath: string): Promise<AuthenticodeEvidence>;
  };
  fileSystem: {
    exists(path: string): Promise<boolean>;
  };
  launchShell: (
    executablePath: "C:\\Windows\\explorer.exe",
    args: readonly [string],
    options: { shell: false; windowsHide: false; stdio: "ignore" }
  ) => Promise<number>;
  trafficResearchLab?: TrafficResearchLabVerificationPort;
}

const failClosedTrafficResearchLab: TrafficResearchLabVerificationPort = {
  async check() {
    return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid" };
  },
  async ensure() {
    return { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid" };
  }
};

export class OfficialApplications {
  private readonly trafficResearchLab: TrafficResearchLabVerificationPort;

  constructor(private readonly options: OfficialApplicationsOptions) {
    this.trafficResearchLab = options.trafficResearchLab ?? failClosedTrafficResearchLab;
  }

  async check(id: OfficialApplicationId): Promise<OfficialApplicationResult> {
    this.assertApplicationId(id);
    switch (id) {
      case "microsoftEdge":
        return this.checkEdge();
      case "chatgptDesktop":
        return this.checkChatGpt();
      case "trafficResearchLab":
        return this.checkTrafficResearchLab();
    }
  }

  async ensure(id: OfficialApplicationId): Promise<OfficialApplicationResult> {
    this.assertApplicationId(id);
    if (id === "trafficResearchLab") return this.ensureTrafficResearchLab();

    const current = await this.check(id);
    if (current.status === "verified") return current;
    const packageId: InstallablePackageId = id === "microsoftEdge" ? "microsoft-edge" : "openai-chatgpt";
    try {
      await this.options.packageManager.ensure(packageId);
    } catch (error) {
      const timeout = typeof error === "object" && error !== null && "code" in error && error.code === "WINGET_TIMEOUT";
      return id === "microsoftEdge"
        ? { id, status: timeout ? "failed" : "needsUser", code: timeout ? "microsoft-edge-timeout" : "microsoft-edge-owner-action-required" }
        : { id, status: timeout ? "failed" : "needsUser", code: timeout ? "chatgpt-desktop-timeout" : "chatgpt-desktop-owner-action-required" };
    }
    return this.check(id);
  }

  async verifyEdgeForLaunch(path: string): Promise<boolean> {
    if (!supportedEdgePaths.some((candidate) => candidate === path)) return false;
    try {
      const signature = await this.options.authenticode.inspect(path);
      return signature.status === "Valid" && signature.signerSubject === microsoftPublisher;
    } catch {
      return false;
    }
  }

  async launchChatGptDesktop(assertAuthorized: () => Promise<void>): Promise<{ status: "launched" }> {
    const identity = await this.findChatGptIdentity();
    if (identity.kind !== "verified") throw new Error("CHATGPT_DESKTOP_IDENTITY_INVALID");
    await assertAuthorized();
    try {
      const exitCode = await this.options.launchShell(
        "C:\\Windows\\explorer.exe",
        [`shell:AppsFolder\\${identity.appUserModelId}`],
        { shell: false, windowsHide: false, stdio: "ignore" }
      );
      if (exitCode !== 0) throw new Error("CHATGPT_DESKTOP_LAUNCH_FAILED");
      return { status: "launched" };
    } catch (error) {
      if (error instanceof Error && error.message === "CHATGPT_DESKTOP_LAUNCH_FAILED") throw error;
      throw new Error("CHATGPT_DESKTOP_LAUNCH_FAILED", { cause: error });
    }
  }

  private async checkEdge(): Promise<OfficialApplicationResult> {
    let found = false;
    for (const path of supportedEdgePaths) {
      if (!await this.options.fileSystem.exists(path)) continue;
      found = true;
      if (await this.verifyEdgeForLaunch(path)) {
        return { id: "microsoftEdge", status: "verified", code: "microsoft-edge-verified" };
      }
    }
    return found
      ? { id: "microsoftEdge", status: "failed", code: "microsoft-edge-publisher-invalid" }
      : { id: "microsoftEdge", status: "needsUser", code: "microsoft-edge-install-required" };
  }

  private async checkChatGpt(): Promise<OfficialApplicationResult> {
    const identity = await this.findChatGptIdentity();
    if (identity.kind === "verified") {
      return { id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified" };
    }
    if (identity.kind === "publisherInvalid") {
      return { id: "chatgptDesktop", status: "failed", code: "chatgpt-desktop-publisher-invalid" };
    }
    if (identity.kind === "identityInvalid") {
      return { id: "chatgptDesktop", status: "failed", code: "chatgpt-desktop-identity-invalid" };
    }
    return { id: "chatgptDesktop", status: "needsUser", code: "chatgpt-desktop-install-required" };
  }

  private async findChatGptIdentity(): Promise<
    | { kind: "verified"; appUserModelId: string }
    | { kind: "publisherInvalid" | "identityInvalid" | "notInstalled" }
  > {
    const packages = await this.options.applicationInventory.listPackages();
    let invalidKind: "publisherInvalid" | "identityInvalid" | undefined;
    for (const identity of chatGptIdentities) {
      const matchingName = packages.filter((candidate) => candidate.packageName === identity.packageName);
      for (const candidate of matchingName) {
        if (candidate.publisher !== openAiPublisher) {
          invalidKind ??= "publisherInvalid";
          continue;
        }
        const identityMatches = candidate.family === identity.family
          && candidate.signatureKind === "Store"
          && candidate.signatureStatus === "Ok"
          && candidate.appUserModelIds.includes(identity.appUserModelId);
        if (identityMatches) return { kind: "verified", appUserModelId: identity.appUserModelId };
        invalidKind ??= "identityInvalid";
      }
    }
    return invalidKind ? { kind: invalidKind } : { kind: "notInstalled" };
  }

  private async checkTrafficResearchLab(): Promise<OfficialApplicationResult> {
    try {
      return this.validateTrafficResearchLabResult(await this.trafficResearchLab.check());
    } catch {
      return failClosedTrafficResearchLab.check();
    }
  }

  private async ensureTrafficResearchLab(): Promise<OfficialApplicationResult> {
    try {
      return this.validateTrafficResearchLabResult(await this.trafficResearchLab.ensure());
    } catch {
      return failClosedTrafficResearchLab.ensure();
    }
  }

  private validateTrafficResearchLabResult(result: unknown): OfficialApplicationResult {
    const parsed = officialApplicationResultSchema.safeParse(result);
    if (!parsed.success || parsed.data.id !== "trafficResearchLab") throw new Error("TRAFFIC_RESEARCH_LAB_RESULT_INVALID");
    if (!trafficResearchLabCodes.has(parsed.data.code)) throw new Error("TRAFFIC_RESEARCH_LAB_RESULT_INVALID");
    const hasVerifiedStatus = parsed.data.status === "verified";
    const hasVerifiedCode = parsed.data.code === "traffic-research-lab-verified";
    if (hasVerifiedStatus !== hasVerifiedCode) throw new Error("TRAFFIC_RESEARCH_LAB_RESULT_INVALID");
    return parsed.data;
  }

  private assertApplicationId(id: OfficialApplicationId): void {
    if (id !== "microsoftEdge" && id !== "chatgptDesktop" && id !== "trafficResearchLab") {
      throw new Error("OFFICIAL_APPLICATION_ID_INVALID");
    }
  }
}
