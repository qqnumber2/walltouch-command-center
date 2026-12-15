import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisualThemeId } from "../../../shared/themeContracts";
import { CinematicThemeBackground, retryCinematicPlayback, useCinematicPlaybackFailed } from "./CinematicThemeBackground";

const additionalCinematicAssetCases = [
  ["voltage", "voltage/scene-master.webp", "voltage/cinematic-loop-v1.mp4"],
  ["stillwater", "stillwater/scene-master.webp", "stillwater/cinematic-loop-v1.mp4"],
  ["playhouse", "playhouse/scene-master.webp", "playhouse/cinematic-loop-v1.mp4"],
  ["solstice", "solstice/scene-master.webp", "solstice/cinematic-loop-v1.mp4"],
  ["orbital", "orbital/scene-master.webp", "orbital/cinematic-loop-v1.mp4"],
  ["studio", "studio/scene-master.webp", "studio/cinematic-loop-v1.mp4"],
  ["open-house", "open-house/gallery-environment.webp", "open-house/cinematic-loop-v1.mp4"],
  ["gallery-two", "gallery-two/gallery-environment.webp", "gallery-two/cinematic-loop-v1.mp4"],
  ["colorful", "colorful/daybook-environment.webp", "colorful/cinematic-loop-v1.mp4"],
  ["techno", "techno/base.webp", "techno/cinematic-loop-v1.mp4"],
  ["deep-space", "deep-space/starfall-environment.webp", "deep-space/cinematic-loop-v1.mp4"],
  ["deep-sea", "deep-sea/base.webp", "deep-sea/cinematic-loop-v1.mp4"],
  ["fantasy", "fantasy/base.webp", "fantasy/cinematic-loop-v1.mp4"],
  ["nature", "nature/base.webp", "nature/cinematic-loop-v1.mp4"],
  ["signal-lattice", "signal-lattice/base.webp", "signal-lattice/cinematic-loop-v1.mp4"],
  ["bathysphere", "bathysphere/environment-v2.webp", "bathysphere/cinematic-loop-v1.mp4"],
  ["moonlit-archive", "moonlit-archive/environment-v2.webp", "moonlit-archive/cinematic-loop-v1.mp4"],
  ["living-canopy", "living-canopy/environment-v2.webp", "living-canopy-cinematic/loop.mp4"]
] as const satisfies readonly (readonly [VisualThemeId, string, string])[];

