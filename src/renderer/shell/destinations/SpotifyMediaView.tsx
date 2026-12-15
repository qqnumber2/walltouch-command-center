import {
  ChevronDown,
  Disc3,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Keyboard,
  ListMusic,
  ListPlus,
  MonitorSpeaker,
  Pause,
  Play,
  Repeat2,
  Search,
  Shuffle,
  Volume2
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type JSX } from "react";
import type {
  SpotifyCommand,
  SpotifyRuntimeSnapshot,
  SpotifySearchItem,
  SpotifySearchRequest,
  SpotifySurface,
  SpotifyCollectionRequest
} from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { useSpotifyProgress } from "../useSpotifyProgress";
import { SpotifySearchKeyboard } from "./SpotifySearchKeyboard";
import "./spotify-media.css";

const targetStyle = { minHeight: "72px", minWidth: "72px", touchAction: "manipulation" } as const;
const sliderStyle = { minHeight: "72px", touchAction: "pan-y" } as const;
const rangeKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);
const searchCategories: Record<SpotifySearchItem["kind"], string> = {
  track: "Songs", playlist: "Playlists", album: "Albums", artist: "Artists", show: "Podcasts", episode: "Episodes", audiobook: "Audiobooks"
};
type ActionLane = "transport" | "search" | "library" | "collection";
interface PendingAction { readonly kind: string; readonly token: symbol }
type PendingActions = Partial<Record<ActionLane, PendingAction>>;

export interface SpotifyMediaEntryRequest {
  readonly id: number;
  readonly section: "search" | "queue" | "library" | "devices";
}

export interface SpotifyMediaViewProps {
  readonly onOpenDj?: () => void;
  readonly autoLoadLibrary?: boolean;
  readonly onBrowseCollection?: (request: SpotifyCollectionRequest) => Promise<SpotifyRuntimeSnapshot>;
  readonly runtime: SpotifyRuntimeSnapshot;
  readonly onOpenSettings: () => void;
  readonly onCommand: (command: SpotifyCommand) => Promise<SpotifyRuntimeSnapshot>;
  readonly onSearch: (request: SpotifySearchRequest) => Promise<SpotifyRuntimeSnapshot>;
  readonly onLoadPlaylists: (offset?: number) => Promise<SpotifyRuntimeSnapshot>;
  readonly onSetSurface?: (surface: SpotifySurface) => Promise<void> | void;
  readonly onOpenSpotify?: () => Promise<void> | void;
  readonly onOpenContent?: (uri: string) => Promise<void>;
  readonly suspended?: boolean;
  readonly entryRequest?: SpotifyMediaEntryRequest;
  readonly isActive?: boolean;
}

