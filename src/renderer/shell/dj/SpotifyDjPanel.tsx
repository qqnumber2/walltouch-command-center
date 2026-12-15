import { useEffect, useRef, useState, type JSX } from "react";
import { spotifyPlayableUriSchema, type SpotifyCommand, type SpotifySearchItem } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { SpotifyMediaView, type SpotifyMediaViewProps } from "../destinations/SpotifyMediaView";
import "./SpotifyDjPanel.css";

interface SetTrack {
  readonly uri: string;
  readonly title: string;
  readonly subtitle: string;
  readonly note: string;
}
const maxSetTracks = 100;

export function appendSetTrack(existing: readonly SetTrack[], track: SetTrack): SetTrack[] {
  return existing.some(item => item.uri === track.uri) || existing.length >= maxSetTracks ? [...existing] : [...existing, track];
}

export function SpotifyDjPanel({ advanced, mediaProps }: { readonly advanced: boolean; readonly mediaProps: SpotifyMediaViewProps }): JSX.Element {
  const { runtime } = mediaProps;
  const [setTracks, setSetTracks] = useState<SetTrack[]>([]);
  const [queueingUri, setQueueingUri] = useState<string | null>(null);
  const [openingUri, setOpeningUri] = useState<string | null>(null);
  const pendingQueue = useRef(false);
  const pendingOpen = useRef(false);
  const pendingCommand = useRef(false);
  const sessionVersion = useRef(0);
  const [feedback, setFeedback] = useState<{ readonly kind: "status" | "error"; readonly text: string } | null>(null);
  const account = runtime.connection.account?.id ?? null;
  const disconnected = !account && (runtime.connection.state === "needs-action" || runtime.connection.state === "unconfigured");
  const displayedTracks = disconnected ? [] : setTracks;
  const previousAccount = useRef(account);

  useEffect(() => {
    const disappeared = previousAccount.current && disconnected;
    const switched = previousAccount.current && account && previousAccount.current !== account;
    if (disappeared || switched) {
      sessionVersion.current += 1;
      setSetTracks([]);
      setFeedback(null);
    }
    if (account || disappeared) previousAccount.current = account;
  }, [account, disconnected]);
  useEffect(() => () => { sessionVersion.current += 1; }, []);

  const choices = new Map<string, SetTrack>();
  const addChoice = (item: Pick<SpotifySearchItem, "kind" | "uri" | "title" | "subtitle" | "playable">): void => {
    if (item.kind !== "track" || item.playable === false || !spotifyPlayableUriSchema.safeParse(item.uri).success) return;
    choices.set(item.uri, { uri: item.uri, title: item.title, subtitle: item.subtitle, note: "" });
  };
  const current = runtime.media.currentItem;
  if (!disconnected) {
    if (current?.uri && current.kind === "track") addChoice({ kind: "track", uri: current.uri, title: current.title, subtitle: current.subtitle });
    runtime.search?.items.forEach(addChoice);
    runtime.collection?.items.forEach(addChoice);
  }

  const add = (track: SetTrack): void => {
    setSetTracks(existing => appendSetTrack(existing, track));
    setFeedback(null);
  };
  const move = (uri: string, delta: number): void => setSetTracks(existing => {
    const from = existing.findIndex(item => item.uri === uri);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= existing.length) return existing;
    const next = [...existing];
    [next[from], next[to]] = [next[to]!, next[from]!];
    return next;
  });

  const selectedDevice = runtime.media.selectedDevice ?? runtime.devices.find(device => device.active);
  const canQueue = runtime.connection.state === "connected" && !runtime.media.stale && selectedDevice?.active === true
    && selectedDevice.available && selectedDevice.restricted !== true && !runtime.media.restrictions.includes("queue") && queueingUri === null;
  const runCommand = async (command: SpotifyCommand) => {
    if (pendingCommand.current) throw new Error("Another Spotify command is still pending.");
    pendingCommand.current = true;
    try { return await mediaProps.onCommand(command); }
    finally { pendingCommand.current = false; }
  };
  const queue = async (track: SetTrack): Promise<void> => {
    if (!canQueue || pendingQueue.current) return;
    pendingQueue.current = true;
    setQueueingUri(track.uri);
    setFeedback(null);
    const version = sessionVersion.current;
    const knownIds = new Set(runtime.commands.map(command => command.id));
    try {
      const updated = await runCommand({ kind: "add-to-queue", uri: track.uri });
      if (version !== sessionVersion.current) return;
      const confirmed = updated.commands.some(command => !knownIds.has(command.id) && command.kind === "add-to-queue" && command.status === "succeeded");
      setFeedback(confirmed
        ? { kind: "status", text: `Added ${track.title} to Spotify queue.` }
        : { kind: "error", text: "Spotify did not confirm the queue addition. Check your playback device and try again." });
    } catch {
      if (version === sessionVersion.current) setFeedback({ kind: "error", text: "Spotify did not confirm the queue addition. Check your playback device and try again." });
    } finally {
      pendingQueue.current = false;
      setQueueingUri(null);
    }
  };
  const openContent = async (track: SetTrack): Promise<void> => {
    if (!mediaProps.onOpenContent || pendingOpen.current) return;
    pendingOpen.current = true;
    setOpeningUri(track.uri);
    setFeedback(null);
    const version = sessionVersion.current;
    try { await mediaProps.onOpenContent(track.uri); }
    catch {
      if (version === sessionVersion.current) setFeedback({ kind: "error", text: `Spotify could not open ${track.title}. Try again.` });
    } finally {
      pendingOpen.current = false;
      setOpeningUri(null);
    }
  };

  return <div className="dj-spotify">
    <section className="dj-spotify-planner" role="region" aria-label="Spotify set planner">
      <header className="dj-spotify-heading"><div><span className="dj-spotify-kicker">SPOTIFY SOURCE</span><h2>Set planner</h2></div><p>Plan a sequence here, then queue each song when ready. Spotify plays one stream on your selected device.</p></header>
      <p className="dj-spotify-guide">For crossfading, EQ, loops and other performance controls, use Local files.</p>
      {choices.size > 0 && <div className="dj-spotify-choices" aria-label="Available songs">
        {[...choices.values()].map(track => <Pressable key={track.uri} className="dj-spotify-add" disabled={displayedTracks.some(item => item.uri === track.uri) || displayedTracks.length >= maxSetTracks} aria-label={`Add ${track.title} to set`} onClick={() => add(track)}><span><strong>{track.title}</strong><small>{track.subtitle}</small></span><span>{displayedTracks.some(item => item.uri === track.uri) ? "In set" : "Add to set"}</span></Pressable>)}
      </div>}
      {displayedTracks.length ? <ol className="dj-spotify-set">{displayedTracks.map((track, index) => <li key={track.uri}>
        <div className="dj-spotify-track"><span className="dj-spotify-number">{String(index + 1).padStart(2, "0")}</span><span><strong>{track.title}</strong><small>{track.subtitle}</small></span></div>
        <div className="dj-spotify-actions">
          <Pressable aria-label={`Move ${track.title} up`} disabled={index === 0} onClick={() => move(track.uri, -1)}>↑</Pressable>
          <Pressable aria-label={`Move ${track.title} down`} disabled={index === displayedTracks.length - 1} onClick={() => move(track.uri, 1)}>↓</Pressable>
          <Pressable aria-label={`Queue ${track.title}`} disabled={!canQueue || queueingUri !== null} onClick={() => void queue(track)}>{queueingUri === track.uri ? "Queueing…" : "Queue"}</Pressable>
          <Pressable aria-label={`Remove ${track.title} from set`} onClick={() => setSetTracks(existing => existing.filter(item => item.uri !== track.uri))}>Remove</Pressable>
          {mediaProps.onOpenContent && <Pressable aria-label={`Open ${track.title} in Spotify`} disabled={openingUri !== null} onClick={() => void openContent(track)}>{openingUri === track.uri ? "Opening…" : "Open in Spotify"}</Pressable>}
        </div>
        {advanced && <label className="dj-spotify-note">Transition note for {track.title}<input aria-label={`Transition note for ${track.title}`} maxLength={160} placeholder="Your next-song reminder" value={track.note} onChange={event => setSetTracks(existing => existing.map(item => item.uri === track.uri ? { ...item, note: event.target.value } : item))} /></label>}
      </li>)}</ol> : <p className="dj-spotify-empty">Add a song from the current track or search results to start your set.</p>}
      {feedback && <p className={feedback.kind === "error" ? "dj-spotify-error" : "dj-spotify-success"} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.text}</p>}
      {displayedTracks.length >= maxSetTracks && <p className="dj-spotify-hint">Set is full at 100 songs. Remove one to add another.</p>}
      {displayedTracks.length > 0 && !canQueue && queueingUri === null && <p className="dj-spotify-hint">Choose an active, available Spotify device to queue a song.</p>}
    </section>
    <SpotifyMediaView {...mediaProps} onCommand={runCommand} />
  </div>;
}
