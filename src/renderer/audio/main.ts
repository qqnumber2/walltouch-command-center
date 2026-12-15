import type { AudioEvent } from "../../shared/audioContracts";
import { AudioHost } from "./AudioHost";
import { installQualificationAudioMetrics } from "./qualificationAudioMetrics";

const assetUrls: Record<AudioEvent, URL> = {
  commit: new URL("../assets/audio/commit.wav", import.meta.url),
  failure: new URL("../assets/audio/failure.wav", import.meta.url),
  swipe: new URL("../assets/audio/swipe.wav", import.meta.url)
};

void initialize().catch(() => window.wallTouchAudio?.reportStatus({ status: "failed" }));

async function initialize(): Promise<void> {
  const api = window.wallTouchAudio;
  if (!api) throw new Error("Audio preload is unavailable");
  const context = new AudioContext({ latencyHint: "interactive", sampleRate: 48_000 });
  const gain = context.createGain();
  gain.gain.value = 0.08;
  gain.connect(context.destination);
  const entries = await Promise.all(Object.entries(assetUrls).map(async ([event, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Audio asset unavailable");
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    return [event as AudioEvent, decoded] as const;
  }));
  const buffers = Object.fromEntries(entries) as Record<AudioEvent, AudioBuffer>;
  const liveSources = new Set<AudioBufferSourceNode>();
  const host = new AudioHost({
    now: () => performance.now(),
    contextState: () => context.state,
    start: (event, onEnded) => {
      const source = context.createBufferSource();
      source.buffer = buffers[event];
      source.connect(gain);
      liveSources.add(source);
      source.addEventListener("ended", onEnded, { once: true });
      source.start();
      return () => {
        liveSources.delete(source);
        try { source.stop(); } catch { /* A naturally ended node is already stopped. */ }
        source.disconnect();
      };
    },
    clearNodes: () => {
      for (const source of liveSources) {
        try { source.stop(); } catch { /* An ended node may already be stopped. */ }
        source.disconnect();
      }
      liveSources.clear();
    },
    resume: () => context.resume()
  });
  const removeQualificationMetrics = installQualificationAudioMetrics(host);
  window.addEventListener("beforeunload", removeQualificationMetrics, { once: true });
  let priorState = context.state;
  context.addEventListener("statechange", () => {
    if (priorState !== "running" && context.state === "running") host.handle({ type: "clear", reason: "audio-context-resume" });
    priorState = context.state;
  });
  window.addEventListener("blur", () => host.handle({ type: "clear", reason: "blur" }));
  api.onAudioCommand((command) => host.handle(command));
  api.reportStatus({ status: "ready" });
}
