import { describe, expect, it, vi } from "vitest";
import type { OfficialApplicationResult } from "../../shared/applications";
import {
  OfficialApplications,
  type InstalledApplicationEvidence
} from "./officialApplications";

const microsoftPublisher = "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US";
const openAiPublisher = "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B";

function chatGpt(overrides: Partial<InstalledApplicationEvidence> = {}): InstalledApplicationEvidence {
  return {
    packageName: "OpenAI.Codex",
    family: "OpenAI.Codex_2p2nqsd0c76g0",
    publisher: openAiPublisher,
    signatureKind: "Store",
    signatureStatus: "Ok",
    appUserModelIds: ["OpenAI.Codex_2p2nqsd0c76g0!App"],
    displayName: "Any display name",
    ...overrides
  };
}

function setup(options: {
  packages?: InstalledApplicationEvidence[];
  edgeExists?: boolean;
  edgeSignature?: { status: string; signerSubject: string };
  traffic?: {
    check(): Promise<OfficialApplicationResult>;
    ensure(): Promise<OfficialApplicationResult>;
  };
} = {}) {
  const packages = options.packages ?? [];
  const packageManager = { ensure: vi.fn(async () => ({ status: "installed" as const, exitCode: 0 as const })) };
  const launchShell = vi.fn(async () => 0);
  const applications = new OfficialApplications({
    packageManager,
    applicationInventory: { listPackages: vi.fn(async () => packages) },
    authenticode: {
      inspect: vi.fn(async () => options.edgeSignature ?? { status: "Valid", signerSubject: microsoftPublisher })
    },
    fileSystem: { exists: vi.fn(async () => options.edgeExists ?? false) },
    launchShell,
    trafficResearchLab: options.traffic
  });
  return { applications, packageManager, launchShell };
}

