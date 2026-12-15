import { join } from "node:path";
import { z } from "zod";
import {
  officialApplicationIds,
  officialApplicationResultSchema,
  type OfficialApplicationId,
  type OfficialApplicationResult,
  type OfficialApplicationState
} from "../../shared/applications";
import {
  provisioningSettingsPageSchema,
  type ProvisioningApi,
  type ProvisioningReportExportResult,
  type ProvisioningSettingsPage
} from "../../shared/contracts";
import {
  machineRecommendationCodes,
  machineRecommendationCodeSchema,
  createProvisioningState,
  isProvisioningReady,
  isProvisioningStepTerminal,
  provisioningCodeSchema,
  provisioningSnapshotSchema,
  provisioningStateSchema,
  provisioningStepIdSchema,
  provisioningStepIds,
  providerOnboardingIdSchema,
  setProviderLaunchVerified,
  setProviderOwnerConfirmation,
  setStepStatus,
  type ProviderOnboardingId,
  type ProvisioningSnapshot,
  type ProvisioningState,
  type ProvisioningStepId,
  type ProvisioningStepInput
} from "../../shared/provisioning";
import { weatherLocationChoiceSchema, type WeatherLocationChoice } from "../../shared/weather";
import { AtomicJsonStore } from "../storage";

const noInputSchema = z.strictObject({}).optional();
const displayInputSchema = z.strictObject({ developmentDisplayOverride: z.boolean().optional() }).optional();
const weatherInputSchema = z.strictObject({
  weatherQuery: z.string().trim().min(2).max(160).optional(),
  weatherSelectionId: z.number().int().safe().positive().optional()
}).optional();
const settingsPageSchema = provisioningSettingsPageSchema;
const launchReceiptSchema = z.strictObject({
  providerId: providerOnboardingIdSchema,
  profileKind: z.literal("dedicated")
});
const standardRuntimeStepResultSchema = z.strictObject({
  status: z.enum(["passed", "needsUser", "failed", "skippedNotApplicable"]),
  code: provisioningCodeSchema,
  recommendations: z.array(machineRecommendationCodeSchema).max(machineRecommendationCodes.length).optional()
});
const runtimeApplicationResultsSchema = z.strictObject({
  microsoftEdge: officialApplicationResultSchema.optional(),
  chatgptDesktop: officialApplicationResultSchema.optional(),
  trafficResearchLab: officialApplicationResultSchema.optional()
});
const applicationsRuntimeStepResultSchema = z.strictObject({
  status: z.enum(["passed", "needsUser", "failed"]),
  code: z.literal("unknown"),
  applications: runtimeApplicationResultsSchema
});

export type RuntimeStepResult =
  | z.infer<typeof standardRuntimeStepResultSchema>
  | z.infer<typeof applicationsRuntimeStepResultSchema>;

export interface ApplicationStepHooks {
  beforeApplication(id: OfficialApplicationId): Promise<void>;
  afterApplication(result: OfficialApplicationResult): Promise<void>;
}

export interface ProvisioningRuntimePort {
  runStep(id: ProvisioningStepId, input?: ProvisioningStepInput, hooks?: ApplicationStepHooks): Promise<RuntimeStepResult>;
  launchProvider(id: ProviderOnboardingId): Promise<{ providerId: ProviderOnboardingId; profileKind: "dedicated" }>;
  searchWeatherLocations(query: string): Promise<WeatherLocationChoice[]>;
  openProvisioningSettings(page: ProvisioningSettingsPage): Promise<void>;
  exportProvisioningReport(snapshot: ProvisioningSnapshot): Promise<ProvisioningReportExportResult>;
}

export interface ProvisioningStateStore {
  read(): Promise<ProvisioningState>;
  write(value: ProvisioningState): Promise<void>;
}

interface ProvisioningControllerOptions {
  userDataPath: string;
  appVersion: string;
  runtime: ProvisioningRuntimePort;
  now?: () => string;
  store?: ProvisioningStateStore;
  safeRecovery?: SafeRecoveryPort;
}

