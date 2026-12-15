import { spotifyResourceUriSchema } from "../shared/spotify";
import { assertFreshUserActivation } from "./applications/ipc";

export async function openSpotifyContent(
  uri: string,
  hasRecentGesture: () => boolean,
  openExternal: (url: string) => Promise<void>
): Promise<void> {
  const validated = spotifyResourceUriSchema.parse(uri);
  assertFreshUserActivation(hasRecentGesture);
  const [, kind, id] = validated.split(":");
  await openExternal(`https://open.spotify.com/${kind}/${id}`);
}
