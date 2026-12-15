import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayCanvas } from "../../TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { defaultHomeWidgets } from "../../../../../shared/homeWidgets";
import type { WallTouchSnapshot } from "../../../../../shared/contracts";

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

function setup(theme: "solstice" | "orbital" | "studio", snapshot: WallTouchSnapshot = todayProofSnapshot) {
  const onNavigate = vi.fn();
  const onOpenCalendar = vi.fn();
  const onSelectCalendarItem = vi.fn();
  const onToggleTask = vi.fn();
  const onHueCommand = vi.fn(async () => {});
  const onSpotifyCommand = vi.fn(async () => {});
  const view = render(<TodayCanvas visualTheme={theme} now={todayProofNow} snapshot={snapshot}
    onNavigate={onNavigate} onOpenCalendar={onOpenCalendar} onSelectCalendarItem={onSelectCalendarItem}
    onToggleTask={onToggleTask} onSelectHeadline={vi.fn()} onHueCommand={onHueCommand} onSpotifyCommand={onSpotifyCommand} />);
  return { ...view, onNavigate, onOpenCalendar, onSelectCalendarItem, onToggleTask, onHueCommand, onSpotifyCommand };
}

it.each(["solstice", "orbital", "studio"] as const)("renders the authored %s scene without discarding an older theme's custom layout", async theme => {
  localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, customized: true }));
  const view = setup(theme);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(view.container.querySelector(`[data-concept-theme="${theme}"]`)).toBeVisible();
  expect(view.container.querySelector(`[data-concept-clock="${theme}"]`)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("walltouch-home-widgets")!).customized).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(view.onToggleTask).toHaveBeenCalledWith("proof-task");
});

it("opens Solstice's real event and starts a new event on the visible day", async () => {
  const view = setup("solstice");
  fireEvent.click(screen.getByRole("button", { name: /Open calendar item Morning design review/i }));
  expect(view.onSelectCalendarItem).toHaveBeenCalledWith("proof-agenda-one");
  fireEvent.click(screen.getByRole("button", { name: "Add to today" }));
  expect(view.onOpenCalendar).toHaveBeenCalledWith({ date: "2026-08-31", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Open Weather widget" }));
  expect(screen.getByRole("dialog", { name: "Weather details" })).toBeVisible();
});

it("uses actual Hue scene IDs, group IDs and Spotify commands in Orbital", async () => {
  const view = setup("orbital");
  fireEvent.click(screen.getByRole("button", { name: "Activate Evening glow" }));
  await waitFor(() => expect(view.onHueCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "proof-scene" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "All lights off" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "All lights off" }));
  await waitFor(() => expect(view.onHueCommand).toHaveBeenCalledWith({ kind: "all-off" }));
  fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));
  await waitFor(() => expect(view.onSpotifyCommand).toHaveBeenCalledWith({ kind: "pause" }));
  expect(view.onNavigate).not.toHaveBeenCalled();
});

it("shows connection/setup state instead of issuing commands against disconnected services", () => {
  const snapshot = { ...todayProofSnapshot, connections: { ...todayProofSnapshot.connections,
    hue: { state: "disconnected" as const, updatedAt: null }, spotify: { state: "disconnected" as const, updatedAt: null } } };
  const view = setup("orbital", snapshot);
  expect(screen.getByRole("button", { name: "All lights off" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Connect Hue" }));
  expect(view.onNavigate).toHaveBeenCalledWith("settings");
  expect(view.onHueCommand).not.toHaveBeenCalled();
});
