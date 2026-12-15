import type { AudioHost } from "./AudioHost";

export function installQualificationAudioMetrics(host: Pick<AudioHost, "liveNodeCount">): () => void {
  void host;
  return () => undefined;
}
