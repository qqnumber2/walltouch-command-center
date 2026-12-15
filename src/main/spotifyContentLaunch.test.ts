import { openSpotifyContent } from "./spotifyContentLaunch";

describe("Spotify content launch", () => {
  it("constructs an exact Spotify HTTPS destination for validated content", async () => {
    const external = vi.fn(async () => undefined);
    await openSpotifyContent("spotify:track:4uLU6hMCjMI75M1A2tKUQC", () => true, external);
    expect(external).toHaveBeenCalledExactlyOnceWith("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
  });

  it("rejects missing user activation and malformed content before launching", async () => {
    const external = vi.fn(async () => undefined);
    await expect(openSpotifyContent("spotify:track:4uLU6hMCjMI75M1A2tKUQC", () => false, external)).rejects.toThrow();
    for (const uri of ["https://evil.test/a", "spotify:track:../../evil", "spotify:track:4uLU6hMCjMI75M1A2tKUQC?x=1"]) {
      await expect(openSpotifyContent(uri, () => true, external)).rejects.toThrow();
    }
    expect(external).not.toHaveBeenCalled();
  });
});
