import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayCanvas } from "../../TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import type { WallTouchSnapshot } from "../../../../../shared/contracts";
import type { VisualThemeId } from "../../../../../shared/themeContracts";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
function setup(theme: string, snapshot: WallTouchSnapshot = todayProofSnapshot) {
  const onNavigate = vi.fn(), onOpenCalendar = vi.fn(), onToggleTask = vi.fn();
  const onHueCommand = vi.fn(async () => {}), onSpotifyCommand = vi.fn(async () => {});
  const view = render(<TodayCanvas visualTheme={theme as VisualThemeId} now={todayProofNow} snapshot={snapshot}
    onNavigate={onNavigate} onOpenCalendar={onOpenCalendar} onToggleTask={onToggleTask}
    onSelectHeadline={vi.fn()} onHueCommand={onHueCommand} onSpotifyCommand={onSpotifyCommand} />);
  return { ...view, onNavigate, onOpenCalendar, onToggleTask, onHueCommand, onSpotifyCommand };
}

it("restores Voltage's live Hue, music, calendar and task controls", async () => {
  const view = setup("voltage");
  fireEvent.click(screen.getByRole("button", { name: "Activate Evening glow" }));
  await waitFor(() => expect(view.onHueCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "proof-scene" }));
  fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));
  await waitFor(() => expect(view.onSpotifyCommand).toHaveBeenCalledWith({ kind: "pause" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(view.onToggleTask).toHaveBeenCalledWith("proof-task");
  fireEvent.click(screen.getByRole("button", { name: "Open Calendar" }));
  expect(view.onOpenCalendar).toHaveBeenCalledWith({ date: "2026-08-31" });
});

it("keeps Stillwater's original atmosphere and music controls when no photos or recipes exist", async () => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.today.photo = null; snapshot.today.recipe = null;
  const view = setup("stillwater", snapshot);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Plan tomorrow" }));
  expect(view.onOpenCalendar).toHaveBeenCalledWith({ date: "2026-09-01", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));
  await waitFor(() => expect(view.onSpotifyCommand).toHaveBeenCalledWith({ kind: "pause" }));
});

it("keeps Playhouse task completion, calendar creation and music functional", async () => {
  const view = setup("playhouse");
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(view.onToggleTask).toHaveBeenCalledWith("proof-task");
  fireEvent.click(screen.getByRole("button", { name: "Add to today" }));
  expect(view.onOpenCalendar).toHaveBeenCalledWith({ date: "2026-08-31", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Open Media for Golden Hour" }));
  expect(view.onNavigate).toHaveBeenCalledWith("media");
  expect(screen.getByRole("timer")).toHaveAccessibleName(/Current time/);
});

it.each(["voltage", "stillwater", "playhouse"])("keeps %s still mode free of video", async theme => {
  const view = setup(theme, { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, motionLevel: "still" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(view.container.querySelector(`[data-purpose-theme="${theme}"] img.purpose-scene`)).toBeTruthy();
  expect(view.container.querySelector("video")).toBeNull();
});
