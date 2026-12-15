import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { teardownPhysicalContactCoordinator } from "../../../../shared/interaction/physicalContactCoordinator";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayMotionState } from "../../todayMotionState";
import { ConceptRuntimeContext } from "./ConceptRuntimeContext";
import { StillwaterReferenceBody } from "./StillwaterReferenceBody";

afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); });

// Catches replacing the approved live tasks/atmosphere/music with decorative content.
it("lets Stillwater complete a real task and control the connected room and music", async () => {
  const snapshot = structuredClone(todayProofSnapshot);
  snapshot.smartHome.rooms[0].groupedLightId = "grouped-proof-room";
  const hue = vi.fn(async () => {}), spotify = vi.fn(async () => {});
  const interactions = { openRoute: vi.fn(), openCalendar: vi.fn(), openTasks: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const model = buildTodayViewModel({ now: todayProofNow, snapshot });
  const motion = todayMotionState({ weather: null, spotify: { hasCurrentItem: true, playbackState: "playing" }, refresh: "idle", suppressed: true });
  render(<ConceptRuntimeContext.Provider value={{ now: todayProofNow, snapshot, onHueCommand: hue, onSpotifyCommand: spotify, suspended: true }}>
    <StillwaterReferenceBody model={model} interactions={interactions} motion={motion} />
  </ConceptRuntimeContext.Provider>);
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(interactions.toggleTask).toHaveBeenCalledWith("proof-task");
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  expect(interactions.openTasks).toHaveBeenCalledWith("tasks");
  fireEvent.click(screen.getByRole("button", { name: "Open calendar item Dinner with family" }));
  expect(interactions.selectCalendarItem).toHaveBeenCalledWith("proof-agenda-two");
  fireEvent.click(screen.getByRole("button", { name: "Plan tomorrow" }));
  expect(interactions.openCalendar).toHaveBeenCalledWith({ date: "2026-09-01", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Activate Evening glow" }));
  await waitFor(() => expect(hue).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "proof-scene" }));
  const brightness = screen.getByRole("slider", { name: "Room brightness" });
  await waitFor(() => expect(brightness).toBeEnabled());
  fireEvent.change(brightness, { target: { value: "65" } });
  fireEvent.pointerUp(brightness);
  await waitFor(() => expect(hue).toHaveBeenCalledWith({ kind: "set-group", groupId: "proof-room", brightnessPercent: 65 }));
  fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));
  await waitFor(() => expect(spotify).toHaveBeenCalledWith({ kind: "pause" }));
  const volume = screen.getByRole("slider", { name: "Spotify volume" });
  await waitFor(() => expect(volume).toBeEnabled());
  fireEvent.change(volume, { target: { value: "42" } });
  fireEvent.pointerUp(volume);
  await waitFor(() => expect(spotify).toHaveBeenCalledWith({ kind: "volume", volumePercent: 42 }));
  expect(screen.getByRole("progressbar", { name: "Playback progress" })).toHaveAttribute("value", "60");
});
