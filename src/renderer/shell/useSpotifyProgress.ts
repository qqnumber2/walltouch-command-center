import { useEffect, useState } from "react";

interface SpotifyProgressInput {
  readonly progressSeconds: number;
  readonly durationSeconds: number;
  readonly confirmedAt?: string;
  readonly playing: boolean;
  readonly active: boolean;
  readonly reducedMotion?: boolean;
  readonly suspended?: boolean;
}

export function useSpotifyProgress({
  progressSeconds,
  durationSeconds,
  confirmedAt,
  playing,
  active,
  reducedMotion = false,
  suspended = false
}: SpotifyProgressInput): number {
  const clockKey = `${confirmedAt ?? ""}|${progressSeconds}|${durationSeconds}|${playing}|${active}|${suspended}`;
  const [clock, setClock] = useState(() => ({ key: clockKey, nowMs: Date.now() }));
  const [documentVisible, setDocumentVisible] = useState(() => document.visibilityState !== "hidden");
  const confirmedMs = confirmedAt ? Date.parse(confirmedAt) : Number.NaN;
  const canAdvance = playing && active && !suspended && documentVisible && Number.isFinite(confirmedMs) && durationSeconds > 0;

  useEffect(() => {
    const updateVisibility = (): void => setDocumentVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    if (!canAdvance) return;
    const completionMs = confirmedMs + Math.max(0, durationSeconds - progressSeconds) * 1_000;
    const update = (): void => {
      if (document.visibilityState === "hidden") return;
      setClock({ key: clockKey, nowMs: Date.now() });
      if (Date.now() >= completionMs) globalThis.clearInterval(timer);
    };
    const timer = globalThis.setInterval(update, reducedMotion ? 5_000 : 1_000);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [canAdvance, clockKey, confirmedMs, durationSeconds, progressSeconds, reducedMotion]);

  if (!canAdvance) return clamp(progressSeconds, 0, durationSeconds);
  const evaluationMs = clock.key === clockKey ? clock.nowMs : confirmedMs;
  const elapsedSeconds = Math.max(0, evaluationMs - confirmedMs) / 1_000;
  return clamp(progressSeconds + elapsedSeconds, 0, durationSeconds);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