export interface SafeRecoveryPort {
  isActive(): boolean;
  clear(): Promise<void>;
}

type ProvisioningControllerErrorCode =
  | "PROVISIONING_STORAGE_FAILED"
  | "PROVISIONING_ORDER_INVALID"
  | "PROVISIONING_REQUEST_INVALID"
  | "PROVISIONING_REQUEST_FAILED"
  | "PROVISIONING_NOT_INITIALIZED"
  | "STEP_NOT_RETRYABLE"
  | "PROVIDER_LAUNCH_FAILED"
  | "PROVIDER_LAUNCH_REQUIRED"
  | "SAFE_RECOVERY_REQUIRED"
  | "WEATHER_SEARCH_FAILED"
  | "SETTINGS_OPEN_FAILED"
  | "REPORT_EXPORT_FAILED";

export class ProvisioningControllerError extends Error {
  constructor(code: ProvisioningControllerErrorCode) {
    super(code);
    Object.defineProperty(this, "name", { value: "ProvisioningControllerError", configurable: true });
  }
}

export function normalizeProvisioningError(
  error: unknown,
  fallback: ProvisioningControllerErrorCode = "PROVISIONING_REQUEST_FAILED"
): ProvisioningControllerError {
  if (error instanceof ProvisioningControllerError) return error;
  return new ProvisioningControllerError(error instanceof z.ZodError ? "PROVISIONING_REQUEST_INVALID" : fallback);
}

const allowedCodes: Record<ProvisioningStepId, ReadonlySet<string>> = {
  preflight: new Set(["preflight-ok", "preflight-failed"]),
  machine: new Set(["machine-ok", "machine-failed", "machine-needs-repair"]),
  display: new Set(["display-ok", "display-mismatch", "display-development-override", "missing-display", "display-unavailable"]),
  defaults: new Set(["defaults-ok", "defaults-failed"]),
  applications: new Set(["unknown"]),
  weather: new Set(["weather-ok", "weather-failed", "weather-selection-required"]),
  localFeatures: new Set(["localFeatures-ok", "local-features-failed"]),
  startup: new Set(["startup-ok", "startup-failed"])
};

const thrownCode: Record<ProvisioningStepId, RuntimeStepResult["code"]> = {
  preflight: "preflight-failed",
  machine: "machine-failed",
  display: "display-unavailable",
  defaults: "defaults-failed",
  applications: "unknown",
  weather: "weather-failed",
  localFeatures: "local-features-failed",
  startup: "startup-failed"
};

export class ProvisioningController implements ProvisioningApi {
  private readonly store: ProvisioningStateStore;
  private readonly runtime: ProvisioningRuntimePort;
  private readonly now: () => string;
  private readonly appVersion: string;
  private readonly safeRecovery: SafeRecoveryPort | undefined;
  private state: ProvisioningState | undefined;
  private initialization: Promise<void> | undefined;
  private mutationQueue: Promise<void> = Promise.resolve();
  private repairValidated = false;
  private rendererGeneration = 0;
  private stableRendererGeneration: number | undefined;

  constructor(options: ProvisioningControllerOptions) {
    const initialNow = (options.now ?? (() => new Date().toISOString()))();
    this.appVersion = z.string().trim().min(1).max(40).parse(options.appVersion);
    const defaults = createProvisioningState(this.appVersion, initialNow);
    this.store = options.store ?? new AtomicJsonStore(join(options.userDataPath, "provisioning.json"), provisioningStateSchema, defaults);
    this.runtime = options.runtime;
    this.now = options.now ?? (() => new Date().toISOString());
    this.safeRecovery = options.safeRecovery;
  }

  async getSnapshot(): Promise<ProvisioningSnapshot> {
    return this.serialize(async () => this.snapshot());
  }

