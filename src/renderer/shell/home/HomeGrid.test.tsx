import { render, screen, within } from "@testing-library/react";
import { HomeGrid } from "./HomeGrid";
import { defaultSettings, type WallTouchSnapshot } from "../../../shared/contracts";
import { canonicalHomeLayout, type HomeLayoutV1 } from "../../../shared/homeLayout";

const lockedSnapshot: WallTouchSnapshot = {
  version: 1, settings: defaultSettings,
  online: false,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "ok", audioHost: "ok" },
  today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
  smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" }, applications: { applications: [] },
  connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() }
};
function disconnected() { return { state: "disconnected" as const, updatedAt: null }; }

describe("HomeGrid", () => {
  it("renders the trusted household status and briefing without owner or privacy controls", () => {
    const recipes = [{ id: "public-recipe", title: "Public recipe", description: "Visible count only", minutes: 20, servings: 2, ingredients: ["one"], steps: ["one"], sourceUrl: "", updatedAt: "2026-01-01T00:00:00.000Z" }];
    render(
      <HomeGrid
        snapshot={lockedSnapshot}
        news={{ items: [
          { id: "0123456789abcdefabcd", title: "Headline one", source: "Public desk", publishedAt: "2026-08-30T10:00:00.000Z", url: "https://example.test/news", summary: "Public summary" },
          { id: "fedcba9876543210fedc", title: "Headline two", source: "Public desk", publishedAt: "2026-08-30T09:00:00.000Z", url: "https://example.test/news-2", summary: "Public summary" },
          { id: "a1b2c3d4e5f60718293a", title: "Headline three", source: "Public desk", publishedAt: "2026-08-30T08:00:00.000Z", url: "https://example.test/news-3", summary: "Public summary" }
        ], updatedAt: null, stale: false }}
        recipes={recipes}
        onNavigate={async () => undefined}
      />
    );

    const primary = screen.getByTestId("home-zone-primary");
    const briefing = screen.getByTestId("home-zone-briefing");
    const privateApps = screen.getByTestId("home-zone-private-apps");

    expect(within(primary).getAllByTestId("home-status-row")).toHaveLength(4);
    expect(within(primary).getByText("Calendar")).toBeVisible();
    expect(within(primary).getByText("To-do")).toBeVisible();
    expect(within(primary).getByText("Connection")).toBeVisible();
    expect(within(primary).getByText("WallTouch")).toBeVisible();
    expect(screen.getByText("Headline one")).toBeVisible();
    expect(within(briefing).getAllByRole("article")).toHaveLength(3);
    expect(within(briefing).getAllByText(/Public desk/)).toHaveLength(3);
    expect(within(screen.getByTestId("home-module-recipes")).getByText(recipes[0].title)).toBeVisible();
    expect(within(primary).queryByRole("button")).not.toBeInTheDocument();
    expect(within(primary).queryByRole("link")).not.toBeInTheDocument();
    expect(within(briefing).queryByRole("button")).not.toBeInTheDocument();
    expect(within(briefing).queryByRole("link")).not.toBeInTheDocument();
    expect(within(privateApps).getByRole("button", { name: "Robinhood" })).toBeEnabled();
    expect(within(privateApps).getByRole("button", { name: "ChatGPT" })).toBeEnabled();
    expect(within(privateApps).queryByRole("button", { name: /shield|unlock|lock/i })).not.toBeInTheDocument();
  });

  it("ignores a legacy locked owner field and keeps useful details visible", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [], updatedAt: null, stale: true }} recipes={[]} onNavigate={async () => undefined} />);

    const primary = screen.getByTestId("home-zone-primary");
    expect(within(primary).getAllByTestId("home-status-row")).toHaveLength(4);
    expect(within(primary).getByText("Calendar")).toBeVisible();
    expect(within(primary).getByText("To-do")).toBeVisible();
    expect(within(primary).queryByText(/private details hidden|shielded|owner mode/i)).not.toBeInTheDocument();
    expect(within(primary).getAllByText("Ready")).toHaveLength(3);
  });

  it("uses the reactive compact-column geometry for Today status columns", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [], updatedAt: null, stale: true }} recipes={[]} compactColumns={1} onNavigate={async () => undefined} />);

    expect(screen.getByTestId("home-zone-primary").querySelector(".home-status-grid")).toHaveAttribute("data-home-status-columns", "1");
  });

  it("keeps named app launchers paired with decorative icons", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [], updatedAt: null, stale: true }} recipes={[]} onNavigate={async () => undefined} />);

    const apps = screen.getByTestId("home-zone-private-apps");
    for (const name of ["Robinhood", "ChatGPT", "Pokemon", "Settings", "All Apps"]) {
      const launcher = within(apps).getByRole("button", { name });
      expect(launcher.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    }
  });

  it("projects the canonical four-by-twelve grid without owning the protected Arrange rail", () => {
    render(
      <HomeGrid
        snapshot={lockedSnapshot}
        news={{ items: [], updatedAt: null, stale: true }}
        recipes={[]}
        onNavigate={async () => undefined}
      />
    );

    const expected = {
      today: ["0", "0", "4", "3", "glance-only"],
      news: ["0", "3", "4", "3", "glance-only"],
      photos: ["0", "6", "2", "3", "routine-action"],
      recipes: ["2", "6", "2", "3", "routine-action"]
    } as const;

    for (const [moduleId, [x, y, width, height, interaction]] of Object.entries(expected)) {
      const card = document.querySelector<HTMLElement>(`[data-home-module="${moduleId}"]`);
      expect(card).not.toBeNull();
      expect(card).toHaveAttribute("data-grid-x", x);
      expect(card).toHaveAttribute("data-grid-y", y);
      expect(card).toHaveAttribute("data-grid-width", width);
      expect(card).toHaveAttribute("data-grid-height", height);
      expect(card).toHaveAttribute("data-interaction", interaction);
      expect(card).toHaveStyle({ gridColumn: `${Number(x) + 1} / span ${width}`, gridRow: `${Number(y) + 1} / span ${height}` });
    }

    expect(screen.queryByTestId("arrange-home-slot")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-zone-private-apps")).not.toHaveAttribute("data-grid-row");
    expect(document.querySelector("[data-home-customizable-grid]")).not.toContainElement(screen.getByTestId("home-zone-private-apps"));
    expect(screen.queryByRole("button", { name: /arrange home/i })).not.toBeInTheDocument();
  });

  it("keeps a uniform logical twelve-row grid while arranging despite compact Home presentation", () => {
    render(<HomeGrid
      snapshot={lockedSnapshot}
      news={{ items: [], updatedAt: null, stale: true }}
      recipes={[]}
      arrangeActive
      selectedModuleId="photos"
      onSelectModule={() => undefined}
      onDragModule={() => undefined}
      onNavigate={async () => undefined}
    />);

    const grid = document.querySelector("[data-home-customizable-grid]");
    expect(grid).toHaveAttribute("data-home-presentation", "logical");
    expect(grid).toHaveAttribute("data-home-grid-rows", "uniform-12");
  });

  it("gives grid-bound routine cards tactile targets outside the glance rows", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [], updatedAt: null, stale: false }} recipes={[]} onNavigate={async () => undefined} />);
    const routineControls = screen.getAllByRole("button").filter((control) => control.closest('[data-home-module="photos"], [data-home-module="recipes"]'));
    const lowerHalfControls = routineControls.filter((control) => Number(control.closest("[data-grid-y]")?.getAttribute("data-grid-y")) >= 6);
    const tactileControls = routineControls.filter((control) => control.classList.contains("wt-pressable"));

    expect(routineControls).toHaveLength(2);
    expect(lowerHalfControls.length / routineControls.length).toBeGreaterThanOrEqual(0.9);
    expect(tactileControls.length / routineControls.length).toBeGreaterThanOrEqual(0.9);
    for (const control of tactileControls) expect(control).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
  });

  it("renders visible modules in active row-major order without rewriting the supplied layout", () => {
    const layout: HomeLayoutV1 = {
      ...canonicalHomeLayout,
      activeItems: [
        { ...canonicalHomeLayout.activeItems[3], x: 0, width: 1, height: 2 },
        canonicalHomeLayout.activeItems[0],
        { ...canonicalHomeLayout.activeItems[1], visible: false },
        { ...canonicalHomeLayout.activeItems[2], x: 2, width: 1, height: 2 }
      ]
    };
    const before = structuredClone(layout);
    render(<HomeGrid layout={layout} snapshot={lockedSnapshot} news={{ items: [], updatedAt: null, stale: false }} recipes={[]} onNavigate={async () => undefined} />);

    expect([...document.querySelectorAll("[data-home-customizable-grid] > [data-home-module]")].map((element) => element.getAttribute("data-home-module"))).toEqual(["today", "recipes", "photos"]);
    expect(document.querySelector('[data-home-module="news"]')).not.toBeInTheDocument();
    expect(layout).toEqual(before);
  });

  it("keeps briefing and recipe density while excluding photo metadata", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [{ id: "0123456789abcdefabcd", title: "Public headline remains visible", source: "Public desk", publishedAt: null, url: "https://example.test/news", summary: "Public summary" }], updatedAt: null, stale: false }} recipes={[{ id: "public-recipe", title: "Public recipe", description: "Visible count only", minutes: 20, servings: 2, ingredients: ["one"], steps: ["one"], sourceUrl: "", updatedAt: "2026-01-01T00:00:00.000Z" }]} onNavigate={async () => undefined} />);

    expect(screen.getByText("Public headline remains visible")).toBeVisible();
    expect(screen.getByRole("button", { name: "Open recipes (1)" })).toBeVisible();
    expect(document.body.textContent).not.toContain("HOME_ADDRESS_EXIF");
    expect(document.querySelector("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/outlook|todoist|weather|location/i)).not.toBeInTheDocument();
  });

  it("identifies only secondary summaries for capacity reflow while keeping public headlines primary", () => {
    render(<HomeGrid snapshot={lockedSnapshot} news={{ items: [{ id: "0123456789abcdefabcd", title: "Public headline remains visible", source: "Public desk", publishedAt: null, url: "https://example.test/news", summary: "Public summary" }], updatedAt: null, stale: false }} recipes={[]} onNavigate={async () => undefined} />);

    expect(screen.getByText("Current briefing")).toHaveAttribute("data-secondary-summary", "true");
    expect(screen.getByText("Public headline remains visible")).not.toHaveAttribute("data-secondary-summary");
  });
});