export function SpotifyMediaView({
  onOpenDj,
  runtime,
  onOpenSettings,
  onCommand,
  onSearch,
  onLoadPlaylists,
  autoLoadLibrary = false,
  onBrowseCollection,
  onSetSurface,
  onOpenSpotify,
  suspended = false,
  entryRequest,
  isActive = true
}: SpotifyMediaViewProps): JSX.Element {
  const [seekDraft, setSeekDraft] = useState<{ readonly base: number; readonly value: number } | null>(null);
  const [volumeDraft, setVolumeDraft] = useState<{ readonly base: number; readonly value: number } | null>(null);
  const [query, setQuery] = useState(runtime.search?.query ?? "");
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searchCategory, setSearchCategory] = useState<SpotifySearchItem["kind"] | "all">(runtime.search?.request?.types.length === 1 ? runtime.search.request.types[0]! : "all");
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [collectionError, setCollectionError] = useState<string | null>(null);
  const autoLoadedAccount = useRef<string | null>(null);
  const collectionHeading = useRef<HTMLHeadingElement>(null);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingActions>({});
  const pendingActions = useRef<PendingActions>({});
  const dirtyRanges = useRef(new Set<"seek" | "volume">());
  const [error, setError] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [queueFeedback, setQueueFeedback] = useState<string | null>(null);
  const [devicePickerOpen, setDevicePickerOpen] = useState(false);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const handledEntryRequestId = useRef<number | null>(null);
  const readOnly = runtime.connection.state !== "connected";
  useEffect(() => {
    if (!autoLoadLibrary || !isActive || readOnly) return;
    const account = runtime.connection.account?.id ?? "connected";
    if (autoLoadedAccount.current === account) return;
    autoLoadedAccount.current = account;
    void onLoadPlaylists(0).catch(() => setLibraryError("Your playlists could not be loaded. Tap Refresh playlists to retry."));
  }, [autoLoadLibrary, isActive, readOnly, runtime.connection.account?.id, onLoadPlaylists]);
  const entryRequestId = entryRequest?.id;
  const entryRequestSection = entryRequest?.section;
  const showsCachedContent = runtime.connection.state === "connected"
    || runtime.connection.state === "offline"
    || runtime.connection.state === "premium-required"
    || runtime.connection.state === "access-denied"
    || runtime.connection.state === "error" && (
      runtime.connection.clientIdConfigured || runtime.connection.account !== null
      || runtime.media.currentItem !== null || runtime.media.queuePreview.length > 0
      || runtime.playlists.length > 0 || (runtime.search?.items.length ?? 0) > 0
    );
  const media = runtime.media;
  const duration = Math.max(0, media.currentItem?.durationSeconds ?? 0);
  const confirmedProgress = useSpotifyProgress({
    progressSeconds: media.progressSeconds,
    durationSeconds: duration,
    confirmedAt: media.confirmedAt,
    playing: media.playbackState === "playing",
    active: runtime.connection.state === "connected" && !media.stale,
    reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    suspended
  });

  useEffect(() => {
    if (!onSetSurface) return;
    void onSetSurface("media");
    return () => {
      void onSetSurface("hidden");
    };
  }, [onSetSurface]);

  useEffect(() => {
    if (!isActive || !showsCachedContent || entryRequestId === undefined || !entryRequestSection || handledEntryRequestId.current === entryRequestId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled || handledEntryRequestId.current === entryRequestId) return;
      const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      if (entryRequestSection === "search") {
        const input = searchInput.current;
        if (!input) return;
        input.scrollIntoView?.({ block: "center", behavior });
        setDevicePickerOpen(false);
        if (!readOnly) {
          input.focus({ preventScroll: true });
          setKeyboardOpen(true);
        } else setKeyboardOpen(false);
      } else if (entryRequestSection === "queue") {
        const heading = queueHeading.current;
        if (!heading) return;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView?.({ block: "start", behavior });
        setKeyboardOpen(false);
        setDevicePickerOpen(false);
      } else if (entryRequestSection === "library") {
        const heading = libraryHeading.current;
        if (!heading) return;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView?.({ block: "start", behavior });
        setKeyboardOpen(false);
        setDevicePickerOpen(false);
      } else {
        setKeyboardOpen(false);
        setDevicePickerOpen(true);
      }
      handledEntryRequestId.current = entryRequestId;
    });
    return () => { cancelled = true; };
  }, [entryRequestId, entryRequestSection, isActive, readOnly, showsCachedContent]);

  const beginAction = (lane: ActionLane, kind: string): PendingAction | null => {
    if (pendingActions.current[lane] || runtime.connection.state !== "connected") return null;
    const action = { kind, token: Symbol(kind) };
    pendingActions.current = { ...pendingActions.current, [lane]: action };
    setPending(pendingActions.current);
    if (lane === "transport") setError(null);
    if (lane === "search") setSearchError(null);
    if (lane === "library") setLibraryError(null);
    return action;
  };

  const finishAction = (lane: ActionLane, action: PendingAction): void => {
    if (pendingActions.current[lane]?.token !== action.token) return;
    const remaining = { ...pendingActions.current };
    delete remaining[lane];
    pendingActions.current = remaining;
    setPending(remaining);
  };

  const command = async (value: SpotifyCommand, queuedTitle?: string): Promise<void> => {
    const action = beginAction("transport", value.kind);
    if (!action) return;
    const previousCommandIds = new Set(runtime.commands.map(item => item.id));
    if (value.kind === "add-to-queue") setQueueFeedback(null);
    try {
      const updated = await onCommand(value);
      if (value.kind === "add-to-queue") {
        const confirmed = updated.commands.some(item => !previousCommandIds.has(item.id) && item.kind === "add-to-queue" && item.status === "succeeded");
        if (!confirmed) throw new Error("Queue addition not confirmed");
        setQueueFeedback(`Added to queue: ${queuedTitle ?? "Song"}`);
      }
    } catch {
      setError(value.kind === "add-to-queue"
        ? "Spotify did not confirm the queue addition. Check your playback device and try again."
        : media.currentItem
        ? "Spotify did not confirm that control. Your last confirmed playback state is still shown."
        : "Spotify did not confirm that control. Check the connection or choose another playback device.");
    } finally {
      if (value.kind === "seek") setSeekDraft(null);
      if (value.kind === "volume") setVolumeDraft(null);
      finishAction("transport", action);
    }
  };

  const cancelRange = (kind: "seek" | "volume"): void => {
    dirtyRanges.current.delete(kind);
    if (kind === "seek") setSeekDraft(null);
    else setVolumeDraft(null);
  };

  const commitRange = (kind: "seek" | "volume", value: number): void => {
    // A scroll takeover emits pointercancel, not a completed adjustment. Only
    // changed, uncanceled gestures may reach the provider command boundary.
    if (!dirtyRanges.current.delete(kind)) return;
    void command(kind === "seek" ? { kind, positionMs: Math.round(value * 1_000) } : { kind, volumePercent: value });
  };

  if (!showsCachedContent) {
    return <section className="spotify-media spotify-media-empty" aria-labelledby="spotify-media-heading">
      <header className="spotify-media-title"><div><span className="kicker">NATIVE PLAYBACK CONTROL</span><h1 id="spotify-media-heading">Spotify</h1></div>
        {onOpenDj && <Pressable className="secondary-button" style={targetStyle} onClick={onOpenDj}><Disc3 aria-hidden="true" />DJ Studio</Pressable>}
      </header>
      <div className="spotify-media-empty-card">
        <ListMusic aria-hidden="true" />
        <h2>Bring music into WallTouch</h2>
        <p>Connect once in Settings, then control playback here without being sent to Spotify.</p>
        <Pressable className="primary-button" style={targetStyle} onClick={onOpenSettings}>Set up Spotify</Pressable>
      </div>
    </section>;
  }

  const seekSeconds = seekDraft?.base === media.progressSeconds ? seekDraft.value : confirmedProgress;
  const volume = volumeDraft?.base === media.volumePercent ? volumeDraft.value : media.volumePercent;
  const current = media.currentItem;
  const restrictions = new Set(media.restrictions);
  const selectedDevice = media.selectedDevice ?? runtime.devices.find((device) => device.active);
  const hasActiveDevice = selectedDevice?.active === true;
  const transportPending = pending.transport?.kind ?? null;
  const searchPending = Boolean(pending.search);
  const libraryPending = pending.library?.kind ?? null;
  const showQueue = Boolean(!readOnly || current || media.queuePreview.length);
  const showLibrary = !readOnly || Boolean(current || runtime.playlists.length || runtime.search?.items.length);
  const disabled = (kind: NonNullable<typeof media.restrictions>[number]): boolean =>
    restrictions.has(kind) || transportPending !== null || readOnly || !hasActiveDevice;

  const viewQueue = (): void => {
    queueHeading.current?.focus({ preventScroll: true });
    queueHeading.current?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const submitSearch = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    const bounded = query.trim();
    if (!bounded) return;
    const action = beginAction("search", "search");
    if (!action) return;
    setKeyboardOpen(false);
    setSubmittedQuery(bounded);
    try {
      const updated = await onSearch({ query: bounded, types: searchCategory === "all" ? Object.keys(searchCategories) as SpotifySearchItem["kind"][] : [searchCategory], limit: 10, offset: 0 });
      if (updated.searchError) setSearchError(updated.searchError);
    } catch {
      setSearchError("Spotify search could not be completed. Your previous results are unchanged. Try again.");
    } finally {
      finishAction("search", action);
    }
  };

  const refreshPlaylists = async (offset = 0, paging = false): Promise<void> => {
    const action = beginAction("library", paging ? "playlist-page" : "playlists");
    if (!action) return;
    try {
      const updated = await onLoadPlaylists(offset);
      if (updated.playlistError) setLibraryError(updated.playlistError);
      else if (paging && updated.playlistPage?.offset === offset) libraryHeading.current?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    } catch {
      setLibraryError("Spotify playlists could not be refreshed. Your previous playlists are unchanged. Try again.");
    } finally {
      finishAction("library", action);
    }
  };
  const playlistPage = runtime.playlistPage;
  const browse = async (uri: string, offset = 0): Promise<void> => {
    if (!onBrowseCollection) return;
    const action = beginAction("collection", "browse");
    if (!action) return;
    setCollectionError(null);
    try {
      const updated = await onBrowseCollection({ uri, offset });
      if (updated.collectionError) setCollectionError(updated.collectionError);
      else requestAnimationFrame(() => collectionHeading.current?.scrollIntoView?.({ block: "start", behavior: "smooth" }));
    } catch { setCollectionError("This collection could not be loaded. Try again."); }
    finally { finishAction("collection", action); }
  };
  const browseItem = (item: SpotifySearchItem): (() => void) | undefined => onBrowseCollection && ["playlist", "album", "show", "audiobook"].includes(item.kind) ? () => void browse(item.uri) : undefined;
  const playItem = (item: SpotifySearchItem): void => {
    if (item.playable === false || item.kind === "audiobook" || item.kind === "show") return;
    void command(["playlist", "album", "artist"].includes(item.kind) ? { kind: "play", contextUri: item.uri } : { kind: "play", uris: [item.uri], ...(item.resumePositionMs ? { positionMs: item.resumePositionMs } : {}) });
  };
  const renderItem = (item: SpotifySearchItem) => <SpotifyLibraryItem key={`${item.kind}-${item.id}`} {...item} disabled={disabled("play") || item.playable === false} browseDisabled={readOnly || Boolean(pending.collection)} onBrowse={browseItem(item)} onPlay={() => playItem(item)} queueDisabled={disabled("queue") || item.playable === false} onQueue={item.kind === "track" || item.kind === "episode" ? () => void command({ kind: "add-to-queue", uri: item.uri }, item.title) : undefined} />;
  const playlistCount = runtime.playlists.length;
  const pageLabel = playlistPage
    ? playlistCount > 0 ? `Showing playlists ${playlistPage.offset + 1}–${playlistPage.offset + playlistCount} of ${playlistPage.total}`
      : playlistPage.total === 0 ? "No playlists found in your library." : "No playlists on this page. Refresh playlists to start again."
    : `${playlistCount} ${playlistCount === 1 ? "playlist" : "playlists"} loaded. Refresh playlists to check your full library.`;

  return <section className="spotify-media" aria-labelledby="spotify-media-heading" data-playback-state={media.playbackState}>
    <header className="spotify-media-title">
      <div><span className="kicker">YOUR LISTENING</span><h1 id="spotify-media-heading">Spotify</h1></div>
      <div className="spotify-media-heading-actions"><div className="spotify-media-status">{!readOnly && <span className="live-dot" aria-hidden="true" />}{readOnly ? current ? "Last confirmed" : "Connection needs attention" : selectedDevice?.name ?? "No active device"}</div>
        {onOpenDj && <Pressable className="secondary-button" style={targetStyle} onClick={onOpenDj}><Disc3 aria-hidden="true" />DJ Studio</Pressable>}
        <Pressable className="secondary-button" style={targetStyle} aria-expanded={devicePickerOpen} aria-controls="spotify-device-choice-panel" onClick={() => setDevicePickerOpen(value => !value)}><MonitorSpeaker aria-hidden="true" />Choose device</Pressable>
        {showQueue && <Pressable className="secondary-button" style={targetStyle} onClick={viewQueue}><ListMusic aria-hidden="true" />View queue</Pressable>}
      </div>
    </header>

    {readOnly && <div className="spotify-connection-notice" role="status">
      <p>{runtime.connection.message ?? (current ? "Spotify controls are unavailable. Your last confirmed playback is shown." : "Spotify controls are unavailable. Review your connection to load music.")}</p>
      <Pressable className="secondary-button" style={targetStyle} onClick={onOpenSettings}>Review Spotify connection</Pressable>
    </div>}

    {showLibrary && <section className="spotify-discovery" aria-labelledby="spotify-search-heading">
        <h2 id="spotify-search-heading">What do you want to hear?</h2>
        <form className="spotify-search" onSubmit={(event) => void submitSearch(event)}>
          <label data-touch-keyboard="local" onPointerUp={(event) => { if (!readOnly && (event.pointerType === "touch" || event.pointerType === "pen")) setKeyboardOpen(true); }}><Search aria-hidden="true" /><input ref={searchInput} aria-label="Search Spotify" aria-describedby="spotify-search-status" placeholder="Songs, playlists, podcasts, audiobooks…" value={query} maxLength={120} disabled={readOnly} inputMode={keyboardOpen ? "none" : "search"} enterKeyHint="search" autoComplete="off" spellCheck={false} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setKeyboardOpen(false); }} /></label>
          <Pressable type="button" className="spotify-keyboard-toggle" aria-label={keyboardOpen ? "Hide search keyboard" : "Show search keyboard"} aria-expanded={keyboardOpen} aria-controls="spotify-search-keyboard" disabled={readOnly} onClick={() => { setKeyboardOpen(value => !value); searchInput.current?.focus({ preventScroll: true }); }}><Keyboard aria-hidden="true" /><span>Keyboard</span></Pressable>
          <select aria-label="Search category" style={targetStyle} value={searchCategory} disabled={readOnly || searchPending} onChange={(event) => setSearchCategory(event.target.value as SpotifySearchItem["kind"] | "all")}><option value="all">All results</option>{Object.entries(searchCategories).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select>
          <Pressable type="submit" style={targetStyle} disabled={readOnly || searchPending || !query.trim()}>{searchPending ? "Searching…" : "Search"}</Pressable>
        </form>
        {keyboardOpen && <SpotifySearchKeyboard inputRef={searchInput} value={query} onChange={setQuery} onSearch={() => void submitSearch()} onClose={() => { setKeyboardOpen(false); searchInput.current?.focus({ preventScroll: true }); }} disabled={readOnly || searchPending} searchDisabled={readOnly || searchPending || !query.trim()} />}
        {(searchError ?? runtime.searchError) && <p className="field-error" role="alert">{searchError ?? runtime.searchError}</p>}
        <nav className="spotify-personal-nav" aria-label="Spotify browsing"><Pressable style={targetStyle} onClick={() => { searchInput.current?.focus(); setKeyboardOpen(!readOnly); }}>Find something</Pressable><Pressable style={targetStyle} onClick={() => document.getElementById("spotify-recent-heading")?.scrollIntoView({ block: "start", behavior: "smooth" })}>Recent choices</Pressable><Pressable style={targetStyle} onClick={() => { libraryHeading.current?.focus({ preventScroll: true }); libraryHeading.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }}>Your library</Pressable></nav>
        <p className="spotify-search-status" id="spotify-search-status" role="status">{searchPending ? `Searching for “${submittedQuery}”…` : runtime.search ? runtime.search.items.length
          ? `${runtime.search.items.length} ${runtime.search.items.length === 1 ? "match" : "matches"} shown for “${runtime.search.query}”${runtime.search.request?.types.length === 1 ? ` · ${searchCategories[runtime.search.request.types[0]!]}` : ""}`
          : `No matches for “${runtime.search.query}”. Try another search or category.`
          : "Search everything, or choose a category. Browse without starting playback."}</p>
      </section>}
    {showLibrary && !hasActiveDevice && <p className="spotify-device-hint">Search freely. Choose a device above when you’re ready to play or add to its queue.</p>}
    {devicePickerOpen && <DeviceChooser runtime={runtime} pending={transportPending} readOnly={readOnly} prominent onTransfer={(deviceId) => command({ kind: "transfer-device", deviceId, play: media.playbackState === "playing" })} />}

    {error && <p className="field-error spotify-media-error" role="alert">{error}</p>}

    {transportPending === "add-to-queue" ? <p className="spotify-queue-feedback" role="status">Adding to queue…</p> : queueFeedback && <p className="spotify-queue-feedback" role="status">{queueFeedback}</p>}
    <div className="spotify-media-workspace">
      <div className="spotify-media-browser">
        {showLibrary && runtime.search && <div className="spotify-search-results" role="list" aria-label="Spotify search results">{Object.entries(searchCategories).map(([kind, label]) => {
          const items = runtime.search!.items.filter(item => item.kind === kind);
          return items.length ? <section className="spotify-result-group" key={kind} aria-label={label}><h2>{label}</h2><div>{items.map(renderItem)}</div></section> : null;
        })}</div>}
        {showLibrary && <section className="spotify-recent" aria-labelledby="spotify-recent-heading"><header><div><span className="kicker">PICK UP AGAIN</span><h2 id="spotify-recent-heading">Recently selected</h2></div></header>
          <p>Things you opened or played in WallTouch.</p>
          {runtime.recentSelections?.length ? <div className="spotify-recent-rail" role="list" aria-label="Recently selected in WallTouch">{runtime.recentSelections.map(item => <SpotifyLibraryItem key={item.uri} {...item} compact disabled={disabled("play") || item.playable === false} browseDisabled={readOnly || Boolean(pending.collection)} onBrowse={browseItem(item)} onPlay={() => playItem(item)} />)}</div> : <p className="spotify-personal-empty">Your recent choices will appear here as you listen and browse.</p>}
        </section>}
        {(collectionError ?? runtime.collectionError) && <p className="field-error" role="alert">{collectionError ?? runtime.collectionError}</p>}
        {pending.collection && <p role="status">Loading collection…</p>}
        {runtime.collection && <section className="spotify-collection" aria-labelledby="spotify-collection-heading">
          <header><div><span className="kicker">{runtime.collection.uri.startsWith('spotify:audiobook:') ? 'AUDIOBOOK CHAPTERS' : 'COLLECTION'}</span><h2 ref={collectionHeading} tabIndex={-1} id="spotify-collection-heading">{runtime.collection.title}</h2></div></header>
          <div className="spotify-collection-items" role="list" aria-label="Collection items">{runtime.collection.items.map(renderItem)}</div>
          {!runtime.collection.items.length && <p>No playable items are available on this page.</p>}
          <nav className="spotify-collection-pagination" aria-label="Collection pages">
            <Pressable className="secondary-button" style={targetStyle} disabled={readOnly || Boolean(pending.collection) || runtime.collection.offset === 0} onClick={() => void browse(runtime.collection!.uri, Math.max(0,runtime.collection!.offset-24))}>Previous items</Pressable>
            <span>{runtime.collection.total} items</span>
            <Pressable className="secondary-button" style={targetStyle} disabled={readOnly || Boolean(pending.collection) || runtime.collection.offset+24 >= runtime.collection.total} onClick={() => void browse(runtime.collection!.uri,runtime.collection!.offset+24)}>Next items</Pressable>
          </nav>
        </section>}
    {showLibrary && <section className="spotify-library" aria-labelledby="spotify-library-heading">
      <header><div><span className="kicker">YOUR LIBRARY</span><h2 id="spotify-library-heading" ref={libraryHeading} tabIndex={-1}>Your playlists</h2></div><Pressable className="secondary-button" style={targetStyle} disabled={libraryPending !== null || readOnly} onClick={() => void refreshPlaylists()}>{libraryPending === "playlists" ? "Refreshing playlists…" : "Refresh playlists"}</Pressable></header>
      {(libraryError ?? runtime.playlistError) && <p className="field-error" role="alert">{libraryError ?? runtime.playlistError}</p>}
      <div className="spotify-playlist-pagination">
        <p className="spotify-playlist-count" role="status">{libraryPending === "playlist-page" ? "Loading playlists…" : pageLabel}</p>
        {playlistPage && <nav aria-label="Playlist pages">
          <Pressable className="secondary-button" style={targetStyle} aria-label="Previous playlists" disabled={libraryPending !== null || readOnly || playlistPage.previousOffset === null} onClick={() => { if (playlistPage.previousOffset !== null) void refreshPlaylists(playlistPage.previousOffset, true); }}><ChevronLeft aria-hidden="true" /> Previous</Pressable>
          <Pressable className="secondary-button" style={targetStyle} aria-label="Next playlists" disabled={libraryPending !== null || readOnly || playlistPage.nextOffset === null} onClick={() => { if (playlistPage.nextOffset !== null) void refreshPlaylists(playlistPage.nextOffset, true); }}>Next <ChevronRight aria-hidden="true" /></Pressable>
        </nav>}
      </div>
      <div className="spotify-library-filters" aria-label="Playlist filter"><Pressable aria-pressed={!ownedOnly} onClick={() => setOwnedOnly(false)}>Saved playlists</Pressable><Pressable aria-pressed={ownedOnly} onClick={() => setOwnedOnly(true)}>Created by me</Pressable></div>
      {ownedOnly && <p className="spotify-library-filter-note">Showing playlists you created on this library page. Use Next to browse more.</p>}
      <div className="spotify-playlist-rail" role="list" aria-label="Spotify playlists">
        {runtime.playlists.filter(playlist => !ownedOnly || playlist.ownerId === runtime.connection.account?.id).map((playlist) => <SpotifyLibraryItem key={playlist.id} {...playlist} kind="playlist" onBrowse={onBrowseCollection ? () => void browse(playlist.uri) : undefined} browseDisabled={readOnly || Boolean(pending.collection)} disabled={disabled("play")} onPlay={() => void command({ kind: "play", contextUri: playlist.uri })} />)}
      </div>

    </section>}
      </div>
      {showQueue && <section className="spotify-media-panel spotify-queue-panel" aria-labelledby="spotify-queue-heading">
        <header><ListMusic aria-hidden="true" /><h2 id="spotify-queue-heading" ref={queueHeading} tabIndex={-1}>Up next</h2></header>
        <p className="spotify-queue-caption">Next songs from Spotify · up to 10 shown</p>
        <ol className="spotify-queue-list">
          {media.queuePreview.map((item, index) => <li key={`${item.id}-${index}`}><span className="spotify-queue-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><div><span>{item.title}</span><small>{item.subtitle}</small></div></li>)}
          {media.queuePreview.length === 0 && <li className="spotify-queue-empty"><ListPlus aria-hidden="true" /><div><span>No upcoming songs loaded</span><small>Find a song, then tap Add to queue. Your current song keeps playing.</small></div></li>}
        </ol>
      </section>}
    </div>

    <div className="spotify-media-now" data-has-track={Boolean(current)}>
      <div className="spotify-media-artwork-shell">
        {current?.artworkUrl
          ? <img className="spotify-media-artwork" src={current.artworkUrl} alt={`${current.title} artwork`} />
          : <div className="spotify-media-artwork spotify-media-artwork-placeholder"><ListMusic aria-hidden="true" /></div>}
      </div>
      <div className="spotify-media-details">
        <span className="kicker">{current && media.stale ? "LAST CONFIRMED" : current && media.playbackState === "playing" ? "NOW PLAYING" : "YOUR MUSIC"}</span>
        <h2>{current?.title ?? "No playback loaded"}</h2>
        <p>{current?.subtitle ?? (readOnly ? "Once access is restored, your music will appear here." : hasActiveDevice ? "Find a song above, choose a playlist, or resume playback on your device." : "Find a song above. Choose a device when you’re ready to play.")}</p>
        <span className="spotify-attribution">Spotify</span>

        {!current && hasActiveDevice && !readOnly && <Pressable className="primary-button spotify-resume" style={targetStyle} disabled={disabled("play")} onClick={() => void command({ kind: "play" })}><Play aria-hidden="true" />Resume playback</Pressable>}
      </div>
      {current && <div className="spotify-player-controls"><div className="spotify-transport" aria-label="Playback controls">
          <Pressable aria-label="Previous" style={targetStyle} disabled={disabled("skip-previous")} onClick={() => void command({ kind: "previous" })}><ChevronLeft /></Pressable>
          <Pressable className="spotify-play" aria-label={media.playbackState === "playing" ? "Pause" : "Play"} style={targetStyle} disabled={disabled(media.playbackState === "playing" ? "pause" : "play")} onClick={() => void command({ kind: media.playbackState === "playing" ? "pause" : "play" })}>{media.playbackState === "playing" ? <Pause /> : <Play />}</Pressable>
          <Pressable aria-label="Next" style={targetStyle} disabled={disabled("skip-next")} onClick={() => void command({ kind: "next" })}><ChevronRight /></Pressable>
          <Pressable aria-label={media.shuffle ? "Disable shuffle" : "Enable shuffle"} aria-pressed={media.shuffle} style={targetStyle} disabled={disabled("shuffle")} onClick={() => void command({ kind: "shuffle", enabled: !media.shuffle })}><Shuffle /></Pressable>
          <Pressable aria-label={`Repeat ${media.repeat}`} aria-pressed={media.repeat !== "off"} style={targetStyle} disabled={disabled("repeat")} onClick={() => void command({ kind: "repeat", mode: media.repeat === "off" ? "context" : media.repeat === "context" ? "track" : "off" })}><Repeat2 /></Pressable>
        </div>

        <div className="spotify-player-ranges"><label className="spotify-slider spotify-progress"><span>{formatTime(seekSeconds)}</span><input aria-label="Playback position" style={sliderStyle} type="range" min={0} max={duration || 1} step={1} value={Math.min(seekSeconds, duration || 1)} disabled={!current || disabled("seek")}
          onPointerDown={() => cancelRange("seek")}
          onChange={(event) => { dirtyRanges.current.add("seek"); setSeekDraft({ base: media.progressSeconds, value: Number(event.target.value) }); }}
          onPointerCancel={() => cancelRange("seek")} onBlur={() => cancelRange("seek")}
          onPointerUp={(event) => commitRange("seek", Number(event.currentTarget.value))}
          onKeyUp={(event) => { if (rangeKeys.has(event.key)) commitRange("seek", Number(event.currentTarget.value)); }} /><span>{formatTime(duration)}</span></label>
        <label className="spotify-slider spotify-volume"><Volume2 aria-hidden="true" /><input aria-label="Volume" style={sliderStyle} type="range" min={0} max={100} step={1} value={volume} disabled={disabled("volume") || selectedDevice?.supportsVolume === false}
          onPointerDown={() => cancelRange("volume")}
          onChange={(event) => { dirtyRanges.current.add("volume"); setVolumeDraft({ base: media.volumePercent, value: Number(event.target.value) }); }}
          onPointerCancel={() => cancelRange("volume")} onBlur={() => cancelRange("volume")}
          onPointerUp={(event) => commitRange("volume", Number(event.currentTarget.value))}
          onKeyUp={(event) => { if (rangeKeys.has(event.key)) commitRange("volume", Number(event.currentTarget.value)); }} /><span>{volume}%</span></label>
        </div>
      </div>}
    </div>


    {onOpenSpotify && <footer className="spotify-media-footer"><Pressable className="secondary-button" style={targetStyle} onClick={() => void onOpenSpotify()}><ExternalLink /> Open in Spotify</Pressable></footer>}
  </section>;
}

function SpotifyLibraryItem({ title, subtitle, artworkUrl, kind, itemCount, disabled, onPlay, onQueue, queueDisabled = false, onBrowse, browseDisabled = false, compact = false }: {
  readonly title: string;
  readonly subtitle: string;
  readonly artworkUrl: string | null;
  readonly kind: SpotifySearchItem["kind"];
  readonly itemCount?: number;
  readonly disabled: boolean;
  readonly onPlay: () => void;
  readonly onQueue?: () => void;
  readonly queueDisabled?: boolean;
  readonly onBrowse?: () => void;
  readonly browseDisabled?: boolean;
  readonly compact?: boolean;
}): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
  const detailsId = useId();
  const isPodcast = kind === "show" || kind === "audiobook";
  return <div className="spotify-library-item" role="listitem" data-queueable={Boolean(onQueue)} data-compact={compact}>
    <Pressable className="spotify-library-play" style={targetStyle} aria-label={onBrowse ? `Open ${kind}: ${title}` : isPodcast ? `Read podcast: ${title}` : `Play ${kind}: ${title}`} disabled={onBrowse ? browseDisabled : !isPodcast && disabled} onClick={onBrowse ?? (isPodcast ? () => setExpanded(value => !value) : onPlay)} aria-expanded={!onBrowse && isPodcast ? expanded : undefined} aria-controls={!onBrowse && isPodcast ? detailsId : undefined}>
      {artworkUrl && artworkUrl !== failedArtworkUrl ? <img key={artworkUrl} src={artworkUrl} alt="" onError={() => setFailedArtworkUrl(artworkUrl)} /> : isPodcast ? <ListMusic aria-hidden="true" /> : <Play aria-hidden="true" />}
      <span className="spotify-library-summary">
        <span className="spotify-library-item-title">{title}</span>
        <small className="spotify-library-item-meta"><span className="spotify-library-item-kind">{kind}{itemCount !== undefined ? ` · ${itemCount} items` : ""}</span>{subtitle && <span className="spotify-library-item-description">{subtitle}</span>}</small>
      </span>
      {onBrowse ? <ChevronRight aria-hidden="true" /> : !isPodcast && <span className="spotify-library-play-label"><Play aria-hidden="true" />Play</span>}
    </Pressable>
    {onBrowse && !isPodcast && <Pressable className="spotify-library-direct-play" style={targetStyle} aria-label={`Play ${kind}: ${title}`} disabled={disabled} onClick={onPlay}><Play aria-hidden="true" /><span>Play</span></Pressable>}
    {onQueue && <Pressable className="spotify-library-queue" style={targetStyle} aria-label={`Add to queue: ${title}`} disabled={queueDisabled} onClick={onQueue}><ListPlus aria-hidden="true" /><span>Add to queue</span></Pressable>}
    {!compact && <Pressable className="spotify-library-expand" style={targetStyle} aria-label={`${expanded ? "Hide" : "Show"} details for ${title}`} aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded((value) => !value)}>
      <ChevronDown aria-hidden="true" /><span>{expanded ? "Less" : "Details"}</span>
    </Pressable>}
    <div id={detailsId} className="spotify-library-item-details" role="region" aria-label={`Details for ${title}`} hidden={!expanded}>
      <h3>{title}</h3>
      <small className="spotify-library-item-kind">{kind}{itemCount !== undefined ? ` · ${itemCount} items` : ""}</small>
      {subtitle && <p>{subtitle}</p>}
      {isPodcast && <p>{onBrowse ? `Open this ${kind === "audiobook" ? "audiobook to choose a chapter" : "podcast to choose an episode"}.` : "Choose Episodes in search to find something to play."}</p>}
    </div>
  </div>;
}

