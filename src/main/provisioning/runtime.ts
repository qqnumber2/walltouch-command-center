import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import type {
  NewsSnapshot,
  ProvisioningApi,
  ProvisioningReportExportResult,
  ProvisioningSettingsPage,
  Recipe,
  RecipeInput,
  WallTouchSettings
} from "../../shared/contracts";
import { provisioningDefaults, provisioningSettingsPageSchema, settingsSchema } from "../../shared/contracts";
import {
  officialApplicationIds,
  type OfficialApplicationId,
  type OfficialApplicationResult
} from "../../shared/applications";
import type { MachineReadiness } from "../../shared/machineReadiness";
import {
  provisioningCodeSchema,
  machineRecommendationCodes,
  provisioningSnapshotSchema,
  provisioningStatusSchema,
  provisioningStepIdSchema,
  provisioningStepIds,
  providerOnboardingIdSchema,
  providerOnboardingIds,
  type ProviderOnboardingId,
  type MachineRecommendationCode,
  type ProvisioningSnapshot,
  type ProvisioningStepId,
  type ProvisioningStepInput
} from "../../shared/provisioning";
import { provisioningProviderFor } from "../../shared/providers";
import { weatherLocationChoiceSchema, weatherSnapshotSchema, type WeatherLocationChoice } from "../../shared/weather";
import type { WeatherEncryption } from "../../shared/weather";
import type { EncryptionPort } from "../hueStore";
import {
  normalizeProvisioningError,
  type ApplicationStepHooks,
  type ProvisioningRuntimePort,
  type RuntimeStepResult
} from "./controller";
import { TRAFFIC_LAB_RESPONSE_HEADERS, TRAFFIC_LAB_URL } from "../trafficLabServer";

export const approvedNewsFeedUrl = "https://feeds.bbci.co.uk/news/rss.xml";
export const minimumFreeDiskBytes = 2 * 1024 ** 3;
export const expectedProvisioningResources = [
  "provisioning/walltouch-provision.ps1",
  "pokemon-guide/source/index.html",
  "pokemon-guide/guide-assets/basculegion-m.png",
  "pokemon-guide/guide-assets/garchomp.png",
  "pokemon-guide/guide-assets/kingambit.png",
  "pokemon-guide/guide-assets/mega-charizard-y.png",
  "pokemon-guide/guide-assets/sneasler.png",
  "pokemon-guide/guide-assets/whimsicott.png"
] as const;

type EdgeReceipt = { providerId: ProviderOnboardingId; profileKind: "dedicated" };
type LoginItemSettings = { openAtLogin: boolean };

export interface PokemonGuideRuntimePort {
  getLaunchUrl(): string | undefined;
  start(): Promise<{ url: string; port: number }>;
  stop(): Promise<void>;
}

export async function bootstrapPokemonGuide(
  pokemonGuide: PokemonGuideRuntimePort,
  checkHealth: (url: string) => Promise<boolean>
): Promise<boolean> {
  try {
    const started = await pokemonGuide.start();
    if (await checkHealth(started.url)) return true;
  } catch {
    // Provisioning repair remains available after a failed bootstrap.
  }
  await pokemonGuide.stop().catch(() => undefined);
  return false;
}

