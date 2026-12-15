import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { HomeSpotifyWidget } from "./HomeSpotifyWidget";

const props: ComponentProps<typeof HomeSpotifyWidget> = {
  media: { currentItem: { id: "song", title: "Home", subtitle: "Artist", artworkUrl: null, durationSeconds: 240 }, playbackState: "playing", progressSeconds: 60, volumePercent: 40, queuePreview: [], savedContent: [], selectedDevice: { id: "kitchen", name: "Kitchen", active: true, available: true }, devices: [{ id: "kitchen", name: "Kitchen", active: true, available: true }, { id: "living", name: "Living room", active: false, available: true }], restrictions: [] },
  connection: { state: "live", updatedAt: "2026-09-18T12:00:00.000Z" }, onOpen: vi.fn(), onCommand: vi.fn(async () => {})
};

it("deduplicates pending commands and keeps artist plus confirmed playback on failure", async () => {
  let reject!: (error: Error) => void;
  const onCommand = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
  render(<HomeSpotifyWidget {...props} onCommand={onCommand} />);
  const pause = screen.getByRole("button", { name: "Pause Spotify" });
  fireEvent.click(pause); fireEvent.click(pause);
  expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "pause" });
  expect(screen.getByText("Artist")).toBeVisible();
  await act(async () => reject(new Error("offline")));
  expect(screen.getByRole("alert")).toHaveTextContent("Not confirmed");
  expect(screen.getByLabelText("Spotify Home player")).toHaveAttribute("data-playback-state", "playing");
  expect(pause).toBeEnabled();
});

it("transfers a paused player without starting music", () => {
  const onCommand = vi.fn(async () => {});
  render(<HomeSpotifyWidget {...props} media={{ ...props.media, playbackState: "paused" }} onCommand={onCommand} />);
  fireEvent.change(screen.getByRole("combobox", { name: "Spotify playback device" }), { target: { value: "living" } });
  expect(onCommand).toHaveBeenCalledWith({ kind: "transfer-device", deviceId: "living", play: false });
});

it("cancels seeking on scroll cancellation and commits one deliberate release", async () => {
  const onCommand = vi.fn(async () => {});
  render(<HomeSpotifyWidget {...props} onCommand={onCommand} />);
  const slider = screen.getByRole("slider", { name: "Spotify playback position" });
  fireEvent.pointerDown(slider); fireEvent.change(slider, { target: { value: "100" } }); fireEvent.pointerCancel(slider); fireEvent.pointerUp(slider);
  expect(onCommand).not.toHaveBeenCalled();
  fireEvent.pointerDown(slider); fireEvent.change(slider, { target: { value: "120" } }); fireEvent.pointerUp(slider);
  await act(async () => {});
  expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "seek", positionMs: 120000 });
});

it.each(["offline", "stale", "needs-action"] as const)("keeps %s content read-only while allowing music navigation", state => {
  const onOpen = vi.fn();
  render(<HomeSpotifyWidget {...props} connection={{ ...props.connection, state }} onOpen={onOpen} />);
  expect(screen.getByRole("button", { name: "Pause Spotify" })).toBeDisabled();
  expect(screen.getByRole("slider")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Search music" }));
  expect(onOpen).toHaveBeenCalledWith("search");
});

it("respects restrictions and device volume support", () => {
  render(<HomeSpotifyWidget {...props} media={{ ...props.media, selectedDevice: { ...props.media.selectedDevice!, supportsVolume: false }, restrictions: ["skip-next", "seek"] }} />);
  expect(screen.getByRole("button", { name: "Next Spotify" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Previous Spotify" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Raise Spotify volume" })).toBeDisabled();
  expect(screen.getByRole("slider")).toBeDisabled();
});

it("does not seek a new track when playback changes during a drag", () => {
  const onCommand = vi.fn(async () => {});
  const view = render(<HomeSpotifyWidget {...props} onCommand={onCommand} />);
  const slider = screen.getByRole("slider");
  fireEvent.pointerDown(slider); fireEvent.change(slider, { target: { value: "100" } });
  view.rerender(<HomeSpotifyWidget {...props} media={{ ...props.media, currentItem: { ...props.media.currentItem!, id: "other" } }} onCommand={onCommand} />);
  fireEvent.pointerUp(slider);
  expect(onCommand).not.toHaveBeenCalled();
});

it("keeps no-device playback unavailable, allows discovery and manual refresh", async () => {
  const onRefresh = vi.fn(async () => {});
  render(<HomeSpotifyWidget {...props} media={{ ...props.media, currentItem: null, selectedDevice: null, devices: [], playbackState: "stopped" }} onRefresh={onRefresh} />);
  expect(screen.getByRole("button", { name: "Play Spotify" })).toBeDisabled();
  expect(screen.getByText("Open Spotify on a device, then refresh")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Refresh Spotify devices and playback" }));
  await act(async () => {});
  expect(onRefresh).toHaveBeenCalledOnce();
});
