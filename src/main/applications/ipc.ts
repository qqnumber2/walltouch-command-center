import type { OfficialApplicationResult } from "../../shared/applications";
import { applicationCatalogLaunchRequestSchema } from "../../shared/contracts";

type ApplicationsIpcErrorCode =
  | "APPLICATIONS_REQUEST_INVALID"
  | "APPLICATIONS_REQUEST_FAILED"
  | "SAFE_RECOVERY_REQUIRED"
  | "USER_GESTURE_REQUIRED"
  | "CHATGPT_DESKTOP_NOT_VERIFIED"
  | "CHATGPT_DESKTOP_LAUNCH_FAILED"
  | "CHATGPT_WEB_FALLBACK_LAUNCH_FAILED";

class ApplicationsIpcError extends Error {
  constructor(code: ApplicationsIpcErrorCode) {
    super(code);
    Object.defineProperty(this, "name", { value: "ApplicationsIpcError", configurable: true });
  }
}

export interface ApplicationsIpcDependencies {
  officialApplications: {
    check(id: "chatgptDesktop"): Promise<OfficialApplicationResult>;
    launchChatGptDesktop(assertAuthorized: () => Promise<void>): Promise<{ status: "launched" }>;
  };
  isSafeRecoveryActive(): boolean;
  hasRecentGesture(): boolean;
  onLaunched(): void;
  launchChatGptWebFallback(assertAuthorized: () => Promise<void>): Promise<{ status: "launched" }>;
  launchInformationApplication(applicationId: string, assertAuthorized: () => Promise<void>): Promise<void>;
  assertTrusted(event: unknown): void;
}

export type ChatGptLaunchDependencies = Omit<ApplicationsIpcDependencies, "assertTrusted">;

export function registerApplicationsIpc(
  ipcMain: {
    handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown): void;
  },
  dependencies: ApplicationsIpcDependencies
): void {
  ipcMain.handle("applications:launch-chatgpt", async (event, ...args) => {
    try {
      dependencies.assertTrusted(event);
      if (args.length !== 0) throw new ApplicationsIpcError("APPLICATIONS_REQUEST_INVALID");
      return await launchChatGptApplication(dependencies);
    } catch (error) {
      if (error instanceof ApplicationsIpcError) throw error;
      throw new ApplicationsIpcError("APPLICATIONS_REQUEST_FAILED");
    }
  });
  ipcMain.handle("applications:catalog:launch", async (event, ...args) => {
    try {
      dependencies.assertTrusted(event);
      if (args.length !== 1) throw new ApplicationsIpcError("APPLICATIONS_REQUEST_INVALID");
      const { applicationId } = applicationCatalogLaunchRequestSchema.parse(args[0]);
      await launchInformationApplication(applicationId, dependencies);
      return undefined;
    } catch (error) {
      if (error instanceof ApplicationsIpcError) throw error;
      throw new ApplicationsIpcError("APPLICATIONS_REQUEST_FAILED");
    }
  });
}

export async function launchInformationApplication(applicationId: string, dependencies: ChatGptLaunchDependencies): Promise<void> {
  await assertLaunchGates(dependencies);
  await dependencies.launchInformationApplication(applicationId, () => assertLaunchGates(dependencies));
}

export async function launchChatGptApplication(
  dependencies: ChatGptLaunchDependencies
): Promise<{ status: "launched" }> {
  await assertLaunchGates(dependencies);
  let verified: OfficialApplicationResult;
  try {
    verified = await dependencies.officialApplications.check("chatgptDesktop");
  } catch {
    return launchChatGptWebFallback(dependencies);
  }
  if (
    verified.id !== "chatgptDesktop" ||
    verified.status !== "verified" ||
    verified.code !== "chatgpt-desktop-verified"
  ) {
    return launchChatGptWebFallback(dependencies);
  }
  let result: { status: "launched" };
  try {
    result = await dependencies.officialApplications.launchChatGptDesktop(
      () => assertLaunchGates(dependencies)
    );
  } catch (error) {
    if (error instanceof ApplicationsIpcError) throw error;
    return launchChatGptWebFallback(dependencies);
  }
  dependencies.onLaunched();
  return result;
}

async function launchChatGptWebFallback(
  dependencies: ChatGptLaunchDependencies
): Promise<{ status: "launched" }> {
  try {
    return await dependencies.launchChatGptWebFallback(() => assertLaunchGates(dependencies));
  } catch (error) {
    if (error instanceof ApplicationsIpcError) throw error;
    throw new ApplicationsIpcError("CHATGPT_WEB_FALLBACK_LAUNCH_FAILED");
  }
}

async function assertLaunchGates(dependencies: ChatGptLaunchDependencies): Promise<void> {
  if (dependencies.isSafeRecoveryActive()) throw new ApplicationsIpcError("SAFE_RECOVERY_REQUIRED");
  assertFreshUserActivation(dependencies.hasRecentGesture);
}

export function assertFreshUserActivation(hasRecentGesture: () => boolean): void {
  if (!hasRecentGesture()) throw new ApplicationsIpcError("USER_GESTURE_REQUIRED");
}
