import { useRef, useState, type JSX } from "react";
import { ListMusic, Music2, Pause, Play, RefreshCw, Search, SkipBack, SkipForward, Speaker, Volume1, Volume2 } from "lucide-react";
import type { ConnectionSnapshot, MediaSnapshot } from "../../../shared/contracts";
import type { SpotifyCommand } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { useSpotifyProgress } from "../useSpotifyProgress";
import "./home-spotify-widget.css";

export type SpotifyWidgetSection = "search" | "queue" | "library" | "devices";

interface Props {
  media: MediaSnapshot;
  connection: ConnectionSnapshot["spotify"];
  onOpen: (section?: SpotifyWidgetSection) => void;
  onCommand?: (command: SpotifyCommand) => Promise<void>;
  onRefresh?: () => Promise<void>;
  reducedMotion?: boolean;
  suspended?: boolean;
}

export function HomeSpotifyWidget({ media, connection, onOpen, onCommand, onRefresh, reducedMotion = false, suspended = false }: Props): JSX.Element {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [seekDraft, setDraft] = useState<{ key: string; value: number } | null>(null);
  const busy = useRef(false);
  const seeking = useRef<string | null>(null);
  const item = media.currentItem;
  const devices = media.devices ?? [];
  const device = media.selectedDevice?.active ? media.selectedDevice : devices.find(value => value.active);
  const seekKey = JSON.stringify([item?.id, device?.id, device?.name]);
  const draft = seekDraft?.key === seekKey ? seekDraft.value : null;
  const live = connection.state === "live" && !media.stale;
  const writable = live && !!device?.available && !device.restricted && !!onCommand;
  const restrictions = new Set(media.restrictions ?? []);
  const playing = media.playbackState === "playing";
  const playKind = playing ? "pause" : "play";
  const progress = useSpotifyProgress({ progressSeconds: media.progressSeconds, durationSeconds: item?.durationSeconds ?? 0, confirmedAt: media.confirmedAt, playing, active: live, reducedMotion, suspended });
  const canSeek = writable && !!item?.durationSeconds && !restrictions.has("seek") && !pending;
  const canVolume = writable && device?.supportsVolume !== false && !restrictions.has("volume") && !pending;
  const state = !live ? (connection.state === "offline" || connection.state === "stale" || media.stale ? "Spotify unavailable · refresh to retry" : "Review Spotify connection in Media") : !device?.available ? "Open Spotify on a device, then refresh" : `${playing ? "Playing" : item ? "Paused" : "Ready"} on ${device.name}`;

  const perform = async (action: () => Promise<void>): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(false);
    try { await action(); } catch { setError(true); }
    finally { busy.current = false; setPending(false); }
  };
  const command = (value: SpotifyCommand): void => {
    const restriction = value.kind === "next" ? "skip-next" : value.kind === "previous" ? "skip-previous" : value.kind === "add-to-queue" ? "queue" : value.kind;
    if (!onCommand || !live || restrictions.has(restriction) || (value.kind !== "transfer-device" && !writable)) return;
    void perform(() => onCommand(value));
  };
  const cancelSeek = (): void => { seeking.current = null; setDraft(null); };
  const commitSeek = (seconds: number): void => {
    if (seeking.current === seekKey && canSeek) command({ kind: "seek", positionMs: Math.round(Math.max(0, Math.min(item?.durationSeconds ?? 0, seconds)) * 1000) });
    cancelSeek();
  };

  return <aside className="home-spotify" aria-label="Spotify Home player" data-playback-state={media.playbackState}>
    <div className="home-spotify-body">
      <div className="home-spotify-main">
        <Pressable className="home-spotify-track" aria-label={item ? `Open Media for ${item.title}` : "Open Spotify player"} onClick={() => onOpen()}>
          <span className="home-spotify-art">{item?.artworkUrl ? <img src={item.artworkUrl} alt="" /> : <Music2 aria-hidden="true" />}</span>
          <span className="home-spotify-copy"><small>SPOTIFY</small><strong>{item?.title ?? "Your music, right here"}</strong><span>{item?.subtitle ?? "Search a song or choose a playlist"}</span></span>
        </Pressable>
        <div className="home-spotify-transport">
          <Pressable className="home-spotify-skip" aria-label="Previous Spotify" disabled={!writable || !item || pending || restrictions.has("skip-previous")} onClick={() => command({ kind: "previous" })}><SkipBack /></Pressable>
          <Pressable className="home-spotify-play" aria-label={playing ? "Pause Spotify" : "Play Spotify"} disabled={!writable || pending || restrictions.has(playKind)} onClick={() => command({ kind: playKind })}>{playing ? <Pause /> : <Play />}</Pressable>
          <Pressable className="home-spotify-skip" aria-label="Next Spotify" disabled={!writable || !item || pending || restrictions.has("skip-next")} onClick={() => command({ kind: "next" })}><SkipForward /></Pressable>
        </div>
      </div>
      <div className="home-spotify-progress">
        <input aria-label="Spotify playback position" type="range" min={0} max={item?.durationSeconds || 1} step={1} value={draft ?? progress} disabled={!canSeek}
          onPointerDown={() => { seeking.current = seekKey; }} onPointerCancel={cancelSeek} onBlur={cancelSeek}
          onChange={event => setDraft({ key: seekKey, value: Number(event.target.value) })} onPointerUp={event => commitSeek(Number(event.currentTarget.value))}
          onKeyDown={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) seeking.current = seekKey; }}
          onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) commitSeek(Number(event.currentTarget.value)); }} />
        <span><time>{duration(draft ?? progress)}</time><time>{duration(item?.durationSeconds ?? 0)}</time></span>
      </div>
      <div className="home-spotify-shortcuts">
        <Pressable aria-label="Search music" onClick={() => onOpen("search")}><Search /><span>Search</span></Pressable>
        <Pressable aria-label="View Spotify queue" onClick={() => onOpen("queue")}><ListMusic /><span>Queue</span></Pressable>
        <Pressable aria-label="Open Spotify playlists" onClick={() => onOpen("library")}><Music2 /><span>Playlists</span></Pressable>
      </div>
      <div className="home-spotify-device-row">
        <label className="home-spotify-device"><Speaker aria-hidden="true" /><select aria-label="Spotify playback device" value={device?.id ?? ""} disabled={!live || !onCommand || pending || restrictions.has("transfer-device") || !devices.some(value => value.available && !value.restricted)} onChange={event => { if (event.target.value) command({ kind: "transfer-device", deviceId: event.target.value, play: playing }); }}>
          {!device?.id && <option value="">{device?.name ?? "Choose a speaker"}</option>}
          {device?.id && !devices.some(value => value.id === device.id) && <option value={device.id}>{device.name}</option>}
          {devices.map(value => <option key={value.id} value={value.id} disabled={!value.available || value.restricted}>{value.name}{!value.available ? " · unavailable" : ""}</option>)}
        </select></label>
        <div className="home-spotify-volume"><Pressable aria-label="Lower Spotify volume" disabled={!canVolume || media.volumePercent <= 0} onClick={() => command({ kind: "volume", volumePercent: Math.max(0, media.volumePercent - 10) })}><Volume1 /></Pressable><span>{media.volumePercent}%</span><Pressable aria-label="Raise Spotify volume" disabled={!canVolume || media.volumePercent >= 100} onClick={() => command({ kind: "volume", volumePercent: Math.min(100, media.volumePercent + 10) })}><Volume2 /></Pressable></div>
        {onRefresh && <Pressable className="home-spotify-refresh" aria-label="Refresh Spotify devices and playback" disabled={pending} onClick={() => void perform(onRefresh)}><RefreshCw /></Pressable>}
      </div>
      <div className="home-spotify-status"><span>{state}</span></div>
      {media.queuePreview[0] && <Pressable className="home-spotify-up-next" aria-label={`View queue: ${media.queuePreview[0].title} up next`} onClick={() => onOpen("queue")}><small>UP NEXT</small><span>{media.queuePreview[0].title} · {media.queuePreview[0].subtitle}</span></Pressable>}
      {(pending || error) && <span className="home-spotify-feedback" role={error ? "alert" : "status"}>{error ? "Not confirmed. Last known playback is shown; try again." : "Waiting for Spotify…"}</span>}
    </div>
  </aside>;
}

function duration(seconds: number): string { const value = Math.max(0, Math.floor(seconds)); return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`; }
