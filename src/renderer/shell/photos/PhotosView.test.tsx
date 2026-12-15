import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhotosView, type PhotosViewProps } from "./PhotosView";

const photos = [
  { id: "a", name: "Landscape", url: "walltouch-media://photo/a" },
  { id: "b", name: "Portrait", url: "walltouch-media://photo/b" },
  { id: "c", name: "Square", url: "walltouch-media://photo/c" }
];
const props = (overrides: Partial<PhotosViewProps> = {}): PhotosViewProps => ({ photos, folder: "C:/Photos", loading: false, loadError: false, pickerBusy: false,
  onRefresh: vi.fn(), onChooseFolder: vi.fn().mockResolvedValue(undefined), onHome: vi.fn(), intervalSeconds: 45, onIntervalChange: vi.fn(), ...overrides });
const foreground = (): HTMLImageElement => document.querySelector(".photo-frame-image")!;
const advance = (ms: number): void => { act(() => vi.advanceTimersByTime(ms)); };
let visibility: DocumentVisibilityState;
beforeEach(() => {
  vi.useFakeTimers(); visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("PhotosView digital frame", () => {
  it("starts from the requested photo and waits for image load before timed wrapping", () => {
    render(<PhotosView {...props({ initialPhotoId: "c" })} />);
    expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    advance(5000);
    expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    fireEvent.load(foreground());
    advance(44999);
    expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    advance(1);
    expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    expect(screen.getByText("Loading photo…")).toBeInTheDocument();
  });

  it("pauses manual playback and timer work while hidden or display-suspended", () => {
    const base = props(); const view = render(<PhotosView {...base} />);
    fireEvent.load(foreground());
    fireEvent.click(screen.getByRole("button", { name: "Pause slideshow" }));
    advance(60000); expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    fireEvent.click(screen.getByRole("button", { name: "Play slideshow" }));
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    advance(60000); expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    view.rerender(<PhotosView {...base} suspended />);
    advance(60000); expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    view.rerender(<PhotosView {...base} suspended={false} />);
    advance(45000); expect(foreground()).toHaveAttribute("src", photos[1]!.url);
    view.unmount(); expect(vi.getTimerCount()).toBe(0);
  });

  it("wraps manual navigation, changes the interval, and returns Home", () => {
    const base = props(); render(<PhotosView {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }));
    expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }));
    expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    fireEvent.change(screen.getByRole("combobox", { name: "Photo duration" }), { target: { value: "15" } });
    expect(base.onIntervalChange).toHaveBeenCalledWith(15);
    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }));
    expect(base.onHome).toHaveBeenCalledTimes(1);
  });

  it("shuffles timed advances without immediately repeating the current photo", () => {
    vi.spyOn(Math, "random").mockReturnValue(.99);
    render(<PhotosView {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Shuffle photos" }));
    fireEvent.load(foreground()); advance(45000);
    expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    fireEvent.load(foreground()); advance(45000);
    expect(foreground()).toHaveAttribute("src", photos[1]!.url);
  });

  it("accepts only primary swipes and cancels the swipe click guard", () => {
    render(<PhotosView {...props()} />);
    const surface = screen.getByRole("button", { name: "Hide slideshow controls" });
    const pointer = (type: string, x: number, isPrimary = true): void => {
      fireEvent(surface, Object.assign(new Event(type, { bubbles: true }), { clientX: x, clientY: 100, pointerId: 1, button: 0, isPrimary }));
    };
    pointer("pointerdown", 500, false); pointer("pointerup", 100, false);
    expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    pointer("pointerdown", 500); pointer("pointerup", 100);
    expect(foreground()).toHaveAttribute("src", photos[1]!.url);
    fireEvent.pointerCancel(surface); fireEvent.click(surface);
    expect(screen.getByRole("button", { name: "Show slideshow controls" })).toBeInTheDocument();
  });

  it("auto-hides controls but preserves keyboard focus and reveals them on tap", () => {
    render(<PhotosView {...props()} />); fireEvent.load(foreground());
    const home = screen.getByRole("button", { name: "Back to Home" });
    act(() => home.focus()); fireEvent.keyDown(home, { key: "Tab" }); advance(6000);
    expect(home).toBeVisible(); expect(home).toHaveFocus();
    act(() => home.blur()); advance(5000);
    expect(screen.queryByRole("button", { name: "Back to Home" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show slideshow controls" }));
    expect(screen.getByRole("button", { name: "Back to Home" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Photos" })).toBeInTheDocument();
  });

  it("allows a paused photograph to hide its controls without restarting playback", () => {
    render(<PhotosView {...props()} />); fireEvent.load(foreground());
    fireEvent.click(screen.getByRole("button", { name: "Pause slideshow" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide slideshow controls" }));
    expect(screen.getByRole("button", { name: "Show slideshow controls" })).toBeInTheDocument();
    advance(60000); expect(foreground()).toHaveAttribute("src", photos[0]!.url);
    fireEvent.click(screen.getByRole("button", { name: "Show slideshow controls" }));
    expect(screen.getByRole("button", { name: "Play slideshow" })).toBeVisible();
  });

  it("auto-hides touch-focused controls but protects keyboard use on an already focused control", () => {
    render(<PhotosView {...props()} />); fireEvent.load(foreground());
    const next = screen.getByRole("button", { name: "Next photo" });
    let keyboardVisible = false;
    const nativeMatches = next.matches.bind(next);
    vi.spyOn(next, "matches").mockImplementation(selector => selector === ":focus-visible" ? keyboardVisible : nativeMatches(selector));
    act(() => next.focus());
    advance(5000);
    expect(screen.queryByRole("button", { name: "Next photo" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show slideshow controls" }));
    act(() => { next.blur(); next.focus(); });
    keyboardVisible = true;
    fireEvent.keyDown(next, { key: "Tab" });
    advance(6000);
    expect(next).toBeVisible(); expect(next).toHaveFocus();
  });

  it("skips broken photos and stops with recovery after every photo fails", () => {
    const base = props(); render(<PhotosView {...base} />);
    fireEvent.error(foreground()); expect(foreground()).toHaveAttribute("src", photos[1]!.url);
    fireEvent.error(foreground()); expect(foreground()).toHaveAttribute("src", photos[2]!.url);
    fireEvent.error(foreground());
    expect(document.querySelector(".photo-frame-image")).toBeNull();
    expect(screen.getByText(/could not display these photos/i)).toBeVisible();
    advance(300000); expect(document.querySelector(".photo-frame-image")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh photos" }));
    expect(base.onRefresh).toHaveBeenCalledTimes(1);
    expect(foreground()).toHaveAttribute("src", photos[0]!.url);
  });

  it("bounds both stalled loads and failed-library work, mounting no image gallery", () => {
    const many = Array.from({ length: 2503 }, (_, index) => ({ id: String(index), name: `Photo ${index}`, url: `walltouch-media://photo/${index}` }));
    render(<PhotosView {...props({ photos: many })} />);
    expect(document.querySelectorAll("img")).toHaveLength(1);
    advance(12000); expect(foreground()).toHaveAttribute("src", many[1]!.url);
    for (let index = 1; index < 10; index++) fireEvent.error(foreground());
    expect(document.querySelector(".photo-frame-image")).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh photos" })).toBeVisible();
  });

  it.each([
    { photos: [], loading: true, text: "Loading photos…" },
    { photos: [], folder: null, text: "Choose your photo folder" },
    { photos: [], loadError: true, text: "Photo folder unavailable" },
    { photos: [], text: "No photos in this folder yet" }
  ])("provides an actionable state instead of a blank frame: $text", ({ text, ...overrides }) => {
    render(<PhotosView {...props(overrides)} />);
    expect(screen.getByText(text, { exact: true })).toBeVisible();
    expect(screen.getByRole("button", { name: "Back to Home" })).toBeVisible();
  });
});