export interface SafeStoragePort {
  isEncryptionAvailable(): boolean;
  encryptStringAsync(value: string): Promise<Buffer>;
  decryptStringAsync(value: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface HueSafeStoragePort {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

/** Converts Electron safeStorage bytes to the provider-neutral base64 encryption boundary. */
export function createHueSafeStorageEncryptionPort(storage: HueSafeStoragePort): EncryptionPort {
  return {
    isAvailable: () => storage.isEncryptionAvailable(),
    encrypt: (value) => storage.encryptString(value).toString("base64"),
    decrypt: (value) => storage.decryptString(Buffer.from(value, "base64"))
  };
}

export function createSafeStorageAdapter(storage: SafeStoragePort): WeatherEncryption {
  return {
    isAvailable: async () => storage.isEncryptionAvailable(),
    encrypt: (value) => storage.encryptStringAsync(value),
    decrypt: async (value) => (await storage.decryptStringAsync(value)).result
  };
}

export function createLiveSettingsStoreAdapter(
  durableStore: { read(): Promise<WallTouchSettings>; write(settings: WallTouchSettings): Promise<void> },
  commitLiveSettings: (settings: WallTouchSettings) => void,
  broadcast: () => void
): { read(): Promise<WallTouchSettings>; write(settings: WallTouchSettings): Promise<void> } {
  return {
    read: () => durableStore.read(),
    write: async (rawSettings) => {
      const validated = settingsSchema.parse(rawSettings);
      await durableStore.write(validated);
      commitLiveSettings(structuredClone(validated));
      broadcast();
    }
  };
}

export function createLiveSettingsAccessAdapter(
  settingsAccess: { readonly settings: WallTouchSettings; update(rawPatch: unknown): Promise<WallTouchSettings> },
  commitLiveSettings: (settings: WallTouchSettings) => void,
  broadcast: () => void
): { read(): Promise<WallTouchSettings>; write(settings: WallTouchSettings): Promise<void> } {
  return {
    read: async () => structuredClone(settingsAccess.settings),
    write: async (rawSettings) => {
      const validated = settingsSchema.parse(rawSettings);
      const patch = Object.fromEntries(Object.entries(validated).filter(([key]) => key !== "version"));
      const updated = await settingsAccess.update(patch);
      commitLiveSettings(structuredClone(updated));
      broadcast();
    }
  };
}

export async function verifyPokemonGuideHealth(
  rawUrl: string,
  fetcher: (url: URL, init?: RequestInit) => Promise<Response> = fetch
): Promise<boolean> {
  try {
    const root = new URL(rawUrl);
    if (
      root.protocol !== "http:" ||
      root.hostname !== "127.0.0.1" ||
      !/^\d{2,5}$/.test(root.port) ||
      root.pathname !== "/" ||
      root.username ||
      root.password ||
      root.search ||
      root.hash
    ) return false;
    const response = await fetcher(new URL("health", root), { signal: AbortSignal.timeout(3000) });
    if (!response.ok || response.status !== 200) return false;
    const mediaType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (mediaType !== "application/json") return false;
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 64) return false;
    const body = await response.text();
    return body === '{"status":"ok"}';
  } catch {
    return false;
  }
}

export async function verifyTrafficLabHealth(
  rawUrl: string,
  expectedIndex: { bytes: number; sha256: string },
  fetcher: (url: URL, init?: RequestInit) => Promise<Response> = fetch
): Promise<boolean> {
  if (
    rawUrl !== TRAFFIC_LAB_URL ||
    !Number.isSafeInteger(expectedIndex.bytes) ||
    expectedIndex.bytes <= 0 ||
    !/^[a-f0-9]{64}$/.test(expectedIndex.sha256)
  ) return false;
  try {
    const response = await fetcher(new URL(TRAFFIC_LAB_URL), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok || response.status !== 200) return false;
    const expectedHeaders = {
      ...TRAFFIC_LAB_RESPONSE_HEADERS,
      "content-type": "text/html; charset=utf-8",
      "content-length": String(expectedIndex.bytes)
    };
    for (const [header, expected] of Object.entries(expectedHeaders)) {
      const actual = response.headers.get(header);
      if (actual === null || normalizeHeaderValue(actual) !== normalizeHeaderValue(expected)) return false;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.byteLength === expectedIndex.bytes && createHash("sha256").update(bytes).digest("hex") === expectedIndex.sha256;
  } catch {
    return false;
  }
}

function normalizeHeaderValue(value: string): string {
  return value.trim().replace(/[\t ]+/g, " ");
}

export async function readExactResource(resourceRoot: string, relativePath: string): Promise<Buffer> {
  const segments = relativePath.split("/");
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\\") || segment.includes(":"))
  ) throw new Error("RESOURCE_UNREADABLE");
  let current = resolve(resourceRoot);
  for (const [index, segment] of segments.entries()) {
    const entry = (await readdir(current, { withFileTypes: true })).find((candidate) => candidate.name === segment);
    const isLast = index === segments.length - 1;
    if (!entry || entry.isSymbolicLink() || (isLast ? !entry.isFile() : !entry.isDirectory())) {
      throw new Error("RESOURCE_UNREADABLE");
    }
    current = join(current, entry.name);
  }
  return readFile(current);
}

export interface ProvisioningRuntimeDependencies {
  appVersion: string;
  platform: string;
  architecture: string;
  singleSessionOwned: boolean;
  getFreeDiskBytes(): Promise<number>;
  isOnline(): boolean;
  readResource(relativePath: string): Promise<Buffer | Uint8Array>;
  expectedResourceManifest: Readonly<Record<string, string>>;
  allowDevelopmentDisplayOverride: boolean;
  machineProvisioner: { check(): Promise<MachineReadiness> };
  officialApplications: {
    check(id: OfficialApplicationId): Promise<OfficialApplicationResult>;
    ensure(id: OfficialApplicationId): Promise<OfficialApplicationResult>;
  };
  settingsStore: { read(): Promise<WallTouchSettings>; write(settings: WallTouchSettings): Promise<void> };
  pokemonGuide: PokemonGuideRuntimePort;
  checkPokemonHealth(url: string): Promise<boolean>;
  weatherService: {
    searchLocations(query: string): Promise<WeatherLocationChoice[]>;
    configure(query: string, selectionId: number): Promise<unknown>;
    get(): Promise<unknown>;
    verifySavedLocation(): Promise<unknown>;
  };
  newsService: { refresh(feedUrl: string): Promise<NewsSnapshot> };
  recipeService: {
    list(): Promise<Recipe[]>;
    save(input: RecipeInput): Promise<Recipe[]>;
    delete(id: string): Promise<Recipe[]>;
  };
  setLoginItem(settings: { openAtLogin: boolean; args: string[] }): void;
  getLoginItem(): LoginItemSettings;
  edgeLauncher: {
    launch(provider: ReturnType<typeof provisioningProviderFor>, dockHeight: number): Promise<EdgeReceipt>;
    terminatePokemonGuide(): boolean;
  };
  getDockHeight(): number;
  openExternal(uri: string): Promise<void>;
  chooseReportPath(): Promise<string | null>;
  writeReport(path: string, contents: string): Promise<void>;
  createProbeId(): string;
}

const settingsPages: Record<ProvisioningSettingsPage, string> = {
  display: "ms-settings:display",
  security: "windowsdefender:",
  power: "ms-settings:powersleep",
  accounts: "ms-settings:yourinfo",
  apps: "ms-settings:appsfeatures",
  signIn: "ms-settings:signinoptions",
  otherUsers: "ms-settings:otherusers",
  encryption: "ms-settings:deviceencryption",
  recovery: "ms-settings:recovery"
};

const reportStepSchema = z.strictObject({
  status: provisioningStatusSchema,
  errorCode: provisioningCodeSchema.optional()
});
const reportStepsSchema = z.strictObject(
  Object.fromEntries(provisioningStepIds.map((id) => [id, reportStepSchema])) as Record<ProvisioningStepId, typeof reportStepSchema>
);
const reportProviderSchema = z.strictObject({ launchVerified: z.boolean(), ownerConfirmedSignedIn: z.boolean() });
const reportProvidersSchema = z.strictObject(
  Object.fromEntries(providerOnboardingIds.map((id) => [id, reportProviderSchema])) as Record<ProviderOnboardingId, typeof reportProviderSchema>
);
export const provisioningReportSchema = z.strictObject({
  version: z.literal(1),
  appVersion: z.string().trim().min(1).max(40),
  windows: z.strictObject({
    edition: z.string().trim().min(1).max(120).nullable(),
    build: z.string().regex(/^\d{1,10}$/).nullable()
  }),
  display: z.strictObject({
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
    portrait: z.boolean().nullable(),
    touchDetected: z.boolean().nullable(),
    scalePercent: z.number().int().min(100).max(500).nullable(),
    primary: z.boolean().nullable(),
    targetDisplayIsPrimary: z.boolean().nullable(),
    displayCount: z.number().int().min(1).max(32).nullable()
  }),
  steps: reportStepsSchema,
  providers: reportProvidersSchema,
  resources: z.array(z.strictObject({ name: z.string().min(1).max(120), sha256: z.string().regex(/^[a-f0-9]{64}$/) })).length(expectedProvisioningResources.length)
});

type ResourceHash = z.infer<typeof provisioningReportSchema>["resources"][number];

export class ProvisioningRuntime implements ProvisioningRuntimePort {
  private readonly dependencies: ProvisioningRuntimeDependencies;
  private lastMachineReadiness: MachineReadiness | undefined;
  private resourceHashes: ResourceHash[] | undefined;

  constructor(dependencies: ProvisioningRuntimeDependencies) {
    this.dependencies = dependencies;
  }

  async runStep(
    id: ProvisioningStepId,
    input?: ProvisioningStepInput,
    applicationHooks?: ApplicationStepHooks
  ): Promise<RuntimeStepResult> {
    switch (provisioningStepIdSchema.parse(id)) {
      case "preflight": return this.preflight();
      case "machine": return this.machine();
      case "display": return this.display(input?.developmentDisplayOverride === true);
      case "defaults": return this.defaults();
      case "applications": return this.applications(input?.repair === true, applicationHooks);
      case "weather": return this.weather(input);
      case "localFeatures": return this.localFeatures();
      case "startup": return this.startup();
    }
  }

  private async applications(repair: boolean, hooks?: ApplicationStepHooks): Promise<RuntimeStepResult> {
    const applications: Partial<Record<OfficialApplicationId, OfficialApplicationResult>> = {};
    for (const id of officialApplicationIds) {
      await hooks?.beforeApplication(id);
      let result: OfficialApplicationResult;
      try {
        result = await (repair
          ? this.dependencies.officialApplications.check(id)
          : this.dependencies.officialApplications.ensure(id));
      } catch {
        result = { id, status: "failed", code: failedApplicationCode[id] };
      }
      await hooks?.afterApplication(result);
      applications[id] = result;
      if (!repair && result.status !== "verified") break;
    }
    const firstIncomplete = officialApplicationIds
      .map((id) => applications[id])
      .find((result) => result !== undefined && result.status !== "verified");
    const status = firstIncomplete
      ? firstIncomplete.status === "failed" ? "failed" : "needsUser"
      : Object.keys(applications).length === officialApplicationIds.length ? "passed" : "needsUser";
    return {
      status,
      code: "unknown",
      applications
    };
  }

  async launchProvider(rawId: ProviderOnboardingId): Promise<EdgeReceipt> {
    const id = providerOnboardingIdSchema.parse(rawId);
    const provider = provisioningProviderFor(id);
    try {
      const machine = await this.dependencies.machineProvisioner.check();
      if (!machine.edge.installed || !machine.edge.publisherVerified) throw new Error("EDGE_NOT_VERIFIED");
      const receipt = await this.dependencies.edgeLauncher.launch(provider, this.dependencies.getDockHeight());
      if (receipt.providerId !== id || receipt.profileKind !== "dedicated") throw new Error("PROVIDER_LAUNCH_FAILED");
    } catch {
      await this.dependencies.openExternal(provider.url);
    }
    return { providerId: id, profileKind: "dedicated" };
  }

  async searchWeatherLocations(rawQuery: string): Promise<WeatherLocationChoice[]> {
    const query = z.string().trim().min(2).max(160).parse(rawQuery);
    return z.array(weatherLocationChoiceSchema).max(5).parse(await this.dependencies.weatherService.searchLocations(query));
  }

  async openProvisioningSettings(rawPage: ProvisioningSettingsPage): Promise<void> {
    const page = provisioningSettingsPageSchema.parse(rawPage);
    await this.dependencies.openExternal(settingsPages[page]);
  }

  async exportProvisioningReport(rawSnapshot: ProvisioningSnapshot): Promise<ProvisioningReportExportResult> {
    const snapshot = provisioningSnapshotSchema.parse(rawSnapshot);
    const destination = await this.dependencies.chooseReportPath();
    if (destination === null) return { status: "canceled" };
    const machine = this.lastMachineReadiness ?? await this.dependencies.machineProvisioner.check();
    this.lastMachineReadiness = machine;
    const resources = this.resourceHashes ?? await this.hashResources();
    const report = provisioningReportSchema.parse({
      version: 1,
      appVersion: this.dependencies.appVersion,
      windows: { edition: machine.os.caption, build: machine.os.build },
      display: machine.display,
      steps: Object.fromEntries(provisioningStepIds.map((id) => [id, {
        status: snapshot.steps[id].status,
        ...(snapshot.steps[id].errorCode ? { errorCode: snapshot.steps[id].errorCode } : {})
      }])),
      providers: Object.fromEntries(providerOnboardingIds.map((id) => [id, {
        launchVerified: snapshot.providers[id].launchVerified,
        ownerConfirmedSignedIn: snapshot.providers[id].ownerConfirmedSignedIn
      }])),
      resources
    });
    await this.dependencies.writeReport(destination, `${JSON.stringify(report, null, 2)}\n`);
    return { status: "saved", filename: "WallTouch-provisioning-report.json" };
  }

  private async preflight(): Promise<RuntimeStepResult> {
    try {
      if (
        this.dependencies.platform !== "win32" ||
        this.dependencies.architecture !== "x64" ||
        !this.dependencies.singleSessionOwned ||
        !this.dependencies.isOnline() ||
        await this.dependencies.getFreeDiskBytes() < minimumFreeDiskBytes
      ) return { status: "failed", code: "preflight-failed" };
      const machine = await this.dependencies.machineProvisioner.check();
      this.lastMachineReadiness = machine;
      if (!isSupportedWindows11X64(machine)) return { status: "failed", code: "preflight-failed" };
      this.resourceHashes = await this.hashResources();
      return { status: "passed", code: "preflight-ok" };
    } catch {
      return { status: "failed", code: "preflight-failed" };
    }
  }

  private async machine(): Promise<RuntimeStepResult> {
    let readiness: MachineReadiness;
    try {
      readiness = await this.dependencies.machineProvisioner.check();
    } catch {
      return { status: "failed", code: "machine-failed" };
    }
    this.lastMachineReadiness = readiness;
    const recommendations = machineRecommendations(readiness);
    return {
      status: "passed",
      code: "machine-ok",
      ...(recommendations.length > 0 ? { recommendations } : {})
    };
  }

  private async display(developmentOverride: boolean): Promise<RuntimeStepResult> {
    try {
      const readiness = await this.dependencies.machineProvisioner.check();
      this.lastMachineReadiness = readiness;
      const display = readiness.display;
      if (
        display.width === null || display.height === null || display.portrait === null || display.touchDetected === null ||
        display.scalePercent === null || display.primary === null || display.targetDisplayIsPrimary === null ||
        display.displayCount === null
      ) {
        return { status: "needsUser", code: "display-unavailable" };
      }
      const matches = display.width === 1440 && display.height === 2560 && display.portrait && display.touchDetected &&
        display.primary && display.targetDisplayIsPrimary && [100, 125, 150].includes(display.scalePercent);
      if (!matches && developmentOverride && this.dependencies.allowDevelopmentDisplayOverride) {
        return { status: "skippedNotApplicable", code: "display-development-override" };
      }
      return matches
        ? { status: "passed", code: "display-ok" }
        : { status: "needsUser", code: "display-mismatch" };
    } catch {
      return { status: "failed", code: "display-unavailable" };
    }
  }

  private async defaults(): Promise<RuntimeStepResult> {
    try {
      const guide = await this.ensurePokemonGuide();
      const current = settingsSchema.parse(await this.dependencies.settingsStore.read());
      const next = settingsSchema.parse({
        ...current,
        photoProvider: provisioningDefaults.photoProvider,
        startAtLogin: provisioningDefaults.startAtLogin,
        pokemonUrl: guide.url,
        version: 4
      });
      await this.dependencies.settingsStore.write(next);
      return { status: "passed", code: "defaults-ok" };
    } catch {
      return { status: "failed", code: "defaults-failed" };
    }
  }

  private async weather(input?: ProvisioningStepInput): Promise<RuntimeStepResult> {
    if (input?.repair === true && !input.weatherQuery && input.weatherSelectionId === undefined) {
      try {
        const verified = weatherSnapshotSchema.safeParse(await this.dependencies.weatherService.verifySavedLocation());
        if (!verified.success || verified.data.stale || Date.parse(verified.data.expiresAt) <= Date.now()) {
          return { status: "needsUser", code: "weather-selection-required" };
        }
        return { status: "passed", code: "weather-ok" };
      } catch {
        return { status: "needsUser", code: "weather-selection-required" };
      }
    }
    if (!input?.weatherQuery || input.weatherSelectionId === undefined) {
      return { status: "needsUser", code: "weather-selection-required" };
    }
    try {
      await this.dependencies.weatherService.configure(input.weatherQuery, input.weatherSelectionId);
      return { status: "passed", code: "weather-ok" };
    } catch {
      return { status: "failed", code: "weather-failed" };
    }
  }

  private async localFeatures(): Promise<RuntimeStepResult> {
    let probeId: string | undefined;
    let result: RuntimeStepResult = { status: "failed", code: "local-features-failed" };
    try {
      const current = settingsSchema.parse(await this.dependencies.settingsStore.read());
      const news = await this.dependencies.newsService.refresh(current.newsFeedUrl);
      const validNews = !news.stale || (news.items.length > 0 && typeof news.error === "string" && news.error.length > 0);
      if (validNews) {
        const before = await this.dependencies.recipeService.list();
        const beforeIds = new Set(before.map((recipe) => recipe.id));
        const nonce = this.dependencies.createProbeId();
        const afterSave = await this.dependencies.recipeService.save({
          title: `WallTouch provisioning probe ${nonce}`.slice(0, 120),
          description: "Temporary local feature probe",
          minutes: 1,
          servings: 1,
          ingredients: ["temporary probe"],
          steps: ["remove after verification"],
          sourceUrl: ""
        });
        probeId = afterSave.find((recipe) => !beforeIds.has(recipe.id))?.id;
        if (probeId && (await this.dependencies.recipeService.list()).some((recipe) => recipe.id === probeId)) {
          const guide = await this.ensurePokemonGuide();
          if (await this.dependencies.checkPokemonHealth(guide.url)) {
            result = { status: "passed", code: "localFeatures-ok" };
          }
        }
      }
    } catch {
      result = { status: "failed", code: "local-features-failed" };
    }
    if (probeId) {
      try {
        await this.dependencies.recipeService.delete(probeId);
        if ((await this.dependencies.recipeService.list()).some((recipe) => recipe.id === probeId)) {
          result = { status: "failed", code: "local-features-failed" };
        }
      } catch {
        result = { status: "failed", code: "local-features-failed" };
      }
    }
    return result;
  }

  private async startup(): Promise<RuntimeStepResult> {
    try {
      this.dependencies.setLoginItem({ openAtLogin: true, args: ["--walltouch-startup"] });
      return this.dependencies.getLoginItem().openAtLogin
        ? { status: "passed", code: "startup-ok" }
        : { status: "failed", code: "startup-failed" };
    } catch {
      return { status: "failed", code: "startup-failed" };
    }
  }

  private async ensurePokemonGuide(): Promise<{ url: string }> {
    const activeUrl = this.dependencies.pokemonGuide.getLaunchUrl();
    if (activeUrl) {
      if (await this.dependencies.checkPokemonHealth(activeUrl)) return { url: activeUrl };
      this.dependencies.edgeLauncher.terminatePokemonGuide();
      await this.dependencies.pokemonGuide.stop();
    }
    const guide = await this.dependencies.pokemonGuide.start();
    const parsed = z.strictObject({
      url: z.string().url().refine((value) => {
        const url = new URL(value);
        return url.protocol === "http:" && url.hostname === "127.0.0.1" && /^\d{2,5}$/.test(url.port) && url.pathname === "/";
      }),
      port: z.number().int().min(10).max(65535)
    }).parse(guide);
    if (!await this.dependencies.checkPokemonHealth(parsed.url)) {
      await this.dependencies.pokemonGuide.stop();
      throw new Error("POKEMON_HEALTH_FAILED");
    }
    return { url: parsed.url };
  }

  private async hashResources(): Promise<ResourceHash[]> {
    const manifestKeys = Object.keys(this.dependencies.expectedResourceManifest);
    if (
      manifestKeys.length !== expectedProvisioningResources.length ||
      expectedProvisioningResources.some((path) => !(path in this.dependencies.expectedResourceManifest))
    ) throw new Error("RESOURCE_MANIFEST_MISMATCH");
    const hashes: ResourceHash[] = [];
    for (const relativePath of expectedProvisioningResources) {
      const bytes = await this.dependencies.readResource(relativePath);
      if (bytes.byteLength === 0) throw new Error("RESOURCE_UNREADABLE");
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (sha256 !== this.dependencies.expectedResourceManifest[relativePath]) {
        throw new Error("RESOURCE_MANIFEST_MISMATCH");
      }
      hashes.push({
        name: relativePath,
        sha256
      });
    }
    return hashes;
  }
}

const failedApplicationCode: Record<OfficialApplicationId, OfficialApplicationResult["code"]> = {
  microsoftEdge: "microsoft-edge-failed",
  chatgptDesktop: "chatgpt-desktop-failed",
  trafficResearchLab: "traffic-research-lab-failed"
};

function isSupportedWindows11X64(readiness: MachineReadiness): boolean {
  return readiness.os.caption !== null &&
    /\bWindows 11\b/i.test(readiness.os.caption) &&
    readiness.os.architecture === "x64" &&
    Number(readiness.os.build) >= 22_000;
}

function machineRecommendations(readiness: MachineReadiness): MachineRecommendationCode[] {
  const recommendations: MachineRecommendationCode[] = [];
  if (readiness.sleepDisabledOnAc !== true) recommendations.push("never-sleep-on-ac");
  if (readiness.user.isAdministrator !== false) recommendations.push("standard-user");
  if (readiness.security.defenderRealtime !== true) recommendations.push("real-time-protection");
  if (readiness.security.firewallEnabled !== true) recommendations.push("firewall");
  if (readiness.security.secureBoot !== true) recommendations.push("secure-boot");
  if (readiness.security.bitLocker !== "on") recommendations.push("device-encryption");
  if (readiness.security.windowsHelloConfigured !== true) recommendations.push("windows-hello");
  return machineRecommendationCodes.filter((code) => recommendations.includes(code));
}

type IpcHandler = (event: unknown, payload?: unknown) => unknown;
export interface ProvisioningIpcRegistrar {
  handle(channel: string, handler: IpcHandler): void;
}

const noPayloadSchema = z.undefined();
const runStepRequestSchema = z.strictObject({
  id: provisioningStepIdSchema,
  input: z.strictObject({
    weatherQuery: z.string().trim().min(2).max(160).optional(),
    weatherSelectionId: z.number().int().safe().positive().optional(),
    developmentDisplayOverride: z.boolean().optional()
  }).optional()
});
const providerRequestSchema = z.strictObject({ id: providerOnboardingIdSchema });
const confirmationRequestSchema = z.strictObject({ id: providerOnboardingIdSchema, confirmed: z.boolean() });
const weatherSearchRequestSchema = z.strictObject({ query: z.string().trim().min(2).max(160) });
const settingsRequestSchema = z.strictObject({ page: provisioningSettingsPageSchema });

export function registerProvisioningIpc(
  ipc: ProvisioningIpcRegistrar,
  api: ProvisioningApi,
  assertTrusted: (event: unknown) => void,
  onSnapshot?: (snapshot: ProvisioningSnapshot) => void
): void {
  const register = (channel: string, handler: IpcHandler): void => {
    ipc.handle(channel, async (event, payload) => {
      try {
        return await handler(event, payload);
      } catch (error) {
        throw normalizeProvisioningError(error);
      }
    });
  };
  register("provisioning:get", (event, payload) => {
    assertTrusted(event);
    noPayloadSchema.parse(payload);
    return reportSnapshot(api.getSnapshot(), onSnapshot);
  });
  register("provisioning:run-step", (event, payload) => {
    assertTrusted(event);
    const request = runStepRequestSchema.parse(payload);
    return reportSnapshot(api.runStep(request.id, request.input), onSnapshot);
  });
  register("provisioning:repair", (event, payload) => {
    assertTrusted(event);
    noPayloadSchema.parse(payload);
    return reportSnapshot(api.repairInstallation(), onSnapshot);
  });
  register("provisioning:launch-provider", (event, payload) => {
    assertTrusted(event);
    return reportSnapshot(api.launchProvider(providerRequestSchema.parse(payload).id), onSnapshot);
  });
  register("provisioning:confirm-provider", (event, payload) => {
    assertTrusted(event);
    const request = confirmationRequestSchema.parse(payload);
    return reportSnapshot(api.confirmProvider(request.id, request.confirmed), onSnapshot);
  });
  register("provisioning:retry-step", (event, payload) => {
    assertTrusted(event);
    return reportSnapshot(api.retryStep(providerRequestSchema.extend({ id: provisioningStepIdSchema }).parse(payload).id), onSnapshot);
  });
  register("provisioning:search-weather", (event, payload) => {
    assertTrusted(event);
    return api.searchWeatherLocations(weatherSearchRequestSchema.parse(payload).query);
  });
  register("provisioning:open-settings", (event, payload) => {
    assertTrusted(event);
    return api.openProvisioningSettings(settingsRequestSchema.parse(payload).page);
  });
  register("provisioning:export-report", (event, payload) => {
    assertTrusted(event);
    noPayloadSchema.parse(payload);
    return api.exportProvisioningReport();
  });
}

async function reportSnapshot(
  operation: Promise<ProvisioningSnapshot>,
  onSnapshot: ((snapshot: ProvisioningSnapshot) => void) | undefined
): Promise<ProvisioningSnapshot> {
  const snapshot = await operation;
  onSnapshot?.(snapshot);
  return snapshot;
}
