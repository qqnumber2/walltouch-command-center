import type { SpotifyCommand, SpotifyRuntimeSnapshot } from "../../../shared/spotify";

/** Spotify remains a separate remote player; never feed or overlap it with the mixer. */
export async function pauseSpotifyBeforeLocal(
  runtime: SpotifyRuntimeSnapshot | undefined,
  send: (command: SpotifyCommand) => Promise<SpotifyRuntimeSnapshot>
): Promise<void> {
  if (!runtime) return;
  if (runtime.connection.state !== "connected") {
    if (runtime.media.playbackState === "playing") throw new Error("Reconnect Spotify and pause it before playing local decks.");
    return;
  }
  if (!runtime.media.stale && ["paused", "stopped"].includes(runtime.media.playbackState)) return;
  const paused = await send({ kind: "pause" });
  if (paused.connection.state !== "connected" || paused.media.stale || !["paused", "stopped"].includes(paused.media.playbackState)) {
    throw new Error("Spotify did not confirm a pause. Pause it in Music, then try the deck again.");
  }
}
