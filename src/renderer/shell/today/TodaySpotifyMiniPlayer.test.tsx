import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { TodaySpotifyMiniPlayer } from "./TodaySpotifyMiniPlayer";

afterEach(() => vi.useRealTimers());

const props: ComponentProps<typeof TodaySpotifyMiniPlayer> = {
  media: {
    currentItem: { id: "track", title: "Home", subtitle: "Artist", artworkUrl: `walltouch-media://spotify/${"a".repeat(64)}`, durationSeconds: 240 },
    playbackState: "playing", progressSeconds: 60, volumePercent: 40, queuePreview: [], selectedDevice: { id: "speaker", name: "Kitchen", available: true, active: true }, savedContent: [], devices: [{ id: "speaker", name: "Kitchen", available: true, active: true }], restrictions: [], stale: false
  },
  connection: { state: "live", updatedAt: "2026-09-02T12:00:00.000Z" },
  onOpen: vi.fn(),
  onCommand: vi.fn(async () => undefined)
};

describe("TodaySpotifyMiniPlayer", () => {
  it("opens WallTouch Media from the body and controls playback natively", () => {
    const onOpen = vi.fn();
    const onCommand = vi.fn(async () => undefined);
    render(<TodaySpotifyMiniPlayer {...props} onOpen={onOpen} onCommand={onCommand} />);

    fireEvent.click(screen.getByRole("button", { name: "Open Media for Home" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));

    expect(onOpen).toHaveBeenCalledOnce();
    expect(onCommand).toHaveBeenCalledWith({ kind: "pause" });
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows nothing without real playback and disables restricted controls", () => {
    const { rerender } = render(<TodaySpotifyMiniPlayer {...props} media={{ ...props.media, currentItem: null }} />);
    expect(screen.queryByLabelText("Spotify mini player")).not.toBeInTheDocument();

    rerender(<TodaySpotifyMiniPlayer {...props} media={{ ...props.media, restrictions: ["pause"] }} />);
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
  });

  it("interpolates confirmed progress while playing and stops when suspended", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-02T12:00:00.000Z"));
    const media = { ...props.media, confirmedAt: "2026-09-02T12:00:00.000Z" };
    const { rerender } = render(<TodaySpotifyMiniPlayer {...props} media={media} />);

    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByRole("progressbar", { name: "Playback progress" })).toHaveAttribute("aria-valuenow", "62");

    rerender(<TodaySpotifyMiniPlayer {...props} media={media} suspended />);
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.getByRole("progressbar", { name: "Playback progress" })).toHaveAttribute("aria-valuenow", "60");
  });

  it.each(["stale", "offline", "needs-action"] as const)("keeps %s cached playback read-only", (state) => {
    render(<TodaySpotifyMiniPlayer {...props} connection={{ state, updatedAt: props.connection.updatedAt }} />);
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
  });

  it("disables Today transport when the active device disappears or media becomes stale", () => {
    const { rerender } = render(<TodaySpotifyMiniPlayer {...props} media={{ ...props.media, selectedDevice: null, devices: [] }} />);
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();

    rerender(<TodaySpotifyMiniPlayer {...props} media={{ ...props.media, stale: true }} />);
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
  });

  it("contains a rejected Today command and announces the confirmed state", async () => {
    const onCommand = vi.fn(async () => { throw new Error("offline"); });
    render(<TodaySpotifyMiniPlayer {...props} onCommand={onCommand} />);

    fireEvent.click(screen.getByRole("button", { name: "Pause Spotify" }));

    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Not confirmed");
    expect(error).toHaveAccessibleName("Spotify did not confirm that control. The last confirmed state is still shown. Try the playback control again.");
    expect(error).not.toHaveClass("sr-only");
    expect(screen.queryByText("Artist")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Spotify mini player")).toHaveAttribute("data-playback-state", "playing");
    expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeEnabled();
  });

  it("sends one command for rapid taps and keeps confirmed playback visible while waiting", async () => {
    let resolve!: () => void;
    const onCommand = vi.fn(() => new Promise<void>((complete) => { resolve = complete; }));
    render(<TodaySpotifyMiniPlayer {...props} onCommand={onCommand} />);
    const pause = screen.getByRole("button", { name: "Pause Spotify" });

    act(() => {
      fireEvent.click(pause);
      fireEvent.click(pause);
    });

    expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "pause" });
    expect(pause).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for Spotify");
    expect(screen.queryByText("Artist")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Spotify mini player")).toHaveAttribute("data-playback-state", "playing");

    await act(async () => resolve());
    expect(pause).toBeEnabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("Artist")).toBeVisible();
    expect(screen.getByLabelText("Spotify mini player")).toHaveAttribute("data-playback-state", "playing");
  });
});
