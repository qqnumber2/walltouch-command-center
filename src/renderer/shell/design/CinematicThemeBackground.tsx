import { useEffect, useRef, useState, useSyncExternalStore, type JSX } from "react";
import { type VisualThemeId } from "../../../shared/themeContracts";
import { cinematicThemeAssets } from "./cinematicThemeAssets";
import { useBlackout } from "../../shared/interaction/useBlackout";
import "./cinematic-theme-background.css";

export type CinematicThemeId = VisualThemeId;

const players = new Map<symbol, { themeId: VisualThemeId; failed: boolean }>();
const listeners = new Set<() => void>();
const notifyPlayback = (): void => { for (const listener of listeners) listener(); };
const subscribePlayback = (listener: () => void): (() => void) => { listeners.add(listener); return () => listeners.delete(listener); };
/** Snapshot only mounted players; one preview cannot clear another player's failure. */
export function useCinematicPlaybackFailed(themeId: VisualThemeId): boolean {
  return useSyncExternalStore(subscribePlayback, () => [...players.values()].some(player => player.themeId === themeId && player.failed), () => false);
}
/** Explicit, scoped retry only. Decode/autoplay failures never start a retry loop. */
export function retryCinematicPlayback(themeId?: VisualThemeId): void {
  window.dispatchEvent(new CustomEvent("walltouch:retry-cinematic", { detail: { themeId } }));
}

export interface CinematicThemeBackgroundProps {
  readonly animated: boolean;
  readonly themeId?: CinematicThemeId;
  readonly poster?: string;
  readonly fixedPhaseMs?: number | undefined;
}

/** A local decoded video owns its cadence; UI callback sampling is not video FPS. */
export function CinematicThemeBackground(props: CinematicThemeBackgroundProps): JSX.Element {
  return <CinematicPlayer key={props.themeId ?? "living-canopy-cinematic"} {...props} />;
}

function CinematicPlayer({ animated, themeId = "living-canopy-cinematic", poster: posterOverride, fixedPhaseMs }: CinematicThemeBackgroundProps): JSX.Element | null {
  const asset = cinematicThemeAssets[themeId];
  const loopUrl = asset?.loop;
  const defaultPoster = asset?.poster;
  const poster = posterOverride ?? defaultPoster;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const [inViewport, setInViewport] = useState(true);
  const [motionQuery] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)"));
  const [reducedMotion, setReducedMotion] = useState(() => motionQuery?.matches ?? false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryGeneration, setRetryGeneration] = useState(0);
  const playerId = useRef(Symbol("cinematic-player"));
  const capturePhase = fixedPhaseMs !== undefined && Number.isFinite(fixedPhaseMs) && fixedPhaseMs >= 0 ? fixedPhaseMs / 1000 : null;
  const blackout = useBlackout();
  const enabled = animated && visible && (inViewport || capturePhase !== null) && !blackout && !reducedMotion && !failed;
  const running = enabled && capturePhase === null;

  useEffect(() => {
    const id = playerId.current;
    players.set(id, { themeId, failed });
    notifyPlayback();
    return () => { players.delete(id); notifyPlayback(); };
  }, [themeId, failed]);

  useEffect(() => {
    const retry = (event: Event): void => {
      const requested = (event as CustomEvent<{ themeId?: VisualThemeId }>).detail?.themeId;
      if (!failed || (requested && requested !== themeId)) return;
      setReady(false);
      setFailed(false);
      videoRef.current?.load();
      setRetryGeneration(generation => generation + 1);
    };
    window.addEventListener("walltouch:retry-cinematic", retry);
    return () => window.removeEventListener("walltouch:retry-cinematic", retry);
  }, [failed, themeId]);

  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      setInViewport(entries.some(entry => entry.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0));
    }, { threshold: [0, Number.EPSILON] });
    observer.observe(video);
    return () => observer.disconnect();
  }, [loopUrl]);

  useEffect(() => {
    if (!motionQuery) return;
    const update = (): void => setReducedMotion(motionQuery.matches);
    motionQuery.addEventListener("change", update);
    return () => motionQuery.removeEventListener("change", update);
  }, [motionQuery]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    video.muted = true;
    if (running) {
      void video.play().catch(() => {
        // A pause/unmount can reject the previous request after a new one starts.
        if (!cancelled) { video.pause(); setFailed(true); }
      });
    } else {
      video.pause();
      if (enabled && capturePhase !== null && video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = capturePhase % video.duration;
      }
    }
    return () => { cancelled = true; video.pause(); };
  }, [running, enabled, capturePhase, themeId, loopUrl, retryGeneration]);

  const state = failed ? "fallback" : enabled && ready ? capturePhase === null ? "playing" : "fixed" : "poster";
  if (!asset) return null;
  return <div className="cinematic-theme-background" data-cinematic-background={themeId} data-cinematic-state={state} aria-hidden="true" style={{ pointerEvents: "none" }}>
    <img className="cinematic-theme-poster" src={poster} alt="" draggable={false} />
    <video ref={videoRef} className="cinematic-theme-video" src={loopUrl} poster={poster} muted loop playsInline preload="metadata" tabIndex={-1} disablePictureInPicture
      onLoadedMetadata={event => {
        const video = event.currentTarget;
        if (enabled && capturePhase !== null && Number.isFinite(video.duration) && video.duration > 0) video.currentTime = capturePhase % video.duration;
      }}
      onLoadedData={event => { if (!event.currentTarget.seeking) setReady(true); }}
      onSeeked={() => setReady(true)}
      onError={() => { videoRef.current?.pause(); setFailed(true); }} />
  </div>;
}
