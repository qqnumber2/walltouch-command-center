import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { MediaSnapshot } from "../../../shared/contracts";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { QuickSettingsSheet } from "./QuickSettingsSheet";

const playingMedia: MediaSnapshot = {
  currentItem: { id: "track-1", title: "Evening light", subtitle: "Sample artist", artworkUrl: null, durationSeconds: 210 },
  playbackState: "playing", progressSeconds: 45, volumePercent: 50, queuePreview: [], savedContent: [],
  selectedDevice: { id: "speaker-1", name: "Living room", available: true, active: true },
  devices: [{ id: "speaker-1", name: "Living room", available: true, active: true }], restrictions: [], stale: false
};

describe("QuickSettingsSheet", () => {
  afterEach(() => {
    cleanup();
    teardownPhysicalContactCoordinator();
    vi.useRealTimers();
  });

  const releaseTouch = (element: HTMLElement, pointerId: number): void => {
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });
    fireEvent.pointerDown(element, { pointerId, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(element, { pointerId, pointerType: "touch", clientX: 50, clientY: 50 });
  };

  it("uses a native modal, closes on Escape, and restores focus", () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open quick settings</button>{open && <QuickSettingsSheet soundFeedback="off" onClose={() => setOpen(false)} onNavigate={vi.fn(async () => undefined)} />}</>;
    }
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open quick settings" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Quick settings" });
    expect(dialog).toBeInstanceOf(HTMLDialogElement);
    expect(dialog).toHaveAttribute("open");
    fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog", { name: "Quick settings" })).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("routes quick destinations and uses the dedicated Connections callback", async () => {
    const onNavigate = vi.fn(async () => undefined);
    const onOpenConnections = vi.fn(async () => undefined);
    const onClose = vi.fn();
    render(<QuickSettingsSheet soundFeedback="off" onClose={onClose} onNavigate={onNavigate} onOpenConnections={onOpenConnections} />);

    fireEvent.click(screen.getByRole("button", { name: "Connections" }));
    await vi.waitFor(() => expect(onOpenConnections).toHaveBeenCalledOnce());
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("blacks out from the pop-out and consumes the wake touch before returning to Home", () => {
    vi.useFakeTimers();
    const onNavigate = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open quick settings</button>{open && <QuickSettingsSheet soundFeedback="off" onClose={() => setOpen(false)} onNavigate={onNavigate} />}</>;
    }
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Open quick settings" });
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Monitor blackout" }));
    expect(screen.queryByRole("dialog", { name: "Quick settings" })).not.toBeInTheDocument();
    expect(document.documentElement.dataset.walltouchBlackout).toBe("true");
    fireEvent.pointerDown(opener, { pointerId: 30, pointerType: "mouse", isPrimary: true });
    fireEvent.mouseDown(opener);
    fireEvent.pointerUp(opener, { pointerId: 30, pointerType: "mouse" });
    fireEvent.mouseUp(opener);
    fireEvent.click(opener);
    expect(document.documentElement.dataset.walltouchBlackout).toBe("false");
    expect(screen.queryByRole("dialog", { name: "Quick settings" })).not.toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(501));
    fireEvent.click(opener);
    expect(screen.getByRole("dialog", { name: "Quick settings" })).toBeInTheDocument();
  });

  it("keeps blackout active after the activating touch emits compatibility mouse events", () => {
    vi.useFakeTimers();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <>{open && <QuickSettingsSheet soundFeedback="off" onClose={() => setOpen(false)} onNavigate={vi.fn()} />}</>;
    }
    render(<Harness />);

    releaseTouch(screen.getByRole("button", { name: "Monitor blackout" }), 31);
    const blackout = document.querySelector("dialog.screen-blackout")!;
    fireEvent.mouseDown(blackout);
    fireEvent.mouseUp(document.body);
    fireEvent.click(document.body);

    expect(document.documentElement.dataset.walltouchBlackout).toBe("true");
    expect(blackout).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Quick settings" })).not.toBeInTheDocument();

    // The next physical contact wakes without activating what is underneath.
    fireEvent.pointerDown(blackout, { pointerId: 32, pointerType: "touch", isPrimary: true });
    fireEvent.pointerUp(document.body, { pointerId: 32, pointerType: "touch" });
    expect(document.documentElement.dataset.walltouchBlackout).toBe("false");
    act(() => vi.advanceTimersByTime(501));
  });

  it("opens a destination from a real touch release without a compatibility click", async () => {
    const onNavigate = vi.fn(async () => undefined);
    const onClose = vi.fn();
    render(<QuickSettingsSheet soundFeedback="off" onClose={onClose} onNavigate={onNavigate} />);

    releaseTouch(screen.getByRole("button", { name: "Photos" }), 21);

    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith("photos"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("opens Lights inside WallTouch from the quick destinations", async () => {
    const onNavigate = vi.fn(async () => undefined);
    const onClose = vi.fn();
    render(<QuickSettingsSheet soundFeedback="off" onClose={onClose} onNavigate={onNavigate} />);

    releaseTouch(screen.getByRole("button", { name: "Lights" }), 24);

    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith("home-control"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("controls confirmed music in the sheet without navigating or closing it", async () => {
    let resolve!: () => void;
    const onSpotifyCommand = vi.fn(() => new Promise<void>((complete) => { resolve = complete; }));
    const onNavigate = vi.fn(async () => undefined);
    const onClose = vi.fn();
    render(<QuickSettingsSheet soundFeedback="off" onClose={onClose} onNavigate={onNavigate} media={playingMedia} spotifyConnection={{ state: "live", updatedAt: "2026-09-15T12:00:00.000Z" }} onSpotifyCommand={onSpotifyCommand} />);

    expect(screen.getByText("Evening light")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));

    expect(onSpotifyCommand).toHaveBeenCalledExactlyOnceWith({ kind: "pause" });
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for Spotify");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolve());
  });

  it("gives an honest empty music state with a native Media entry point", () => {
    render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn(async () => undefined)} media={{ ...playingMedia, currentItem: null }} spotifyConnection={{ state: "live", updatedAt: "2026-09-15T12:00:00.000Z" }} />);

    expect(screen.getByText(/Nothing is playing/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Media" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Pause Spotify" })).not.toBeInTheDocument();
  });

  it.each([
    { flag: "suspended" as const, afterFiveSeconds: "45" },
    { flag: "reducedMotion" as const, afterFiveSeconds: "50" }
  ])("respects $flag for playback progress in Quick Settings", ({ flag, afterFiveSeconds }) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-15T12:00:00.000Z"));
    render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn(async () => undefined)} media={{ ...playingMedia, confirmedAt: "2026-09-15T12:00:00.000Z" }} spotifyConnection={{ state: "live", updatedAt: "2026-09-15T12:00:00.000Z" }} {...{ [flag]: true }} />);

    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByRole("progressbar", { name: "Playback progress" })).toHaveAttribute("aria-valuenow", "45");
    act(() => vi.advanceTimersByTime(3_000));
    expect(screen.getByRole("progressbar", { name: "Playback progress" })).toHaveAttribute("aria-valuenow", afterFiveSeconds);
  });

  it("saves a sound choice from a real touch release without a compatibility click", () => {
    const onSoundFeedbackChange = vi.fn(async () => undefined);
    render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn(async () => undefined)} onSoundFeedbackChange={onSoundFeedbackChange} />);

    releaseTouch(screen.getByRole("radio", { name: "Subtle" }), 22);

    expect(onSoundFeedbackChange).toHaveBeenCalledExactlyOnceWith("subtle");
  });

  it("persists sound choices and reports a saving error without losing the explicit choice", async () => {
    let reject!: (error: Error) => void;
    const onSoundFeedbackChange = vi.fn(() => new Promise<void>((_resolve, rejectPromise) => { reject = rejectPromise; }));
    render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn(async () => undefined)} onSoundFeedbackChange={onSoundFeedbackChange} />);
    const group = screen.getByRole("radiogroup", { name: "Sound feedback" });

    fireEvent.click(within(group).getByRole("radio", { name: "Subtle" }));
    expect(onSoundFeedbackChange).toHaveBeenCalledExactlyOnceWith("subtle");
    expect(within(group).getByRole("radio", { name: "Subtle" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "Off" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Saving sound setting");

    await act(async () => reject(new Error("disk unavailable")));
    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
    expect(within(group).getByRole("radio", { name: "Subtle" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Retry sound setting" }));
    expect(onSoundFeedbackChange).toHaveBeenCalledTimes(2);
    expect(onSoundFeedbackChange).toHaveBeenLastCalledWith("subtle");
  });

  it("keeps a saved choice selected while the parent snapshot catches up", async () => {
    const onSoundFeedbackChange = vi.fn(async () => undefined);
    render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn(async () => undefined)} onSoundFeedbackChange={onSoundFeedbackChange} />);
    const subtle = within(screen.getByRole("radiogroup", { name: "Sound feedback" })).getByRole("radio", { name: "Subtle" });

    await act(async () => { fireEvent.click(subtle); });
    await vi.waitFor(() => expect(onSoundFeedbackChange).toHaveBeenCalledExactlyOnceWith("subtle"));
    await vi.waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(subtle).toBeChecked();
  });
});
