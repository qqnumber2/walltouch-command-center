import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { VisualThemeId } from "../../../shared/themeContracts";
import { todayProofNow, todayProofSnapshot } from "./TodayProofFixture";
import { TodayCanvas } from "./TodayCanvas";
import { performanceLatch } from "../design/performanceLatch";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";

const renderToday = (visualTheme: VisualThemeId, overrides: Partial<ComponentProps<typeof TodayCanvas>> = {}) => {
  const onNavigate = vi.fn(async () => undefined);
  const onSelectHeadline = vi.fn(async () => undefined);
  const view = render(<TodayCanvas
    visualTheme={visualTheme}
    now={todayProofNow}
    snapshot={{ ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, visualTheme } }}
    onNavigate={onNavigate}
    onSelectHeadline={onSelectHeadline}
    {...overrides}
  />);
  return { ...view, onNavigate, onSelectHeadline };
};

describe("TodayCanvas anchor composition dispatch", () => {
  const allThemes = [
    "open-house", "gallery-two", "colorful", "deep-space", "techno", "deep-sea", "fantasy",
    "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
  ] as const;

  it.each(allThemes)("honors the saved Lists widget and matching expansion in %s", async (theme) => {
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, tasksMode: "lists" }));
    const onOpenTasks = vi.fn();
    const view = renderToday(theme, { onOpenTasks });
    try {
      await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toHaveValue("lists"));
      fireEvent.click(screen.getByRole("button", { name: "Open Lists" }));
      expect(onOpenTasks).toHaveBeenCalledWith("lists", undefined);
      expect(view.onNavigate).not.toHaveBeenCalled();
    } finally { view.unmount(); localStorage.removeItem("walltouch-home-widgets"); }
  });

  it.each(allThemes)("expands weather in place and returns to the same %s Home", (theme) => {
    const { onNavigate } = renderToday(theme);
    fireEvent.click(screen.getByRole("button", { name: "Open Weather widget" }));
    expect(screen.getByRole("dialog", { name: "Weather details" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close weather" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it.each(allThemes)("opens full native tools from widget headings in %s", (theme) => {
    const { onNavigate } = renderToday(theme);

    fireEvent.click(screen.queryByRole("button", { name: "Open Calendar" }) ?? screen.getByRole("button", { name: "Open Calendar widget" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Tasks" }));
    fireEvent.click(screen.getByRole("button", { name: "Open News" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Recipes" }));

    expect(onNavigate.mock.calls).toEqual([["calendar"], ["tasks"], ["news"], ["recipes"]]);
  });

  it.each(allThemes)("opens the specific recipe without also navigating from its %s widget", (theme) => {
    const onSelectRecipeItem = vi.fn();
    const { onNavigate } = renderToday(theme, { onSelectRecipeItem });

    fireEvent.click(screen.getByRole("button", { name: "Open recipe Weeknight lemon chicken" }));

    expect(onSelectRecipeItem).toHaveBeenCalledExactlyOnceWith("proof-recipe");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("keeps task completion on the quick action without navigating", () => {
    const onToggleTask = vi.fn();
    const { onNavigate } = renderToday("gallery-two", { onToggleTask });

    fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));

    expect(onToggleTask).toHaveBeenCalledExactlyOnceWith("proof-task");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("opens the Hue connection section instead of generic Settings for its setup action", () => {
    const onOpenHueSettings = vi.fn();
    const snapshot = { ...todayProofSnapshot, connections: { ...todayProofSnapshot.connections, hue: { state: "disconnected" as const, updatedAt: null } } };
    const view = renderToday("open-house", { snapshot, onOpenHueSettings });
    fireEvent.click(screen.getByRole("button", { name: "Set up Philips Hue" }));
    expect(onOpenHueSettings).toHaveBeenCalledOnce();
    expect(view.onNavigate).not.toHaveBeenCalled();
  });

  it.each(["open-house", "colorful", "techno", "signal-lattice", "bathysphere", "living-canopy", "moonlit-archive", "deep-space", "deep-sea", "nature", "fantasy"] as const)("stops %s authored motion after sustained slow frames", (theme) => {
    performanceLatch.resetForDiagnostics();
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    const request = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.set(++frameId, callback); return frameId; });
    const cancel = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    const view = renderToday(theme);
    try {
      for (const time of [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000]) {
        const frame = frames.entries().next().value;
        expect(frame, "Authored Today motion must keep sampling frame delivery").toBeDefined();
        const [id, callback] = frame!;
        frames.delete(id);
        act(() => callback(time));
      }
      expect(view.container.querySelector(".today-composition")).toHaveAttribute("data-ambient-motion", "static");
      expect(frames.size).toBe(0);
    } finally {
      view.unmount(); request.mockRestore(); cancel.mockRestore(); focus.mockRestore(); performanceLatch.resetForDiagnostics();
    }
  });

  it.each([
    ["open-house", "gallery-dashboard"],
    ["colorful", "prism-daybook"],
    ["deep-space", "starfall-command"],
    ["techno", "forge-operations"],
    ["deep-sea", "abyssal-observatory"],
    ["fantasy", "skykeep-briefing"],
    ["nature", "wildheart-sanctuary"],
    ["signal-lattice", "lattice-instrument"],
    ["bathysphere", "bathysphere-console"],
    ["moonlit-archive", "archive-daybook"],
    ["living-canopy", "canopy-atrium"]
  ] as const)("dispatches %s to its authored anchor composition", (theme, composition) => {
    renderToday(theme);
    expect(screen.getByTestId(composition)).toHaveAttribute("data-composition", composition);
    expect(screen.getByTestId("today-clock")).toBeVisible();
  });

  it("routes a semantic item activation exactly once", () => {
    const onSelectHeadline = vi.fn(async () => undefined);
    renderToday("deep-space", { onSelectHeadline });
    fireEvent.click(screen.getByRole("button", { name: /markets steady/i }));
    expect(onSelectHeadline).toHaveBeenCalledOnce();
    expect(onSelectHeadline).toHaveBeenCalledWith("proof-market");
  });

  it("forwards missing task selection to the native Tasks route once", () => {
    const { onNavigate } = renderToday("colorful");
    fireEvent.click(screen.getByRole("button", { name: /^open task order groceries$/i }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("tasks");
  });

  it.each([
    "open-house", "colorful", "deep-space", "techno", "deep-sea", "fantasy",
    "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
  ] as const)("opens reminders internally without confusing calendar IDs in %s", (theme) => {
    const onSelectCalendarItem = vi.fn();
    const onSelectReminderItem = vi.fn();
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today,
      reminders: [{ ...todayProofSnapshot.today.reminders[0]!, id: "proof-agenda-one" }]
    } };
    const { onNavigate } = renderToday(theme, { snapshot, onSelectCalendarItem, onSelectReminderItem });
    const reminderButtons = screen.getAllByRole("button", { name: /water the garden/i });
    for (const button of reminderButtons) {
      onSelectReminderItem.mockClear();
      fireEvent.click(button);
      expect(onSelectReminderItem).toHaveBeenCalledExactlyOnceWith("proof-agenda-one");
      expect(onNavigate).not.toHaveBeenCalled();
      expect(onSelectCalendarItem).not.toHaveBeenCalled();
      expect(button).toHaveAccessibleName("Open reminder Water the garden");
    }
    fireEvent.click(screen.getAllByRole("button", { name: /open calendar item morning design review/i })[0]!);
    expect(onSelectCalendarItem).toHaveBeenCalledExactlyOnceWith("proof-agenda-one");
  });

  it("activates the projected favorite Hue scene directly from Today", () => {
    const onHueCommand = vi.fn(async () => undefined);
    const { onNavigate } = renderToday("colorful", { onHueCommand });

    fireEvent.click(screen.getByRole("button", { name: "Activate favorite Evening glow" }));

    expect(onHueCommand).toHaveBeenCalledOnce();
    expect(onHueCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "proof-scene" });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("keeps disconnected Hue setup as a compact internal Settings action", () => {
    const onHueCommand = vi.fn(async () => undefined);
    const disconnectedSnapshot = {
      ...todayProofSnapshot,
      connections: { ...todayProofSnapshot.connections, hue: { state: "disconnected" as const, updatedAt: null } }
    };
    const { onNavigate } = renderToday("colorful", { snapshot: disconnectedSnapshot, onHueCommand });

    const setup = screen.getByRole("button", { name: "Set up Philips Hue" });
    expect(setup).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(setup);

    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("settings");
    expect(onHueCommand).not.toHaveBeenCalled();
  });

  it("expands Spotify from the all-theme mini player and keeps transport native", () => {
    const onSpotifyCommand = vi.fn(async () => undefined);
    const onSpotifySurface = vi.fn(async () => undefined);
    const { onNavigate, unmount } = renderToday("colorful", { onSpotifyCommand, onSpotifySurface });

    fireEvent.click(screen.getByRole("button", { name: /Open Media for Golden Hour/i }));
    const dialog = screen.getByRole("dialog", { name: "Spotify player" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Pause Spotify" }));

    expect(dialog).toBeVisible();
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onSpotifyCommand).toHaveBeenCalledWith({ kind: "pause" });
    expect(onSpotifySurface).toHaveBeenCalledWith("today");
    unmount();
    expect(onSpotifySurface).toHaveBeenLastCalledWith("hidden");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("opens the authored Voltage player as a modal, restores focus, and forwards a section", async () => {
    const onOpenSpotify = vi.fn();
    const onRefreshSpotify = vi.fn(async () => undefined);
    const view = renderToday("voltage", { onOpenSpotify, onRefreshSpotify });
    const trigger = screen.getByRole("button", { name: /Open Media for Golden Hour/i });

    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Spotify player" });
    expect(dialog).toBeVisible();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close Spotify player" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Spotify player" })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Spotify player" })).getByRole("button", { name: "Search music" }));
    expect(onOpenSpotify).toHaveBeenCalledExactlyOnceWith("search");
    expect(screen.queryByRole("dialog", { name: "Spotify player" })).not.toBeInTheDocument();
    expect(view.onNavigate).not.toHaveBeenCalled();
  });

  it("forwards Spotify Home destinations, plain opens, and refresh through the shell callbacks", async () => {
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({
      ...defaultHomeWidgets,
      customized: true,
      widgets: defaultHomeWidgets.widgets.map(widget => ({ ...widget, visible: widget.id === "spotify" }))
    }));
    const onOpenSpotify = vi.fn();
    const onRefreshSpotify = vi.fn(async () => undefined);
    const view = renderToday("open-house", { onOpenSpotify, onRefreshSpotify });
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Search music" }));
      fireEvent.click(screen.getByRole("button", { name: /Open Media for Golden Hour/i }));
      const dialog = screen.getByRole("dialog", { name: "Spotify player" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Refresh Spotify devices and playback" }));
      fireEvent.click(within(dialog).getByRole("button", { name: /Open Media for Golden Hour/i }));

      expect(onOpenSpotify.mock.calls).toEqual([["search"], [undefined]]);
      await waitFor(() => expect(onRefreshSpotify).toHaveBeenCalledOnce());
      expect(view.onNavigate).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      localStorage.removeItem("walltouch-home-widgets");
    }
  });

  it("falls back to native Media when a Spotify destination callback is unavailable", async () => {
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({
      ...defaultHomeWidgets,
      customized: true,
      widgets: defaultHomeWidgets.widgets.map(widget => ({ ...widget, visible: widget.id === "spotify" }))
    }));
    const view = renderToday("open-house");
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Open Spotify playlists" }));
      expect(view.onNavigate).toHaveBeenCalledExactlyOnceWith("media");
    } finally {
      view.unmount();
      localStorage.removeItem("walltouch-home-widgets");
    }
  });

  it("keeps functional Spotify progress running while Still suppresses theme motion", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-18T12:00:00.000Z"));
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({
      ...defaultHomeWidgets,
      customized: true,
      widgets: defaultHomeWidgets.widgets.map(widget => ({ ...widget, visible: widget.id === "spotify" }))
    }));
    const snapshot = { ...todayProofSnapshot, media: { ...todayProofSnapshot.media, confirmedAt: "2026-09-18T12:00:00.000Z" } };
    const view = renderToday("open-house", { snapshot, motionLevel: "still" });
    try {
      await act(async () => Promise.resolve());
      const progress = screen.getByRole("slider", { name: "Spotify playback position" });
      expect(progress).toHaveValue("60");
      act(() => vi.advanceTimersByTime(1_000));
      expect(progress).toHaveValue("61");
    } finally {
      view.unmount();
      localStorage.removeItem("walltouch-home-widgets");
      vi.useRealTimers();
    }
  });
});
