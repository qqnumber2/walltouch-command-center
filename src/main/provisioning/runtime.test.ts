import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createProvisioningState } from "../../shared/provisioning";
import type { OfficialApplicationId, OfficialApplicationResult } from "../../shared/applications";
import { defaultSettings, type ProvisioningApi, type WallTouchSettings } from "../../shared/contracts";
import { provisioningProviderFor } from "../../shared/providers";
import { bootstrapPokemonGuide, createHueSafeStorageEncryptionPort, createLiveSettingsAccessAdapter, createLiveSettingsStoreAdapter, createSafeStorageAdapter, ProvisioningRuntime, readExactResource, registerProvisioningIpc, verifyPokemonGuideHealth, verifyTrafficLabHealth, type ProvisioningRuntimeDependencies } from "./runtime";
import { TRAFFIC_LAB_URL } from "../trafficLabServer";

const machineReady = {
  version: 1 as const,
  os: { caption: "Microsoft Windows 11 Pro", build: "26100", architecture: "x64" as const, isWindows11Pro: true },
  edge: { installed: true, pathKind: "programFilesX86" as const, publisherVerified: true },
  wingetAvailable: true,
  sleepDisabledOnAc: true,
  user: { isAdministrator: false },
  security: { defenderRealtime: true, firewallEnabled: true, secureBoot: true, bitLocker: "on" as const, windowsHelloConfigured: true },
  display: { width: 1440, height: 2560, portrait: true, touchDetected: true, scalePercent: 100, primary: true, targetDisplayIsPrimary: true, displayCount: 1 },
  errors: []
};

const expectedResources = new Map([
  ["provisioning/walltouch-provision.ps1", Buffer.from("helper")],
  ["pokemon-guide/source/index.html", Buffer.from("guide")],
  ...["basculegion-m.png", "garchomp.png", "kingambit.png", "mega-charizard-y.png", "sneasler.png", "whimsicott.png"]
    .map((name) => [`pokemon-guide/guide-assets/${name}`, Buffer.from(name)] as const)
]);

const expectedResourceManifest = Object.fromEntries(
  [...expectedResources].map(([path, bytes]) => [path, createHash("sha256").update(bytes).digest("hex")])
);

