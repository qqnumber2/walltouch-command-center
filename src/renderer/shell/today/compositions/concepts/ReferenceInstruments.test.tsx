import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { WallTouchSnapshot } from "../../../../../shared/contracts";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { ConceptLighting, ConceptMedia } from "./ConceptTodayComposition";
import { ConceptRuntimeContext } from "./ConceptRuntimeContext";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function setup(instrument: "native" | "voltage" | "playhouse" = "native") {
  const snapshot = structuredClone(todayProofSnapshot);
  snapshot.smartHome.rooms[0].groupedLightId = "grouped-a";
  snapshot.smartHome.rooms.push({ id: "room-b", name: "Bedroom", groupedLightId: "grouped-b", lightIds: ["proof-light"], brightnessPercent: 32 });
  const hue = vi.fn(async () => {}), spotify = vi.fn(async () => {});
  const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const content = (current: WallTouchSnapshot) => <ConceptRuntimeContext.Provider value={{ snapshot: current, now: todayProofNow, onHueCommand: hue, onSpotifyCommand: spotify, suspended: true }}>
    <ConceptLighting interactions={interactions} referenceInstrument={instrument === "voltage" ? "voltage" : undefined} />
    <ConceptMedia theme="orbital" interactions={interactions} referenceInstrument={instrument === "playhouse" ? "playhouse" : "stillwater"} />
  </ConceptRuntimeContext.Provider>;
  const view = render(content(snapshot));
  return { snapshot, hue, spotify, rerender: (next: WallTouchSnapshot) => view.rerender(content(next)) };
}

