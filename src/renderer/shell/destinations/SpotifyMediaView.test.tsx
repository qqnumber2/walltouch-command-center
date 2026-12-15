import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type ComponentProps } from "react";
import type { SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import { SpotifyMediaView } from "./SpotifyMediaView";

const scrollIntoView = vi.fn();

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
});

afterEach(() => {
  vi.useRealTimers();
  scrollIntoView.mockReset();
});

const disconnected: SpotifyRuntimeSnapshot = {
  connection: { state: "unconfigured", clientIdConfigured: false, account: null, authorizationExpiresAt: null, message: null, updatedAt: null },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [], devices: [], shuffle: false, repeat: "off", restrictions: [], confirmedAt: "2026-09-02T12:00:00.000Z", stale: false },
  devices: [], playlists: [], search: null, commands: []
};

const live: SpotifyRuntimeSnapshot = {
  connection: { state: "connected", clientIdConfigured: true, account: { id: "owner", displayName: "Quincy" }, authorizationExpiresAt: null, message: null, updatedAt: "2026-09-02T12:00:00.000Z" },
  media: {
    currentItem: { id: "track", title: "Home", subtitle: "Artist", artworkUrl: `walltouch-media://spotify/${"a".repeat(64)}`, durationSeconds: 240, kind: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" },
    playbackState: "playing", progressSeconds: 60, volumePercent: 42, queuePreview: [],
    selectedDevice: { id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker", restricted: false, supportsVolume: true, volumePercent: 42 },
    savedContent: [], devices: [{ id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker", restricted: false, supportsVolume: true, volumePercent: 42 }],
    shuffle: false, repeat: "off", restrictions: [], confirmedAt: "2026-09-02T12:00:00.000Z", stale: false
  },
  devices: [{ id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker", restricted: false, supportsVolume: true, volumePercent: 42 }],
  playlists: [{ id: "playlist", uri: "spotify:playlist:0123456789ABCDEFGHIJKL", title: "Kitchen Mix", subtitle: "Dinner", artworkUrl: null, itemCount: 12 }],
  search: null,
  commands: []
};

function renderMedia(runtime = live, overrides: Partial<ComponentProps<typeof SpotifyMediaView>> = {}) {
  const onOpenSettings = vi.fn();
  const onCommand = vi.fn(async () => runtime);
  const onSearch = vi.fn(async () => runtime);
  const onLoadPlaylists = vi.fn(async () => runtime);
  const onSetSurface = vi.fn(async () => undefined);
  const view = render(<SpotifyMediaView runtime={runtime} onOpenSettings={onOpenSettings} onCommand={onCommand} onSearch={onSearch} onLoadPlaylists={onLoadPlaylists} onSetSurface={onSetSurface} {...overrides} />);
  return { ...view, onOpenSettings, onCommand, onSearch, onLoadPlaylists, onSetSurface };
}

describe("SpotifyMediaView", () => {
  it("keeps DJ Studio available before a Spotify account is connected", () => {
    const open = vi.fn();
    const view = renderMedia(disconnected, { onOpenDj: open });
    fireEvent.click(screen.getByRole("button", { name: "DJ Studio" }));
    expect(open).toHaveBeenCalledOnce();
    expect(view.onCommand).not.toHaveBeenCalled();
  });
  it("opens DJ Studio from Music without starting Spotify playback", () => {
    const open = vi.fn();
    const view = renderMedia(live, { onOpenDj: open });
    fireEvent.click(screen.getByRole("button", { name: "DJ Studio" }));
    expect(open).toHaveBeenCalledOnce();
    expect(view.onCommand).not.toHaveBeenCalled();
  });
  it("loads personal playlists once on entry and browses without starting playback", async () => {
    const onBrowseCollection = vi.fn(async () => live);
    const view = renderMedia(live, { autoLoadLibrary: true, onBrowseCollection });
    await waitFor(() => expect(view.onLoadPlaylists).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Open playlist: Kitchen Mix" }));
    await waitFor(() => expect(onBrowseCollection).toHaveBeenCalledWith({ uri: live.playlists[0]!.uri, offset: 0 }));
    expect(view.onCommand).not.toHaveBeenCalled();
  });
  it("filters playlist ownership without mistaking saved playlists for created playlists", () => {
    renderMedia({ ...live, playlists: [
      { ...live.playlists[0]!, ownerId: "owner" },
      { ...live.playlists[0]!, id: "other", title: "Someone else's mix", ownerId: "someone-else" }
    ] });
    fireEvent.click(screen.getByRole("button", { name: "Created by me" }));
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeVisible();
    expect(screen.queryByText("Someone else's mix")).not.toBeInTheDocument();
  });
  it("defaults to grouped search and places personal browsing before the compact player", async () => {
    const view = renderMedia();
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "home" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(view.onSearch).toHaveBeenCalledWith(expect.objectContaining({ types: ["track", "playlist", "album", "artist", "show", "episode", "audiobook"] })));
    expect(screen.getByRole("heading", { name: "Recently selected" })).toBeVisible();
    const library = screen.getByRole("heading", { name: "Your playlists" });
    expect(library.compareDocumentPosition(screen.getByText("NOW PLAYING")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("opens and focuses the requested in-app media section without issuing Spotify work", async () => {
    const searchView = renderMedia(live, { entryRequest: { id: 1, section: "search" } });
    const searchInput = screen.getByRole("textbox", { name: "Search Spotify" });
    expect(await screen.findByRole("region", { name: "Spotify search keyboard" })).toBeVisible();
    expect(searchInput).toHaveFocus();
    expect(searchInput.scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(searchView.onSearch).not.toHaveBeenCalled();
    expect(searchView.onCommand).not.toHaveBeenCalled();
    searchView.unmount();

    const queueView = renderMedia(live, { entryRequest: { id: 2, section: "queue" } });
    const queueHeading = screen.getByRole("heading", { name: "Up next" });
    await waitFor(() => expect(queueHeading).toHaveFocus());
    expect(queueHeading.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    queueView.unmount();

    const libraryView = renderMedia(live, { entryRequest: { id: 3, section: "library" } });
    const libraryHeading = screen.getByRole("heading", { name: "Your playlists" });
    await waitFor(() => expect(libraryHeading).toHaveFocus());
    expect(libraryHeading.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
    libraryView.unmount();

    renderMedia(live, { entryRequest: { id: 4, section: "devices" } });
    await screen.findByRole("heading", { name: "Choose a Spotify device" });
    expect(screen.getByRole("button", { name: "Choose device" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Choose a Spotify device" })).toBeVisible();
  }, 15_000);

  it("defers an entry request while inactive and applies it once activated", async () => {
    const view = renderMedia(live, { entryRequest: { id: 10, section: "search" }, isActive: false });
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).not.toHaveFocus();
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();

    view.rerender(<SpotifyMediaView runtime={live} onOpenSettings={vi.fn()} onCommand={vi.fn(async () => live)} onSearch={vi.fn(async () => live)} onLoadPlaylists={vi.fn(async () => live)} entryRequest={{ id: 10, section: "search" }} isActive />);
    expect(await screen.findByRole("region", { name: "Spotify search keyboard" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).toHaveFocus();
  });

  it("handles an entry id once, but applies a newer request", async () => {
    const props = { runtime: live, onOpenSettings: vi.fn(), onCommand: vi.fn(async () => live), onSearch: vi.fn(async () => live), onLoadPlaylists: vi.fn(async () => live) };
    const view = render(<SpotifyMediaView {...props} entryRequest={{ id: 20, section: "queue" }} />);
    const queueHeading = screen.getByRole("heading", { name: "Up next" });
    await waitFor(() => expect(queueHeading.scrollIntoView).toHaveBeenCalledTimes(1));

    view.rerender(<SpotifyMediaView {...props} runtime={{ ...live, media: { ...live.media, progressSeconds: 61 } }} entryRequest={{ id: 20, section: "library" }} />);
    expect(queueHeading.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Your playlists" })).not.toHaveFocus();

    view.rerender(<SpotifyMediaView {...props} entryRequest={{ id: 21, section: "library" }} />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Your playlists" })).toHaveFocus());
  });

  it("keeps read-only entry navigation inert at Spotify command boundaries", async () => {
    const cached = { ...live, connection: { ...live.connection, state: "offline" as const } };
    const view = renderMedia(cached, { entryRequest: { id: 30, section: "search" } });
    const input = screen.getByRole("textbox", { name: "Search Spotify" });
    expect(input).toBeDisabled();
    expect(input).not.toHaveFocus();
    await waitFor(() => expect(input.scrollIntoView).toHaveBeenCalledOnce());
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();
    expect(view.onSearch).not.toHaveBeenCalled();
    expect(view.onCommand).not.toHaveBeenCalled();
    expect(view.onLoadPlaylists).not.toHaveBeenCalled();
  });

  it("survives StrictMode effect replay before consuming queued search and device entries", async () => {
    const props = { runtime: live, onOpenSettings: vi.fn(), onCommand: vi.fn(async () => live), onSearch: vi.fn(async () => live), onLoadPlaylists: vi.fn(async () => live) };
    const searchView = render(<StrictMode><SpotifyMediaView {...props} entryRequest={{ id: 40, section: "search" }} /></StrictMode>);
    expect(await screen.findByRole("region", { name: "Spotify search keyboard" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).toHaveFocus();
    searchView.unmount();

    render(<StrictMode><SpotifyMediaView {...props} entryRequest={{ id: 41, section: "devices" }} /></StrictMode>);
    expect(await screen.findByRole("heading", { name: "Choose a Spotify device" })).toBeVisible();
  });

  it("dismisses stale entry panels when a newer destination takes over", async () => {
    const props = { runtime: live, onOpenSettings: vi.fn(), onCommand: vi.fn(async () => live), onSearch: vi.fn(async () => live), onLoadPlaylists: vi.fn(async () => live) };
    const view = render(<SpotifyMediaView {...props} entryRequest={{ id: 50, section: "search" }} />);
    expect(await screen.findByRole("region", { name: "Spotify search keyboard" })).toBeVisible();

    view.rerender(<SpotifyMediaView {...props} entryRequest={{ id: 51, section: "queue" }} />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Up next" })).toHaveFocus());
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();

    view.rerender(<SpotifyMediaView {...props} entryRequest={{ id: 52, section: "devices" }} />);
    expect(await screen.findByRole("heading", { name: "Choose a Spotify device" })).toBeVisible();

    view.rerender(<SpotifyMediaView {...props} entryRequest={{ id: 53, section: "search" }} />);
    expect(await screen.findByRole("region", { name: "Spotify search keyboard" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Choose a Spotify device" })).not.toBeInTheDocument();
  });

  it.each([
    ["search", "read"], ["search", "transport"],
    ["library", "read"], ["library", "transport"]
  ] as const)("keeps playback responsive during %s and preserves the other request when %s finishes", async (lane, finishFirst) => {
    let finishRead!: (runtime: SpotifyRuntimeSnapshot) => void;
    let finishCommand!: (runtime: SpotifyRuntimeSnapshot) => void;
    const onRead = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finishRead = resolve; }));
    const onCommand = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finishCommand = resolve; }));
    renderMedia(live, { onCommand, ...(lane === "search" ? { onSearch: onRead } : { onLoadPlaylists: onRead }) });
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "evening" } });
    fireEvent.click(screen.getByRole("button", { name: lane === "search" ? "Search" : "Refresh playlists" }));
    const readPendingLabel = lane === "search" ? "Searching…" : "Refreshing playlists…";
    expect(screen.getByRole("button", { name: readPendingLabel })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
    expect(screen.getByRole("slider", { name: "Volume" })).toBeEnabled();
    if (lane === "search") fireEvent.submit(screen.getByRole("textbox", { name: "Search Spotify" }).closest("form")!);
    else fireEvent.click(screen.getByRole("button", { name: readPendingLabel }));
    expect(onRead).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "pause" });
    expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
    if (finishFirst === "read") {
      await act(async () => finishRead(live));
      expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
      expect(screen.getByRole("button", { name: lane === "search" ? "Search" : "Refresh playlists" })).toBeEnabled();
      await act(async () => finishCommand(live));
    } else {
      await act(async () => finishCommand(live));
      expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
      expect(screen.getByRole("button", { name: readPendingLabel })).toBeDisabled();
      await act(async () => finishRead(live));
    }
    expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
  });

  it("lets a touch-only user enter and submit a song search without starting playback", async () => {
    const { onSearch, onCommand } = renderMedia();
    fireEvent.click(screen.getByRole("button", { name: "Show search keyboard" }));
    const keyboard = screen.getByRole("region", { name: "Spotify search keyboard" });
    for (const letter of ["a", "b", "b", "a"]) fireEvent.click(within(keyboard).getByRole("button", { name: `Type ${letter}` }));
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).toHaveValue("abba");
    expect(onSearch).not.toHaveBeenCalled();
    expect(onCommand).not.toHaveBeenCalled();
    fireEvent.click(within(keyboard).getByRole("button", { name: "Search music" }));
    await waitFor(() => expect(onSearch).toHaveBeenCalledExactlyOnceWith({ query: "abba", types: ["track", "playlist", "album", "artist", "show", "episode", "audiobook"], limit: 10, offset: 0 }));
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("opens the on-screen keyboard on a completed touch but leaves mouse typing unchanged", () => {
    renderMedia();
    const input = screen.getByRole("textbox", { name: "Search Spotify" });
    fireEvent.pointerUp(input, { pointerType: "mouse" });
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();
    const touch = new Event("pointerup", { bubbles: true });
    Object.defineProperty(touch, "pointerType", { value: "touch" });
    fireEvent(input, touch);
    expect(screen.getByRole("region", { name: "Spotify search keyboard" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Hide keyboard" }));
    expect(screen.queryByRole("region", { name: "Spotify search keyboard" })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "Hardware keyboard" } });
    expect(input).toHaveValue("Hardware keyboard");
  });

  it.each([
    ["track", "Songs"], ["album", "Albums"], ["artist", "Artists"],
    ["playlist", "Playlists"], ["show", "Podcasts"], ["episode", "Episodes"]
  ])("searches %s without selecting or controlling a playback device", async (type, label) => {
    const runtime = { ...live, devices: [], media: { ...live.media, selectedDevice: null, devices: [] } };
    const { onSearch, onCommand } = renderMedia(runtime);
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "  evening  " } });
    const category = screen.getByRole("combobox", { name: "Search category" });
    fireEvent.change(category, { target: { value: type } });
    expect(within(category).getByRole("option", { name: label })).toHaveProperty("selected", true);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(onSearch).toHaveBeenCalledExactlyOnceWith({ query: "evening", types: [type], limit: 10, offset: 0 }));
    expect(onCommand).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeDisabled();
  });

  it("shows a returned search error without mislabelling old results or disabling playback", async () => {
    const previous = { ...live, search: { query: "evening", items: [{ ...live.playlists[0]!, kind: "playlist" as const }], updatedAt: live.media.confirmedAt } };
    let finish!: (runtime: SpotifyRuntimeSnapshot) => void;
    const onSearch = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finish = resolve; }));
    renderMedia(previous, { onSearch });
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "morning" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByText(/Searching for “morning”/)).toBeVisible();
    fireEvent.submit(screen.getByRole("textbox", { name: "Search Spotify" }).closest("form")!);
    expect(onSearch).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...previous, searchError: "Spotify search could not be loaded. Try your search again." }));
    expect(screen.getByRole("alert")).toHaveTextContent(/search could not be loaded/);
    expect(screen.getByText(/1 match shown for “evening”/)).toBeVisible();
    expect(screen.queryByText(/match.*for “morning”/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Refresh playlists" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh playlists" })).toBeEnabled());
    expect(screen.getByRole("alert")).toHaveTextContent(/search could not be loaded/);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await act(async () => finish({ ...previous, searchError: null }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("identifies genuinely empty searches and retains their query independently of the draft", () => {
    renderMedia({ ...live, search: { query: "an unlikely album", items: [], updatedAt: live.media.confirmedAt, request: { query: "an unlikely album", types: ["album"], limit: 10, offset: 0 } } });
    expect(screen.getByText(/No matches for “an unlikely album”/)).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "new draft" } });
    expect(screen.getByText(/No matches for “an unlikely album”/)).toBeVisible();
    expect(screen.queryByText(/No matches for “new draft”/)).not.toBeInTheDocument();
  });

  it("opens podcast details without sending an unsupported show playback command", () => {
    const { onCommand } = renderMedia({ ...live, search: { query: "sleep", updatedAt: live.media.confirmedAt, items: [{ id: "podcast", kind: "show", uri: "spotify:show:0123456789ABCDEFGHIJKL", title: "Evening stories", subtitle: "A publisher", artworkUrl: null }] } });
    expect(screen.queryByRole("button", { name: "Play show: Evening stories" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Read podcast: Evening stories" }));
    expect(screen.getByRole("region", { name: "Details for Evening stories" })).toBeVisible();
    expect(screen.getByText(/Choose Episodes in search/)).toBeVisible();
    expect(onCommand).not.toHaveBeenCalled();
  });

  const firstPage = { ...live, playlists: Array.from({ length: 24 }, (_, index) => ({ ...live.playlists[0]!, id: `playlist-${index}`, title: `Mix ${index + 1}` })), playlistPage: { offset: 0, total: 25, nextOffset: 24, previousOffset: null } };
  const lastPage = { ...live, playlists: [{ ...live.playlists[0]!, id: "playlist-24", title: "Last Mix" }], playlistPage: { offset: 24, total: 25, nextOffset: null, previousOffset: 0 } };

  it("shows library page boundaries and passes next/previous offsets without playback", async () => {
    const view = renderMedia(firstPage);
    expect(screen.getByText("Showing playlists 1–24 of 25")).toBeVisible();
    expect(screen.getByRole("button", { name: "Previous playlists" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next playlists" }));
    await waitFor(() => expect(view.onLoadPlaylists).toHaveBeenCalledWith(24));
    view.rerender(<SpotifyMediaView runtime={lastPage} onOpenSettings={view.onOpenSettings} onCommand={view.onCommand} onSearch={view.onSearch} onLoadPlaylists={view.onLoadPlaylists} onSetSurface={view.onSetSurface} />);
    expect(screen.getByText("Showing playlists 25–25 of 25")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next playlists" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Previous playlists" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Previous playlists" }));
    await waitFor(() => expect(view.onLoadPlaylists).toHaveBeenLastCalledWith(0));
    expect(view.onCommand).not.toHaveBeenCalled();
  });

  it("prevents duplicate page requests and preserves a usable library after a page-only failure", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const onLoadPlaylists = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finish = resolve; }));
    renderMedia(firstPage, { onLoadPlaylists });
    const next = screen.getByRole("button", { name: "Next playlists" });
    fireEvent.click(next);
    fireEvent.click(next);
    expect(next).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh playlists" })).toBeDisabled();
    expect(onLoadPlaylists).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...firstPage, playlistError: "Spotify playlists are unavailable. Try again." }));
    expect(screen.getByRole("alert")).toHaveTextContent(/playlists are unavailable/);
    expect(screen.getByText("Showing playlists 1–24 of 25")).toBeVisible();
    expect(screen.getByRole("button", { name: "Play playlist: Mix 1" })).toBeEnabled();
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(onLoadPlaylists).toHaveBeenLastCalledWith(24);
    await act(async () => finish(lastPage));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps legacy cached playlists usable without claiming the full library was loaded", () => {
    renderMedia(live);
    expect(screen.getByText(/Refresh playlists to check your full library/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Next playlists" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeEnabled();
  });

  it("shows a real empty library and disables paging while the connection is offline", () => {
    const view = renderMedia({ ...live, playlists: [], playlistPage: { offset: 0, total: 0, nextOffset: null, previousOffset: null } });
    expect(screen.getByText("No playlists found in your library.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next playlists" })).toBeDisabled();
    view.rerender(<SpotifyMediaView runtime={{ ...firstPage, connection: { ...live.connection, state: "offline" } }} onOpenSettings={view.onOpenSettings} onCommand={view.onCommand} onSearch={view.onSearch} onLoadPlaylists={view.onLoadPlaylists} onSetSurface={view.onSetSurface} />);
    expect(screen.getByRole("button", { name: "Next playlists" })).toBeDisabled();
    expect(screen.getByText("Showing playlists 1–24 of 25")).toBeVisible();
  });

  it.each(["playlists", "search"] as const)("replaces failed %s artwork with an icon and permits a fresh URL for the same item", (source) => {
    const firstUrl = `walltouch-media://spotify/${"b".repeat(64)}`;
    const freshUrl = `walltouch-media://spotify/${"c".repeat(64)}`;
    const withArtwork = (artworkUrl: string): SpotifyRuntimeSnapshot => ({
      ...live,
      playlists: source === "playlists" ? [{ ...live.playlists[0]!, title: "Evening music", artworkUrl }] : [],
      search: source === "search" ? { query: "evening", updatedAt: live.media.confirmedAt, items: [{ id: "result", kind: "playlist", uri: "spotify:playlist:0123456789ABCDEFGHIJKL", title: "Evening music", subtitle: "A quiet collection", artworkUrl }] } : null
    });
    const view = renderMedia(withArtwork(firstUrl));
    const play = screen.getByRole("button", { name: "Play playlist: Evening music" });
    const firstImage = play.querySelector("img")!;
    expect(firstImage).toHaveAttribute("src", firstUrl);
    fireEvent.load(firstImage);
    expect(firstImage).toBeVisible();

    fireEvent.error(firstImage);
    expect(play.querySelector("img")).toBeNull();
    expect(play.querySelector(":scope > svg")).toBeVisible();
    expect(screen.getByRole("button", { name: "Show details for Evening music" })).toBeEnabled();
    expect(view.onCommand).not.toHaveBeenCalled();

    view.rerender(<SpotifyMediaView runtime={withArtwork(freshUrl)} onOpenSettings={view.onOpenSettings} onCommand={view.onCommand} onSearch={view.onSearch} onLoadPlaylists={view.onLoadPlaylists} onSetSurface={view.onSetSurface} />);
    const freshImage = play.querySelector("img")!;
    expect(freshImage).toHaveAttribute("src", freshUrl);
    fireEvent.load(freshImage);
    expect(freshImage).toBeVisible();
    expect(play.querySelector(":scope > svg")).toBeNull();
  });

  it.each(["playlists", "search"] as const)("allows full %s details to be read while playback is unavailable", (source) => {
    const title = "A long collection title that needs room to be read in full on a small touch display";
    const subtitle = "Music for slow evenings, shared meals, and long conversations, including the quieter songs at the end of the collection.";
    const runtime: SpotifyRuntimeSnapshot = {
      ...live,
      connection: { ...live.connection, state: "offline" },
      playlists: source === "playlists" ? [{ ...live.playlists[0]!, title, subtitle }] : [],
      search: source === "search" ? { query: "evenings", updatedAt: live.media.confirmedAt, items: [{ id: "evenings", uri: "spotify:playlist:0123456789ABCDEFGHIJKL", kind: "playlist", title, subtitle, artworkUrl: null }] } : null
    };
    const onOpenSpotify = vi.fn();
    const { onCommand, onSearch, onLoadPlaylists } = renderMedia(runtime, { onOpenSpotify });
    const list = screen.getByRole("list", { name: source === "playlists" ? "Spotify playlists" : "Spotify search results" });
    const expand = within(list).getByRole("button", { name: `Show details for ${title}` });
    expect(expand).toBeEnabled();
    expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(expand).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    expect(within(list).getByRole("button", { name: `Play playlist: ${title}` })).toBeDisabled();
    expect(within(list).queryByRole("region", { name: `Details for ${title}` })).not.toBeInTheDocument();

    fireEvent.click(expand);
    const details = within(list).getByRole("region", { name: `Details for ${title}` });
    expect(details.id).toBe(expand.getAttribute("aria-controls"));
    expect(within(details).getByRole("heading", { name: title })).toBeVisible();
    expect(within(details).getByText(subtitle)).toBeVisible();
    expect(expand).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(within(list).getByRole("button", { name: `Hide details for ${title}` }));
    expect(details).not.toBeVisible();
    expect(onCommand).not.toHaveBeenCalled();
    expect(onSearch).not.toHaveBeenCalled();
    expect(onLoadPlaylists).not.toHaveBeenCalled();
    expect(onOpenSpotify).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "track", label: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", command: { kind: "play", uris: ["spotify:track:4uLU6hMCjMI75M1A2tKUQC"] } },
    { kind: "episode", label: "episode", uri: "spotify:episode:4uLU6hMCjMI75M1A2tKUQC", command: { kind: "play", uris: ["spotify:episode:4uLU6hMCjMI75M1A2tKUQC"] } },
    { kind: "playlist", label: "playlist", uri: "spotify:playlist:0123456789ABCDEFGHIJKL", command: { kind: "play", contextUri: "spotify:playlist:0123456789ABCDEFGHIJKL" } },
    { kind: "album", label: "album", uri: "spotify:album:0123456789ABCDEFGHIJKL", command: { kind: "play", contextUri: "spotify:album:0123456789ABCDEFGHIJKL" } },
    { kind: "artist", label: "artist", uri: "spotify:artist:0123456789ABCDEFGHIJKL", command: { kind: "play", contextUri: "spotify:artist:0123456789ABCDEFGHIJKL" } }
  ] as const)("plays a $kind search result only after its explicit play action", async ({ kind, label, uri, command }) => {
    const runtime: SpotifyRuntimeSnapshot = { ...live, search: { query: "evening", updatedAt: live.media.confirmedAt, items: [{ id: "result", kind, uri, title: "Evening music", subtitle: "A quiet collection", artworkUrl: null }] } };
    const { onCommand } = renderMedia(runtime);
    fireEvent.click(screen.getByRole("button", { name: "Show details for Evening music" }));
    expect(onCommand).not.toHaveBeenCalled();
    const play = screen.getByRole("button", { name: `Play ${label}: Evening music` });
    expect(play).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    fireEvent.click(play);
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith(command));
  });

  const queueSearch: SpotifyRuntimeSnapshot = {
    ...live,
    search: {
      query: "evening", updatedAt: live.media.confirmedAt,
      items: [{ id: "queue-result", kind: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", title: "Evening music", subtitle: "Artist", artworkUrl: null }]
    }
  };
  const queuedCommand = { id: "queue-new", kind: "add-to-queue", status: "succeeded", issuedAt: live.media.confirmedAt, message: null } as const;

  it.each([
    { kind: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" },
    { kind: "episode", uri: "spotify:episode:4uLU6hMCjMI75M1A2tKUQC" }
  ] as const)("adds a $kind result to the queue without starting playback", async ({ kind, uri }) => {
    const runtime: SpotifyRuntimeSnapshot = { ...queueSearch, search: { ...queueSearch.search!, items: [{ ...queueSearch.search!.items[0]!, kind, uri }] } };
    const onCommand = vi.fn(async () => ({ ...runtime, commands: [queuedCommand] }));
    renderMedia(runtime, { onCommand });
    fireEvent.click(screen.getByRole("button", { name: "Show details for Evening music" }));
    expect(onCommand).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add to queue: Evening music" }));
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "add-to-queue", uri }));
    expect(await screen.findByText("Added to queue: Evening music")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
  });

  it("prevents repeated queue submissions while awaiting confirmation", async () => {
    let finish!: (runtime: SpotifyRuntimeSnapshot) => void;
    const onCommand = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finish = resolve; }));
    renderMedia(queueSearch, { onCommand });
    const add = screen.getByRole("button", { name: "Add to queue: Evening music" });
    act(() => { fireEvent.click(add); fireEvent.click(add); });
    expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" });
    expect(add).toBeDisabled();
    expect(screen.queryByText("Added to queue: Evening music")).not.toBeInTheDocument();
    await act(async () => finish({ ...queueSearch, commands: [queuedCommand] }));
    expect(screen.getByText("Added to queue: Evening music")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add to queue: Evening music" })).toBeEnabled();
  });

  it.each([
    { label: "previously succeeded queue command", returned: { ...queuedCommand, id: "queue-old" } },
    { label: "new pending queue command", returned: { ...queuedCommand, status: "pending" } },
    { label: "new failed queue command", returned: { ...queuedCommand, status: "failed", message: "Queue unavailable" } },
    { label: "new succeeded playback command", returned: { ...queuedCommand, kind: "play" } }
  ] as const)("does not confirm an addition from a $label", async ({ returned }) => {
    const runtime = { ...queueSearch, commands: [{ ...queuedCommand, id: "queue-old" }] };
    const onCommand = vi.fn(async () => ({ ...runtime, commands: [returned] }));
    renderMedia(runtime, { onCommand });
    fireEvent.click(screen.getByRole("button", { name: "Add to queue: Evening music" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add to queue: Evening music" })).toBeEnabled());
    expect(onCommand).toHaveBeenCalledOnce();
    expect(screen.queryByText("Added to queue: Evening music")).not.toBeInTheDocument();
  });

  it("explains a queue failure and allows the same result to be retried", async () => {
    const onCommand = vi.fn()
      .mockRejectedValueOnce(new Error("Spotify unavailable"))
      .mockResolvedValueOnce({ ...queueSearch, commands: [queuedCommand] });
    renderMedia(queueSearch, { onCommand });
    fireEvent.click(screen.getByRole("button", { name: "Add to queue: Evening music" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/queue/i);
    expect(screen.queryByText("Added to queue: Evening music")).not.toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Add to queue: Evening music" });
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    expect(await screen.findByText("Added to queue: Evening music")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onCommand).toHaveBeenCalledTimes(2);
    expect(onCommand).toHaveBeenLastCalledWith({ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" });
  });

  it.each(["play", "queue"] as const)("honors the %s restriction independently for search results", async restriction => {
    const runtime: SpotifyRuntimeSnapshot = { ...queueSearch, media: { ...queueSearch.media, restrictions: [restriction] } };
    const onCommand = vi.fn(async () => ({ ...runtime, commands: [queuedCommand] }));
    renderMedia(runtime, { onCommand });
    const play = screen.getByRole("button", { name: "Play track: Evening music" });
    const queue = screen.getByRole("button", { name: "Add to queue: Evening music" });
    const blocked = restriction === "play" ? play : queue;
    const available = restriction === "play" ? queue : play;
    expect(blocked).toBeDisabled();
    expect(available).toBeEnabled();
    fireEvent.click(blocked);
    expect(onCommand).not.toHaveBeenCalled();
    if (restriction === "play") expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeDisabled();
    fireEvent.click(available);
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith(restriction === "play"
      ? { kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }
      : { kind: "play", uris: ["spotify:track:4uLU6hMCjMI75M1A2tKUQC"] }));
  });

  it.each(["album", "playlist", "artist", "show"] as const)("does not offer an unsupported queue action for a %s", kind => {
    const runtime: SpotifyRuntimeSnapshot = { ...queueSearch, search: { ...queueSearch.search!, items: [{ ...queueSearch.search!.items[0]!, kind, uri: `spotify:${kind}:0123456789ABCDEFGHIJKL` }] } };
    const { onCommand } = renderMedia(runtime);
    const results = screen.getByRole("list", { name: "Spotify search results" });
    fireEvent.click(within(results).getByRole("button", { name: "Show details for Evening music" }));
    expect(within(results).queryByRole("button", { name: /add to queue/i })).not.toBeInTheDocument();
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("preserves repeated tracks in the queue without duplicate React keys", () => {
    const logError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      renderMedia({ ...live, media: { ...live.media, queuePreview: [live.media.currentItem!, live.media.currentItem!] } });
      const queue = screen.getByRole("region", { name: "Up next" });
      expect(within(queue).getAllByText("Home")).toHaveLength(2);
      expect(logError.mock.calls.map(call => call.map(String).join(" ")).filter(message => /same key|unique.*key/i.test(message))).toEqual([]);
    } finally {
      logError.mockRestore();
    }
  });

  it("uses the confirmed player device when discovery still reports the previous device active", () => {
    renderMedia({ ...live, media: { ...live.media, selectedDevice: { ...live.media.selectedDevice!, id: "new-speaker", name: "Living room", supportsVolume: false } } });
    expect(screen.getByText("Living room")).toBeVisible();
    expect(screen.getByRole("slider", { name: "Volume" })).toBeDisabled();
  });
  it.each([
    { label: "Playback position", confirmed: "60", draft: "90", command: { kind: "seek", positionMs: 90_000 } },
    { label: "Volume", confirmed: "42", draft: "30", command: { kind: "volume", volumePercent: 30 } }
  ])("discards a canceled $label drag without sending a control", async ({ label, confirmed, draft, command }) => {
    const { onCommand } = renderMedia({ ...live, media: { ...live.media, playbackState: "paused" } });
    const slider = screen.getByRole("slider", { name: label });
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: draft } });
    expect(slider).toHaveValue(draft);
    fireEvent.pointerCancel(slider);
    expect(slider).toHaveValue(confirmed);
    fireEvent.pointerUp(slider);
    fireEvent.blur(slider);
    expect(onCommand).not.toHaveBeenCalled();
    fireEvent.pointerDown(slider);
    fireEvent.change(slider, { target: { value: draft } });
    fireEvent.pointerUp(slider);
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith(command));
  });

  it.each(["Playback position", "Volume"])("does not send an unchanged %s on pointer release", (label) => {
    const { onCommand } = renderMedia();
    fireEvent.pointerDown(screen.getByRole("slider", { name: label }));
    fireEvent.pointerUp(screen.getByRole("slider", { name: label }));
    expect(onCommand).not.toHaveBeenCalled();
  });

  it.each([
    { label: "Playback position", value: "90", confirmed: "60" },
    { label: "Volume", value: "30", confirmed: "42" }
  ])("discards an unfinished $label adjustment on blur", ({ label, value, confirmed }) => {
    const { onCommand } = renderMedia({ ...live, media: { ...live.media, playbackState: "paused" } });
    const slider = screen.getByRole("slider", { name: label });
    fireEvent.change(slider, { target: { value } });
    fireEvent.blur(slider);
    expect(slider).toHaveValue(confirmed);
    fireEvent.keyUp(slider, { key: "ArrowRight" });
    expect(onCommand).not.toHaveBeenCalled();
  });

  it.each([
    { label: "Playback position", value: "61", command: { kind: "seek", positionMs: 61_000 } },
    { label: "Volume", value: "43", command: { kind: "volume", volumePercent: 43 } }
  ])("commits native ArrowUp adjustment for $label", async ({ label, value, command }) => {
    const { onCommand } = renderMedia();
    const slider = screen.getByRole("slider", { name: label });
    fireEvent.keyDown(slider, { key: "ArrowUp" });
    fireEvent.change(slider, { target: { value } });
    fireEvent.keyUp(slider, { key: "ArrowUp" });
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith(command));
  });

  it("shows playlist loading and prevents repeated refresh taps until it finishes", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const onLoadPlaylists = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>((resolve) => { finish = resolve; }));
    renderMedia(live, { onLoadPlaylists });
    const refresh = screen.getByRole("button", { name: "Refresh playlists" });
    fireEvent.click(refresh);
    expect(refresh).toBeDisabled();
    expect(refresh).toHaveAccessibleName(/Refreshing/);
    fireEvent.click(refresh);
    expect(onLoadPlaylists).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeEnabled();
    await act(async () => finish(live));
    expect(screen.getByRole("button", { name: "Refresh playlists" })).toBeEnabled();
  });

  it("retains playlists and offers an in-place retry after a refresh rejection", async () => {
    const onLoadPlaylists = vi.fn().mockRejectedValueOnce(new Error("IPC unavailable")).mockResolvedValue(live);
    renderMedia(live, { onLoadPlaylists });
    fireEvent.click(screen.getByRole("button", { name: "Refresh playlists" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/playlists.*try again/i);
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Refresh playlists" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(onLoadPlaylists).toHaveBeenCalledTimes(2);
  });

  it("does not submit duplicate searches even when the form is submitted before a rerender", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const onSearch = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>((resolve) => { finish = resolve; }));
    renderMedia(live, { onSearch });
    const input = screen.getByRole("textbox", { name: "Search Spotify" });
    fireEvent.change(input, { target: { value: "dinner" } });
    const form = input.closest("form")!;
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Searching/ })).toBeDisabled();
    await act(async () => finish(live));
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
  });

  it("keeps prior search results visible and unlocks retry after search fails", async () => {
    const runtime = { ...live, search: { query: "home", updatedAt: live.media.confirmedAt, items: [{ id: "result", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", kind: "track" as const, title: "Earlier result", subtitle: "Artist", artworkUrl: null }] } };
    const onSearch = vi.fn().mockRejectedValueOnce(new Error("IPC unavailable")).mockResolvedValue(runtime);
    renderMedia(runtime, { onSearch });
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "dinner" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/search.*try again/i);
    expect(screen.getByRole("button", { name: "Play track: Earlier result" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(onSearch).toHaveBeenCalledTimes(2);
  });

  it("does not claim cached playback exists after an empty-state Resume failure", async () => {
    renderMedia({ ...live, media: { ...live.media, currentItem: null, playbackState: "stopped" } }, { onCommand: async () => { throw new Error("unavailable"); } });
    fireEvent.click(screen.getByRole("button", { name: "Resume playback" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("last confirmed playback state is still shown");
  });

  it("preserves read-only cached queue and library even without a current track", () => {
    renderMedia({ ...live, connection: { ...live.connection, state: "offline" }, media: { ...live.media, currentItem: null, queuePreview: [live.media.currentItem!] } });
    expect(screen.getByRole("heading", { name: "Up next" })).toBeVisible();
    expect(screen.getByText("Home")).toBeVisible();
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeDisabled();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });

  it("shows a compact recovery state without pretending empty data is cached playback", () => {
    renderMedia({ ...disconnected, connection: { ...disconnected.connection, state: "access-denied", message: "Review app access" } });
    expect(screen.getByText("Review app access")).toBeVisible();
    expect(screen.getByRole("button", { name: "Review Spotify connection" })).toBeEnabled();
    expect(screen.getByRole("heading", { name: "No playback loaded" })).toBeVisible();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Playback controls")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Up next" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Search Spotify" })).not.toBeInTheDocument();
    expect(screen.queryByText("Last confirmed")).not.toBeInTheDocument();
  });

  it("keeps native music selection available with no current track", async () => {
    const { onCommand } = renderMedia({ ...live, media: { ...live.media, currentItem: null, playbackState: "stopped" } });
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).toBeEnabled();
    expect(screen.queryByRole("slider", { name: "Playback position" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resume playback" }));
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ kind: "play" }));
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeEnabled();
  });

  it("keeps disconnected setup inside WallTouch", () => {
    const { onOpenSettings } = renderMedia(disconnected);
    fireEvent.click(screen.getByRole("button", { name: "Set up Spotify" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it.each([true, false])("shows the actual Spotify quota error with cached playback=%s instead of onboarding", (hasPlayback) => {
    const previous = hasPlayback ? live : disconnected;
    const { onCommand, onSearch, onLoadPlaylists } = renderMedia({
      ...previous,
      connection: { ...previous.connection, state: "error", clientIdConfigured: true, message: "Spotify API quota is exhausted." }
    });
    expect(screen.getByText("Spotify API quota is exhausted.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Review Spotify connection" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Set up Spotify" })).not.toBeInTheDocument();
    if (hasPlayback) {
      expect(screen.getByRole("heading", { name: "Home" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
      expect(screen.getByRole("slider", { name: "Volume" })).toBeDisabled();
      expect(screen.getByRole("textbox", { name: "Search Spotify" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Refresh playlists" })).toBeDisabled();
    } else {
      expect(screen.getByRole("heading", { name: "No playback loaded" })).toBeVisible();
      expect(screen.queryByLabelText("Playback controls")).not.toBeInTheDocument();
    }
    expect(onCommand).not.toHaveBeenCalled();
    expect(onSearch).not.toHaveBeenCalled();
    expect(onLoadPlaylists).not.toHaveBeenCalled();
  });

  it("shows native playback and sends semantic controls", async () => {
    const { onCommand } = renderMedia();
    expect(screen.getByRole("img", { name: "Home artwork" })).toHaveAttribute("src", expect.stringMatching(/^walltouch-media:\/\/spotify\//));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).not.toBeDisabled());
    expect(onCommand).toHaveBeenNthCalledWith(1, { kind: "pause" });
    expect(onCommand).toHaveBeenNthCalledWith(2, { kind: "next" });
  });

  it("honors restrictions and exposes 72px frequent controls", () => {
    renderMedia({ ...live, media: { ...live.media, restrictions: ["skip-next", "volume"] } });
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("slider", { name: "Volume" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pause" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    expect(screen.getByRole("slider", { name: "Playback position" })).toHaveStyle({ minHeight: "72px" });
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveStyle({ minHeight: "72px" });
  });

  it("requires an active device before transport and opens the chooser from the header", () => {
    const available = {
      ...live,
      media: { ...live.media, selectedDevice: null, devices: live.devices.map((device) => ({ ...device, active: false })) },
      devices: live.devices.map((device) => ({ ...device, active: false }))
    };
    const { onCommand } = renderMedia(available);

    expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
    const chooser = screen.getByRole("button", { name: "Choose device" });
    expect(chooser).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(chooser);
    expect(chooser).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Choose a Spotify device" })).toBeVisible();
    expect(screen.getByRole("button", { name: /^Kitchenspeaker/ })).not.toBeDisabled();
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("restores confirmed seek and volume after a failed command", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(live.media.confirmedAt));
    const onCommand = vi.fn(async () => { throw new Error("offline"); });
    renderMedia(live, { onCommand });

    const seek = screen.getByRole("slider", { name: "Playback position" });
    fireEvent.change(seek, { target: { value: "90" } });
    fireEvent.pointerUp(seek);
    await screen.findByRole("alert");
    expect(seek).toHaveValue("60");

    const volume = screen.getByRole("slider", { name: "Volume" });
    fireEvent.change(volume, { target: { value: "30" } });
    fireEvent.pointerUp(volume);
    await waitFor(() => expect(onCommand).toHaveBeenCalledTimes(2));
    expect(volume).toHaveValue("42");
  });

  it("interpolates confirmed progress only while live playback is playing", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(live.media.confirmedAt));
    const { rerender } = renderMedia(live);
    const seek = screen.getByRole("slider", { name: "Playback position" });

    act(() => vi.advanceTimersByTime(2_000));
    expect(seek).toHaveValue("62");

    rerender(<SpotifyMediaView runtime={{ ...live, media: { ...live.media, playbackState: "paused" } }} onOpenSettings={vi.fn()} onCommand={vi.fn(async () => live)} onSearch={vi.fn(async () => live)} onLoadPlaylists={vi.fn(async () => live)} onSetSurface={vi.fn()} />);
    act(() => vi.advanceTimersByTime(2_000));
    expect(seek).toHaveValue("60");
  });

  it.each(["offline", "premium-required", "access-denied"] as const)("keeps cached %s content wholly read-only", (state) => {
    const cached = {
      ...live,
      connection: { ...live.connection, state, message: "Cached playback" },
      search: { query: "home", updatedAt: live.media.confirmedAt, items: [{ id: "result", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", kind: "track" as const, title: "Home", subtitle: "Artist", artworkUrl: null }] }
    };
    const { onCommand, onSearch, onLoadPlaylists } = renderMedia(cached);

    expect(screen.getByText("Cached playback")).toBeVisible();
    expect(screen.getByRole("button", { name: "Review Spotify connection" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Pause" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Choose device" }));
    expect(screen.getByRole("button", { name: /^Kitchenspeaker/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh playlists" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Search Spotify" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play track: Home" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add to queue: Home" })).toBeDisabled();
    expect(onCommand).not.toHaveBeenCalled();
    expect(onSearch).not.toHaveBeenCalled();
    expect(onLoadPlaylists).not.toHaveBeenCalled();
  });

  it("commits seek, volume, playlist, device, and bounded search without opening Spotify", async () => {
    const { onCommand, onSearch } = renderMedia();
    fireEvent.change(screen.getByRole("slider", { name: "Playback position" }), { target: { value: "90" } });
    fireEvent.pointerUp(screen.getByRole("slider", { name: "Playback position" }));
    await waitFor(() => expect(screen.getByRole("slider", { name: "Volume" })).not.toBeDisabled());
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "30" } });
    fireEvent.pointerUp(screen.getByRole("slider", { name: "Volume" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Play playlist: Kitchen Mix" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search Spotify" }), { target: { value: "dinner" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Search" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(onCommand).toHaveBeenCalledWith({ kind: "seek", positionMs: 90_000 });
    expect(onCommand).toHaveBeenCalledWith({ kind: "volume", volumePercent: 30 });
    expect(onCommand).toHaveBeenCalledWith({ kind: "play", contextUri: "spotify:playlist:0123456789ABCDEFGHIJKL" });
    await waitFor(() => expect(onSearch).toHaveBeenCalledWith({ query: "dinner", types: ["track", "playlist", "album", "artist", "show", "episode", "audiobook"], limit: 10, offset: 0 }));
    expect(screen.queryByRole("button", { name: /Open in Spotify/ })).not.toBeInTheDocument();
  });

  it("sets media visibility and stops polling when removed", () => {
    const { unmount, onSetSurface } = renderMedia();
    expect(onSetSurface).toHaveBeenCalledWith("media");
    unmount();
    expect(onSetSurface).toHaveBeenLastCalledWith("hidden");
  });

  it("opens Spotify only from the explicit secondary action", () => {
    const onOpenSpotify = vi.fn(async () => undefined);
    renderMedia(live, { onOpenSpotify });

    expect(onOpenSpotify).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open in Spotify" }));
    expect(onOpenSpotify).toHaveBeenCalledOnce();
  });
});