const verifiedApplicationResults: Record<OfficialApplicationId, OfficialApplicationResult> = {
  microsoftEdge: { id: "microsoftEdge", status: "verified", code: "microsoft-edge-verified" },
  chatgptDesktop: { id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified" },
  trafficResearchLab: { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified" }
};

function makeDependencies(overrides: Partial<ProvisioningRuntimeDependencies> = {}): ProvisioningRuntimeDependencies {
  let settings: WallTouchSettings = {
    ...defaultSettings,
    colorScheme: "day",
    startAtLogin: false,
    newsFeedUrl: "https://example.com/other.xml",
    photoFolder: "D:\\Family Photos",
    pokemonUrl: "http://localhost:3000/",
    calendarProvider: "outlook" as const,
    taskProvider: "microsoft" as const,
    photoProvider: "local" as const,
    displayOffMinutes: 30,
    ambientPhotoSeconds: 90
  };
  let recipes = [{
    id: "owner-recipe", title: "Owner recipe", description: "keep", minutes: 5, servings: 1,
    ingredients: ["one"], steps: ["one"], sourceUrl: "", updatedAt: "2026-08-30T00:00:00.000Z"
  }];
  return {
    appVersion: "0.1.0",
    platform: "win32",
    architecture: "x64",
    singleSessionOwned: true,
    getFreeDiskBytes: vi.fn(async () => 10 * 1024 ** 3),
    isOnline: vi.fn(() => true),
    readResource: vi.fn(async (relativePath) => {
      const bytes = expectedResources.get(relativePath.replaceAll("\\", "/"));
      if (!bytes) throw new Error("missing");
      return bytes;
    }),
    expectedResourceManifest,
    allowDevelopmentDisplayOverride: false,
    machineProvisioner: { check: vi.fn(async () => machineReady) },
    officialApplications: {
      check: vi.fn(async (id: OfficialApplicationId) => structuredClone(verifiedApplicationResults[id])),
      ensure: vi.fn(async (id: OfficialApplicationId) => structuredClone(verifiedApplicationResults[id]))
    },
    settingsStore: {
      read: vi.fn(async () => structuredClone(settings)),
      write: vi.fn(async (next) => { settings = structuredClone(next); })
    },
    pokemonGuide: { getLaunchUrl: vi.fn(() => undefined), start: vi.fn(async () => ({ url: "http://127.0.0.1:43210/", port: 43210 })), stop: vi.fn(async () => undefined) },
    checkPokemonHealth: vi.fn(async () => true),
    weatherService: {
      searchLocations: vi.fn(async () => [{ id: 7, displayLabel: "Rochester, New York" }]),
      configure: vi.fn(async () => ({ locationLabel: "Rochester, New York" })),
      get: vi.fn(async () => ({ locationLabel: "Rochester, New York", stale: false })),
      verifySavedLocation: vi.fn(async () => ({
        locationLabel: "Rochester, New York",
        temperatureF: 71,
        apparentTemperatureF: 70,
        weatherCode: 1,
        highF: 75,
        lowF: 58,
        updatedAt: new Date(Date.now() - 1_000).toISOString(),
        expiresAt: new Date(Date.now() + (60 * 60 * 1_000)).toISOString(),
        stale: false
      }))
    },
    newsService: { refresh: vi.fn(async () => ({ items: [{ id: "n1", title: "News", source: "BBC", publishedAt: null, url: "https://example.com/news", summary: "Summary" }], updatedAt: null, stale: false })) },
    recipeService: {
      list: vi.fn(async () => structuredClone(recipes)),
      save: vi.fn(async (input) => {
        recipes = [{ ...input, id: "probe-id", updatedAt: "2026-08-30T00:00:00.000Z" }, ...recipes];
        return structuredClone(recipes);
      }),
      delete: vi.fn(async (id) => { recipes = recipes.filter((recipe) => recipe.id !== id); return structuredClone(recipes); })
    },
    setLoginItem: vi.fn(),
    getLoginItem: vi.fn(() => ({ openAtLogin: true })),
    edgeLauncher: {
      launch: vi.fn(async (provider) => ({ providerId: provider.id, profileKind: "dedicated" as const })),
      terminatePokemonGuide: vi.fn(() => false)
    },
    getDockHeight: vi.fn(() => 112),
    openExternal: vi.fn(async () => undefined),
    chooseReportPath: vi.fn(async () => "C:\\Users\\owner\\Desktop\\private-name.json"),
    writeReport: vi.fn(async () => undefined),
    createProbeId: vi.fn(() => "probe-unique"),
    ...overrides
  };
}

describe("ProvisioningRuntime", () => {
  it("ensures every official application in fixed order and returns closed detailed results", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("applications")).resolves.toEqual({
      status: "passed",
      code: "unknown",
      applications: verifiedApplicationResults
    });
    expect(vi.mocked(dependencies.officialApplications.ensure).mock.calls.map(([id]) => id)).toEqual([
      "microsoftEdge", "chatgptDesktop", "trafficResearchLab"
    ]);
    expect(dependencies.officialApplications.check).not.toHaveBeenCalled();
  });

  it("stops first-run application provisioning at the first non-verified result", async () => {
    const chatGptNeedsUser: OfficialApplicationResult = {
      id: "chatgptDesktop", status: "needsUser", code: "chatgpt-desktop-owner-action-required"
    };
    const dependencies = makeDependencies({
      officialApplications: {
        check: vi.fn(),
        ensure: vi.fn(async (id: OfficialApplicationId) => id === "chatgptDesktop"
          ? chatGptNeedsUser
          : structuredClone(verifiedApplicationResults[id]))
      }
    });

    await expect(new ProvisioningRuntime(dependencies).runStep("applications")).resolves.toEqual({
      status: "needsUser",
      code: "unknown",
      applications: {
        microsoftEdge: verifiedApplicationResults.microsoftEdge,
        chatgptDesktop: chatGptNeedsUser
      }
    });
    expect(vi.mocked(dependencies.officialApplications.ensure).mock.calls.map(([id]) => id)).toEqual([
      "microsoftEdge", "chatgptDesktop"
    ]);
  });

  it("rechecks every application during repair even when an earlier result is incomplete", async () => {
    const edgeNeedsUser: OfficialApplicationResult = {
      id: "microsoftEdge", status: "needsUser", code: "microsoft-edge-owner-action-required"
    };
    const dependencies = makeDependencies({
      officialApplications: {
        ensure: vi.fn(),
        check: vi.fn(async (id: OfficialApplicationId) => id === "microsoftEdge"
          ? edgeNeedsUser
          : structuredClone(verifiedApplicationResults[id]))
      }
    });

    const result = await new ProvisioningRuntime(dependencies).runStep("applications", { repair: true });

    expect(vi.mocked(dependencies.officialApplications.check).mock.calls.map(([id]) => id)).toEqual([
      "microsoftEdge", "chatgptDesktop", "trafficResearchLab"
    ]);
    expect(result).toEqual({
      status: "needsUser",
      code: "unknown",
      applications: { ...verifiedApplicationResults, microsoftEdge: edgeNeedsUser }
    });
    expect(dependencies.officialApplications.ensure).not.toHaveBeenCalled();
  });

  it("closes a thrown application verifier failure and stops before the next first-run action", async () => {
    const dependencies = makeDependencies();
    dependencies.officialApplications.ensure = vi.fn(async (id: OfficialApplicationId) => {
      if (id === "chatgptDesktop") throw new Error("C:\\Users\\owner\\private-package");
      return structuredClone(verifiedApplicationResults[id]);
    });

    const result = await new ProvisioningRuntime(dependencies).runStep("applications");

    expect(result).toEqual({
      status: "failed",
      code: "unknown",
      applications: {
        microsoftEdge: verifiedApplicationResults.microsoftEdge,
        chatgptDesktop: { id: "chatgptDesktop", status: "failed", code: "chatgpt-desktop-failed" }
      }
    });
    expect(JSON.stringify(result)).not.toMatch(/Users|private-package/i);
    expect(dependencies.officialApplications.ensure).toHaveBeenCalledTimes(2);
  });

  it("keeps weather on Electron's async safeStorage API and isolates Hue's synchronous encryption port", async () => {
    const weatherStorage = {
      isEncryptionAvailable: vi.fn(() => true),
      encryptStringAsync: vi.fn(async (value: string) => Buffer.from(`encrypted:${value}`)),
      decryptStringAsync: vi.fn(async (value: Buffer) => ({ result: value.toString().replace("encrypted:", ""), shouldReEncrypt: false }))
    };
    const hueStorage = {
      isEncryptionAvailable: vi.fn(() => true),
      encryptString: vi.fn((value: string) => Buffer.from(`hue:${value}`)),
      decryptString: vi.fn((value: Buffer) => value.toString().replace("hue:", ""))
    };
    const encryption = createHueSafeStorageEncryptionPort(hueStorage);
    const adapter = createSafeStorageAdapter(weatherStorage);

    expect(encryption.isAvailable()).toBe(true);
    expect(encryption.decrypt(encryption.encrypt("private"))).toBe("private");
    await expect(adapter.isAvailable()).resolves.toBe(true);
    await expect(adapter.decrypt(Buffer.from("encrypted:private"))).resolves.toBe("private");
    expect(weatherStorage.decryptStringAsync).toHaveBeenCalledWith(Buffer.from("encrypted:private"));
    expect(weatherStorage.encryptStringAsync).not.toHaveBeenCalled();
    expect(hueStorage.decryptString).toHaveBeenCalledTimes(1);
    expect(hueStorage.encryptString).toHaveBeenCalledTimes(1);
    await expect(verifyPokemonGuideHealth("http://127.0.0.1:43210/", vi.fn(async () => new Response('{"status":"ok"}', {
      status: 200, headers: { "content-type": "application/json; charset=utf-8" }
    })))).resolves.toBe(true);
    await expect(verifyPokemonGuideHealth("https://example.com/", vi.fn())).resolves.toBe(false);
    await expect(verifyPokemonGuideHealth("http://127.0.0.1:43210/", vi.fn(async () => new Response('{"status":"ok","extra":true}', {
      status: 200, headers: { "content-type": "application/json" }
    })))).resolves.toBe(false);
  });

  it("verifies Traffic Lab health only when the fixed root serves the exact verified index and policy", async () => {
    const body = "<!doctype html><title>Traffic Lab</title>";
    const sha256 = createHash("sha256").update(body).digest("hex");
    const policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self' https://api.openstreetmap.org; worker-src 'self'; child-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; manifest-src 'none'; media-src 'none'; sandbox allow-scripts allow-same-origin";
    const canonicalHeaders = {
      "content-type": "text/html; charset=utf-8",
      "content-length": String(Buffer.byteLength(body)),
      "content-security-policy": policy,
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "same-origin",
      "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()",
      "cache-control": "no-store",
      "x-frame-options": "DENY"
    };
    const validResponse = (headers: HeadersInit = canonicalHeaders) => new Response(body, {
      status: 200,
      headers
    });

    await expect(verifyTrafficLabHealth("http://127.0.0.1:47831/", { bytes: Buffer.byteLength(body), sha256 }, vi.fn(async () => validResponse())))
      .resolves.toBe(true);
    await expect(verifyTrafficLabHealth("http://localhost:47831/", { bytes: Buffer.byteLength(body), sha256 }, vi.fn()))
      .resolves.toBe(false);
    await expect(verifyTrafficLabHealth("http://127.0.0.1:47831/", { bytes: Buffer.byteLength(body), sha256 }, vi.fn(async () => new Response("changed", {
      status: 200,
      headers: validResponse().headers
    })))).resolves.toBe(false);
    await expect(verifyTrafficLabHealth("http://127.0.0.1:47831/", { bytes: Buffer.byteLength(body), sha256 }, vi.fn(async () => new Response(body, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    })))).resolves.toBe(false);

    const weakened = [
      policy.replace("default-src 'self'", "default-src *"),
      `${policy}; connect-src http:`,
      `${policy}; connect-src ws:`,
      policy.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"),
      policy.replace("; sandbox allow-scripts allow-same-origin", "")
    ];
    for (const contentSecurityPolicy of weakened) {
      await expect(verifyTrafficLabHealth(TRAFFIC_LAB_URL, { bytes: Buffer.byteLength(body), sha256 }, vi.fn(async () => validResponse({
        ...canonicalHeaders,
        "content-security-policy": contentSecurityPolicy
      })))).resolves.toBe(false);
    }

    for (const missing of [
      "referrer-policy",
      "cross-origin-resource-policy",
      "permissions-policy",
      "x-content-type-options",
      "x-frame-options",
      "cache-control"
    ]) {
      const headers = new Headers(canonicalHeaders);
      headers.delete(missing);
      await expect(verifyTrafficLabHealth(TRAFFIC_LAB_URL, { bytes: Buffer.byteLength(body), sha256 }, vi.fn(async () => validResponse(headers))))
        .resolves.toBe(false);
    }
  });

  it("preflights supported Windows 11 x64 editions, free disk, network, ownership, and every exact resource", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("preflight")).resolves.toEqual({ status: "passed", code: "preflight-ok" });
    expect(dependencies.readResource).toHaveBeenCalledTimes(8);

    const windowsHome = {
      ...machineReady,
      os: { ...machineReady.os, caption: "Microsoft Windows 11 Home", isWindows11Pro: false }
    };
    const homeRuntime = new ProvisioningRuntime(makeDependencies({
      machineProvisioner: { check: vi.fn(async () => windowsHome) }
    }));
    await expect(homeRuntime.runStep("preflight")).resolves.toEqual({ status: "passed", code: "preflight-ok" });

    const offline = new ProvisioningRuntime(makeDependencies({ isOnline: () => false }));
    await expect(offline.runStep("preflight")).resolves.toEqual({ status: "failed", code: "preflight-failed" });
  });

  it("treats unavailable Windows 11 Home device encryption management as advisory", async () => {
    const windowsHome = {
      ...machineReady,
      os: { ...machineReady.os, caption: "Microsoft Windows 11 Home", isWindows11Pro: false },
      security: { ...machineReady.security, bitLocker: "unknown" as const },
      errors: ["bitlocker-query-failed" as const]
    };
    const runtime = new ProvisioningRuntime(makeDependencies({
      machineProvisioner: { check: vi.fn(async () => windowsHome) }
    }));

    await expect(runtime.runStep("machine")).resolves.toEqual({
      status: "passed",
      code: "machine-ok",
      recommendations: ["device-encryption"]
    });
  });

  it("requires exact resource path segment casing even on a case-insensitive filesystem", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-resource-"));
    try {
      await mkdir(join(root, "guide-assets"));
      await writeFile(join(root, "guide-assets", "garchomp.png"), "png");

      await expect(readExactResource(root, "guide-assets/garchomp.png")).resolves.toEqual(Buffer.from("png"));
      await expect(readExactResource(root, "Guide-Assets/garchomp.png")).rejects.toThrow("RESOURCE_UNREADABLE");
      await expect(readExactResource(root, "guide-assets/Garchomp.png")).rejects.toThrow("RESOURCE_UNREADABLE");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("uses only the unelevated Check path, including repair revalidation", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await runtime.runStep("machine");
    expect(dependencies.machineProvisioner.check).toHaveBeenCalledTimes(1);
    await runtime.runStep("machine", { repair: true });
    expect(dependencies.machineProvisioner.check).toHaveBeenCalledTimes(2);
  });

  it("returns optional machine recommendations without blocking setup or duplicating application checks", async () => {
    const advisory = {
      ...machineReady,
      edge: { installed: false, pathKind: "none" as const, publisherVerified: false },
      wingetAvailable: false,
      sleepDisabledOnAc: false,
      user: { isAdministrator: true },
      security: {
        defenderRealtime: false,
        firewallEnabled: null,
        secureBoot: false,
        bitLocker: "off" as const,
        windowsHelloConfigured: false
      }
    };
    const runtime = new ProvisioningRuntime(makeDependencies({
      machineProvisioner: { check: vi.fn(async () => advisory) }
    }));

    await expect(runtime.runStep("machine")).resolves.toEqual({
      status: "passed",
      code: "machine-ok",
      recommendations: [
        "never-sleep-on-ac",
        "standard-user",
        "real-time-protection",
        "firewall",
        "secure-boot",
        "device-encryption",
        "windows-hello"
      ]
    });
  });

  it("requires exact target display correlation and supported scale", async () => {
    const mismatch = { ...machineReady, display: { ...machineReady.display, scalePercent: 175, targetDisplayIsPrimary: false } };
    const runtime = new ProvisioningRuntime(makeDependencies({ machineProvisioner: { check: vi.fn(async () => mismatch) } }));

    await expect(runtime.runStep("display")).resolves.toEqual({ status: "needsUser", code: "display-mismatch" });
  });

  it("records a development-only display override without satisfying production readiness", async () => {
    const mismatch = { ...machineReady, display: { ...machineReady.display, width: 1920, height: 1080, targetDisplayIsPrimary: false } };
    const runtime = new ProvisioningRuntime(makeDependencies({
      allowDevelopmentDisplayOverride: true,
      machineProvisioner: { check: vi.fn(async () => mismatch) }
    }));

    await expect(runtime.runStep("display", { developmentDisplayOverride: true })).resolves.toEqual({
      status: "skippedNotApplicable",
      code: "display-development-override"
    });
  });

  it("keeps an administrator advisory and leaves Edge publisher recovery to Applications", async () => {
    const administrator = { ...machineReady, user: { isAdministrator: true } };
    const unsignedEdge = { ...machineReady, edge: { ...machineReady.edge, publisherVerified: false } };

    await expect(new ProvisioningRuntime(makeDependencies({ machineProvisioner: { check: vi.fn(async () => administrator) } })).runStep("machine"))
      .resolves.toEqual({ status: "passed", code: "machine-ok", recommendations: ["standard-user"] });
    await expect(new ProvisioningRuntime(makeDependencies({ machineProvisioner: { check: vi.fn(async () => unsignedEdge) } })).runStep("machine"))
      .resolves.toEqual({ status: "passed", code: "machine-ok" });
  });

  it("falls back to the fixed official URL when the dedicated Edge verification is unavailable", async () => {
    const invalid = { ...machineReady, edge: { ...machineReady.edge, publisherVerified: false } };
    const dependencies = makeDependencies({ machineProvisioner: { check: vi.fn(async () => invalid) } });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.launchProvider("photos")).resolves.toEqual({ providerId: "photos", profileKind: "dedicated" });
    expect(dependencies.edgeLauncher.launch).not.toHaveBeenCalled();
    expect(dependencies.openExternal).toHaveBeenCalledWith("https://photos.google.com/");
  });

  it("fails preflight when any resource differs from the build-known manifest", async () => {
    const dependencies = makeDependencies();
    dependencies.readResource = vi.fn(async (relativePath) => relativePath === "pokemon-guide/source/index.html"
      ? Buffer.from("changed")
      : expectedResources.get(relativePath) as Buffer);
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("preflight")).resolves.toEqual({ status: "failed", code: "preflight-failed" });
  });

  it("preserves valid owner calendar, task, and news settings during defaults repair", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("defaults", { repair: true })).resolves.toEqual({ status: "passed", code: "defaults-ok" });
    expect(dependencies.settingsStore.write).toHaveBeenCalledWith(expect.objectContaining({
      version: 4,
      googleOAuthClientId: null,
      colorScheme: "day",
      photoFolder: "D:\\Family Photos",
      calendarProvider: "outlook",
      taskProvider: "microsoft",
      newsFeedUrl: "https://example.com/other.xml",
      photoProvider: "google",
      startAtLogin: true,
      pokemonUrl: "http://127.0.0.1:43210/"
    }));
  });

  it("searches bounded weather choices and requires fresh configure input", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.searchWeatherLocations("Rochester")).resolves.toEqual([{ id: 7, displayLabel: "Rochester, New York" }]);
    await expect(runtime.runStep("weather")).resolves.toEqual({ status: "needsUser", code: "weather-selection-required" });
    await expect(runtime.runStep("weather", { weatherQuery: "Rochester", weatherSelectionId: 7 })).resolves.toEqual({ status: "passed", code: "weather-ok" });
    expect(dependencies.weatherService.configure).toHaveBeenCalledWith("Rochester", 7);
  });

  it("revalidates an existing encrypted weather location during repair without a query", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("weather", { repair: true })).resolves.toEqual({ status: "passed", code: "weather-ok" });
    expect(dependencies.weatherService.verifySavedLocation).toHaveBeenCalledTimes(1);
    expect(dependencies.weatherService.get).not.toHaveBeenCalled();
    expect(dependencies.weatherService.configure).not.toHaveBeenCalled();
  });

  it.each([
    { stale: true, expiresAt: new Date(Date.now() + (60 * 60 * 1_000)).toISOString() },
    { stale: false, expiresAt: "2000-01-02T00:00:00.000Z" }
  ])("requires repair weather verification to return a current non-stale snapshot: %j", async ({ stale, expiresAt }) => {
    const dependencies = makeDependencies({
      weatherService: {
        searchLocations: vi.fn(async () => []),
        configure: vi.fn(async () => undefined),
        get: vi.fn(async () => undefined),
        verifySavedLocation: vi.fn(async () => ({
          locationLabel: "Rochester, New York",
          temperatureF: 71,
          apparentTemperatureF: 70,
          weatherCode: 1,
          highF: 75,
          lowF: 58,
          updatedAt: "2000-01-01T00:00:00.000Z",
          expiresAt,
          stale
        }))
      }
    });

    await expect(new ProvisioningRuntime(dependencies).runStep("weather", { repair: true }))
      .resolves.toEqual({ status: "needsUser", code: "weather-selection-required" });
  });

  it("accepts a labeled offline news cache and always removes only its recipe probe", async () => {
    const dependencies = makeDependencies({
      newsService: { refresh: vi.fn(async () => ({ items: [{ id: "cached", title: "Cached", source: "BBC", publishedAt: null, url: "https://example.com/cached", summary: "Summary" }], updatedAt: null, stale: true, error: "offline" })) }
    });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("localFeatures")).resolves.toEqual({ status: "passed", code: "localFeatures-ok" });
    expect(dependencies.recipeService.delete).toHaveBeenCalledWith("probe-id");
    expect(dependencies.newsService.refresh).toHaveBeenCalledWith("https://example.com/other.xml");
    expect(await dependencies.recipeService.list()).toEqual([expect.objectContaining({ id: "owner-recipe" })]);
  });

  it("checks the validated saved news feed during local feature repair", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);

    await runtime.runStep("localFeatures", { repair: true });

    expect(dependencies.newsService.refresh).toHaveBeenCalledWith("https://example.com/other.xml");
  });

  it("commits live settings only after durable persistence succeeds", async () => {
    let live: WallTouchSettings = structuredClone(defaultSettings);
    const broadcast = vi.fn();
    const durable = {
      read: vi.fn(async () => structuredClone(defaultSettings)),
      write: vi.fn()
        .mockRejectedValueOnce(new Error("C:\\Users\\owner\\settings.json"))
        .mockResolvedValueOnce(undefined)
    };
    const adapter = createLiveSettingsStoreAdapter(durable, (next) => { live = structuredClone(next); }, broadcast);
    const next = { ...defaultSettings, calendarProvider: "google" as const };

    await expect(adapter.write(next)).rejects.toThrow();
    expect(live).toEqual(defaultSettings);
    expect(broadcast).not.toHaveBeenCalled();
    await adapter.write(next);
    expect(live.calendarProvider).toBe("google");
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it("starts and health-checks Pokemon at bootstrap, then reuses that active server for local features", async () => {
    let activeUrl: string | undefined;
    const pokemonGuide = {
      getLaunchUrl: vi.fn(() => activeUrl),
      start: vi.fn(async () => {
        activeUrl = "http://127.0.0.1:43210/";
        return { url: activeUrl, port: 43210 };
      }),
      stop: vi.fn(async () => { activeUrl = undefined; })
    };
    const checkPokemonHealth = vi.fn(async (url: string) => url === activeUrl);
    await expect(bootstrapPokemonGuide(pokemonGuide, checkPokemonHealth)).resolves.toBe(true);
    const dependencies = makeDependencies({ pokemonGuide, checkPokemonHealth });
    await expect(new ProvisioningRuntime(dependencies).runStep("localFeatures"))
      .resolves.toEqual({ status: "passed", code: "localFeatures-ok" });

    expect(pokemonGuide.start).toHaveBeenCalledTimes(1);
    expect(pokemonGuide.stop).not.toHaveBeenCalled();
    expect(checkPokemonHealth).toHaveBeenCalledWith("http://127.0.0.1:43210/");
  });

  it("stops an unhealthy bootstrap server and leaves provisioning repair able to start a healthy replacement", async () => {
    let activeUrl: string | undefined;
    let healthy = false;
    let nextPort = 43210;
    const pokemonGuide = {
      getLaunchUrl: vi.fn(() => activeUrl),
      start: vi.fn(async () => {
        activeUrl = `http://127.0.0.1:${nextPort}/`;
        return { url: activeUrl, port: nextPort++ };
      }),
      stop: vi.fn(async () => { activeUrl = undefined; })
    };
    const checkPokemonHealth = vi.fn(async () => healthy);
    await expect(bootstrapPokemonGuide(pokemonGuide, checkPokemonHealth)).resolves.toBe(false);
    expect(pokemonGuide.stop).toHaveBeenCalledTimes(1);
    expect(pokemonGuide.getLaunchUrl()).toBeUndefined();

    healthy = true;
    const dependencies = makeDependencies({ pokemonGuide, checkPokemonHealth });
    await expect(new ProvisioningRuntime(dependencies).runStep("localFeatures"))
      .resolves.toEqual({ status: "passed", code: "localFeatures-ok" });
    expect(pokemonGuide.start).toHaveBeenCalledTimes(2);
  });

  it("terminates the old Pokemon Edge route before restarting an unhealthy active server", async () => {
    const events: string[] = [];
    let activeUrl: string | undefined = "http://127.0.0.1:43210/";
    const pokemonGuide = {
      getLaunchUrl: vi.fn(() => activeUrl),
      stop: vi.fn(async () => { events.push("stop"); activeUrl = undefined; }),
      start: vi.fn(async () => {
        events.push("start");
        activeUrl = "http://127.0.0.1:43211/";
        return { url: activeUrl, port: 43211 };
      })
    };
    const terminatePokemonGuide = vi.fn(() => { events.push("terminate"); return true; });
    const dependencies = makeDependencies({
      pokemonGuide,
      checkPokemonHealth: vi.fn(async (url) => url === "http://127.0.0.1:43211/"),
      edgeLauncher: {
        launch: vi.fn(async (provider) => ({ providerId: provider.id, profileKind: "dedicated" as const })),
        terminatePokemonGuide
      }
    });

    await expect(new ProvisioningRuntime(dependencies).runStep("localFeatures"))
      .resolves.toEqual({ status: "passed", code: "localFeatures-ok" });

    expect(events.slice(0, 3)).toEqual(["terminate", "stop", "start"]);
    expect(terminatePokemonGuide).toHaveBeenCalledTimes(1);
  });

  it("routes provisioning writes through SettingsAccess so read-only recovery and live state stay authoritative", async () => {
    let authoritative = structuredClone(defaultSettings);
    const access = {
      get settings(): WallTouchSettings { return authoritative; },
      update: vi.fn(async (rawPatch: unknown) => {
        const patch = rawPatch as Partial<WallTouchSettings>;
        authoritative = { ...authoritative, ...patch };
        return structuredClone(authoritative);
      })
    };
    const commit = vi.fn();
    const broadcast = vi.fn();
    const adapter = createLiveSettingsAccessAdapter(access, commit, broadcast);

    const next = { ...defaultSettings, calendarProvider: "google" as const, visualTheme: "deep-sea" as const };
    await adapter.write(next);

    expect(access.update).toHaveBeenCalledWith(expect.objectContaining({ calendarProvider: "google", visualTheme: "deep-sea" }));
    expect(access.update).not.toHaveBeenCalledWith(expect.objectContaining({ version: 2 }));
    expect(await adapter.read()).toEqual(authoritative);
    expect(commit).toHaveBeenCalledWith(authoritative);
    expect(broadcast).toHaveBeenCalledTimes(1);
  });

  it("cleans up the recipe probe when Pokemon health fails", async () => {
    const dependencies = makeDependencies({ checkPokemonHealth: vi.fn(async () => false) });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("localFeatures")).resolves.toEqual({ status: "failed", code: "local-features-failed" });
    expect(dependencies.recipeService.delete).toHaveBeenCalledWith("probe-id");
  });

  it("fails local feature verification when probe cleanup cannot be confirmed", async () => {
    const dependencies = makeDependencies();
    dependencies.recipeService.delete = vi.fn(async () => { throw new Error("private recipe path"); });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("localFeatures")).resolves.toEqual({ status: "failed", code: "local-features-failed" });
  });

  it("re-reads recipes to verify the probe was actually deleted", async () => {
    const dependencies = makeDependencies();
    dependencies.recipeService.delete = vi.fn(async () => dependencies.recipeService.list());
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("localFeatures")).resolves.toEqual({ status: "failed", code: "local-features-failed" });
  });

  it("passes startup only after re-reading openAtLogin", async () => {
    const dependencies = makeDependencies({ getLoginItem: vi.fn(() => ({ openAtLogin: false })) });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.runStep("startup")).resolves.toEqual({ status: "failed", code: "startup-failed" });
    expect(dependencies.setLoginItem).toHaveBeenCalledWith({ openAtLogin: true, args: ["--walltouch-startup"] });
  });

  it("uses only official provider descriptors and returns a redacted launch receipt", async () => {
    expect(["photos", "robinhood", "chatgpt"].map((id) => provisioningProviderFor(id as never).url)).toEqual([
      "https://photos.google.com/", "https://robinhood.com/", "https://chatgpt.com/"
    ]);
    const runtime = new ProvisioningRuntime(makeDependencies());
    await expect(runtime.launchProvider("photos")).resolves.toEqual({ providerId: "photos", profileKind: "dedicated" });
  });

  it("opens the fixed official URL in the system browser when the dedicated Edge profile cannot launch", async () => {
    const dependencies = makeDependencies({
      edgeLauncher: {
        launch: vi.fn(async () => { throw new Error("EDGE_SPAWN_FAILED"); }),
        terminatePokemonGuide: vi.fn(() => false)
      }
    });
    const runtime = new ProvisioningRuntime(dependencies);

    await expect(runtime.launchProvider("photos")).resolves.toEqual({ providerId: "photos", profileKind: "dedicated" });
    expect(dependencies.openExternal).toHaveBeenCalledWith("https://photos.google.com/");
  });

  it("allowlists Settings pages and exports a strict redacted report", async () => {
    const dependencies = makeDependencies();
    const runtime = new ProvisioningRuntime(dependencies);
    await runtime.runStep("preflight");
    await runtime.openProvisioningSettings("display");
    await runtime.openProvisioningSettings("security");
    await runtime.openProvisioningSettings("power");
    await runtime.openProvisioningSettings("signIn");
    await runtime.openProvisioningSettings("otherUsers");
    await runtime.openProvisioningSettings("encryption");
    await runtime.openProvisioningSettings("recovery");
    expect(vi.mocked(dependencies.openExternal).mock.calls.map(([target]) => target)).toEqual([
      "ms-settings:display",
      "windowsdefender:",
      "ms-settings:powersleep",
      "ms-settings:signinoptions",
      "ms-settings:otherusers",
      "ms-settings:deviceencryption",
      "ms-settings:recovery"
    ]);

    const state = createProvisioningState("0.1.0", "2026-08-30T00:00:00.000Z");
    await expect(runtime.exportProvisioningReport({ ...state, resumeStepId: "preflight", ready: false })).resolves.toEqual({
      status: "saved", filename: "WallTouch-provisioning-report.json"
    });
    const reportText = vi.mocked(dependencies.writeReport).mock.calls[0]?.[1] ?? "";
    expect(reportText).not.toMatch(/C:\\|https?:|Rochester|private-name|query|latitude|longitude|createdAt|updatedAt/i);
    expect(JSON.parse(reportText)).toMatchObject({ appVersion: "0.1.0", windows: { edition: "Microsoft Windows 11 Pro", build: "26100" } });
  });
});

