import type { AudioHost } from "./AudioHost";

type AudioMetricsHost = Pick<AudioHost, "liveNodeCount">;

export function installQualificationAudioMetrics(host: AudioMetricsHost): () => void {
  const controller = Object.freeze({
    sample: (): { liveAudioNodeCount: number } => ({ liveAudioNodeCount: host.liveNodeCount() })
  });
  Object.defineProperty(window, "wallTouchQualificationAudioMetrics", {
    configurable: true,
    enumerable: false,
    writable: false,
    value: controller
  });
  return () => {
    if (window.wallTouchQualificationAudioMetrics === controller) delete window.wallTouchQualificationAudioMetrics;
  };
}
