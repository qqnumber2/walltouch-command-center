import {
  assertTrustedSender,
  authorizeIpcRequest,
  parsePrivilegedIpcPayload,
  privilegedIpcChannels,
  registerPrivilegedIpcHandlers,
  resolveHttpsNewsItemUrl,
  type PrivilegedIpcOperations,
  type PrivilegedIpcChannel,
  type TrustedRendererIdResolver
} from "./ipcTrust";
import { vi } from "vitest";
import { informationChannels } from "../informationIpc";
import { hueChannels } from "../hueIpc";
import { spotifyChannels } from "../spotifyIpc";
import { defaultHomeWidgets } from "../../shared/homeWidgets";

const trustedIds: TrustedRendererIdResolver = () => ({ shellId: 11, dockId: 22 });

const emptyChannels = [
  "app:get-snapshot",
  "display:get-metrics",
  "app:activity",
  "photos:choose-folder",
  "photos:list",
  "news:get",
  "news:refresh",
  "weather:refresh",
  "recipes:list",
  "recipes:image:settings:get",
  "recipes:image:setup:open",
  "recipes:export",
  "recipes:restore",
  "home-layout:get",
  "home-layout:reset"
] as const;

const homeLayout = {
  version: 1 as const,
  columns: 4 as const,
  rows: 12 as const,
  activeItems: [
    { moduleId: "today" as const, x: 0, y: 0, width: 4 as const, height: 3 as const, visible: true },
    { moduleId: "news" as const, x: 0, y: 3, width: 4 as const, height: 3 as const, visible: true },
    { moduleId: "photos" as const, x: 0, y: 6, width: 2 as const, height: 3 as const, visible: true },
    { moduleId: "recipes" as const, x: 2, y: 6, width: 2 as const, height: 3 as const, visible: true }
  ],
  tombstones: []
};

const homeLayoutState = {
  layout: homeLayout,
  layoutVersion: 4,
  undoAvailableUntilMs: null,
  recovery: "none" as const
};

