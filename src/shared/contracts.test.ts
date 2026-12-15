import {
  applicationCatalogSnapshotSchema,
  boardDocumentV1Schema,
  boardSnapshotSchema,
  cachedMediaReferenceSchema,
  connectionStatusSchema,
  configureGoogleOAuthClientIdRequestSchema,
  defaultSettings,
  googleOAuthClientIdSchema,
  googleCalendarSelectionRequestSchema,
  googleRefreshRequestSchema,
  googleTaskListSelectionRequestSchema,
  homeLayoutCommitRequestSchema,
  homeLayoutCommitResultSchema,
  homeLayoutGetRequestSchema,
  homeLayoutPreviewRequestSchema,
  homeLayoutPreviewResultSchema,
  homeLayoutResetRequestSchema,
  homeLayoutStateSchema,
  homeLayoutUndoRequestSchema,
  informationProviderItemOpenRequestSchema,
  mediaSnapshotSchema,
  moduleIds,
  moduleIdSchema,
  recipeInputSchema,
  recipeImageResultSchema,
  recipeSchema,
  provisioningProviderConfirmationRequestSchema,
  provisioningRunStepRequestSchema,
  provisioningWeatherSearchRequestSchema,
  rendererSettingsPatchSchema,
  settingsPatchSchema,
  settingsSchema,
  settingsV1Schema,
  settingsV2Schema,
  settingsV3Schema,
  settingsV4Schema,
  visualThemeIdSchema,
  visualThemeIds,
  wallTouchDockSnapshotSchema,
  wallTouchSnapshotSchema,
  type WallTouchSettingsV3
} from "./contracts";
import { buildProviders } from "./providers";
import { canonicalHomeLayout } from "./homeLayout";

const timestamp = "2026-09-01T16:30:00.000Z";

const historicalV3Settings: WallTouchSettingsV3 = {
  version: 3,
  visualTheme: defaultSettings.visualTheme,
  colorScheme: defaultSettings.colorScheme,
  soundFeedback: defaultSettings.soundFeedback,
  motionLevel: defaultSettings.motionLevel,
  startAtLogin: defaultSettings.startAtLogin,
  newsFeedUrl: defaultSettings.newsFeedUrl,
  photoFolder: defaultSettings.photoFolder,
  pokemonUrl: defaultSettings.pokemonUrl,
  calendarProvider: defaultSettings.calendarProvider,
  taskProvider: defaultSettings.taskProvider,
  photoProvider: defaultSettings.photoProvider,
  displayOffMinutes: defaultSettings.displayOffMinutes,
  ambientPhotoSeconds: defaultSettings.ambientPhotoSeconds
};

const foundationSnapshotFixture = {
  version: 1,
  settings: defaultSettings,
  online: true,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "ok", audioHost: "recovering" },
  today: {
    generatedAt: timestamp,
    locale: "en-US",
    timeZone: "America/Los_Angeles",
    weather: {
      locationLabel: "Seattle, WA",
      temperatureF: 63,
      apparentTemperatureF: 62,
      weatherCode: 2,
      highF: 68,
      lowF: 54,
      updatedAt: timestamp,
      expiresAt: "2026-09-01T16:45:00.000Z",
      stale: false,
      category: "partly-cloudy"
    },
    calendar: [{ id: "event-1", title: "Dentist", startAt: timestamp, endAt: "2026-09-01T17:00:00.000Z", allDay: false, location: "Downtown" }],
    tasks: [{ id: "task-1", title: "Order filters", dueDate: "2026-09-01", completed: false, important: true, source: "local" }],
    reminders: [{ id: "reminder-1", title: "Take bins out", dueAt: timestamp }],
    headlines: [
      { id: "headline-1", title: "Transit extension opens", source: "City Desk", publishedAt: timestamp, url: "https://example.com/news/1", summary: "The new line opens today." },
      { id: "headline-2", title: "Clear skies expected", source: "Weather Desk", publishedAt: timestamp, url: "https://example.com/news/2", summary: "A dry afternoon is expected." }
    ],
    portfolio: { value: 12000, change: 42.5, changePercent: 0.36, currency: "USD", asOf: timestamp },
    photo: { id: "photo-1", title: "Coast", assetUrl: "walltouch-media://photo/photo-1", capturedAt: timestamp },
    recipe: { id: "weekday-soup", title: "Weekday soup", description: "A quick vegetable soup.", minutes: 30, servings: 4, sourceUrl: "https://example.com/recipes/soup" },
    household: { summary: "Everyone is home", peopleHome: 3, lightsOn: 4 }
  },
  smartHome: {
    bridges: [{ id: "bridge-1", name: "Hue bridge", reachable: true }],
    rooms: [{ id: "room-1", name: "Kitchen", lightIds: ["light-1"] }],
    zones: [{ id: "zone-1", name: "Downstairs", lightIds: ["light-1"] }],
    lights: [{ id: "light-1", name: "Pendant", reachable: true, on: true, brightnessPercent: 70 }],
    scenes: [{ id: "scene-1", name: "Dinner", roomId: "room-1" }],
    recentCommands: [{ id: "command-1", summary: "Set Kitchen to Dinner", status: "succeeded", issuedAt: timestamp }]
  },
  media: {
    currentItem: { id: "track-1", title: "Morning Light", subtitle: "Example Artist", artworkUrl: "walltouch-media://artwork/track-1", durationSeconds: 210 },
    playbackState: "paused",
    progressSeconds: 42,
    volumePercent: 35,
    queuePreview: [{ id: "track-2", title: "Next Track", subtitle: "Example Artist", artworkUrl: null, durationSeconds: 180 }],
    selectedDevice: { id: "device-1", name: "Kitchen speaker", available: true, active: true },
    savedContent: [{ id: "playlist-1", title: "Morning", kind: "playlist", subtitle: "12 tracks" }]
  },
  board: {
    document: {
      version: 1,
      pages: [{ id: "page-1", title: "Family", createdAt: timestamp, updatedAt: timestamp }],
      items: [{ id: "item-1", pageId: "page-1", kind: "note", title: "Weekend", body: "Pack rain jackets.", rect: { x: 0, y: 0, width: 320, height: 192 }, zIndex: 0, createdAt: timestamp, updatedAt: timestamp }]
    },
    dirty: false,
    recovery: "none"
  },
  applications: {
    applications: [{ id: "chatgpt-desktop", route: "chatgpt", name: "ChatGPT", kind: "desktopApplication", availability: "available", pinned: true, canLaunch: true }]
  },
  connections: {
    weather: { state: "live", updatedAt: timestamp },
    news: { state: "stale", updatedAt: timestamp, message: "Last refresh was delayed." },
    calendar: { state: "live", updatedAt: timestamp },
    tasks: { state: "live", updatedAt: timestamp },
    portfolio: { state: "disconnected", updatedAt: null },
    photos: { state: "live", updatedAt: timestamp },
    hue: { state: "connecting", updatedAt: null },
    spotify: { state: "needs-action", updatedAt: timestamp, message: "Reconnect Spotify." }
  }
} as const;