  async runStep(rawId: ProvisioningStepId, rawInput?: ProvisioningStepInput): Promise<ProvisioningSnapshot> {
    try {
      const id = provisioningStepIdSchema.parse(rawId);
      const input = parseStepInput(id, rawInput);
      return await this.serialize(() => this.executeStep(id, input));
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  async retryStep(rawId: ProvisioningStepId): Promise<ProvisioningSnapshot> {
    try {
      const id = provisioningStepIdSchema.parse(rawId);
      return await this.serialize(async () => {
        const step = this.requireState().steps[id];
        if (step.status !== "failed" && step.status !== "needsUser" && step.status !== "skippedNotApplicable") {
          throw new ProvisioningControllerError("STEP_NOT_RETRYABLE");
        }
        return this.executeStep(id, undefined);
      });
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  async reconcileApplicationVerification(rawResult: OfficialApplicationResult): Promise<ProvisioningSnapshot> {
    try {
      const result = validateApplicationResult(rawResult);
      return await this.serialize(async () => {
        let candidate = this.withApplicationState(result.id, {
          status: result.status,
          updatedAt: this.now(),
          code: result.code
        });
        if (result.status !== "verified") {
          candidate = setStepStatus(candidate, "applications", "skippedNotApplicable", this.now(), { code: "unknown" });
        }
        await this.persist(candidate);
        return this.snapshot();
      });
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  async repairInstallation(): Promise<ProvisioningSnapshot> {
    try {
      return await this.serialize(async () => {
        this.repairValidated = false;
        for (const id of provisioningStepIds) {
          const snapshot = await this.executeStep(
            id,
            id === "weather" || id === "applications" ? { repair: true } : undefined,
            true
          );
          if (!isProvisioningStepTerminal(snapshot.steps[id].status)) return snapshot;
        }
        this.repairValidated = true;
        await this.maybeClearSafeRecovery();
        return this.snapshot();
      });
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  invalidateRendererStability(rawGeneration: number): void {
    const generation = z.number().int().positive().parse(rawGeneration);
    if (generation < this.rendererGeneration) return;
    this.rendererGeneration = generation;
    this.stableRendererGeneration = undefined;
  }

  async markRendererStable(rawGeneration: number): Promise<void> {
    const generation = z.number().int().positive().parse(rawGeneration);
    await this.serialize(async () => {
      if (generation !== this.rendererGeneration) return this.snapshot();
      this.stableRendererGeneration = generation;
      await this.maybeClearSafeRecovery();
      return this.snapshot();
    });
  }

  async launchProvider(rawId: ProviderOnboardingId): Promise<ProvisioningSnapshot> {
    try {
      const id = providerOnboardingIdSchema.parse(rawId);
      return await this.serialize(async () => {
        if (this.safeRecovery?.isActive()) {
          throw new ProvisioningControllerError("SAFE_RECOVERY_REQUIRED");
        }
        let receipt: z.infer<typeof launchReceiptSchema>;
        try {
          receipt = launchReceiptSchema.parse(await this.runtime.launchProvider(id));
          if (receipt.providerId !== id) throw new Error("INVALID_PROVIDER_RECEIPT");
        } catch {
          throw new ProvisioningControllerError("PROVIDER_LAUNCH_FAILED");
        }
        await this.persist(setProviderLaunchVerified(this.requireState(), id, this.now()));
        return this.snapshot();
      });
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  async confirmProvider(rawId: ProviderOnboardingId, rawConfirmed: boolean): Promise<ProvisioningSnapshot> {
    try {
      const id = providerOnboardingIdSchema.parse(rawId);
      const confirmed = z.boolean().parse(rawConfirmed);
      return await this.serialize(async () => {
        let candidate: ProvisioningState;
        try {
          candidate = setProviderOwnerConfirmation(this.requireState(), id, confirmed, this.now());
        } catch {
          throw new ProvisioningControllerError("PROVIDER_LAUNCH_REQUIRED");
        }
        await this.persist(candidate);
        return this.snapshot();
      });
    } catch (error) {
      throw normalizeProvisioningError(error);
    }
  }

  async searchWeatherLocations(rawQuery: string): Promise<WeatherLocationChoice[]> {
    try {
      const query = z.string().trim().min(2).max(160).parse(rawQuery);
      return z.array(weatherLocationChoiceSchema).max(5).parse(await this.runtime.searchWeatherLocations(query));
    } catch (error) {
      throw normalizeProvisioningError(error, "WEATHER_SEARCH_FAILED");
    }
  }

  async openProvisioningSettings(rawPage: ProvisioningSettingsPage): Promise<void> {
    try {
      if (this.safeRecovery?.isActive()) throw new ProvisioningControllerError("SAFE_RECOVERY_REQUIRED");
      await this.runtime.openProvisioningSettings(settingsPageSchema.parse(rawPage));
    } catch (error) {
      throw normalizeProvisioningError(error, "SETTINGS_OPEN_FAILED");
    }
  }

  async exportProvisioningReport(): Promise<ProvisioningReportExportResult> {
    try {
      return await this.runtime.exportProvisioningReport(await this.getSnapshot());
    } catch (error) {
      throw normalizeProvisioningError(error, "REPORT_EXPORT_FAILED");
    }
  }

  private async executeStep(
    id: ProvisioningStepId,
    input: ProvisioningStepInput | undefined,
    allowSafeRecovery = false
  ): Promise<ProvisioningSnapshot> {
    const current = this.requireState();
    if (id === "applications" && this.safeRecovery?.isActive() && !allowSafeRecovery) {
      throw new ProvisioningControllerError("SAFE_RECOVERY_REQUIRED");
    }
    if (!isProvisioningStepTerminal(current.steps[id].status)) {
      const index = provisioningStepIds.indexOf(id);
      if (provisioningStepIds.slice(0, index).some((priorId) => !isProvisioningStepTerminal(current.steps[priorId].status))) {
        throw new ProvisioningControllerError("PROVISIONING_ORDER_INVALID");
      }
    }
    await this.persist(setStepStatus(current, id, "running", this.now()));
    let result: RuntimeStepResult;
    const persistedApplicationResults = new Set<OfficialApplicationId>();
    const hooks: ApplicationStepHooks | undefined = id === "applications" ? {
      beforeApplication: async (applicationId) => {
        await this.persist(this.withApplicationState(applicationId, { status: "installing", updatedAt: this.now() }));
      },
      afterApplication: async (rawResult) => {
        const applicationResult = validateApplicationResult(rawResult);
        await this.persist(this.withApplicationState(applicationResult.id, {
          status: applicationResult.status,
          updatedAt: this.now(),
          code: applicationResult.code
        }));
        persistedApplicationResults.add(applicationResult.id);
      }
    } : undefined;
    try {
      const rawResult = hooks
        ? await this.runtime.runStep(id, input, hooks)
        : await this.runtime.runStep(id, input);
      result = parseRuntimeStepResult(id, rawResult);
      if (!allowedCodes[id].has(result.code)) throw new Error("INVALID_RUNTIME_RESULT");
      if (id === "applications") {
        const applications = validateApplicationStepResult(result);
        for (const applicationId of officialApplicationIds) {
          const applicationResult = applications[applicationId];
          if (!applicationResult || persistedApplicationResults.has(applicationId)) continue;
          await this.persist(this.withApplicationState(applicationId, {
            status: applicationResult.status,
            updatedAt: this.now(),
            code: applicationResult.code
          }));
        }
      } else if ((result.status === "passed") !== (result.code === `${id}-ok`)) {
        throw new Error("INVALID_RUNTIME_RESULT");
      } else if (id !== "machine" && "recommendations" in result && result.recommendations !== undefined) {
        throw new Error("INVALID_RUNTIME_RESULT");
      }
    } catch (error) {
      if (error instanceof ProvisioningControllerError && error.message === "PROVISIONING_STORAGE_FAILED") throw error;
      if (id === "applications") {
        for (const applicationId of officialApplicationIds) {
          if (this.requireState().applications[applicationId].status !== "installing") continue;
          await this.persist(this.withApplicationState(applicationId, {
            status: "failed",
            updatedAt: this.now(),
            code: failedApplicationCode[applicationId]
          }));
        }
      }
      result = { status: "failed", code: thrownCode[id] };
    }
    const persistedStatus = result.status === "passed" ? "passed" : "skippedNotApplicable";
    const terminal = setStepStatus(
      this.requireState(),
      id,
      persistedStatus,
      this.now(),
      { code: result.code },
      undefined,
      id === "machine" && "recommendations" in result ? result.recommendations : undefined
    );
    await this.persist(terminal);
    return this.snapshot();
  }

  private withApplicationState(id: OfficialApplicationId, application: OfficialApplicationState): ProvisioningState {
    return provisioningStateSchema.parse({
      ...this.requireState(),
      applications: { ...this.requireState().applications, [id]: application }
    });
  }

  private serialize(operation: () => Promise<ProvisioningSnapshot>): Promise<ProvisioningSnapshot> {
    const run = async (): Promise<ProvisioningSnapshot> => {
      await this.ensureInitialized();
      await this.recoverRunningSteps();
      return operation();
    };
    const result = this.mutationQueue.then(run, run);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.state) return;
    if (!this.initialization) {
      this.initialization = this.initialize();
    }
    try {
      await this.initialization;
    } catch (error) {
      this.initialization = undefined;
      throw normalizeProvisioningError(error, "PROVISIONING_STORAGE_FAILED");
    }
  }

  private async initialize(): Promise<void> {
    let state: ProvisioningState;
    try {
      state = provisioningStateSchema.parse(await this.store.read());
    } catch {
      throw new ProvisioningControllerError("PROVISIONING_STORAGE_FAILED");
    }
    if (state.appVersion !== this.appVersion) {
      state = {
        ...createProvisioningState(this.appVersion, this.now()),
        providers: structuredClone(state.providers)
      };
    }
    state = this.recoverInterruptedState(state);
    await this.persist(state);
  }

  private async recoverRunningSteps(): Promise<void> {
    const candidate = this.recoverInterruptedState(this.requireState());
    if (candidate !== this.state) await this.persist(candidate);
  }

  private recoverInterruptedState(initial: ProvisioningState): ProvisioningState {
    let candidate = initial;
    for (const id of provisioningStepIds) {
      if (candidate.steps[id].status === "running") {
        candidate = setStepStatus(candidate, id, "skippedNotApplicable", this.now(), { code: "provisioning-interrupted" });
      }
    }
    for (const id of officialApplicationIds) {
      if (candidate.applications[id].status !== "installing") continue;
      candidate = provisioningStateSchema.parse({
        ...candidate,
        applications: {
          ...candidate.applications,
          [id]: {
            status: "needsUser",
            updatedAt: this.now(),
            code: interruptedApplicationCode[id]
          }
        }
      });
    }
    return candidate;
  }

  private async persist(candidate: ProvisioningState): Promise<void> {
    const validated = provisioningStateSchema.parse(candidate);
    try {
      await this.store.write(validated);
    } catch {
      throw new ProvisioningControllerError("PROVISIONING_STORAGE_FAILED");
    }
    this.state = validated;
  }

  private requireState(): ProvisioningState {
    if (!this.state) throw new ProvisioningControllerError("PROVISIONING_NOT_INITIALIZED");
    return this.state;
  }

  private async maybeClearSafeRecovery(): Promise<void> {
    if (
      !this.safeRecovery?.isActive() ||
      !this.repairValidated ||
      this.rendererGeneration === 0 ||
      this.stableRendererGeneration !== this.rendererGeneration
    ) return;
    await this.safeRecovery.clear();
    this.repairValidated = false;
  }

  private snapshot(): ProvisioningSnapshot {
    const state = this.requireState();
    const resumeStepId = provisioningStepIds.find((id) => !isProvisioningStepTerminal(state.steps[id].status)) ?? null;
    return structuredClone(provisioningSnapshotSchema.parse({ ...state, resumeStepId, ready: isProvisioningReady(state) }));
  }
}

function parseStepInput(id: ProvisioningStepId, input: ProvisioningStepInput | undefined): ProvisioningStepInput | undefined {
  if (id === "display") return displayInputSchema.parse(input);
  if (id === "weather") return weatherInputSchema.parse(input);
  return noInputSchema.parse(input);
}

const applicationCodes: Record<OfficialApplicationId, ReadonlySet<string>> = {
  microsoftEdge: new Set([
    "microsoft-edge-verified", "microsoft-edge-install-required", "microsoft-edge-owner-action-required",
    "microsoft-edge-timeout", "microsoft-edge-failed", "microsoft-edge-publisher-invalid"
  ]),
  chatgptDesktop: new Set([
    "chatgpt-desktop-verified", "chatgpt-desktop-install-required", "chatgpt-desktop-owner-action-required",
    "chatgpt-desktop-timeout", "chatgpt-desktop-failed", "chatgpt-desktop-publisher-invalid",
    "chatgpt-desktop-identity-invalid"
  ]),
  trafficResearchLab: new Set([
    "traffic-research-lab-verified", "traffic-research-lab-install-required",
    "traffic-research-lab-owner-action-required", "traffic-research-lab-timeout", "traffic-research-lab-failed",
    "traffic-research-lab-resource-invalid", "traffic-research-lab-server-unavailable", "traffic-research-lab-port-in-use"
  ])
};

const verifiedApplicationCodes: Record<OfficialApplicationId, string> = {
  microsoftEdge: "microsoft-edge-verified",
  chatgptDesktop: "chatgpt-desktop-verified",
  trafficResearchLab: "traffic-research-lab-verified"
};

const interruptedApplicationCode: Record<OfficialApplicationId, OfficialApplicationResult["code"]> = {
  microsoftEdge: "microsoft-edge-owner-action-required",
  chatgptDesktop: "chatgpt-desktop-owner-action-required",
  trafficResearchLab: "traffic-research-lab-owner-action-required"
};

const failedApplicationCode: Record<OfficialApplicationId, OfficialApplicationResult["code"]> = {
  microsoftEdge: "microsoft-edge-failed",
  chatgptDesktop: "chatgpt-desktop-failed",
  trafficResearchLab: "traffic-research-lab-failed"
};

function validateApplicationResult(rawResult: unknown): OfficialApplicationResult {
  const result = officialApplicationResultSchema.parse(rawResult);
  if (!applicationCodes[result.id].has(result.code)) throw new Error("INVALID_RUNTIME_RESULT");
  const verifiedStatus = result.status === "verified";
  if (verifiedStatus !== (result.code === verifiedApplicationCodes[result.id])) throw new Error("INVALID_RUNTIME_RESULT");
  return result;
}

function parseRuntimeStepResult(id: ProvisioningStepId, rawResult: unknown): RuntimeStepResult {
  return id === "applications"
    ? applicationsRuntimeStepResultSchema.parse(rawResult)
    : standardRuntimeStepResultSchema.parse(rawResult);
}

function validateApplicationStepResult(result: RuntimeStepResult): Partial<Record<OfficialApplicationId, OfficialApplicationResult>> {
  if (!("applications" in result)) throw new Error("INVALID_RUNTIME_RESULT");
  const applications = result.applications;
  const presentIds = officialApplicationIds.filter((id) => applications[id] !== undefined);
  if (presentIds.length === 0) throw new Error("INVALID_RUNTIME_RESULT");
  if (presentIds.some((id, index) => id !== officialApplicationIds[index])) throw new Error("INVALID_RUNTIME_RESULT");
  for (const id of presentIds) {
    const application = validateApplicationResult(applications[id]);
    if (application.id !== id) throw new Error("INVALID_RUNTIME_RESULT");
  }
  const firstIncomplete = presentIds.map((id) => applications[id]!).find(({ status }) => status !== "verified");
  const expectedStatus = presentIds.length === officialApplicationIds.length && !firstIncomplete
    ? "passed"
    : firstIncomplete?.status ?? "needsUser";
  if (result.status !== expectedStatus) throw new Error("INVALID_RUNTIME_RESULT");
  return applications;
}
