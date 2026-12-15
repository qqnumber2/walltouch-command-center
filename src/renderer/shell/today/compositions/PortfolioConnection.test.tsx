import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { ConnectionSnapshot } from "../../../../shared/contracts";
import { buildTodayViewModel } from "../TodayViewModel";
import { todayProofNow, todayProofSnapshot } from "../TodayProofFixture";
import { todayMotionState } from "../todayMotionState";
import { todayCompositionRegistry } from "./compositionRegistry";
import { GalleryTodayComposition } from "./open-house/GalleryTodayComposition";

const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle", reducedMotion: true });
function modelWithoutPortfolio(state: ConnectionSnapshot["portfolio"]["state"]) {
  return buildTodayViewModel({ now: todayProofNow, snapshot: {
    ...todayProofSnapshot,
    connections: { ...todayProofSnapshot.connections, portfolio: { state, updatedAt: null } },
    today: { ...todayProofSnapshot.today, portfolio: null, headlines: [] }
  } });
}
function callbacks() {
  return { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
}

describe("Home portfolio availability", () => {
  it.each(Object.values(todayCompositionRegistry))("keeps the native portfolio destination reachable in $themeId without data", ({ Component }) => {
    const interactions = callbacks();
    render(<Component model={modelWithoutPortfolio("error")} interactions={interactions} motion={motion} />);
    const action = screen.getByRole("button", { name: "Open portfolio" });
    const panel = action.closest("section")!;
    expect(within(panel).getByText("Portfolio unavailable")).toBeVisible();
    expect(within(panel).queryByRole("img")).not.toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/\$|Daily comparison|Updated ·/);
    fireEvent.click(action);
    expect(interactions.openRoute.mock.calls).toEqual([["robinhood"]]);
    expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
  });

  it.each([
    ["connecting", "Loading portfolio…"],
    ["needs-action", "Robinhood needs attention"],
    ["error", "Portfolio unavailable"],
    ["offline", "Portfolio unavailable"],
    ["stale", "Portfolio unavailable"],
    ["live", "Waiting for portfolio data"],
    ["disconnected", "Portfolio not loaded"]
  ] as const)("shows %s status instead of silently hiding missing data", (state, label) => {
    render(<GalleryTodayComposition model={modelWithoutPortfolio(state)} interactions={callbacks()} motion={motion} />);
    expect(within(screen.getByTestId("gallery-investments")).getByText(label)).toBeVisible();
  });
});
