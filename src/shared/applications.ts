import { z } from "zod";

/**
 * Code-owned application descriptors.  These are intentionally metadata only:
 * no URL, executable path, provider resource id, or other launch capability is
 * ever published to a renderer.
 */
export const coreInformationApplications = [
  { id: "calendar", route: "calendar", name: "Calendar", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "tasks-lists", route: "tasks", name: "Tasks & Lists", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "google-calendar-web", route: null, name: "Google Calendar website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "google-tasks-web", route: null, name: "Google Tasks website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true }
] as const;

export const applicationCatalog = [
  { id: "dj-studio", route: "dj", name: "DJ Studio", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "fruit-ninja", route: "fruitNinja", name: "Fruit Ninja", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "traffic-research-lab", route: "trafficLab", name: "Traffic Research Lab", kind: "embeddedLocal", availability: "available", pinned: false, canLaunch: true },
  { id: "pokemon", route: "pokemon", name: "Pokemon", kind: "embeddedLocal", availability: "available", pinned: false, canLaunch: true },
  { id: "chatgpt", route: "chatgpt", name: "Ask AI", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "chatgpt-desktop", route: null, name: "ChatGPT Desktop", kind: "desktopApplication", availability: "available", pinned: false, canLaunch: true },
  { id: "spotify-desktop", route: null, name: "Spotify", kind: "desktopApplication", availability: "available", pinned: false, canLaunch: true },
  { id: "microsoft-edge", route: "edge", name: "Microsoft Edge", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "cocktails", route: "cocktails", name: "Cocktails", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "recipes", route: "recipes", name: "Recipes", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "photos", route: "photos", name: "Photos", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "google-photos-web", route: null, name: "Google Photos website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "onedrive-web", route: null, name: "OneDrive website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "news", route: "news", name: "News", kind: "native", availability: "available", pinned: false, canLaunch: true },
  ...coreInformationApplications,
  { id: "outlook-calendar-web", route: null, name: "Outlook Calendar website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "microsoft-todo-web", route: null, name: "Microsoft To Do website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "todoist-web", route: null, name: "Todoist website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
  { id: "portfolio", route: "robinhood", name: "Portfolio", kind: "native", availability: "available", pinned: false, canLaunch: true },
  { id: "robinhood-web", route: null, name: "Robinhood website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true }
] as const;

export const customWebsiteApplicationRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).refine(value => Array.from(value).every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)),
  url: z.string().trim().min(1).max(2048).refine(value => {
    try {
      const url = new URL(value);
      return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
    } catch { return false; }
  }, "Enter an http or https website URL without credentials.")
});
export type CustomWebsiteApplicationRequest = z.infer<typeof customWebsiteApplicationRequestSchema>;

export const officialApplicationIds = ["microsoftEdge", "chatgptDesktop", "trafficResearchLab"] as const;
export type OfficialApplicationId = (typeof officialApplicationIds)[number];
export const officialApplicationIdSchema = z.enum(officialApplicationIds);

export const officialApplicationStatuses = ["pending", "installing", "verified", "needsUser", "failed"] as const;
export type OfficialApplicationStatus = (typeof officialApplicationStatuses)[number];
export const officialApplicationStatusSchema = z.enum(officialApplicationStatuses);

export const officialApplicationCodeValues = [
  "microsoft-edge-verified",
  "microsoft-edge-install-required",
  "microsoft-edge-owner-action-required",
  "microsoft-edge-timeout",
  "microsoft-edge-failed",
  "microsoft-edge-publisher-invalid",
  "chatgpt-desktop-verified",
  "chatgpt-desktop-install-required",
  "chatgpt-desktop-owner-action-required",
  "chatgpt-desktop-timeout",
  "chatgpt-desktop-failed",
  "chatgpt-desktop-publisher-invalid",
  "chatgpt-desktop-identity-invalid",
  "traffic-research-lab-verified",
  "traffic-research-lab-install-required",
  "traffic-research-lab-owner-action-required",
  "traffic-research-lab-timeout",
  "traffic-research-lab-failed",
  "traffic-research-lab-resource-invalid",
  "traffic-research-lab-server-unavailable",
  "traffic-research-lab-port-in-use"
] as const;
export type OfficialApplicationCode = (typeof officialApplicationCodeValues)[number];
export const officialApplicationCodeSchema = z.enum(officialApplicationCodeValues);

const timestampSchema = z.string().max(35).datetime({ offset: true });

export const officialApplicationStateSchema = z.strictObject({
  status: officialApplicationStatusSchema,
  updatedAt: timestampSchema,
  code: officialApplicationCodeSchema.optional()
});
export interface OfficialApplicationState {
  status: OfficialApplicationStatus;
  updatedAt: string;
  code?: OfficialApplicationCode;
}

export const officialApplicationStateMapSchema = z.strictObject(
  Object.fromEntries(officialApplicationIds.map((id) => [id, officialApplicationStateSchema])) as Record<
    OfficialApplicationId,
    typeof officialApplicationStateSchema
  >
);
export type OfficialApplicationStateMap = Record<OfficialApplicationId, OfficialApplicationState>;

export const officialApplicationResultSchema = z.strictObject({
  id: officialApplicationIdSchema,
  status: z.enum(["verified", "needsUser", "failed"]),
  code: officialApplicationCodeSchema
});
export interface OfficialApplicationResult {
  id: OfficialApplicationId;
  status: Exclude<OfficialApplicationStatus, "pending" | "installing">;
  code: OfficialApplicationCode;
}

export function createPendingOfficialApplicationStateMap(now: string): OfficialApplicationStateMap {
  timestampSchema.parse(now);
  return officialApplicationStateMapSchema.parse(
    Object.fromEntries(officialApplicationIds.map((id) => [id, { status: "pending", updatedAt: now }]))
  );
}