describe("WallTouch contracts", () => {
  it("re-exports the strict version-one Board document and snapshot contracts", () => {
    const document = foundationSnapshotFixture.board.document;
    expect(boardDocumentV1Schema.parse(document)).toEqual(document);
    expect(boardSnapshotSchema.parse(foundationSnapshotFixture.board)).toEqual(foundationSnapshotFixture.board);
  });
  it("publishes only the canonical ordered module identifiers", () => {
    expect(moduleIds).toEqual([
      "today",
      "home-control",
      "media",
      "board",
      "apps",
      "calendar",
      "tasks",
      "news",
      "photos",
      "recipes",
      "chatgpt",
      "edge",
      "trafficLab",
      "pokemon",
      "robinhood",
      "settings"
    ]);
    expect(moduleIds).not.toContain("home");
  });

  it("accepts a complete provider-neutral command-center snapshot", () => {
    const parsed = wallTouchSnapshotSchema.parse(foundationSnapshotFixture);
    expect(parsed.version).toBe(1);
    expect(parsed.activeRoute).toBe("today");
    expect(parsed.today.headlines).toHaveLength(2);
    expect(parsed.connections.weather.state).toBe("live");
  });

  it("allows Hue capability details without widening strict smart-home snapshots", () => {
    const parsed = wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      smartHome: {
        ...foundationSnapshotFixture.smartHome,
        rooms: [{ ...foundationSnapshotFixture.smartHome.rooms[0], reachable: true, on: true, brightnessPercent: 70, groupedLightId: "grouped-light-1" }],
        lights: [{
          ...foundationSnapshotFixture.smartHome.lights[0],
          colorTemperatureMirek: 250,
          minimumColorTemperatureMirek: 153,
          maximumColorTemperatureMirek: 500,
          color: { x: 0.31, y: 0.33 }
        }],
        scenes: [{ ...foundationSnapshotFixture.smartHome.scenes[0], groupId: "room-1", groupKind: "room" }]
      }
    });
    expect(parsed.success).toBe(true);
    expect(wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      smartHome: {
        ...foundationSnapshotFixture.smartHome,
        lights: [{ ...foundationSnapshotFixture.smartHome.lights[0], color: { x: 0.31, y: 0.33, gamut: "provider-only" } }]
      }
    }).success).toBe(false);
    expect(wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      smartHome: {
        ...foundationSnapshotFixture.smartHome,
        lights: [{ ...foundationSnapshotFixture.smartHome.lights[0], color: { x: 0.8, y: 0.8 } }]
      }
    }).success).toBe(false);
  });

  it("accepts bounded Spotify playback details without admitting provider payloads", () => {
    const spotifyMedia = {
      ...foundationSnapshotFixture.media,
      currentItem: {
        ...foundationSnapshotFixture.media.currentItem,
        kind: "track",
        uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
      },
      selectedDevice: {
        ...foundationSnapshotFixture.media.selectedDevice,
        restricted: false,
        supportsVolume: true
      },
      devices: [{
        ...foundationSnapshotFixture.media.selectedDevice,
        restricted: false,
        supportsVolume: true
      }],
      shuffle: true,
      repeat: "context",
      restrictions: ["skip-next"],
      confirmedAt: timestamp,
      stale: false
    };

    expect(mediaSnapshotSchema.parse(spotifyMedia)).toMatchObject({
      currentItem: { kind: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" },
      shuffle: true,
      repeat: "context",
      restrictions: ["skip-next"],
      confirmedAt: timestamp
    });
    expect(mediaSnapshotSchema.safeParse({
      ...spotifyMedia,
      currentItem: { ...spotifyMedia.currentItem, uri: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }
    }).success).toBe(false);
    expect(mediaSnapshotSchema.safeParse({
      ...spotifyMedia,
      providerPayload: { access_token: "secret" }
    }).success).toBe(false);
  });

  it("accepts a selected playback device without an ID while keeping device inventory IDs required", () => {
    const selectedWithoutId = {
      ...foundationSnapshotFixture.media.selectedDevice,
      id: null
    };
    const media = {
      ...foundationSnapshotFixture.media,
      selectedDevice: selectedWithoutId,
      devices: []
    };

    expect(mediaSnapshotSchema.parse(media).selectedDevice).toEqual(selectedWithoutId);
    expect(mediaSnapshotSchema.safeParse({
      ...media,
      devices: [selectedWithoutId]
    }).success).toBe(false);
  });

  it("strictly rejects legacy owner state and provider payload fields", () => {
    expect(() => wallTouchSnapshotSchema.parse({ ...foundationSnapshotFixture, owner: { locked: false } })).toThrow();
    expect(() => wallTouchSnapshotSchema.parse({ ...foundationSnapshotFixture, activeRoute: "home" })).toThrow();
    expect(() => wallTouchSnapshotSchema.parse({
      ...foundationSnapshotFixture,
      today: {
        ...foundationSnapshotFixture.today,
        weather: { ...foundationSnapshotFixture.today.weather, providerPayload: { temperature_2m: 63 } }
      }
    })).toThrow();
  });

  it("accepts only local WallTouch references in cached-media fields", () => {
    const candidates = [
      {
        ...foundationSnapshotFixture,
        today: { ...foundationSnapshotFixture.today, photo: { ...foundationSnapshotFixture.today.photo, assetUrl: "https://photos.example/item?signature=secret" } }
      },
      {
        ...foundationSnapshotFixture,
        media: { ...foundationSnapshotFixture.media, currentItem: { ...foundationSnapshotFixture.media.currentItem, artworkUrl: "file:///C:/Users/Public/cover.jpg" } }
      },
      {
        ...foundationSnapshotFixture,
        board: { ...foundationSnapshotFixture.board, document: { ...foundationSnapshotFixture.board.document, items: [{ ...foundationSnapshotFixture.board.document.items[0], kind: "photo", mediaId: "walltouch-media://board/drawing-1?token=provider-secret" }] } }
      }
    ];

    for (const candidate of candidates) expect(() => wallTouchSnapshotSchema.parse(candidate)).toThrow();
  });

  it("accepts only bounded sha256 capabilities for Spotify artwork", () => {
    const capability = "a".repeat(64);
    expect(cachedMediaReferenceSchema.parse(`walltouch-media://spotify/${capability}`)).toBe(`walltouch-media://spotify/${capability}`);
    for (const candidate of [
      "walltouch-media://spotify/short",
      `walltouch-media://spotify/${"A".repeat(64)}`,
      `walltouch-media://spotify/${capability}?access_token=secret`,
      `https://i.scdn.co/image/${capability}`
    ]) expect.soft(cachedMediaReferenceSchema.safeParse(candidate).success, candidate).toBe(false);
  });

  it("keeps recipe image results local, strict, and credential-free", () => {
    const capability = `walltouch-media://recipe/${"b".repeat(64)}`;
    expect(recipeImageResultSchema.parse({ status: "ready", assetUrl: capability })).toEqual({ status: "ready", assetUrl: capability });
    expect(recipeImageResultSchema.parse({ status: "missing-key" })).toEqual({ status: "missing-key" });
    expect(recipeImageResultSchema.parse({ status: "no-image" })).toEqual({ status: "no-image" });
    expect(recipeImageResultSchema.parse({ status: "error" })).toEqual({ status: "error" });
    for (const candidate of [
      { status: "ready", assetUrl: "https://images.example/result.jpg" },
      { status: "ready", assetUrl: `${capability}?key=secret` },
      { status: "missing-key", apiKey: "secret" },
      { status: "no-image", providerUrl: "https://google.example" }
    ]) expect.soft(recipeImageResultSchema.safeParse(candidate).success, JSON.stringify(candidate)).toBe(false);
  });

  it("accepts credential-free publisher URLs and rejects malformed or unsafe links", () => {
    expect(wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      today: {
        ...foundationSnapshotFixture.today,
        headlines: [{ ...foundationSnapshotFixture.today.headlines[0], url: "http://publisher.example/story" }]
      }
    }).success).toBe(true);

    for (const url of ["https://user:secret@publisher.example/story", "javascript:alert(1)", "not a url"]) {
      expect(() => wallTouchSnapshotSchema.parse({
        ...foundationSnapshotFixture,
        today: { ...foundationSnapshotFixture.today, headlines: [{ ...foundationSnapshotFixture.today.headlines[0], url }] }
      })).toThrow();
    }
  });

  it("keeps Today recipe sources optional and credential-free HTTPS only", () => {
    const parsesRecipeSource = (sourceUrl: string): boolean => wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      today: {
        ...foundationSnapshotFixture.today,
        recipe: { ...foundationSnapshotFixture.today.recipe, sourceUrl }
      }
    }).success;

    expect.soft(parsesRecipeSource(""), "source-less local recipe").toBe(true);
    expect.soft(parsesRecipeSource("https://publisher.example/recipe"), "credential-free HTTPS recipe").toBe(true);
    expect.soft(parsesRecipeSource("http://publisher.example/recipe"), "HTTP recipe source").toBe(false);
    expect.soft(parsesRecipeSource("https://user:secret@publisher.example/recipe"), "credentialed recipe source").toBe(false);
  });

  it("rejects invalid connection states and unknown connection keys", () => {
    expect(() => connectionStatusSchema.parse({ state: "connected", updatedAt: null })).toThrow();
    expect(() => wallTouchSnapshotSchema.parse({
      ...foundationSnapshotFixture,
      connections: {
        ...foundationSnapshotFixture.connections,
        alexa: { state: "live", updatedAt: timestamp }
      }
    })).toThrow();
  });

  it("allows typed information reasons without widening legacy connection messages", () => {
    expect(connectionStatusSchema.safeParse({
      state: "needs-action",
      updatedAt: timestamp,
      reason: "authorization-expired"
    }).success).toBe(true);
    expect(connectionStatusSchema.safeParse({
      state: "needs-action",
      updatedAt: timestamp,
      reason: "provider said reconnect now"
    }).success).toBe(false);
    expect(wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      connections: { ...foundationSnapshotFixture.connections, calendar: { state: "needs-action", updatedAt: timestamp, message: "Provider secret" } }
    }).success).toBe(false);
    expect(wallTouchSnapshotSchema.safeParse({
      ...foundationSnapshotFixture,
      connections: { ...foundationSnapshotFixture.connections, weather: { state: "stale", updatedAt: timestamp, message: "Cached forecast" } }
    }).success).toBe(true);
  });

  it("models application identity separately from canonical launch routing", () => {
    const applications = [
      { id: "today-dashboard", route: "today", name: "Today", kind: "native", availability: "available", pinned: true, canLaunch: true },
      { id: "traffic-research-lab", route: "trafficLab", name: "Traffic Research Lab", kind: "embeddedLocal", availability: "available", pinned: false, canLaunch: true },
      { id: "chatgpt-desktop", route: "chatgpt", name: "ChatGPT", kind: "desktopApplication", availability: "needs-action", pinned: true, canLaunch: false },
      { id: "family-tools", route: null, name: "Family tools", kind: "externalUrl", availability: "unavailable", pinned: false, canLaunch: false }
    ];

    expect(applicationCatalogSnapshotSchema.parse({ applications }).applications.map(({ id, route, kind }) => ({ id, route, kind }))).toEqual([
      { id: "today-dashboard", route: "today", kind: "native" },
      { id: "traffic-research-lab", route: "trafficLab", kind: "embeddedLocal" },
      { id: "chatgpt-desktop", route: "chatgpt", kind: "desktopApplication" },
      { id: "family-tools", route: null, kind: "externalUrl" }
    ]);
  });

  it("rejects unknown catalog kinds, legacy routes, unsafe identities, and launch descriptors", () => {
    const application = { id: "family-tools", route: null, name: "Family tools", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true };
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, kind: "web" }] }).success).toBe(false);
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, route: "home" }] }).success).toBe(false);
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, id: "../family tools" }] }).success).toBe(false);
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, id: "x".repeat(81) }] }).success).toBe(false);
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, executablePath: "C:/Tools/app.exe" }] }).success).toBe(false);
    expect(applicationCatalogSnapshotSchema.safeParse({ applications: [{ ...application, launchUrl: "https://example.com" }] }).success).toBe(false);
  });

  it("rejects every over-limit snapshot collection", () => {
    const repeat = <T>(value: T, count: number): T[] => Array.from({ length: count }, () => value);
    const today = foundationSnapshotFixture.today;
    const smartHome = foundationSnapshotFixture.smartHome;
    const media = foundationSnapshotFixture.media;
    const board = foundationSnapshotFixture.board;
    const applications = foundationSnapshotFixture.applications;
    const candidates: Array<[string, unknown]> = [
      ["today.calendar", { ...foundationSnapshotFixture, today: { ...today, calendar: repeat(today.calendar[0], 9) } }],
      ["today.tasks", { ...foundationSnapshotFixture, today: { ...today, tasks: repeat(today.tasks[0], 9) } }],
      ["today.reminders", { ...foundationSnapshotFixture, today: { ...today, reminders: repeat(today.reminders[0], 9) } }],
      ["today.headlines", { ...foundationSnapshotFixture, today: { ...today, headlines: repeat(today.headlines[0], 7) } }],
      ["smartHome.bridges", { ...foundationSnapshotFixture, smartHome: { ...smartHome, bridges: repeat(smartHome.bridges[0], 9) } }],
      ["smartHome.rooms", { ...foundationSnapshotFixture, smartHome: { ...smartHome, rooms: repeat(smartHome.rooms[0], 33) } }],
      ["smartHome.zones", { ...foundationSnapshotFixture, smartHome: { ...smartHome, zones: repeat(smartHome.zones[0], 33) } }],
      ["smartHome.rooms.lightIds", { ...foundationSnapshotFixture, smartHome: { ...smartHome, rooms: [{ ...smartHome.rooms[0], lightIds: repeat("light-1", 65) }] } }],
      ["smartHome.lights", { ...foundationSnapshotFixture, smartHome: { ...smartHome, lights: repeat(smartHome.lights[0], 129) } }],
      ["smartHome.scenes", { ...foundationSnapshotFixture, smartHome: { ...smartHome, scenes: repeat(smartHome.scenes[0], 129) } }],
      ["smartHome.recentCommands", { ...foundationSnapshotFixture, smartHome: { ...smartHome, recentCommands: repeat(smartHome.recentCommands[0], 21) } }],
      ["media.queuePreview", { ...foundationSnapshotFixture, media: { ...media, queuePreview: repeat(media.queuePreview[0], 11) } }],
      ["media.savedContent", { ...foundationSnapshotFixture, media: { ...media, savedContent: repeat(media.savedContent[0], 25) } }],
      ["board.pages", { ...foundationSnapshotFixture, board: { ...board, document: { ...board.document, pages: repeat(board.document.pages[0], 33) } } }],
      ["board.items", { ...foundationSnapshotFixture, board: { ...board, document: { ...board.document, items: repeat(board.document.items[0], 513) } } }],
      ["applications.applications", { ...foundationSnapshotFixture, applications: { applications: repeat(applications.applications[0], 65) } }]
    ];

    for (const [label, candidate] of candidates) {
      expect.soft(wallTouchSnapshotSchema.safeParse(candidate).success, label).toBe(false);
    }
  });

  it("rejects unknown nested keys in every command-center section", () => {
    const candidates: Array<[string, unknown]> = [
      ["today", { ...foundationSnapshotFixture, today: { ...foundationSnapshotFixture.today, calendar: [{ ...foundationSnapshotFixture.today.calendar[0], providerEvent: {} }] } }],
      ["smartHome", { ...foundationSnapshotFixture, smartHome: { ...foundationSnapshotFixture.smartHome, lights: [{ ...foundationSnapshotFixture.smartHome.lights[0], providerState: {} }] } }],
      ["media", { ...foundationSnapshotFixture, media: { ...foundationSnapshotFixture.media, currentItem: { ...foundationSnapshotFixture.media.currentItem, providerTrack: {} } } }],
      ["board", { ...foundationSnapshotFixture, board: { ...foundationSnapshotFixture.board, document: { ...foundationSnapshotFixture.board.document, pages: [{ ...foundationSnapshotFixture.board.document.pages[0], filePath: "C:/board.json" }] } } }],
      ["applications", { ...foundationSnapshotFixture, applications: { applications: [{ ...foundationSnapshotFixture.applications.applications[0], launchDescriptor: {} }] } }]
    ];

    for (const [label, candidate] of candidates) {
      expect.soft(wallTouchSnapshotSchema.safeParse(candidate).success, label).toBe(false);
    }
  });

  it("permits empty Stage 1 sections", () => {
    const emptySections = {
      ...foundationSnapshotFixture,
      smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
      media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
      board: foundationSnapshotFixture.board,
      applications: { applications: [] }
    };
    expect(wallTouchSnapshotSchema.safeParse(emptySections).success).toBe(true);
  });

  it("validates the final shell and dock snapshots without legacy owner or home fields", () => {
    expect(wallTouchSnapshotSchema.parse(foundationSnapshotFixture).services).toEqual(foundationSnapshotFixture.services);
    expect(wallTouchDockSnapshotSchema.parse({ ...foundationSnapshotFixture, actionsEnabled: true }).actionsEnabled).toBe(true);
    expect(wallTouchDockSnapshotSchema.safeParse({ ...foundationSnapshotFixture, owner: { locked: false }, actionsEnabled: true }).success).toBe(false);
    expect(wallTouchDockSnapshotSchema.safeParse({ ...foundationSnapshotFixture, activeRoute: "home", actionsEnabled: true }).success).toBe(false);
  });

  it("accepts safe defaults", () => {
    expect(settingsSchema.parse(defaultSettings)).toEqual(defaultSettings);
  });

  it("accepts only strict V4 settings with a bounded Google desktop OAuth client ID", () => {
    const valid = "123-example.apps.googleusercontent.com";

    expect(settingsV4Schema.parse({ ...defaultSettings, googleOAuthClientId: valid })).toMatchObject({ version: 4, googleOAuthClientId: valid });
    expect(settingsV4Schema.parse({ ...defaultSettings, googleOAuthClientId: null })).toMatchObject({ version: 4, googleOAuthClientId: null });
    for (const invalid of ["https://accounts.google.com", "example.com", `${"x".repeat(257)}.apps.googleusercontent.com`]) {
      expect(googleOAuthClientIdSchema.safeParse(invalid).success).toBe(false);
    }
    expect(settingsV4Schema.safeParse({ ...defaultSettings, googleOAuthClientId: valid, extra: true }).success).toBe(false);
    expect(configureGoogleOAuthClientIdRequestSchema.safeParse({ clientId: valid }).success).toBe(true);
    expect(configureGoogleOAuthClientIdRequestSchema.safeParse({ clientId: valid, extra: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ googleOAuthClientId: valid }).success).toBe(false);
    expect(rendererSettingsPatchSchema.safeParse({ googleOAuthClientId: valid }).success).toBe(false);
  });

  it("keeps the persisted Pokemon loopback URL while rejecting every renderer Pokemon URL patch", () => {
    const persisted = { ...defaultSettings, pokemonUrl: "http://127.0.0.1:43210/" };
    expect(settingsSchema.parse(persisted)).toEqual(persisted);

    for (const pokemonUrl of [
      "http://127.0.0.1:43210/",
      "https://pokemon.example/",
      "",
      null,
      undefined
    ]) {
      expect(rendererSettingsPatchSchema.safeParse({ pokemonUrl }).success).toBe(false);
    }
  });

  it("persists the original themes and the separately selectable Gallery 2", () => {
    expect(visualThemeIds).toEqual([
      "open-house",
      "gallery-two",
      "colorful",
      "techno",
      "deep-space",
      "deep-sea",
      "fantasy",
      "nature",
      "signal-lattice",
      "bathysphere",
      "moonlit-archive",
      "living-canopy",
      "living-canopy-cinematic",
      "aurora-falls-cinematic"
    ]);

    for (const theme of visualThemeIds) expect(visualThemeIdSchema.safeParse(theme).success).toBe(true);
    expect(visualThemeIdSchema.safeParse("twelfth-theme").success).toBe(false);
    expect(visualThemeIdSchema.safeParse("Gallery").success).toBe(false);
  });

  it("keeps V1, V2, and V3 migration inputs separate from strict V4 application settings", () => {
    const v1 = {
      version: 1,
      theme: "day",
      startAtLogin: true,
      newsFeedUrl: "https://example.com/feed.xml",
      photoFolder: "C:/Photos",
      pokemonUrl: "https://pokemon.example/",
      calendarProvider: "google",
      taskProvider: "todoist",
      photoProvider: "onedrive",
      displayOffMinutes: 30,
      ambientPhotoSeconds: 60
    };
    expect(settingsV1Schema.parse(v1)).toEqual(v1);
    expect(settingsV2Schema.safeParse(v1).success).toBe(false);
    expect(settingsV2Schema.safeParse(defaultSettings).success).toBe(false);
    const v2 = { ...historicalV3Settings, version: 2, soundFeedback: "subtle" };
    expect(settingsV2Schema.safeParse(v2).success).toBe(true);
    expect(settingsV2Schema.safeParse({ ...v2, soundFeedbackChoiceMade: true }).success).toBe(false);
    expect(settingsV3Schema.parse(historicalV3Settings)).toMatchObject({
      version: 3,
      visualTheme: "open-house",
      colorScheme: "auto",
      soundFeedback: "off",
      motionLevel: "ambient"
    });
    expect(settingsPatchSchema.safeParse({ version: 3 }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ theme: "day" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ layout: [] }).success).toBe(false);
  });

  it("accepts the complete V3 sound and motion domains without a decision flag", () => {
    expect(settingsV3Schema.safeParse({ ...historicalV3Settings, soundFeedback: "subtle" }).success).toBe(true);
    expect(settingsV3Schema.safeParse({ ...historicalV3Settings, soundFeedbackChoiceMade: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ soundFeedback: "subtle" }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ soundFeedbackChoiceMade: true }).success).toBe(false);
    for (const motionLevel of ["still", "ambient", "cinematic"]) expect(settingsPatchSchema.safeParse({ motionLevel }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ soundFeedback: "loud" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ motionLevel: "fast" }).success).toBe(false);
  });

  it("defaults new and migrated installations to V4 with Sound off and no Google OAuth client ID", () => {
    expect(defaultSettings).toMatchObject({ version: 4, soundFeedback: "off", googleOAuthClientId: null });
    expect(defaultSettings).not.toHaveProperty("soundFeedbackChoiceMade");
  });

  it("rejects arbitrary modules and unsafe Pokemon protocols", () => {
    expect(moduleIdSchema.safeParse("powershell").success).toBe(false);
    expect(settingsPatchSchema.safeParse({ pokemonUrl: "file:///C:/secrets.txt" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ pokemonUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ pokemonUrl: "http://localhost:3000.evil.example/" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ pokemonUrl: "http://localhost:3000@evil.example/" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ pokemonUrl: "https://user:secret@example.com/" }).success).toBe(false);
  });

  it("accepts only bounded credential-free HTTPS news feeds", () => {
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://example.com/feed.xml" }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "http://example.com/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://user:secret@example.com/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://localhost/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://router/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://127.0.0.1/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://[::1]/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://[fec0::1]/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://[64:ff9b:1::c0a8:101]/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://[100::1]/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://[2001:2::1]/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: "https://192.168.1.25/feed.xml" }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ newsFeedUrl: `https://example.com/${"x".repeat(2048)}` }).success).toBe(false);
  });

  it("rejects unknown settings and recipe fields instead of silently stripping them", () => {
    expect(settingsPatchSchema.safeParse({ theme: "day", executable: "powershell.exe" }).success).toBe(false);
    expect(recipeInputSchema.safeParse({
      title: "Test",
      description: "",
      minutes: 5,
      servings: 1,
      ingredients: ["one item"],
      steps: ["one step"],
      sourceUrl: "",
      command: "calc.exe"
    }).success).toBe(false);
  });

  it("keeps recipe timestamps bounded, ISO-8601, and offset-qualified", () => {
    const recipe = {
      id: "weekday-soup",
      title: "Soup",
      description: "",
      minutes: 5,
      servings: 1,
      ingredients: ["Water"],
      steps: ["Heat"],
      sourceUrl: ""
    };
    expect(recipeSchema.safeParse({ ...recipe, updatedAt: "2026-08-31T12:00:00.000Z" }).success).toBe(true);
    expect(recipeSchema.safeParse({ ...recipe, updatedAt: "2026-08-31T12:00:00" }).success).toBe(false);
    expect(recipeSchema.safeParse({ ...recipe, updatedAt: "not-a-time" }).success).toBe(false);
    expect(recipeSchema.safeParse({ ...recipe, updatedAt: "2026-08-31T12:00:00.000Z".padEnd(36, "0") }).success).toBe(false);
  });

  it("uses one conservative identifier contract for stored and restored recipes", () => {
    const recipe = {
      title: "Soup",
      description: "",
      minutes: 5,
      servings: 1,
      ingredients: ["Water"],
      steps: ["Heat"],
      sourceUrl: "",
      updatedAt: "2026-08-31T12:00:00.000Z"
    };

    for (const id of ["weeknight-lemon-chicken", "crispy-breakfast-potatoes", "recipe-1", "123e4567-e89b-12d3-a456-426614174000"]) {
      expect(recipeSchema.safeParse({ ...recipe, id }).success).toBe(true);
    }
    for (const id of ["recipe 1", "recipes/item", "recipes\\item", "../item", "cmd", "powershell", "start-process-calc", "--delete-all", "recipe\u0000item"]) {
      expect(recipeSchema.safeParse({ ...recipe, id }).success).toBe(false);
    }
  });

  it("accepts only bounded credential-free HTTPS recipe source URLs", () => {
    const input = { title: "Soup", description: "", minutes: 5, servings: 1, ingredients: ["Water"], steps: ["Heat"], sourceUrl: "" };
    expect(recipeInputSchema.safeParse(input).success).toBe(true);
    expect(recipeInputSchema.safeParse({ ...input, sourceUrl: "https://example.com/soup" }).success).toBe(true);
    expect(recipeInputSchema.safeParse({ ...input, sourceUrl: "http://example.com/soup" }).success).toBe(false);
    expect(recipeInputSchema.safeParse({ ...input, sourceUrl: "https://user:secret@example.com/soup" }).success).toBe(false);
    expect(recipeInputSchema.safeParse({ ...input, sourceUrl: `https://example.com/${"x".repeat(2048)}` }).success).toBe(false);
  });

  it("requires the dock-only actionsEnabled capability without admitting extra fields", () => {
    const snapshot = {
      ...foundationSnapshotFixture,
      actionsEnabled: true
    };
    expect(wallTouchDockSnapshotSchema.safeParse(snapshot).success).toBe(true);
    const { actionsEnabled, ...withoutActionsEnabled } = snapshot;
    expect(actionsEnabled).toBe(true);
    expect(wallTouchDockSnapshotSchema.safeParse(withoutActionsEnabled).success).toBe(false);
    expect(wallTouchDockSnapshotSchema.safeParse({ ...snapshot, actionsEnabled: "true" }).success).toBe(false);
    expect(wallTouchDockSnapshotSchema.safeParse({ ...snapshot, unexpected: true }).success).toBe(false);
  });

  it("keeps the V4 defaults intact while declaring provisioning defaults separately", () => {
    expect(defaultSettings).toMatchObject({
      version: 4,
      calendarProvider: "outlook",
      taskProvider: "microsoft",
      photoProvider: "local",
      startAtLogin: false
    });
  });

  it("defines strict provisioning request envelopes", () => {
    expect(provisioningRunStepRequestSchema.safeParse({ id: "weather", input: { weatherQuery: "Boston" } }).success).toBe(true);
    expect(provisioningRunStepRequestSchema.safeParse({ id: "weather", command: "calc.exe" }).success).toBe(false);
    expect(provisioningProviderConfirmationRequestSchema.safeParse({ id: "photos", confirmed: true }).success).toBe(true);
    expect(provisioningProviderConfirmationRequestSchema.safeParse({ id: "calendar", confirmed: true, url: "https://example.com" }).success).toBe(false);
    expect(provisioningWeatherSearchRequestSchema.safeParse({ query: "Boston" }).success).toBe(true);
    expect(provisioningWeatherSearchRequestSchema.safeParse({ query: "x" }).success).toBe(false);
  });

  it("keeps Robinhood on its official URL and external Edge", () => {
    const robinhood = buildProviders().find((provider) => provider.id === "robinhood");
    expect(robinhood).toMatchObject({
      private: true,
      launchMode: "externalEdge",
      url: "https://robinhood.com/"
    });
  });

  it("keeps every Home Layout request envelope strict", () => {
    expect(homeLayoutGetRequestSchema.safeParse({}).success).toBe(true);
    expect(homeLayoutGetRequestSchema.safeParse({ layout: canonicalHomeLayout }).success).toBe(false);
    expect(homeLayoutPreviewRequestSchema.safeParse({ layout: canonicalHomeLayout }).success).toBe(true);
    expect(homeLayoutPreviewRequestSchema.safeParse({ layout: canonicalHomeLayout, ignored: true }).success).toBe(false);
    expect(homeLayoutCommitRequestSchema.safeParse({ layout: canonicalHomeLayout, expectedLayoutVersion: 4 }).success).toBe(true);
    expect(homeLayoutCommitRequestSchema.safeParse({ layout: canonicalHomeLayout, expectedLayoutVersion: -1 }).success).toBe(false);
    expect(homeLayoutCommitRequestSchema.safeParse({ layout: canonicalHomeLayout, expectedLayoutVersion: 1.5 }).success).toBe(false);
    expect(homeLayoutCommitRequestSchema.safeParse({ layout: canonicalHomeLayout, expectedLayoutVersion: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
    expect(homeLayoutUndoRequestSchema.safeParse({ expectedLayoutVersion: 0 }).success).toBe(true);
    expect(homeLayoutUndoRequestSchema.safeParse({}).success).toBe(false);
    expect(homeLayoutResetRequestSchema.safeParse({}).success).toBe(true);
    expect(homeLayoutResetRequestSchema.safeParse({ unexpected: null }).success).toBe(false);
  });

  it("lets main distinguish invalid layout proposals from malformed envelopes", () => {
    const invalidProposal = {
      ...canonicalHomeLayout,
      activeItems: canonicalHomeLayout.activeItems.map((item) => item.moduleId === "photos" ? { ...item, x: 0.5 } : item)
    };
    expect(homeLayoutPreviewRequestSchema.safeParse({ layout: invalidProposal }).success).toBe(true);
    expect(homeLayoutCommitRequestSchema.safeParse({ layout: invalidProposal, expectedLayoutVersion: 2 }).success).toBe(true);
    expect(homeLayoutPreviewRequestSchema.safeParse({ layout: invalidProposal, extra: true }).success).toBe(false);
  });

  it("uses strict state and operation-specific result envelopes", () => {
    const state = {
      layout: canonicalHomeLayout,
      layoutVersion: 2,
      undoAvailableUntilMs: null,
      recovery: "canonical"
    } as const;
    expect(homeLayoutStateSchema.safeParse(state).success).toBe(true);
    expect(homeLayoutStateSchema.safeParse({ ...state, layoutVersion: -1 }).success).toBe(false);
    expect(homeLayoutStateSchema.safeParse({ ...state, recovery: "fallback" }).success).toBe(false);
    expect(homeLayoutPreviewResultSchema.safeParse({ status: "ok", state }).success).toBe(true);
    expect(homeLayoutPreviewResultSchema.safeParse({ status: "rejected", reason: "invalid-proposal", state }).success).toBe(true);
    expect(homeLayoutPreviewResultSchema.safeParse({ status: "rejected", reason: "stale-version", state }).success).toBe(false);
    expect(homeLayoutCommitResultSchema.safeParse({ status: "rejected", reason: "stale-version", state }).success).toBe(true);
    expect(homeLayoutCommitResultSchema.safeParse({ status: "ok", state, extra: true }).success).toBe(false);
  });

  it("defines strict semantic Google and provider-item request envelopes", () => {
    expect(configureGoogleOAuthClientIdRequestSchema.safeParse({ clientId: null }).success).toBe(true);
    expect(configureGoogleOAuthClientIdRequestSchema.safeParse({ clientId: "123-abc.apps.googleusercontent.com" }).success).toBe(true);
    expect(configureGoogleOAuthClientIdRequestSchema.safeParse({ clientId: "https://accounts.google.com", accessToken: "secret" }).success).toBe(false);
    expect(googleRefreshRequestSchema.safeParse({ connection: "calendar" }).success).toBe(true);
    expect(googleRefreshRequestSchema.safeParse({ connection: "tasks" }).success).toBe(true);
    expect(googleRefreshRequestSchema.safeParse({ connection: "calendar", url: "https://attacker.example" }).success).toBe(false);
    expect(googleCalendarSelectionRequestSchema.safeParse({ calendarIds: ["calendar-1"] }).success).toBe(true);
    expect(googleCalendarSelectionRequestSchema.safeParse({ calendarIds: ["provider/id"] }).success).toBe(false);
    expect(googleTaskListSelectionRequestSchema.safeParse({ taskListIds: ["list-1"] }).success).toBe(true);
    expect(googleTaskListSelectionRequestSchema.safeParse({ taskListIds: ["list-1"], providerResourceId: "secret" }).success).toBe(false);
    expect(informationProviderItemOpenRequestSchema.safeParse({ itemId: "event-1" }).success).toBe(true);
    expect(informationProviderItemOpenRequestSchema.safeParse({ itemId: "https://calendar.google.com/calendar/event" }).success).toBe(false);
  });
});
