import { describe, expect, it, vi } from "vitest";
import type { SpotifyRuntimeSnapshot } from "../../../shared/spotify";
import { pauseSpotifyBeforeLocal } from "./playbackSafety";

function runtime(state: "playing" | "paused", connected = true, stale = false): SpotifyRuntimeSnapshot {
  return {
    connection: { state: connected ? "connected" : "offline", clientIdConfigured: true, account: { id: "test", displayName: "Test" }, authorizationExpiresAt: null, message: null, updatedAt: null },
    media: { currentItem: null, playbackState: state, progressSeconds: 0, volumePercent: 50, queuePreview: [], selectedDevice: null, savedContent: [], devices: [], shuffle: false, repeat: "off", restrictions: [], confirmedAt: new Date().toISOString(), stale },
    devices: [], playlists: [], search: null, commands: []
  };
}

describe("DJ source separation", () => {
  it("waits for a confirmed Spotify pause before allowing local audio", async () => {
    let finish!: (value: SpotifyRuntimeSnapshot) => void;
    const send = vi.fn(() => new Promise<SpotifyRuntimeSnapshot>(resolve => { finish = resolve; }));
    let allowed = false;
    const result = pauseSpotifyBeforeLocal(runtime("playing"), send).then(() => { allowed = true; });
    expect(send).toHaveBeenCalledWith({ kind: "pause" });
    expect(allowed).toBe(false);
    finish(runtime("paused"));
    await result;
    expect(allowed).toBe(true);
  });
  it("blocks audio when pausing fails or Spotify still reports playing", async () => {
    await expect(pauseSpotifyBeforeLocal(runtime("playing"), async () => runtime("playing"))).rejects.toThrow(/pause/i);
    await expect(pauseSpotifyBeforeLocal(runtime("playing"), async () => runtime("paused", true, true))).rejects.toThrow(/pause/i);
    const send = vi.fn();
    await expect(pauseSpotifyBeforeLocal(runtime("playing", false), send)).rejects.toThrow(/Spotify/);
    expect(send).not.toHaveBeenCalled();
  });
  it("does not send commands when Spotify is already paused or not configured", async () => {
    const send = vi.fn();
    await pauseSpotifyBeforeLocal(runtime("paused"), send);
    await pauseSpotifyBeforeLocal(undefined, send);
    expect(send).not.toHaveBeenCalled();
  });
});