const rangeKeys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"];
it("offers the remaining room scenes and mood presets from Home without changing lights on open", async () => {
  const { snapshot, rerender, hue } = setup();
  const next = structuredClone(snapshot);
  next.smartHome.scenes = Array.from({ length: 7 }, (_, index) => ({ id: `scene-${index}`, name: `Scene ${index}`, roomId: index === 6 ? "room-b" : "proof-room" }));
  rerender(next);
  fireEvent.click(screen.getByRole("button", { name: "More lighting moods" }));
  const picker = screen.getByRole("dialog", { name: "Lighting moods" });
  expect(picker).toBeVisible();
  expect(screen.getByRole("button", { name: "Use Scene 5" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Use Scene 6" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Sunset" })).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Mood room or zone" })).toHaveValue("proof-room");
  expect(hue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use Scene 5" }));
  await waitFor(() => expect(hue).toHaveBeenCalledExactlyOnceWith({ kind: "activate-scene", sceneId: "scene-5" }));
});
it("applies a Home mood to the selected room as one group command", async () => {
  const { hue } = setup();
  fireEvent.click(screen.getByRole("button", { name: "More lighting moods" }));
  fireEvent.click(screen.getByRole("button", { name: "Relax" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await waitFor(() => expect(hue).toHaveBeenCalledWith(expect.objectContaining({ kind: "set-group", groupId: "proof-room", brightnessPercent: 40 })));
  expect(hue).toHaveBeenCalledOnce();
});
it("keeps Home moods read-only while Hue is offline", () => {
  const { snapshot, rerender, hue } = setup();
  const next = structuredClone(snapshot);
  next.connections.hue.state = "offline";
  rerender(next);
  fireEvent.click(screen.getByRole("button", { name: "More lighting moods" }));
  expect(screen.getByRole("button", { name: "Apply mood" })).toBeDisabled();
  expect(hue).not.toHaveBeenCalled();
});
it("shows scene failures inside the chooser and restores focus on close", async () => {
  const { snapshot, rerender, hue } = setup();
  const next = structuredClone(snapshot);
  next.smartHome.scenes = [{ id: "scene-fail", name: "Reading", roomId: "proof-room" }];
  rerender(next);
  hue.mockRejectedValueOnce(new Error("offline"));
  const opener = screen.getByRole("button", { name: "More lighting moods" });
  opener.focus(); fireEvent.click(opener);
  fireEvent.click(screen.getByRole("button", { name: "Use Reading" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Hue did not confirm"));
  fireEvent.click(screen.getByRole("button", { name: "Close lighting moods" }));
  expect(screen.queryByRole("dialog", { name: "Lighting moods" })).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});
it.each(rangeKeys)("commits native Hue brightness after %s", async key => {
  const { hue } = setup();
  const range = screen.getByRole("slider", { name: "Room brightness" });
  fireEvent.change(range, { target: { value: "72" } });
  fireEvent.keyUp(range, { key });
  await waitFor(() => expect(hue).toHaveBeenCalledExactlyOnceWith({ kind: "set-group", groupId: "proof-room", brightnessPercent: 72 }));
});

it.each(rangeKeys)("commits native Spotify volume after %s", async key => {
  const { spotify } = setup();
  const range = screen.getByRole("slider", { name: "Spotify volume" });
  fireEvent.change(range, { target: { value: "72" } });
  fireEvent.keyUp(range, { key });
  await waitFor(() => expect(spotify).toHaveBeenCalledExactlyOnceWith({ kind: "volume", volumePercent: 72 }));
});

function startDialDrag(range: HTMLElement, pointerId: number) {
  // jsdom has no layout or native pointer capture; supply only those browser boundaries.
  vi.spyOn(range, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
  Object.defineProperties(range, {
    setPointerCapture: { configurable: true, value: () => {} },
    hasPointerCapture: { configurable: true, value: () => true },
    releasePointerCapture: { configurable: true, value: () => {} }
  });
  fireEvent.pointerDown(range, { button: 0, pointerId, clientX: 200, clientY: 100 });
}

it("cancels Voltage's captured gesture when the room selection changes and clears its draft", () => {
  const { hue } = setup("voltage");
  const original = screen.getByRole("slider", { name: "Room brightness" });
  startDialDrag(original, 7);
  expect(original).toHaveValue("84");
  fireEvent.change(screen.getByRole("combobox", { name: "Lighting room" }), { target: { value: "room-b" } });
  fireEvent.pointerUp(original, { pointerId: 7 });
  fireEvent.pointerUp(screen.getByRole("slider", { name: "Room brightness" }), { pointerId: 7 });
  expect(hue).not.toHaveBeenCalled();
  expect(screen.getByRole("slider", { name: "Room brightness" })).toHaveValue("32");
  fireEvent.change(screen.getByRole("combobox", { name: "Lighting room" }), { target: { value: "proof-room" } });
  expect(screen.getByRole("slider", { name: "Room brightness" })).toHaveValue("64");
});

it("cancels Voltage's captured gesture when a snapshot replaces its fallback room", () => {
  const { snapshot, rerender, hue } = setup("voltage");
  const original = screen.getByRole("slider", { name: "Room brightness" });
  startDialDrag(original, 8);
  expect(original).toHaveValue("84");
  const next = structuredClone(snapshot);
  next.smartHome.rooms.shift();
  rerender(next);
  fireEvent.pointerUp(original, { pointerId: 8 });
  fireEvent.pointerUp(screen.getByRole("slider", { name: "Room brightness" }), { pointerId: 8 });
  expect(hue).not.toHaveBeenCalled();
  expect(screen.getByRole("slider", { name: "Room brightness" })).toHaveValue("32");
  rerender(snapshot);
  expect(screen.getByRole("slider", { name: "Room brightness" })).toHaveValue("64");
});

it("discards Playhouse's volume draft and captured gesture when the active device changes", () => {
  const { snapshot, rerender, spotify } = setup("playhouse");
  const original = screen.getByRole("slider", { name: "Spotify volume" });
  startDialDrag(original, 9);
  expect(original).toHaveValue("83");
  const next = structuredClone(snapshot);
  next.media.selectedDevice = { id: "device-b", name: "Bedroom speaker", active: true, available: true };
  next.media.volumePercent = 18;
  rerender(next);
  fireEvent.pointerUp(original, { pointerId: 9 });
  fireEvent.pointerUp(screen.getByRole("slider", { name: "Spotify volume" }), { pointerId: 9 });
  expect(spotify).not.toHaveBeenCalled();
  expect(screen.getByRole("slider", { name: "Spotify volume" })).toHaveValue("18");
  rerender(snapshot);
  expect(screen.getByRole("slider", { name: "Spotify volume" })).toHaveValue("35");
});
