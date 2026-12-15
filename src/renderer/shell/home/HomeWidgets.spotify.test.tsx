import { act, fireEvent, render, screen } from "@testing-library/react";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";

async function setup(playing = true) {
  const snapshot = structuredClone(todayProofSnapshot);
  snapshot.connections.spotify = { state: "live", updatedAt: todayProofNow.toISOString() };
  snapshot.media = { currentItem: playing ? { id: "song", title: "Home", subtitle: "Artist", durationSeconds: 240, artworkUrl: null } : null, playbackState: playing ? "playing" : "paused", progressSeconds: 60, volumePercent: 40, queuePreview: [], savedContent: [], selectedDevice: { id: null, name: "Kitchen", active: true, available: true }, devices: [], restrictions: [] };
  const layout = { ...structuredClone(defaultHomeWidgets), customized: true };
  layout.widgets = layout.widgets.map(widget => ({ ...widget, visible: widget.id === "spotify", ...(widget.id === "spotify" ? { height: 4 } : {}) }));
  const onCommand = vi.fn(async () => undefined);
  const interactions = { openRoute: vi.fn(), openSpotify: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  render(<HomeWidgets api={{ getHomeWidgets: async () => layout, saveHomeWidgets: async next => next }} visualTheme="open-house" snapshot={snapshot} model={buildTodayViewModel({ now: todayProofNow, snapshot })} interactions={interactions} onSpotifyCommand={onCommand}>{null}</HomeWidgets>);
  await screen.findByRole("button", { name: "Edit Home" });
  await act(async () => {});
  return { onCommand, interactions };
}

it("offers skip controls on Home even when the active device has no id", async () => {
  const { onCommand } = await setup();
  fireEvent.click(await screen.findByRole("button", { name: "Next Spotify" }));
  expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "next" });
});

it("offers targeted music discovery when no track is playing", async () => {
  const { interactions } = await setup(false);
  fireEvent.click(await screen.findByRole("button", { name: "Search music" }));
  fireEvent.click(screen.getByRole("button", { name: "View Spotify queue" }));
  fireEvent.click(screen.getByRole("button", { name: "Open Spotify playlists" }));
  expect(interactions.openSpotify.mock.calls).toEqual([["search"], ["queue"], ["library"]]);
});