function DeviceChooser({ runtime, pending, readOnly, prominent = false, onTransfer }: {
  readonly runtime: SpotifyRuntimeSnapshot;
  readonly pending: string | null;
  readonly readOnly: boolean;
  readonly prominent?: boolean;
  readonly onTransfer: (deviceId: string) => Promise<void>;
}): JSX.Element {
  const headingId = prominent ? "spotify-device-choice-heading" : "spotify-devices-heading";
  return <section className={`spotify-media-panel spotify-device-chooser${prominent ? " prominent" : ""}`} aria-labelledby={headingId} id={prominent ? "spotify-device-choice-panel" : undefined}>
    <header><MonitorSpeaker /><h2 id={headingId}>{prominent ? "Choose a Spotify device" : "Devices"}</h2></header>
    {prominent && <p>Playback controls unlock after you choose where Spotify should play.</p>}
    <div className="spotify-device-list">
      {runtime.devices.length === 0 && <p>Open Spotify on a speaker, phone, or computer to make it available here.</p>}
      {runtime.devices.map((device) => <Pressable key={device.id} className={device.active ? "selected" : ""} aria-pressed={device.active} style={targetStyle} disabled={readOnly || !device.available || device.restricted || pending !== null} onClick={() => void onTransfer(device.id)}><span>{device.name}</span><small>{device.kind}{device.restricted ? " · restricted" : device.active ? " · active" : ""}</small></Pressable>)}
    </div>
  </section>;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}