describe("privileged IPC trust", () => {
  it("freezes the exact privileged channel inventory", () => {
    expect(privilegedIpcChannels).toEqual([
      "app:get-snapshot",
      "display:get-metrics",
      "app:navigate",
      "embedded-local-app:viewport",
      "settings:update",
      "app:activity",
      "photos:choose-folder",
      "photos:list",
      "news:get",
      "news:refresh",
  "weather:refresh",
      "news:open-item",
      "recipes:list",
      "recipes:image:get",
      "recipes:image:settings:get",
      "recipes:image:key:configure",
      "recipes:image:setup:open",
      "recipes:open-source",
      "recipes:save",
      "recipes:feedback:save",
      "recipes:delete",
      "recipes:export",
      "recipes:restore",
      "cooking:set-wake-lock",
      "home-layout:get",
      "home-layout:preview",
      "home-layout:commit",
      "home-layout:undo",
      "home-layout:reset",
      "home-widgets:get",
      "home-widgets:save",
      "service:retry"
    ]);
  });

  it("registers and behaviorally secures every frozen production channel", async () => {
    const harness = createIpcHarness();
    const operations = createOperations();
    registerPrivilegedIpcHandlers(harness.ipc, trustedIds, operations);

    expect(harness.channels()).toEqual({
      handles: privilegedIpcChannels.filter((channel) => channel !== "app:activity"),
      events: ["app:activity"]
    });

    const recipe = {
      title: "Soup",
      description: "Simple",
      minutes: 30,
      servings: 4,
      ingredients: ["Water"],
      steps: ["Heat it"],
      sourceUrl: ""
    };
    const cases = [
      ["app:get-snapshot", {}, "getSnapshot", []],
      ["display:get-metrics", {}, "getDisplayMetrics", ["shell"]],
      ["app:navigate", { moduleId: "recipes" }, "navigate", ["recipes"]],
      ["embedded-local-app:viewport", { moduleId: "trafficLab", bounds: { x: 0, y: 80, width: 700, height: 800 }, dockTop: 900 }, "setEmbeddedLocalViewport", [{ moduleId: "trafficLab", bounds: { x: 0, y: 80, width: 700, height: 800 }, dockTop: 900 }]],
      ["settings:update", { patch: { colorScheme: "night" } }, "updateSettings", [{ colorScheme: "night" }]],
      ["app:activity", {}, "activity", []],
      ["photos:choose-folder", {}, "choosePhotoFolder", []],
      ["photos:list", {}, "listPhotos", []],
      ["news:get", {}, "getNews", []],
      ["news:refresh", {}, "refreshNews", []],
      ["weather:refresh", {}, "refreshWeather", []],
      ["news:open-item", { newsItemId: "0123456789abcdefabcd" }, "openNewsItem", ["0123456789abcdefabcd"]],
      ["recipes:list", {}, "listRecipes", []],
      ["recipes:image:get", { recipeId: "weeknight-lemon-chicken" }, "getRecipeImage", ["weeknight-lemon-chicken", undefined, undefined]],
      ["recipes:image:settings:get", {}, "getRecipeImageSettings", []],
      ["recipes:image:key:configure", { key: "private-key" }, "configureRecipeImageKey", ["private-key"]],
      ["recipes:image:setup:open", {}, "openRecipeImageSetup", []],
      ["recipes:open-source", { recipeId: "weeknight-lemon-chicken" }, "openRecipeSource", ["weeknight-lemon-chicken"]],
      ["recipes:save", { recipe }, "saveRecipe", [recipe]],
      ["recipes:feedback:save", { recipeId: "test-recipe", feedback: { rating: 4, notes: "Less salt" } }, "saveRecipeFeedback", ["test-recipe", { rating: 4, notes: "Less salt" }]],
      ["recipes:delete", { recipeId: "weeknight-lemon-chicken" }, "deleteRecipe", ["weeknight-lemon-chicken"]],
      ["recipes:export", {}, "exportRecipes", []],
      ["recipes:restore", {}, "restoreRecipes", []],
      ["cooking:set-wake-lock", { active: true }, "setCookingWakeLock", [true]],
      ["home-layout:get", {}, "getHomeLayout", []],
      ["home-layout:preview", { layout: homeLayout }, "previewHomeLayout", [homeLayout]],
      ["home-layout:commit", { layout: homeLayout, expectedLayoutVersion: 4 }, "commitHomeLayout", [homeLayout, 4]],
      ["home-layout:undo", { expectedLayoutVersion: 4 }, "undoHomeLayout", [4]],
      ["home-layout:reset", {}, "resetHomeLayout", []],
      ["home-widgets:get", {}, "getHomeWidgets", []],
      ["home-widgets:save", defaultHomeWidgets, "saveHomeWidgets", [defaultHomeWidgets]],
      ["service:retry", { service: "displayWatcher" }, "retryService", ["displayWatcher"]]
    ] as const;

    for (const [channel, payload, operation, expectedArguments] of cases) {
      await expect(harness.dispatch(channel, 99, payload)).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(channel, 11, payload, { command: "calc.exe" })).rejects.toThrow("exactly one payload");
      await harness.dispatch(channel, 11, payload);
      expect(operations[operation]).toHaveBeenCalledWith(...expectedArguments);
    }

    await expect(harness.dispatch("settings:update", 22, { patch: { colorScheme: "day" } })).rejects.toThrow(
      "Untrusted IPC sender"
    );
    await harness.dispatch("display:get-metrics", 22, {});
    expect(operations.getDisplayMetrics).toHaveBeenLastCalledWith("dock");
  });

  it("authorizes both trusted renderer roles only on shared channels", () => {
    const sharedChannels = ["app:get-snapshot", "display:get-metrics", "app:navigate", "app:activity"] as const;

    for (const channel of sharedChannels) {
      expect(assertTrustedSender(11, channel, trustedIds)).toBe("shell");
      expect(assertTrustedSender(22, channel, trustedIds)).toBe("dock");
      expect(() => assertTrustedSender(99, channel, trustedIds)).toThrow("Untrusted IPC sender");
    }
  });

  it("keeps data operations shell-only", () => {
    const shellOnlyChannels = privilegedIpcChannels.filter((channel) =>
      !["app:get-snapshot", "display:get-metrics", "app:navigate", "app:activity"].includes(channel)
    );

    for (const channel of shellOnlyChannels) {
      expect(assertTrustedSender(11, channel, trustedIds)).toBe("shell");
      expect(() => assertTrustedSender(22, channel, trustedIds)).toThrow("Untrusted IPC sender");
    }
  });

  it("keeps every semantic information operation shell-only", () => {
    for (const channel of informationChannels) {
      expect(assertTrustedSender(11, channel, trustedIds)).toBe("shell");
      expect(() => assertTrustedSender(22, channel, trustedIds)).toThrow("Untrusted IPC sender");
      expect(() => assertTrustedSender(99, channel, trustedIds)).toThrow("Untrusted IPC sender");
    }
  });

  it("keeps every semantic Hue operation shell-only", () => {
    for (const channel of hueChannels) {
      expect(assertTrustedSender(11, channel, trustedIds)).toBe("shell");
      expect(() => assertTrustedSender(22, channel, trustedIds)).toThrow("Untrusted IPC sender");
      expect(() => assertTrustedSender(99, channel, trustedIds)).toThrow("Untrusted IPC sender");
    }
  });

  it("keeps every semantic Spotify operation shell-only", () => {
    for (const channel of spotifyChannels) {
      expect(assertTrustedSender(11, channel, trustedIds)).toBe("shell");
      expect(() => assertTrustedSender(22, channel, trustedIds)).toThrow("Untrusted IPC sender");
      expect(() => assertTrustedSender(99, channel, trustedIds)).toThrow("Untrusted IPC sender");
    }
  });

  it("resolves current window IDs for every authorization", () => {
    let shellId = 11;
    const changingIds: TrustedRendererIdResolver = () => ({ shellId, dockId: 22 });

    expect(assertTrustedSender(11, "settings:update", changingIds)).toBe("shell");
    shellId = 33;
    expect(() => assertTrustedSender(11, "settings:update", changingIds)).toThrow("Untrusted IPC sender");
    expect(assertTrustedSender(33, "settings:update", changingIds)).toBe("shell");
  });

  it("rejects unauthorized senders before parsing their payload", () => {
    expect(() => authorizeIpcRequest("app:navigate", 99, [{ moduleId: 123 }], trustedIds)).toThrow("Untrusted IPC sender");
    expect(() => authorizeIpcRequest("home-layout:commit", 99, [{ layout: "invalid", expectedLayoutVersion: -1 }], trustedIds)).toThrow(
      "Untrusted IPC sender"
    );
  });

  it("normalizes legacy home only at the trusted navigation input boundary", async () => {
    expect(parsePrivilegedIpcPayload("app:navigate", { moduleId: "home" })).toEqual({ moduleId: "today" });
    expect(parsePrivilegedIpcPayload("app:navigate", { moduleId: "today" })).toEqual({ moduleId: "today" });

    const harness = createIpcHarness();
    const operations = createOperations();
    registerPrivilegedIpcHandlers(harness.ipc, trustedIds, operations);
    await harness.dispatch("app:navigate", 11, { moduleId: "home" });
    expect(operations.navigate).toHaveBeenLastCalledWith("today");
  });

  it("validates home-layout operation results before returning them", async () => {
    const harness = createIpcHarness();
    const operations = createOperations();
    operations.getHomeLayout = vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState, unexpected: true });
    registerPrivilegedIpcHandlers(harness.ipc, trustedIds, operations);

    await expect(harness.dispatch("home-layout:get", 11, {})).rejects.toThrow();
  });

  it("passes a semantic layout rejection to the store instead of rejecting the strict envelope", async () => {
    const harness = createIpcHarness();
    const operations = createOperations();
    const invalidProposal = { ...homeLayout, executable: "calc.exe" };
    operations.previewHomeLayout = vi.fn().mockResolvedValue({
      status: "rejected",
      reason: "invalid-proposal",
      state: homeLayoutState
    });
    registerPrivilegedIpcHandlers(harness.ipc, trustedIds, operations);

    await expect(harness.dispatch("home-layout:preview", 11, { layout: invalidProposal })).resolves.toEqual({
      status: "rejected",
      reason: "invalid-proposal",
      state: homeLayoutState
    });
    expect(operations.previewHomeLayout).toHaveBeenCalledWith(invalidProposal);
  });

  it("requires exactly one object envelope and rejects unknown channels at runtime", () => {
    expect(() => authorizeIpcRequest("app:get-snapshot", 11, [{}, { command: "calc.exe" }], trustedIds)).toThrow(
      "exactly one payload"
    );
    expect(() => parsePrivilegedIpcPayload("unreviewed:channel" as PrivilegedIpcChannel, {})).toThrow(
      "Unknown privileged IPC channel"
    );
  });
});