describe("OfficialApplications", () => {
  it("verifies Edge only at a supported exact path with Microsoft publisher evidence", async () => {
    const { applications } = setup({ edgeExists: true });
    await expect(applications.check("microsoftEdge")).resolves.toEqual({
      id: "microsoftEdge", status: "verified", code: "microsoft-edge-verified"
    });
    await expect(applications.verifyEdgeForLaunch("C:\\Edge\\msedge.exe")).resolves.toBe(false);
    await expect(applications.verifyEdgeForLaunch("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe")).resolves.toBe(true);
  });

  it("rejects an invalid Edge Authenticode status or publisher", async () => {
    const invalidStatus = setup({ edgeExists: true, edgeSignature: { status: "UnknownError", signerSubject: microsoftPublisher } });
    await expect(invalidStatus.applications.check("microsoftEdge")).resolves.toMatchObject({
      status: "failed", code: "microsoft-edge-publisher-invalid"
    });
    const invalidPublisher = setup({ edgeExists: true, edgeSignature: { status: "Valid", signerSubject: "CN=Attacker" } });
    await expect(invalidPublisher.applications.verifyEdgeForLaunch("C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe")).resolves.toBe(false);
  });

  it("prefers the verified unified Codex identity over the verified classic identity", async () => {
    const classic = chatGpt({
      packageName: "OpenAI.ChatGPT-Desktop",
      family: "OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0",
      appUserModelIds: ["OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!App"]
    });
    const { applications, launchShell } = setup({ packages: [classic, chatGpt()] });

    await expect(applications.check("chatgptDesktop")).resolves.toEqual({
      id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified"
    });
    await expect(applications.launchChatGptDesktop(async () => undefined)).resolves.toEqual({ status: "launched" });
    expect(launchShell).toHaveBeenCalledWith("C:\\Windows\\explorer.exe", [
      "shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App"
    ], { shell: false, windowsHide: false, stdio: "ignore" });
  });

  it.each([
    [{ publisher: "CN=Attacker" }, "chatgpt-desktop-publisher-invalid"],
    [{ signatureKind: "Developer" }, "chatgpt-desktop-identity-invalid"],
    [{ signatureStatus: "Tampered" }, "chatgpt-desktop-identity-invalid"],
    [{ family: "OpenAI.Codex_attacker" }, "chatgpt-desktop-identity-invalid"],
    [{ appUserModelIds: ["Attacker!App"] }, "chatgpt-desktop-identity-invalid"]
  ] as const)("rejects a ChatGPT package that breaks a build-known identity binding %#", async (override, code) => {
    const { applications, launchShell } = setup({ packages: [chatGpt(override)] });
    await expect(applications.check("chatgptDesktop")).resolves.toMatchObject({ status: "failed", code });
    await expect(applications.launchChatGptDesktop(async () => undefined)).rejects.toThrow("CHATGPT_DESKTOP_IDENTITY_INVALID");
    expect(launchShell).not.toHaveBeenCalled();
  });

  it("does not use unmeasured Store labels in the ChatGPT trust decision", async () => {
    const packageWithUnmeasuredLabels = {
      ...chatGpt(),
      storeProductId: "UNEXPECTED",
      source: "winget"
    };
    const { applications } = setup({ packages: [packageWithUnmeasuredLabels] });

    await expect(applications.check("chatgptDesktop")).resolves.toEqual({
      id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified"
    });
  });

  it("does not infer ChatGPT identity from display name", async () => {
    const { applications } = setup({ packages: [chatGpt({ packageName: "Attacker.Package", displayName: "ChatGPT" })] });
    await expect(applications.check("chatgptDesktop")).resolves.toEqual({
      id: "chatgptDesktop", status: "needsUser", code: "chatgpt-desktop-install-required"
    });
  });

  it("ensures Edge and ChatGPT through only their closed internal package mappings", async () => {
    const edge = setup({ edgeExists: false });
    await expect(edge.applications.ensure("microsoftEdge")).resolves.toMatchObject({
      id: "microsoftEdge", status: "needsUser"
    });
    expect(edge.packageManager.ensure).toHaveBeenCalledWith("microsoft-edge");

    const chat = setup({ packages: [] });
    await expect(chat.applications.ensure("chatgptDesktop")).resolves.toMatchObject({
      id: "chatgptDesktop", status: "needsUser"
    });
    expect(chat.packageManager.ensure).toHaveBeenCalledWith("openai-chatgpt");
  });

  it("keeps Traffic Research Lab fail-closed behind the injected verification port", async () => {
    const defaulted = setup();
    await expect(defaulted.applications.check("trafficResearchLab")).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid"
    });

    const blocked: OfficialApplicationResult = {
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-server-unavailable"
    };
    const traffic = { check: vi.fn(async () => blocked), ensure: vi.fn(async () => blocked) };
    const injected = setup({ traffic });
    await expect(injected.applications.ensure("trafficResearchLab")).resolves.toEqual(blocked);
    expect(traffic.ensure).toHaveBeenCalledTimes(1);
  });

  it("rejects a widened result from the Traffic Research Lab verification port", async () => {
    const widened = {
      id: "microsoftEdge", status: "verified", code: "microsoft-edge-verified"
    } as OfficialApplicationResult;
    const traffic = { check: vi.fn(async () => widened), ensure: vi.fn(async () => widened) };
    const { applications } = setup({ traffic });

    await expect(applications.check("trafficResearchLab")).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid"
    });
  });

  it.each([
    { id: "trafficResearchLab", status: "verified", code: "microsoft-edge-verified" },
    { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-server-unavailable" },
    { id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-verified" }
  ] as const)("fails closed for a mismatched Traffic Research Lab status and code: $status/$code", async (mismatched) => {
    const result = mismatched as OfficialApplicationResult;
    const traffic = { check: vi.fn(async () => result), ensure: vi.fn(async () => result) };
    const { applications } = setup({ traffic });

    await expect(applications.check("trafficResearchLab")).resolves.toEqual({
      id: "trafficResearchLab", status: "needsUser", code: "traffic-research-lab-resource-invalid"
    });
  });

  it("rejects runtime widening outside the closed three-ID application domain", async () => {
    const { applications, packageManager } = setup();
    await expect(applications.check("arbitrary" as never)).rejects.toThrow("OFFICIAL_APPLICATION_ID_INVALID");
    await expect(applications.ensure({ packageId: "attacker" } as never)).rejects.toThrow("OFFICIAL_APPLICATION_ID_INVALID");
    expect(packageManager.ensure).not.toHaveBeenCalled();
  });
});
