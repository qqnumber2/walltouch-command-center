import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { buildTodayViewModel } from "../TodayViewModel";
import { todayProofNow, todayProofSnapshot } from "../TodayProofFixture";
import { todayMotionState } from "../todayMotionState";
import { NeonForgeTodayComposition } from "./techno/NeonForgeTodayComposition";
import { SignalLatticeTodayComposition } from "./signal-lattice/SignalLatticeTodayComposition";

const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle" });

describe.each([["Neon Forge", NeonForgeTodayComposition], ["Signal Lattice", SignalLatticeTodayComposition]] as const)("briefing connection status in %s", (_name, Composition) => {
  it.each([
    ["live", "News live"],
    ["stale", "News cached"]
  ] as const)("shows %s news independently of an unconfigured portfolio", (newsState, label) => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: {
        ...todayProofSnapshot,
        connections: {
          ...todayProofSnapshot.connections,
          news: { state: newsState, updatedAt: "2026-09-01T22:00:00.000Z" },
          portfolio: { state: "disconnected", updatedAt: null }
        },
        today: { ...todayProofSnapshot.today, portfolio: null }
      }
    });
    const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn(), selectQuickControl: vi.fn() };
    render(<Composition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByRole("button", { name: `Open headline ${todayProofSnapshot.today.headlines[0]!.title}` })).toBeVisible();
    expect(screen.getByText(label, { exact: false })).toBeVisible();
    expect(screen.queryByText("Signals not connected")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Settings" })).not.toBeInTheDocument();
  });
});
