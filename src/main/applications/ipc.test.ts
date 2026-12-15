import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createProvisioningState, provisioningStepIds, providerOnboardingIds } from "../../shared/provisioning";
import type { ProvisioningSnapshot } from "../../shared/provisioning";
import { OfficialApplications } from "./officialApplications";
import { assertFreshUserActivation, registerApplicationsIpc } from "./ipc";

function readySnapshot(): ProvisioningSnapshot {
  const state = createProvisioningState("0.3.0", "2026-08-30T12:00:00.000Z");
  for (const id of provisioningStepIds) state.steps[id].status = "passed";
  state.applications.microsoftEdge = {
    status: "verified", updatedAt: state.createdAt, code: "microsoft-edge-verified"
  };
  state.applications.chatgptDesktop = {
    status: "verified", updatedAt: state.createdAt, code: "chatgpt-desktop-verified"
  };
  state.applications.trafficResearchLab = {
    status: "verified", updatedAt: state.createdAt, code: "traffic-research-lab-verified"
  };
  for (const id of providerOnboardingIds) {
    state.providers[id].launchVerified = true;
    state.providers[id].ownerConfirmedSignedIn = true;
  }
  return { ...state, resumeStepId: null, ready: true };
}

// The retired setup dependency is retained only as a regression tripwire: a
// launch must not consult it, regardless of unfinished setup elsewhere.
type TestDependencies = Parameters<typeof registerApplicationsIpc>[1] & { provisioning: { getSnapshot(): Promise<ProvisioningSnapshot> } };

function setup(overrides: Partial<TestDependencies> = {}) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const dependencies: TestDependencies = {
    provisioning: { getSnapshot: vi.fn(async () => readySnapshot()) },
    officialApplications: {
      check: vi.fn(async () => ({ id: "chatgptDesktop" as const, status: "verified" as const, code: "chatgpt-desktop-verified" as const })),
      launchChatGptDesktop: vi.fn(async (assertAuthorized: () => Promise<void>) => {
        await assertAuthorized();
        return { status: "launched" as const };
      })
    },
    isSafeRecoveryActive: vi.fn(() => false),
    hasRecentGesture: vi.fn(() => true),
    onLaunched: vi.fn(),
    launchChatGptWebFallback: vi.fn(async (assertAuthorized: () => Promise<void>) => {
      await assertAuthorized();
      return { status: "launched" as const };
    }),
    launchInformationApplication: vi.fn(async (_applicationId: string, assertAuthorized: () => Promise<void>) => { await assertAuthorized(); }),
    assertTrusted: vi.fn(),
    ...overrides
  };
  registerApplicationsIpc({ handle: (channel, handler) => void handlers.set(channel, handler) }, dependencies);
  return { handler: handlers.get("applications:launch-chatgpt")!, catalogHandler: handlers.get("applications:catalog:launch")!, dependencies };
}

