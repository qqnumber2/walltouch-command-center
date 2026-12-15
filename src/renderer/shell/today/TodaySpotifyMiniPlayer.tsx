import { Pause, Play } from "lucide-react";
import { useRef, useState, type JSX } from "react";
import type { ConnectionSnapshot, MediaSnapshot } from "../../../shared/contracts";
import type { SpotifyCommand } from "../../../shared/spotify";
import { Pressable } from "../../shared/interaction/Pressable";
import { useSpotifyProgress } from "../useSpotifyProgress";

export interface TodaySpotifyMiniPlayerProps {
  readonly media: MediaSnapshot;
  readonly connection: ConnectionSnapshot["spotify"];
  readonly onOpen: () => void;
  readonly onCommand?: (command: SpotifyCommand) => Promise<void> | void;
  readonly reducedMotion?: boolean;
  readonly suspended?: boolean;
}

export function TodaySpotifyMiniPlayer({ media, connection, onOpen, onCommand, reducedMotion = false, suspended = false }: TodaySpotifyMiniPlayerProps): JSX.Element | null {
  const [commandError, setCommandError] = useState<string | null>(null);
  const [commandPending, setCommandPending] = useState(false);
  const pendingRef = useRef(false);
  const item = media.currentItem;
  const live = connection.state === "live";
  const hasActiveDevice = media.selectedDevice?.active === true || media.devices?.some((device) => device.active) === true;
  const writable = live && media.stale !== true && hasActiveDevice;
  const progress = useSpotifyProgress({
    progressSeconds: media.progressSeconds,
    durationSeconds: item?.durationSeconds ?? 0,
    confirmedAt: media.confirmedAt,
    playing: media.playbackState === "playing",
    active: writable,
    reducedMotion,
    suspended
  });
  if (!item) return null;
  const commandKind = media.playbackState === "playing" ? "pause" : "play";
  const restricted = new Set(media.restrictions ?? []).has(commandKind);
  const runCommand = async (): Promise<void> => {
    if (pendingRef.current || !writable || restricted) return;
    if (!onCommand) {
      onOpen();
      return;
    }
    pendingRef.current = true;
    setCommandPending(true);
    setCommandError(null);
    try {
      await onCommand({ kind: commandKind });
    } catch {
      setCommandError("Spotify did not confirm that control. The last confirmed state is still shown. Try the playback control again.");
    } finally {
      pendingRef.current = false;
      setCommandPending(false);
    }
  };

  return <aside className="today-spotify-mini" aria-label="Spotify mini player" data-playback-state={media.playbackState}>
    <Pressable className="today-spotify-open" onClick={onOpen} aria-label={`Open Media for ${item.title}`}>
      {item.artworkUrl
        ? <img src={item.artworkUrl} alt="" />
        : <span className="today-spotify-artwork-placeholder" aria-hidden="true" />}
      <span className="today-spotify-copy">
        <small>{media.stale || connection.state === "stale" ? "LAST CONFIRMED" : "SPOTIFY"}</small>
        <strong>{item.title}</strong>
        {commandPending
          ? <span role="status" style={{ whiteSpace: "normal", overflow: "visible", color: "inherit", lineHeight: 1.15 }}>Waiting for Spotify…</span>
          : commandError
            ? <span role="alert" aria-label={commandError} title={commandError} style={{ whiteSpace: "normal", overflow: "visible", color: "inherit", lineHeight: 1.15 }}>Not confirmed</span>
            : <span>{item.subtitle}</span>}
      </span>
      <span className="today-spotify-progress" role="progressbar" aria-label="Playback progress" aria-valuemin={0} aria-valuemax={item.durationSeconds} aria-valuenow={Math.floor(progress)}><i style={{ width: `${progressPercent(progress, item.durationSeconds)}%` }} /></span>
    </Pressable>
    <Pressable className="today-spotify-toggle" style={{ minHeight: "72px", minWidth: "72px", touchAction: "manipulation" }} aria-label={commandKind === "pause" ? "Pause Spotify" : "Play Spotify"} aria-busy={commandPending} disabled={!writable || restricted || commandPending} onClick={() => void runCommand()}>{commandKind === "pause" ? <Pause /> : <Play />}</Pressable>
  </aside>;
}

function progressPercent(progressSeconds: number, duration: number): number {
  if (duration <= 0) return 0;
  return Math.max(0, Math.min(100, progressSeconds / duration * 100));
}
