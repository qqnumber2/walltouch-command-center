import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import { SpotifyDjPanel, appendSetTrack } from "./SpotifyDjPanel";

const firstUri = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
const secondUri = "spotify:track:0123456789ABCDEFGHIJKL";
const device = { id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker" as const, restricted: false, supportsVolume: true, volumePercent: 42 };
const runtime: SpotifyRuntimeSnapshot = {
  connection: { state: "connected", clientIdConfigured: true, account: { id: "owner", displayName: "Owner" }, authorizationExpiresAt: null, message: null, updatedAt: "2026-09-02T12:00:00.000Z" },
  media: { currentItem: { id: "one", title: "First", subtitle: "Artist A", artworkUrl: null, durationSeconds: 200, kind: "track", uri: firstUri }, playbackState: "playing", progressSeconds: 4, volumePercent: 42, queuePreview: [], selectedDevice: device, savedContent: [], devices: [device], shuffle: false, repeat: "off", restrictions: [], confirmedAt: "2026-09-02T12:00:00.000Z", stale: false },
  devices: [device], playlists: [], search: { query: "songs", updatedAt: "2026-09-02T12:00:00.000Z", items: [
    { id: "one", uri: firstUri, kind: "track", title: "First", subtitle: "Artist A", artworkUrl: null },
    { id: "two", uri: secondUri, kind: "track", title: "Second", subtitle: "Artist B", artworkUrl: null }
  ] }, commands: []
};

function setup(overrides: Partial<SpotifyRuntimeSnapshot> = {}, advanced = false, onCommand = vi.fn(async () => runtime)) {
  const current = { ...runtime, ...overrides };
  const mediaProps = { runtime: current, onOpenSettings: vi.fn(), onCommand, onSearch: vi.fn(async () => current), onLoadPlaylists: vi.fn(async () => current) };
  const view = render(<SpotifyDjPanel advanced={advanced} mediaProps={mediaProps} />);
  return { ...view, onCommand, mediaProps };
}

function planner() { return screen.getByRole("region", { name: "Spotify set planner" }); }

describe("SpotifyDjPanel", () => {
  it("keeps a unique session set list and reorders tracks without changing Spotify playback", () => {
    const { onCommand } = setup();
    const set = planner();
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    fireEvent.click(within(set).getByRole("button", { name: "Add Second to set" }));
    expect(within(set).getAllByRole("listitem").map(item => item.querySelector("strong")?.textContent)).toEqual(["First", "Second"]);
    fireEvent.click(within(set).getByRole("button", { name: "Move Second up" }));
    expect(within(set).getAllByRole("listitem").map(item => item.querySelector("strong")?.textContent)).toEqual(["Second", "First"]);
    fireEvent.click(within(set).getByRole("button", { name: "Remove First from set" }));
    expect(within(set).getAllByRole("listitem").map(item => item.querySelector("strong")?.textContent)).toEqual(["Second"]);
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("keeps advanced notes with their track when reordered and clears them on remount", () => {
    const view = setup({}, true);
    const set = planner();
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    fireEvent.click(within(set).getByRole("button", { name: "Add Second to set" }));
    fireEvent.change(within(set).getByRole("textbox", { name: "Transition note for Second" }), { target: { value: "Wait for chorus" } });
    fireEvent.click(within(set).getByRole("button", { name: "Move Second up" }));
    expect(within(within(set).getAllByRole("listitem")[0]!).getByRole("textbox", { name: "Transition note for Second" })).toHaveValue("Wait for chorus");
    view.unmount();
    setup({}, true);
    expect(within(planner()).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("does not claim a queued track when Spotify rejects it, and blocks duplicate pending requests", async () => {
    let reject!: (reason: Error) => void;
    const onCommand = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>((_resolve, fail) => { reject = fail; }));
    setup({}, false, onCommand);
    const set = planner();
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    const queue = within(set).getByRole("button", { name: "Queue First" });
    fireEvent.click(queue);
    fireEvent.click(queue);
    expect(onCommand).toHaveBeenCalledTimes(1);
    reject(new Error("not confirmed"));
    expect(await within(set).findByRole("alert")).toHaveTextContent(/did not confirm/i);
    expect(within(set).queryByText(/Added to Spotify queue/i)).not.toBeInTheDocument();
  });

  it("disables queue when Spotify has no writable active device", () => {
    setup({ media: { ...runtime.media, selectedDevice: null }, devices: [] });
    const set = planner();
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    expect(within(set).getByRole("button", { name: "Queue First" })).toBeDisabled();
  });

  it("reports success only when a new succeeded queue command is returned", async () => {
    const onCommand = vi.fn(async () => ({ ...runtime, commands: [{ id: "new", kind: "add-to-queue" as const, status: "succeeded" as const, issuedAt: "2026-09-02T12:00:01.000Z", message: null }] }));
    setup({}, false, onCommand);
    const set = planner();
    fireEvent.click(within(set).getByRole("button", { name: "Add First to set" }));
    fireEvent.click(within(set).getByRole("button", { name: "Queue First" }));
    await waitFor(() => expect(within(set).getByRole("status")).toHaveTextContent("Added First to Spotify queue"));
  });

  it("blocks queue on stale playback or an unavailable device", () => {
    const current = { ...runtime, media: { ...runtime.media, stale: true } };
    const view = setup({ media: current.media });
    fireEvent.click(within(planner()).getByRole("button", { name: "Add First to set" }));
    expect(within(planner()).getByRole("button", { name: "Queue First" })).toBeDisabled();
    view.rerender(<SpotifyDjPanel advanced={false} mediaProps={{ ...view.mediaProps, runtime: { ...runtime, media: { ...runtime.media, selectedDevice: { ...device, available: false } } } }} />);
    expect(within(planner()).getByRole("button", { name: "Queue First" })).toBeDisabled();
  });

  it("clears the session set when the account disconnects", () => {
    const view = setup();
    fireEvent.click(within(planner()).getByRole("button", { name: "Add First to set" }));
    view.rerender(<SpotifyDjPanel advanced={false} mediaProps={{ ...view.mediaProps, runtime: { ...runtime, connection: { ...runtime.connection, state: "needs-action", account: null } } }} />);
    expect(within(planner()).queryAllByRole("listitem")).toHaveLength(0);
    expect(within(planner()).queryByRole("button", { name: "Add First to set" })).not.toBeInTheDocument();
  });

  it("holds at 100 songs across changing search results", () => {
    const tracks = Array.from({ length: 100 }, (_, index) => ({ uri: `spotify:track:${String(index).padStart(22, "0")}`, title: `Song ${index}`, subtitle: "Artist", note: "" }));
    expect(appendSetTrack(tracks, { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", title: "Extra", subtitle: "Artist", note: "" })).toHaveLength(100);
    expect(appendSetTrack(tracks.slice(0, 99), tracks[99]!)).toHaveLength(100);
  });

  it("opens the selected track through the supplied content capability and reports launch failure", async () => {
    const onOpenContent = vi.fn(async () => { throw new Error("launch blocked"); });
    const view = setup();
    view.rerender(<SpotifyDjPanel advanced={false} mediaProps={{ ...view.mediaProps, onOpenContent }} />);
    fireEvent.click(within(planner()).getByRole("button", { name: "Add First to set" }));
    fireEvent.click(within(planner()).getByRole("button", { name: "Open First in Spotify" }));
    expect(onOpenContent).toHaveBeenCalledExactlyOnceWith(firstUri);
    expect(await within(planner()).findByRole("alert")).toHaveTextContent(/could not open/i);
  });
});