describe("applications IPC", () => {
  it("opens verified apps and explicit website shortcuts while unrelated setup is unfinished", async () => {
    const incomplete = { ...createProvisioningState("0.4.37", "2026-09-09T12:00:00.000Z"), resumeStepId: null, ready: false };
    const { handler, catalogHandler, dependencies } = setup({
      provisioning: { getSnapshot: vi.fn(async () => incomplete) }
    });
    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(dependencies.officialApplications.check).toHaveBeenCalledWith("chatgptDesktop");
    await expect(catalogHandler({ sender: { id: 7 } }, { applicationId: "google-calendar-web" })).resolves.toBeUndefined();
    expect(dependencies.launchInformationApplication).toHaveBeenCalledWith("google-calendar-web", expect.any(Function));
  });
  it("requires a trusted fresh gesture and resolves a semantic catalog id only in main", async () => {
    // Catches a generic URL launcher or a stale startup/retry path reaching external launch.
    const { catalogHandler, dependencies } = setup();
    await expect(catalogHandler({ sender: { id: 7 } }, { applicationId: "google-calendar-web" })).resolves.toBeUndefined();
    expect(dependencies.launchInformationApplication).toHaveBeenCalledWith("google-calendar-web", expect.any(Function));
    await expect(catalogHandler({ sender: { id: 7 } }, { applicationId: "https://attacker.test" })).rejects.toThrow("APPLICATIONS_REQUEST_FAILED");
  });
  it.each([
    undefined,
    {},
    { packageId: "9NT1R1C2HH7J" },
    { url: "https://chatgpt.com/" },
    { path: "C:\\Windows\\explorer.exe" },
    { appUserModelId: "OpenAI.Codex_2p2nqsd0c76g0!App" }
  ])("rejects every renderer payload, including %j", async (payload) => {
    const { handler, dependencies } = setup();

    await expect(handler({ sender: { id: 7 } }, payload)).rejects.toThrow("APPLICATIONS_REQUEST_INVALID");
    expect(dependencies.officialApplications.check).not.toHaveBeenCalled();
    expect(dependencies.officialApplications.launchChatGptDesktop).not.toHaveBeenCalled();
  });

  it("requires a trusted sender and Safe Home clearance", async () => {
    const cases: Array<[string, Partial<Parameters<typeof registerApplicationsIpc>[1]>, string]> = [
      ["Safe Home", { isSafeRecoveryActive: vi.fn(() => true) }, "SAFE_RECOVERY_REQUIRED"]
    ];

    for (const [label, overrides, code] of cases) {
      const { handler, dependencies } = setup(overrides);
      await expect(handler({ sender: { id: 7 } })).rejects.toThrow(code);
      expect(dependencies.officialApplications.launchChatGptDesktop, label).not.toHaveBeenCalled();
    }

    const trustedFailure = setup({ assertTrusted: vi.fn(() => { throw new Error("sender path"); }) });
    await expect(trustedFailure.handler({ sender: { id: 99 } })).rejects.toThrow("APPLICATIONS_REQUEST_FAILED");
    expect(trustedFailure.dependencies.officialApplications.launchChatGptDesktop).not.toHaveBeenCalled();
  });

  it("launches without requiring any owner authentication state", async () => {
    const { handler, dependencies } = setup();

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(dependencies.officialApplications.launchChatGptDesktop).toHaveBeenCalledTimes(1);
  });

  it("immediately revalidates ChatGPT identity before the semantic launch", async () => {
    const onLaunched = vi.fn();
    const { handler, dependencies } = setup({ onLaunched } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });

    expect(dependencies.officialApplications.check).toHaveBeenCalledWith("chatgptDesktop");
    expect(vi.mocked(dependencies.officialApplications.check).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(dependencies.officialApplications.launchChatGptDesktop).mock.invocationCallOrder[0]!);
    expect(onLaunched).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dependencies.officialApplications.launchChatGptDesktop).mock.invocationCallOrder[0])
      .toBeLessThan(onLaunched.mock.invocationCallOrder[0]!);
  });

  it("requires a recent trusted user gesture before and immediately before native launch", async () => {
    const gesture = { recent: false };
    const { handler, dependencies } = setup({
      hasRecentGesture: vi.fn(() => gesture.recent)
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("USER_GESTURE_REQUIRED");
    expect(dependencies.officialApplications.check).not.toHaveBeenCalled();

    gesture.recent = true;
    vi.mocked(dependencies.officialApplications.check).mockImplementationOnce(async () => {
      gesture.recent = false;
      return { id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified" };
    });
    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("USER_GESTURE_REQUIRED");
    expect(dependencies.officialApplications.launchChatGptDesktop).toHaveBeenCalledTimes(1);
  });

  it("launches the web fallback without publishing desktop navigation when the desktop identity is unverified", async () => {
    const onLaunched = vi.fn();
    const { handler, dependencies } = setup({
      onLaunched,
      officialApplications: {
        check: vi.fn(async () => ({
          id: "chatgptDesktop" as const, status: "failed" as const, code: "chatgpt-desktop-identity-invalid" as const
        })),
        launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const }))
      }
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(dependencies.officialApplications.launchChatGptDesktop).not.toHaveBeenCalled();
    expect(dependencies.launchChatGptWebFallback).toHaveBeenCalledTimes(1);
    expect(onLaunched).not.toHaveBeenCalled();
  });

  it("uses the verified desktop application without any lifecycle concealability requirement", async () => {
    const onLaunched = vi.fn();
    const { handler, dependencies } = setup({
      onLaunched
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });

    expect(dependencies.officialApplications.check).toHaveBeenCalledWith("chatgptDesktop");
    expect(dependencies.officialApplications.launchChatGptDesktop).toHaveBeenCalledTimes(1);
    expect(dependencies.launchChatGptWebFallback).not.toHaveBeenCalled();
    expect(onLaunched).toHaveBeenCalledTimes(1);
  });

  it("asserts fresh activation before generic external target resolution", () => {
    expect(() => assertFreshUserActivation(() => false)).toThrow("USER_GESTURE_REQUIRED");
    expect(() => assertFreshUserActivation(() => true)).not.toThrow();
  });

  it("does not invalidate the retired private-provider category during ordinary returns", () => {
    const source = readFileSync("src/main/index.ts", "utf8");
    const navigation = source.slice(source.indexOf("async function navigate"), source.indexOf("function handleEdgeProcessExit"));

    expect(navigation).not.toContain("terminatePrivateProviders");
  });

  it("launches the web fallback when the desktop identity check throws", async () => {
    const { handler, dependencies } = setup({
      officialApplications: {
        check: vi.fn(async () => { throw new Error("inventory unavailable"); }),
        launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const }))
      }
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(dependencies.officialApplications.launchChatGptDesktop).not.toHaveBeenCalled();
    expect(dependencies.launchChatGptWebFallback).toHaveBeenCalledTimes(1);
  });

  it("launches the web fallback when the desktop process launch fails", async () => {
    const onLaunched = vi.fn();
    const { handler, dependencies } = setup({
      onLaunched,
      officialApplications: {
        check: vi.fn(async () => ({ id: "chatgptDesktop" as const, status: "verified" as const, code: "chatgpt-desktop-verified" as const })),
        launchChatGptDesktop: vi.fn(async () => { throw new Error("spawn failed"); })
      }
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(dependencies.launchChatGptWebFallback).toHaveBeenCalledTimes(1);
    expect(onLaunched).not.toHaveBeenCalled();
  });

  it("rethrows a gate error from the desktop launch authorization callback without using the fallback", async () => {
    const gesture = { recent: true };
    const { handler, dependencies } = setup({
      hasRecentGesture: vi.fn(() => gesture.recent),
      officialApplications: {
        check: vi.fn(async () => ({ id: "chatgptDesktop" as const, status: "verified" as const, code: "chatgpt-desktop-verified" as const })),
        launchChatGptDesktop: vi.fn(async (assertAuthorized: () => Promise<void>) => {
          gesture.recent = false;
          await assertAuthorized();
          return { status: "launched" as const };
        })
      }
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("USER_GESTURE_REQUIRED");
    expect(dependencies.launchChatGptWebFallback).not.toHaveBeenCalled();
  });

  it("reports a web fallback launch failure with its dedicated error code", async () => {
    const { handler } = setup({
      officialApplications: {
        check: vi.fn(async () => ({
          id: "chatgptDesktop" as const, status: "failed" as const, code: "chatgpt-desktop-identity-invalid" as const
        })),
        launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const }))
      },
      launchChatGptWebFallback: vi.fn(async () => { throw new Error("Edge launch failed"); })
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("CHATGPT_WEB_FALLBACK_LAUNCH_FAILED");
  });

  it("supplies the fallback with a fresh authorization callback that it executes", async () => {
    const callbacks: Array<() => Promise<void>> = [];
    const { handler, dependencies } = setup({
      officialApplications: {
        check: vi.fn(async () => ({
          id: "chatgptDesktop" as const, status: "failed" as const, code: "chatgpt-desktop-identity-invalid" as const
        })),
        launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const }))
      },
      launchChatGptWebFallback: vi.fn(async (assertAuthorized: () => Promise<void>) => {
        callbacks.push(assertAuthorized);
        await assertAuthorized();
        return { status: "launched" as const };
      })
    } as Partial<Parameters<typeof registerApplicationsIpc>[1]>);

    await expect(handler({ sender: { id: 7 } })).resolves.toEqual({ status: "launched" });
    expect(callbacks).toHaveLength(1);
    expect(dependencies.hasRecentGesture).toHaveBeenCalledTimes(2);
  });

  it("rechecks Safe Home after identity verification and immediately before launch", async () => {
    const state = { safe: false };
    const { handler } = setup({
      isSafeRecoveryActive: vi.fn(() => state.safe),
      officialApplications: {
        check: vi.fn(async () => {
          state.safe = true;
          return {
            id: "chatgptDesktop" as const,
            status: "verified" as const,
            code: "chatgpt-desktop-verified" as const
          };
        }),
        launchChatGptDesktop: vi.fn(async (assertAuthorized: () => Promise<void>) => {
          await assertAuthorized();
          return { status: "launched" as const };
        })
      }
    });

    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("SAFE_RECOVERY_REQUIRED");
  });

  it("rechecks volatile gates after the launch path's final identity lookup", async () => {
    const state = { safe: false };
    let inventoryReads = 0;
    const launchShell = vi.fn(async () => 0);
    const officialApplications = new OfficialApplications({
      packageManager: { ensure: vi.fn(async () => ({ status: "installed" as const, exitCode: 0 as const })) },
      applicationInventory: {
        listPackages: vi.fn(async () => {
          inventoryReads += 1;
          if (inventoryReads === 2) state.safe = true;
          return [{
            packageName: "OpenAI.Codex",
            family: "OpenAI.Codex_2p2nqsd0c76g0",
            publisher: "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B",
            signatureKind: "Store",
            signatureStatus: "Ok",
            appUserModelIds: ["OpenAI.Codex_2p2nqsd0c76g0!App"]
          }];
        })
      },
      authenticode: { inspect: vi.fn(async () => ({ status: "Valid", signerSubject: "CN=Microsoft Corporation" })) },
      fileSystem: { exists: vi.fn(async () => false) },
      launchShell
    });
    const { handler } = setup({
      officialApplications,
      isSafeRecoveryActive: vi.fn(() => state.safe)
    });

    await expect(handler({ sender: { id: 7 } })).rejects.toThrow("SAFE_RECOVERY_REQUIRED");
    expect(inventoryReads).toBe(2);
    expect(launchShell).not.toHaveBeenCalled();
  });
});