describe("provisioning IPC", () => {
  it("reports controller-owned readiness after snapshot-returning requests", async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const state = createProvisioningState("0.1.0", "2026-08-30T00:00:00.000Z");
    const incomplete = { ...state, resumeStepId: "preflight" as const, ready: false };
    const ready = { ...state, resumeStepId: null, ready: true };
    const api: ProvisioningApi = {
      getSnapshot: vi.fn(async () => incomplete), runStep: vi.fn(async () => ready), launchProvider: vi.fn(async () => ready),
      confirmProvider: vi.fn(async () => ready), retryStep: vi.fn(async () => ready), searchWeatherLocations: vi.fn(async () => []),
      repairInstallation: vi.fn(async () => ready), openProvisioningSettings: vi.fn(async () => undefined),
      exportProvisioningReport: vi.fn(async () => ({ status: "canceled" as const }))
    };
    const readiness = vi.fn();
    registerProvisioningIpc(
      { handle: (channel, handler) => void handlers.set(channel, handler) },
      api,
      () => undefined,
      (snapshot) => readiness(snapshot.ready)
    );

    await handlers.get("provisioning:get")?.({}, undefined);
    await handlers.get("provisioning:run-step")?.({}, { id: "preflight" });

    expect(readiness.mock.calls).toEqual([[false], [true]]);
  });

  it("registers trusted strict handlers and rejects renderer-supplied authority fields", async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const state = createProvisioningState("0.1.0", "2026-08-30T00:00:00.000Z");
    const snapshot = { ...state, resumeStepId: "preflight" as const, ready: false };
    const api: ProvisioningApi = {
      getSnapshot: vi.fn(async () => snapshot), runStep: vi.fn(async () => snapshot), launchProvider: vi.fn(async () => snapshot),
      confirmProvider: vi.fn(async () => snapshot), retryStep: vi.fn(async () => snapshot), searchWeatherLocations: vi.fn(async () => []),
      repairInstallation: vi.fn(async () => snapshot), openProvisioningSettings: vi.fn(async () => undefined),
      exportProvisioningReport: vi.fn(async () => ({ status: "canceled" as const }))
    };
    const trusted = vi.fn();
    registerProvisioningIpc({ handle: (channel, handler) => void handlers.set(channel, handler) }, api, trusted);
    const event = { sender: { id: 12 } };

    await handlers.get("provisioning:run-step")?.(event, { id: "weather", input: { weatherQuery: "Rochester", weatherSelectionId: 7 } });
    expect(api.runStep).toHaveBeenCalledWith("weather", { weatherQuery: "Rochester", weatherSelectionId: 7 });
    await expect(handlers.get("provisioning:run-step")?.(event, { id: "weather", input: { repair: true } })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:run-step")?.(event, { id: "weather", input: { verifySavedLocation: true } })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:run-step")?.(event, { id: "weather", input: { weatherQuery: "Rochester", weatherSelectionId: 7 }, status: "passed" })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:run-step")?.(event, {
      id: "applications",
      input: {
        applications: {
          chatgptDesktop: { status: "verified", code: "chatgpt-desktop-verified" }
        }
      }
    })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:run-step")?.(event, {
      id: "applications",
      applications: { chatgptDesktop: { status: "verified" } }
    })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:launch-provider")?.(event, { id: "calendar", url: "https://evil" })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(handlers.get("provisioning:open-settings")?.(event, { page: "privacy" })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await handlers.get("provisioning:search-weather")?.(event, { query: "Rochester" });
    expect(api.searchWeatherLocations).toHaveBeenCalledWith("Rochester");
    expect(trusted).toHaveBeenCalled();
  });

  it("normalizes raw API and sender failures without enumerable details", async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const state = createProvisioningState("0.1.0", "2026-08-30T00:00:00.000Z");
    const snapshot = { ...state, resumeStepId: "preflight" as const, ready: false };
    const api: ProvisioningApi = {
      getSnapshot: vi.fn(async () => { throw new Error("C:\\Users\\owner\\provisioning.json"); }),
      runStep: vi.fn(async () => snapshot), launchProvider: vi.fn(async () => snapshot), confirmProvider: vi.fn(async () => snapshot),
      retryStep: vi.fn(async () => snapshot), searchWeatherLocations: vi.fn(async () => []), openProvisioningSettings: vi.fn(async () => undefined),
      repairInstallation: vi.fn(async () => snapshot), exportProvisioningReport: vi.fn(async () => ({ status: "canceled" as const }))
    };
    registerProvisioningIpc({ handle: (channel, handler) => void handlers.set(channel, handler) }, api, () => undefined);

    const rawError = await Promise.resolve(handlers.get("provisioning:get")?.({ sender: { id: 12 } })).catch((error: unknown) => error) as Error;
    expect(rawError.message).toBe("PROVISIONING_REQUEST_FAILED");
    expect(Object.keys(rawError)).toEqual([]);
    expect(rawError.message).not.toMatch(/Users|owner|json/i);

    const invalidError = await Promise.resolve(handlers.get("provisioning:run-step")?.({ sender: { id: 12 } }, { id: "machine", path: "C:\\secret" })).catch((error: unknown) => error) as Error;
    expect(invalidError.message).toBe("PROVISIONING_REQUEST_INVALID");
    expect(Object.keys(invalidError)).toEqual([]);
  });
});
