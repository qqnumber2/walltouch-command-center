import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { WallTouchSnapshot } from "../../../../../shared/contracts";
import { teardownPhysicalContactCoordinator } from "../../../../shared/interaction/physicalContactCoordinator";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayMotionState } from "../../todayMotionState";
import { orbitalTodayComposition } from "./ConceptTodayComposition";
import { ConceptRuntimeContext } from "./ConceptRuntimeContext";

afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); });
function setup(snapshot: WallTouchSnapshot = structuredClone(todayProofSnapshot), commands: { spotify?: () => Promise<void>; hue?: () => Promise<void> } = {}) {
  const spotify = vi.fn(commands.spotify ?? (async () => {})); const hue = vi.fn(commands.hue ?? (async () => {}));
  const Component = orbitalTodayComposition.Component;
  const model = buildTodayViewModel({ now: todayProofNow, snapshot });
  const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const motion = todayMotionState({ weather: null, spotify: { hasCurrentItem: true, playbackState: "playing" }, refresh: "idle", suppressed: true });
  render(<ConceptRuntimeContext.Provider value={{ now: todayProofNow, snapshot, onSpotifyCommand: spotify, onHueCommand: hue, suspended: true }}><Component model={model} interactions={interactions} motion={motion} /></ConceptRuntimeContext.Provider>);
  return { spotify, hue };
}

it.each([["skip-next", "Next Spotify track"], ["skip-previous", "Previous Spotify track"]] as const)("honors the Spotify %s restriction", (restriction, button) => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.media.restrictions = [restriction]; const commands = setup(snapshot);
  expect(screen.getByRole("button", { name: button })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: button })); expect(commands.spotify).not.toHaveBeenCalled();
});

it("disables transport for a restricted active Spotify device", () => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.media.selectedDevice!.restricted = true; setup(snapshot);
  expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
});

it("disables volume when the active Spotify device cannot change volume", () => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.media.selectedDevice!.supportsVolume = false; setup(snapshot);
  expect(screen.getByRole("slider", { name: "Spotify volume" })).toBeDisabled();
});

it("serializes Spotify commands and displays a retryable failure without optimistic playback", async () => {
  let reject!: (error: Error) => void;
  const commands = setup(undefined, { spotify: () => new Promise<void>((_resolve, fail) => { reject = fail; }) });
  const play = screen.getByRole("button", { name: "Pause Spotify" }); fireEvent.click(play); fireEvent.click(play);
  expect(commands.spotify).toHaveBeenCalledTimes(1); expect(play).toBeDisabled();
  expect(screen.getByText("Waiting for Spotify…")).toBeInTheDocument();
  await act(async () => reject(new Error("offline")));
  expect(screen.getByRole("alert")).toHaveTextContent("Spotify did not confirm");
  expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeEnabled();
});

it("commits room brightness once and restores confirmed brightness after failure", async () => {
  let reject!: (error: Error) => void;
  const snapshot = structuredClone(todayProofSnapshot); snapshot.smartHome.rooms[0].groupedLightId = "grouped-proof-room";
  const commands = setup(snapshot, { hue: () => new Promise<void>((_resolve, fail) => { reject = fail; }) });
  const brightness = screen.getByRole("slider", { name: "Room brightness" });
  fireEvent.change(brightness, { target: { value: "81" } }); expect(commands.hue).not.toHaveBeenCalled();
  fireEvent.pointerUp(brightness); fireEvent.pointerUp(brightness);
  expect(commands.hue).toHaveBeenCalledExactlyOnceWith({ kind: "set-group", groupId: "proof-room", brightnessPercent: 81 });
  expect(brightness).toBeDisabled(); await act(async () => reject(new Error("offline")));
  await waitFor(() => expect(brightness).toHaveValue("64")); expect(screen.getByRole("alert")).toHaveTextContent("Hue did not confirm");
});

it("disables group brightness when Hue has no grouped-light endpoint", () => {
  const commands = setup();
  expect(screen.getByRole("slider", { name: "Room brightness" })).toBeDisabled();
  expect(commands.hue).not.toHaveBeenCalled();
});

it("restores confirmed brightness when a touch drag is cancelled", () => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.smartHome.rooms[0].groupedLightId = "grouped-proof-room";
  const commands = setup(snapshot); const brightness = screen.getByRole("slider", { name: "Room brightness" });
  fireEvent.pointerDown(brightness); fireEvent.change(brightness, { target: { value: "81" } }); fireEvent.pointerCancel(brightness);
  expect(commands.hue).not.toHaveBeenCalled(); expect(brightness).toHaveValue("64");
});

it("restores confirmed Spotify volume when a touch drag is cancelled", () => {
  const commands = setup(); const volume = screen.getByRole("slider", { name: "Spotify volume" });
  fireEvent.pointerDown(volume); fireEvent.change(volume, { target: { value: "81" } }); fireEvent.pointerCancel(volume);
  expect(commands.spotify).not.toHaveBeenCalled(); expect(volume).toHaveValue("35");
});
