import {
  applicationCatalog,
  coreInformationApplications,
  officialApplicationCodeSchema,
  officialApplicationIdSchema,
  officialApplicationResultSchema,
  officialApplicationStateMapSchema,
  officialApplicationStateSchema,
  officialApplicationStatusSchema
} from "./applications";
import { applicationCatalogSnapshotSchema } from "./contracts";

describe("official application contracts", () => {
  const updatedAt = "2026-08-30T06:00:00.000Z";

  it("accepts only the three code-owned official application identifiers", () => {
    expect(officialApplicationIdSchema.parse("microsoftEdge")).toBe("microsoftEdge");
    expect(() => officialApplicationIdSchema.parse("arbitrary-package")).toThrow();
  });

  it("keeps status and result codes closed", () => {
    expect(officialApplicationStatusSchema.parse("verified")).toBe("verified");
    expect(officialApplicationStatusSchema.safeParse("complete").success).toBe(false);
    expect(officialApplicationCodeSchema.parse("microsoft-edge-verified")).toBe("microsoft-edge-verified");
    expect(officialApplicationCodeSchema.safeParse("owner-evidence").success).toBe(false);
    expect(officialApplicationResultSchema.safeParse({
      id: "chatgptDesktop",
      status: "pending",
      code: "chatgpt-desktop-install-required"
    }).success).toBe(false);
  });

  it("rejects surplus keys in application state, state maps, and results", () => {
    const state = { status: "verified", updatedAt, code: "microsoft-edge-verified" } as const;
    const stateMap = {
      microsoftEdge: state,
      chatgptDesktop: { status: "pending", updatedAt },
      trafficResearchLab: { status: "pending", updatedAt }
    } as const;

    expect(officialApplicationStateSchema.safeParse({ ...state, evidence: "unbounded" }).success).toBe(false);
    expect(officialApplicationStateMapSchema.safeParse({ ...stateMap, arbitraryPackage: state }).success).toBe(false);
    expect(officialApplicationResultSchema.safeParse({
      id: "microsoftEdge",
      status: "verified",
      code: "microsoft-edge-verified",
      url: "https://example.com/"
    }).success).toBe(false);
  });
});

describe("core information application catalog", () => {
  it("keeps native Calendar and Tasks distinct from explicitly launched Google websites", () => {
    // Catches a renderer-fabricated catalog or a regression that gives native routes external identity.
    expect(applicationCatalogSnapshotSchema.parse({ applications: coreInformationApplications }).applications.map(({ id, route, kind }) => ({ id, route, kind }))).toEqual([
      { id: "calendar", route: "calendar", kind: "native" },
      { id: "tasks-lists", route: "tasks", kind: "native" },
      { id: "google-calendar-web", route: null, kind: "externalUrl" },
      { id: "google-tasks-web", route: null, kind: "externalUrl" }
    ]);
  });

  it("publishes Spotify as a code-owned desktop action on the Apps shelf", () => {
    const spotify = applicationCatalogSnapshotSchema.parse({ applications: applicationCatalog }).applications.find(({ id }) => id === "spotify-desktop");
    expect(spotify).toEqual({
      id: "spotify-desktop",
      route: null,
      name: "Spotify",
      kind: "desktopApplication",
      availability: "available",
      pinned: false,
      canLaunch: true
    });
  });

  it("keeps native Portfolio distinct from the explicitly launched Robinhood website", () => {
    const applications = applicationCatalogSnapshotSchema.parse({ applications: applicationCatalog }).applications;
    expect(applications.filter(({ id }) => id === "portfolio" || id === "robinhood-web")).toEqual([
      { id: "portfolio", route: "robinhood", name: "Portfolio", kind: "native", availability: "available", pinned: false, canLaunch: true },
      { id: "robinhood-web", route: null, name: "Robinhood website", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true }
    ]);
  });
});