let visibility: DocumentVisibilityState;
beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("CinematicThemeBackground", () => {
  it("stops decoding a retained player outside the visible viewport", () => {
    let observe!: IntersectionObserverCallback;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) { observe = callback; }
      observe() {} disconnect() {}
    });
    const view = render(<CinematicThemeBackground themeId="stillwater" animated />);
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    act(() => observe([{ isIntersecting: true, intersectionRect: { width: 0, height: 100 } } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "poster");
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();
    act(() => observe([{ isIntersecting: true, intersectionRect: { width: 1, height: 1 } } as IntersectionObserverEntry], {} as IntersectionObserver));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
  it("pauses on blackout and resumes only after waking", () => {
    render(<CinematicThemeBackground themeId="stillwater" animated />);
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    act(() => { document.documentElement.dataset.walltouchBlackout = "true"; window.dispatchEvent(new Event("walltouch:blackout")); });
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    act(() => { delete document.documentElement.dataset.walltouchBlackout; window.dispatchEvent(new Event("walltouch:blackout")); });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
  it("retains mounted failures for late subscribers and scopes retry and cleanup by theme", () => {
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    const first = render(<CinematicThemeBackground themeId="solstice" animated />);
    const second = render(<CinematicThemeBackground themeId="orbital" animated />);
    fireEvent.error(first.container.querySelector("video")!);
    fireEvent.error(second.container.querySelector("video")!);
    function Status() { const failed = useCinematicPlaybackFailed("solstice"); return <output>{failed ? "failed" : "healthy"}</output>; }
    const status = render(<Status />);
    expect(status.container).toHaveTextContent("failed");
    act(() => retryCinematicPlayback("orbital"));
    expect(first.container.querySelector('[data-cinematic-state="fallback"]')).toBeInTheDocument();
    expect(second.container.querySelector('[data-cinematic-state="fallback"]')).not.toBeInTheDocument();
    second.unmount();
    expect(status.container).toHaveTextContent("failed");
    first.unmount();
    expect(status.container).toHaveTextContent("healthy");
  });

  it("leaves a repeated autoplay failure on its poster without automatic retry loops", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error("Playback blocked"));
    const view = render(<CinematicThemeBackground themeId="orbital" animated />);
    await waitFor(() => expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "fallback"));
    act(() => retryCinematicPlayback("orbital"));
    await waitFor(() => expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "fallback"));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
  });
  it("recovers a failed decoder on an explicit retry without changing the theme", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    const view = render(<CinematicThemeBackground themeId="open-house" animated />);
    fireEvent.error(view.container.querySelector("video")!);
    expect(view.container.querySelector('[data-cinematic-state="fallback"]')).toBeInTheDocument();
    act(() => window.dispatchEvent(new Event("walltouch:retry-cinematic")));
    fireEvent.loadedData(view.container.querySelector("video")!);
    await waitFor(() => expect(view.container.querySelector('[data-cinematic-state="playing"]')).toBeInTheDocument());
  });
  it.each(additionalCinematicAssetCases)("uses the additive %s loop and currently visible full-environment poster", (themeId, posterPath, loopPath) => {
    const view = render(<CinematicThemeBackground themeId={themeId} animated />);
    expect(view.container.querySelector("video")).toHaveAttribute("src", expect.stringContaining(loopPath));
    expect(view.container.querySelector("img")).toHaveAttribute("src", expect.stringContaining(posterPath));
  });

  it("selects Aurora Falls artwork from its explicit theme identity", () => {
    const view = render(<CinematicThemeBackground themeId="aurora-falls-cinematic" animated />);
    expect(view.container.querySelector("[data-cinematic-background='aurora-falls-cinematic']")).toBeTruthy();
    expect(view.container.querySelector("video")?.getAttribute("src")).toContain("aurora-falls-cinematic/loop.mp4");
    expect(view.container.querySelector("img")?.getAttribute("src")).toContain("aurora-falls-cinematic/environment-v1.webp");
  });

  it("restarts cleanly when the cinematic theme identity changes", () => {
    const view = render(<CinematicThemeBackground themeId="open-house" animated />);
    fireEvent.error(view.container.querySelector("video")!);
    expect(view.container.querySelector("[data-cinematic-state='fallback']")).toBeTruthy();
    view.rerender(<CinematicThemeBackground themeId="colorful" animated />);
    expect(view.container.querySelector("[data-cinematic-state='fallback']")).toBeNull();
    expect(view.container.querySelector("video")?.getAttribute("src")).toContain("colorful/cinematic-loop-v1.mp4");
  });
  it("pauses immediately for live OS reduced motion, resumes without parent rerender, and removes its listener", () => {
    const query = Object.assign(new EventTarget(), { matches: false, media: "(prefers-reduced-motion: reduce)", onchange: null, addListener: vi.fn(), removeListener: vi.fn() });
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(query as MediaQueryList));
    const removeListener = vi.spyOn(query, "removeEventListener");
    const view = render(<CinematicThemeBackground animated />);
    const video = view.container.querySelector("video")!;
    fireEvent.loadedData(video);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "playing");
    vi.mocked(video.pause).mockClear();
    act(() => { query.matches = true; query.dispatchEvent(new Event("change")); });
    expect(video.pause).toHaveBeenCalled();
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "poster");
    expect(video.play).toHaveBeenCalledTimes(1);
    act(() => { query.matches = false; query.dispatchEvent(new Event("change")); });
    expect(video.play).toHaveBeenCalledTimes(2);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "playing");
    view.unmount();
    expect(removeListener).toHaveBeenCalledWith("change", expect.any(Function));
    act(() => { query.matches = true; query.dispatchEvent(new Event("change")); query.matches = false; query.dispatchEvent(new Event("change")); });
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it("plays only while enabled and visible, then pauses and removes its visibility listener on unmount", async () => {
    const view = render(<CinematicThemeBackground animated={false} poster="/poster.webp" />);
    const video = view.container.querySelector("video")!;
    expect(video).toBeInstanceOf(HTMLVideoElement);
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.controls).toBe(false);
    expect(video.tabIndex).toBe(-1);
    expect(video.play).not.toHaveBeenCalled();

    view.rerender(<CinematicThemeBackground animated poster="/poster.webp" />);
    await waitFor(() => expect(video.play).toHaveBeenCalledTimes(1));
    fireEvent.loadedData(video);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "playing");
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    expect(video.pause).toHaveBeenCalled();
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "poster");
    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(video.play).toHaveBeenCalledTimes(2));
    view.rerender(<CinematicThemeBackground animated={false} poster="/poster.webp" />);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "poster");
    const pausesBeforeUnmount = vi.mocked(video.pause).mock.calls.length;
    view.unmount();
    expect(video.pause).toHaveBeenCalledTimes(pausesBeforeUnmount + 1);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it("retains its poster after a rejected play request or a video decode error", async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new Error("Decoder unavailable"));
    const view = render(<CinematicThemeBackground animated poster="/poster.webp" />);
    await waitFor(() => expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "fallback"));
    expect(view.container.querySelector("img")).toHaveAttribute("src", "/poster.webp");
    expect(view.container.querySelector("video")!.pause).toHaveBeenCalled();
    view.unmount();

    vi.mocked(HTMLMediaElement.prototype.play).mockResolvedValue(undefined);
    const decoded = render(<CinematicThemeBackground animated poster="/poster.webp" />);
    fireEvent.error(decoded.container.querySelector("video")!);
    expect(decoded.container.firstChild).toHaveAttribute("data-cinematic-state", "fallback");
    expect(decoded.container.querySelector("img")).toHaveAttribute("src", "/poster.webp");
  });

  it("ignores a stale play rejection after hiding and successfully resuming", async () => {
    let rejectOldPlay!: (reason: Error) => void;
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectOldPlay = reject; }));
    const view = render(<CinematicThemeBackground animated />);
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    await act(async () => { rejectOldPlay(new Error("Play interrupted by pause")); });
    fireEvent.loadedData(view.container.querySelector("video")!);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "playing");
  });

  it("seeks deterministic capture frames without playing", () => {
    const view = render(<CinematicThemeBackground animated fixedPhaseMs={12500} />);
    const video = view.container.querySelector("video")!;
    Object.defineProperty(video, "duration", { configurable: true, value: 10 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(2.5);
    expect(video.play).not.toHaveBeenCalled();
    fireEvent.seeked(video);
    expect(view.container.firstChild).toHaveAttribute("data-cinematic-state", "fixed");
  });
});
