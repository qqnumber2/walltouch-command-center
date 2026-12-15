import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TodayCanvas } from "./TodayCanvas";
import { todayProofNow, todayProofSnapshot } from "./TodayProofFixture";
import { performanceLatch } from "../design/performanceLatch";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => { cleanup(); performanceLatch.resetForDiagnostics(); vi.restoreAllMocks(); localStorage.removeItem("walltouch-home-widgets"); });

it("keeps exactly one cinematic player behind a saved custom concept arrangement", async () => {
  localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, themeLayouts: { orbital: { customized: true, widgets: defaultHomeWidgets.widgets } } }));
  const snapshot = structuredClone(todayProofSnapshot); snapshot.settings.motionLevel = "cinematic";
  const view = render(<TodayCanvas visualTheme="orbital" snapshot={snapshot} now={todayProofNow} onNavigate={vi.fn()} onSelectHeadline={vi.fn()} motionLevel="cinematic" />);
  await waitFor(() => expect(view.container.querySelector(".widget-home")).toBeInTheDocument());
  expect(view.container.querySelectorAll("video")).toHaveLength(1);
  expect(view.container.querySelector(".widget-home video")).toHaveAttribute("src", expect.stringContaining("orbital/cinematic-loop-v1.mp4"));
});

it.each([{ safeMode: true }, { suspended: true }, { forcedColors: true }, { reducedMotion: true }])("holds the original poster under explicit cinematic constraints %j", constraint => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.settings.motionLevel = "cinematic";
  const view = render(<TodayCanvas visualTheme="orbital" snapshot={snapshot} now={todayProofNow} onNavigate={vi.fn()} onSelectHeadline={vi.fn()} motionLevel="cinematic" {...constraint} />);
  fireEvent.loadedData(view.container.querySelector("video")!);
  expect(view.container.querySelector('[data-cinematic-state="poster"]')).toBeInTheDocument();
});

it("seeks a passed qualification phase without playing the live concept video", () => {
  const snapshot = structuredClone(todayProofSnapshot); snapshot.settings.motionLevel = "cinematic";
  const view = render(<TodayCanvas visualTheme="orbital" snapshot={snapshot} now={todayProofNow} onNavigate={vi.fn()} onSelectHeadline={vi.fn()} motionLevel="cinematic" cinematicFixedPhaseMs={3500} />);
  const video = view.container.querySelector("video")!;
  Object.defineProperty(video, "duration", { configurable: true, value: 12 });
  fireEvent.loadedMetadata(video); fireEvent.seeked(video);
  expect(video.currentTime).toBe(3.5);
  expect(view.container.querySelector('[data-cinematic-state="fixed"]')).toBeInTheDocument();
});

it.each(["solstice", "orbital", "studio"] as const)("replaces only the %s artwork in Cinematic, restores Still and ignores UI callback latching", async visualTheme => {
  const snapshot = structuredClone(todayProofSnapshot);
  snapshot.settings.motionLevel = "cinematic";
  const props = { visualTheme, snapshot, now: todayProofNow, onNavigate: vi.fn(), onSelectHeadline: vi.fn(), motionLevel: "cinematic" as const };
  const view = render(<TodayCanvas {...props} />);
  const video = view.container.querySelector(".concept-cinematic-scene video");
  expect(video).toHaveAttribute("src", expect.stringContaining(`${visualTheme}/cinematic-loop-v1.mp4`));
  expect(view.container.querySelectorAll("video")).toHaveLength(1);
  expect(view.container.querySelector("img.concept-scene")).not.toBeInTheDocument();
  fireEvent.loadedData(video!);
  act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 120 }));
  // Decoder playback is independent of the decorative JS animation latch.
  await waitFor(() => expect(view.container.querySelector('[data-cinematic-state="playing"]')).toBeInTheDocument());
  view.rerender(<TodayCanvas {...props} reducedMotion />);
  expect(view.container.querySelector('[data-cinematic-state="poster"]')).toBeInTheDocument();
  view.rerender(<TodayCanvas {...props} motionLevel="still" snapshot={{ ...snapshot, settings: { ...snapshot.settings, motionLevel: "still" } }} />);
  expect(view.container.querySelector("video")).not.toBeInTheDocument();
  expect(view.container.querySelector("img.concept-scene")).toHaveAttribute("src", expect.stringContaining(`${visualTheme}/scene-master.webp`));
});