type RegisteredHandler = (event: { sender: { id: number } }, ...rawArguments: unknown[]) => unknown;

function createIpcHarness() {
  const handles = new Map<string, RegisteredHandler>();
  const events = new Map<string, RegisteredHandler>();
  const ipc = {
    handle(channel: string, handler: RegisteredHandler) {
      handles.set(channel, handler);
    },
    on(channel: string, handler: RegisteredHandler) {
      events.set(channel, handler);
      return ipc;
    }
  } as unknown as Parameters<typeof registerPrivilegedIpcHandlers>[0];

  return {
    ipc,
    channels: () => ({ handles: [...handles.keys()], events: [...events.keys()] }),
    dispatch: async (channel: PrivilegedIpcChannel, senderId: number, ...rawArguments: unknown[]) => {
      const handler = handles.get(channel) ?? events.get(channel);
      if (!handler) throw new Error(`Missing registered handler: ${channel}`);
      return await handler({ sender: { id: senderId } }, ...rawArguments);
    }
  };
}

function createOperations(): PrivilegedIpcOperations {
  return {
    getSnapshot: vi.fn(),
    getDisplayMetrics: vi.fn(),
    navigate: vi.fn(),
    setEmbeddedLocalViewport: vi.fn(),
    updateSettings: vi.fn(),
    activity: vi.fn(),
    choosePhotoFolder: vi.fn(),
    listPhotos: vi.fn(),
    getNews: vi.fn(),
    refreshNews: vi.fn(),
    refreshWeather: vi.fn(),
    openNewsItem: vi.fn(),
    listRecipes: vi.fn(),
    getRecipeImage: vi.fn(),
    getRecipeImageSettings: vi.fn().mockResolvedValue({ configured: false, source: "none" }),
    configureRecipeImageKey: vi.fn().mockResolvedValue({ configured: true, source: "saved" }),
    openRecipeImageSetup: vi.fn(),
    openRecipeSource: vi.fn(),
    saveRecipe: vi.fn(),
    saveRecipeFeedback: vi.fn(),
    deleteRecipe: vi.fn(),
    exportRecipes: vi.fn(),
    restoreRecipes: vi.fn(),
    setCookingWakeLock: vi.fn(),
    getHomeLayout: vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState }),
    previewHomeLayout: vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState }),
    commitHomeLayout: vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState }),
    undoHomeLayout: vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState }),
    resetHomeLayout: vi.fn().mockResolvedValue({ status: "ok", state: homeLayoutState }),
    getHomeWidgets: vi.fn().mockResolvedValue(defaultHomeWidgets),
    saveHomeWidgets: vi.fn().mockResolvedValue(defaultHomeWidgets),
    retryService: vi.fn()
  };
}

