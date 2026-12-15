import { defaultSettings, wallTouchSnapshotSchema, type WallTouchSnapshot } from "../../../shared/contracts";

export const todayProofNow = new Date("2026-08-31T16:00:00.000Z");

export const todayProofSnapshot: WallTouchSnapshot = wallTouchSnapshotSchema.parse({
  version: 1,
  settings: { ...defaultSettings, visualTheme: "open-house", colorScheme: "day", motionLevel: "still" },
  online: true,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "ok", audioHost: "ok" },
  today: {
    generatedAt: "2026-08-31T16:00:00.000Z",
    locale: "en-US",
    timeZone: "America/New_York",
    weather: {
      category: "clear", locationLabel: "Pasadena, CA", temperatureF: 72, apparentTemperatureF: 72,
      weatherCode: 0, highF: 78, lowF: 61, updatedAt: "2026-08-31T15:55:00.000Z",
      expiresAt: "2026-08-31T16:55:00.000Z", stale: false
    },
    calendar: [
      { id: "proof-agenda-one", title: "Morning design review", startAt: "2026-08-31T16:30:00.000Z", endAt: "2026-08-31T17:15:00.000Z", allDay: false, location: "Studio" },
      { id: "proof-agenda-two", title: "Dinner with family", startAt: "2026-08-31T22:30:00.000Z", endAt: "2026-08-31T23:30:00.000Z", allDay: false, location: null }
    ],
    tasks: [
      { id: "proof-task", title: "Order groceries", dueDate: "2026-08-31", completed: false, important: true, source: "local" },
      { id: "proof-task-two", title: "Confirm pickup window", dueDate: "2026-09-01", completed: false, important: false, source: "google" },
      { id: "proof-task-three", title: "Refill bird feeder", dueDate: null, completed: false, important: false, source: "local" },
      { id: "proof-task-four", title: "Send birthday card", dueDate: "2026-09-04", completed: false, important: true, source: "local" },
      { id: "proof-task-five", title: "Archive receipts", dueDate: "2026-09-06", completed: true, important: false, source: "local" }
    ],
    reminders: [{ id: "proof-reminder", title: "Water the garden", dueAt: "2026-08-31T21:00:00.000Z" }],
    headlines: [
      { id: "proof-market", title: "Markets steady before Friday report", source: "Morning Brief", publishedAt: "2026-08-31T14:00:00.000Z", url: "https://example.invalid/proof-market", summary: "Fixed qualification content." },
      { id: "proof-community", title: "Community garden opens this weekend", source: "Local Desk", publishedAt: "2026-08-31T13:00:00.000Z", url: "https://example.invalid/proof-community", summary: "Fixed qualification content." },
      { id: "proof-weather", title: "Clear evening expected after sunset", source: "Weather Desk", publishedAt: "2026-08-31T12:00:00.000Z", url: "https://example.invalid/proof-weather", summary: "Fixed qualification content." }
    ],
    portfolio: { value: 125430.55, change: 825.4, changePercent: 0.66, currency: "USD", asOf: "2026-08-31T15:55:00.000Z" },
    photo: { id: "proof-photo", title: "Sunday at the lake", assetUrl: "walltouch-media://photo/sunday-lake", capturedAt: "2026-08-30T19:00:00.000Z" },
    recipe: { id: "proof-recipe", title: "Weeknight lemon chicken", description: "A bright skillet dinner.", minutes: 35, servings: 4, sourceUrl: "" },
    household: { summary: "Household is settled", peopleHome: 2, lightsOn: 4 }
  },
  smartHome: {
    bridges: [{ id: "proof-bridge", name: "Home bridge", reachable: true }],
    rooms: [{ id: "proof-room", name: "Living room", lightIds: ["proof-light"] }], zones: [],
    lights: [{ id: "proof-light", name: "Reading lamp", reachable: true, on: true, brightnessPercent: 64 }],
    scenes: [{ id: "proof-scene", name: "Evening glow", roomId: "proof-room" }], recentCommands: []
  },
  media: {
    currentItem: { id: "proof-track", title: "Golden Hour", subtitle: "The Household Mix", artworkUrl: "walltouch-media://artwork/golden-hour", durationSeconds: 240 },
    playbackState: "playing", progressSeconds: 60, volumePercent: 35, queuePreview: [],
    selectedDevice: { id: "proof-device", name: "Kitchen speaker", available: true, active: true }, savedContent: []
  },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-08-31T15:55:00.000Z", updatedAt: "2026-08-31T15:55:00.000Z" }], items: [] }, dirty: false, recovery: "none" },
  applications: { applications: [] },
  connections: {
    weather: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    news: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    calendar: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    tasks: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    portfolio: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    photos: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    hue: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" },
    spotify: { state: "live", updatedAt: "2026-08-31T15:55:00.000Z" }
  }
});