describe("privileged IPC schemas", () => {
  it("bounds key configuration and forbids renderer-selected setup destinations", async () => {
    const harness = createIpcHarness();
    const operations = createOperations();
    registerPrivilegedIpcHandlers(harness.ipc, trustedIds, operations);
    for (const payload of [{}, { key: "" }, { key: "  " }, { key: "x".repeat(4097) }, { key: "key", source: "saved" }]) {
      await expect(harness.dispatch("recipes:image:key:configure", 11, payload)).rejects.toThrow();
    }
    await expect(harness.dispatch("recipes:image:key:configure", 22, { key: "private-key" })).rejects.toThrow("Untrusted IPC sender");
    await expect(harness.dispatch("recipes:image:setup:open", 11, { url: "https://example.invalid" })).rejects.toThrow();
    expect(operations.configureRecipeImageKey).not.toHaveBeenCalled();
    expect(operations.openRecipeImageSetup).not.toHaveBeenCalled();
    await harness.dispatch("recipes:image:key:configure", 11, { key: null });
    expect(operations.configureRecipeImageKey).toHaveBeenCalledWith(null);
  });

  it("requires one strict empty object for no-argument channels", () => {
    for (const channel of emptyChannels) {
      expect(parsePrivilegedIpcPayload(channel, {})).toEqual({});
      expect(() => parsePrivilegedIpcPayload(channel, { unexpected: true })).toThrow();
      expect(() => parsePrivilegedIpcPayload(channel, undefined)).toThrow();
    }
  });

  it("accepts semantic module IDs and rejects launch-like values", () => {
    expect(parsePrivilegedIpcPayload("app:navigate", { moduleId: "recipes" })).toEqual({ moduleId: "recipes" });

    for (const moduleId of [
      "https://robinhood.com/",
      "file:///C:/Windows/System32/calc.exe",
      "C:\\Windows\\System32\\cmd.exe",
      "powershell.exe",
      "--app=https://example.com/",
      "javascript:alert(1)"
    ]) {
      expect(() => parsePrivilegedIpcPayload("app:navigate", { moduleId })).toThrow();
    }
    expect(() => parsePrivilegedIpcPayload("app:navigate", { moduleId: "home", url: "https://example.com" })).toThrow();
  });

  it("accepts strict renderer settings patches but never a photo path", () => {
    expect(parsePrivilegedIpcPayload("settings:update", { patch: { colorScheme: "night", startAtLogin: true } })).toEqual({
      patch: { colorScheme: "night", startAtLogin: true }
    });
    expect(() => parsePrivilegedIpcPayload("settings:update", { patch: { photoFolder: "C:/Photos" } })).toThrow();
    expect(() => parsePrivilegedIpcPayload("settings:update", { patch: { colorScheme: "day", executable: "powershell.exe" } })).toThrow();
    expect(() => parsePrivilegedIpcPayload("settings:update", { patch: {}, command: "calc.exe" })).toThrow();
  });

  it("accepts only the two fixed recoverable services", () => {
    expect(parsePrivilegedIpcPayload("service:retry", { service: "audioHost" })).toEqual({ service: "audioHost" });
    expect(() => parsePrivilegedIpcPayload("service:retry", { service: "shell" })).toThrow();
    expect(() => parsePrivilegedIpcPayload("service:retry", { service: "displayWatcher", command: "restart" })).toThrow();
  });

  it("accepts only a strict semantic recipe id for image lookup", () => {
    expect(parsePrivilegedIpcPayload("recipes:image:get", { recipeId: "weeknight-lemon-chicken" })).toEqual({ recipeId: "weeknight-lemon-chicken" });
    expect(() => parsePrivilegedIpcPayload("recipes:image:get", { recipeId: "https://images.example/a.jpg" })).toThrow();
    expect(() => parsePrivilegedIpcPayload("recipes:image:get", { recipeId: "weeknight-lemon-chicken", apiKey: "secret" })).toThrow();
  });

  it("accepts only strict home-layout envelopes and safe nonnegative revisions", () => {
    expect(parsePrivilegedIpcPayload("home-layout:get", {})).toEqual({});
    expect(parsePrivilegedIpcPayload("home-layout:preview", { layout: homeLayout })).toEqual({ layout: homeLayout });
    expect(parsePrivilegedIpcPayload("home-layout:commit", { layout: homeLayout, expectedLayoutVersion: 4 })).toEqual({
      layout: homeLayout,
      expectedLayoutVersion: 4
    });
    expect(parsePrivilegedIpcPayload("home-layout:undo", { expectedLayoutVersion: 4 })).toEqual({ expectedLayoutVersion: 4 });
    expect(parsePrivilegedIpcPayload("home-layout:reset", {})).toEqual({});

    expect(() => parsePrivilegedIpcPayload("home-layout:preview", { layout: homeLayout, command: "calc.exe" })).toThrow();
    expect(() => parsePrivilegedIpcPayload("home-layout:commit", { layout: homeLayout, expectedLayoutVersion: -1 })).toThrow();
    expect(() => parsePrivilegedIpcPayload("home-layout:commit", { layout: homeLayout, expectedLayoutVersion: 1.5 })).toThrow();
    expect(() => parsePrivilegedIpcPayload("home-layout:undo", { expectedLayoutVersion: Number.MAX_SAFE_INTEGER + 1 })).toThrow();
    expect(() => parsePrivilegedIpcPayload("home-layout:reset", { force: true })).toThrow();
  });

  it("opens news through a semantic cached-item ID rather than a URL", () => {
    expect(parsePrivilegedIpcPayload("news:open-item", { newsItemId: "0123456789abcdefabcd" })).toEqual({
      newsItemId: "0123456789abcdefabcd"
    });
    for (const newsItemId of ["https://example.com/story", "powershell.exe", "../../story", "0123456789abcdefabcg"] ) {
      expect(() => parsePrivilegedIpcPayload("news:open-item", { newsItemId })).toThrow();
    }
    expect(() => parsePrivilegedIpcPayload("news:open-item", { newsItemId: "0123456789abcdefabcd", url: "https://example.com" })).toThrow();
  });

  it("resolves a semantic news ID to one stored credential-free HTTPS source", () => {
    const items = [
      { id: "0123456789abcdefabcd", url: "https://example.com/story" },
      { id: "11111111111111111111", url: "https://user:secret@example.com/story" },
      { id: "22222222222222222222", url: "http://example.com/story" }
    ];

    expect(resolveHttpsNewsItemUrl(items, "0123456789abcdefabcd")).toBe("https://example.com/story");
    expect(() => resolveHttpsNewsItemUrl(items, "ffffffffffffffffffff")).toThrow("Unknown news item");
    expect(() => resolveHttpsNewsItemUrl(items, "11111111111111111111")).toThrow("Invalid news source URL");
    expect(() => resolveHttpsNewsItemUrl(items, "22222222222222222222")).toThrow("Invalid news source URL");
  });

  it("accepts strict recipe input without command-like extra keys", () => {
    const recipe = {
      title: "Soup",
      description: "Simple",
      minutes: 30,
      servings: 4,
      ingredients: ["Water"],
      steps: ["Heat it"],
      sourceUrl: ""
    };

    expect(parsePrivilegedIpcPayload("recipes:save", { recipe })).toEqual({ recipe });
    expect(() => parsePrivilegedIpcPayload("recipes:save", { recipe: { ...recipe, command: "calc.exe" } })).toThrow();
    expect(() => parsePrivilegedIpcPayload("recipes:save", { recipe, path: "C:/recipes.json" })).toThrow();
  });

  it("accepts every safe stored recipe ID for privileged delete", () => {
    for (const recipeId of [
      "weeknight-lemon-chicken",
      "crispy-breakfast-potatoes",
      "recipe-1",
      "123e4567-e89b-12d3-a456-426614174000"
    ]) {
      expect(parsePrivilegedIpcPayload("recipes:delete", { recipeId })).toEqual({ recipeId });
    }

    for (const recipeId of ["", "powershell.exe", "cmd", "C:/recipes/item", "../../item", "--delete-all", "start-process-calc"]) {
      expect(() => parsePrivilegedIpcPayload("recipes:delete", { recipeId })).toThrow();
    }
    expect(() => parsePrivilegedIpcPayload("recipes:delete", { recipeId: "weeknight-lemon-chicken", command: "delete-all" })).toThrow();
  });

  it("opens a recipe source through a semantic recipe ID rather than a renderer URL", () => {
    expect(parsePrivilegedIpcPayload("recipes:open-source", { recipeId: "weeknight-lemon-chicken" })).toEqual({
      recipeId: "weeknight-lemon-chicken"
    });
    expect(parsePrivilegedIpcPayload("recipes:open-source", { recipeId: "123e4567-e89b-12d3-a456-426614174000" })).toEqual({
      recipeId: "123e4567-e89b-12d3-a456-426614174000"
    });
    expect(parsePrivilegedIpcPayload("recipes:open-source", { recipeId: "recipe-1" })).toEqual({ recipeId: "recipe-1" });
    for (const recipeId of ["https://example.com/recipe", "powershell.exe", "../../recipe", ""]) {
      expect(() => parsePrivilegedIpcPayload("recipes:open-source", { recipeId })).toThrow();
    }
    expect(() => parsePrivilegedIpcPayload("recipes:open-source", {
      recipeId: "weeknight-lemon-chicken",
      url: "https://attacker.example/"
    })).toThrow();
  });
});
