import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ConnectionSnapshot, SmartHomeSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import { HomeControlView } from "./HomeControlView";

const liveConnection: ConnectionSnapshot["hue"] = { state: "live", updatedAt: "2026-09-02T18:00:00.000Z" };
const disconnectedConnection: ConnectionSnapshot["hue"] = { state: "disconnected", updatedAt: null };
const offlineConnection: ConnectionSnapshot["hue"] = { state: "offline", updatedAt: "2026-09-02T18:05:00.000Z", message: "Hue bridge is offline." };

const inventory: SmartHomeSnapshot = {
  bridges: [{ id: "bridge-one", name: "Daybook Bridge", reachable: true }],
  rooms: [{ id: "room-kitchen", name: "Kitchen", lightIds: ["light-pendant", "light-counter"], reachable: true, on: true, brightnessPercent: 48, groupedLightId: "grouped-kitchen" }],
  zones: [{ id: "zone-downstairs", name: "Downstairs", lightIds: ["light-pendant", "light-counter"], reachable: true, on: true, brightnessPercent: 48, groupedLightId: "grouped-downstairs" }],
  lights: [
    { id: "light-pendant", name: "Pendant", reachable: true, on: false, brightnessPercent: 48, colorTemperatureMirek: 275, minimumColorTemperatureMirek: 153, maximumColorTemperatureMirek: 500, color: { x: 0.31, y: 0.33 } },
    { id: "light-counter", name: "Counter", reachable: false, on: true, brightnessPercent: 52 }
  ],
  scenes: [{ id: "scene-dinner", name: "Dinner glow", roomId: "room-kitchen", groupId: "room-kitchen", groupKind: "room" }],
  recentCommands: []
};

function renderHome(overrides: {
  snapshot?: SmartHomeSnapshot;
  connection?: ConnectionSnapshot["hue"];
  onNavigate?: (id: "settings") => void;
  onCommand?: (command: HueCommand) => Promise<void>;
  onRefresh?: () => Promise<void>;
} = {}) {
  const onNavigate = overrides.onNavigate ?? vi.fn();
  const onCommand = overrides.onCommand ?? vi.fn(async () => undefined);
  const view = render(<HomeControlView
    snapshot={overrides.snapshot ?? inventory}
    connection={overrides.connection ?? liveConnection}
    onNavigate={onNavigate}
    onCommand={onCommand}
    onRefresh={overrides.onRefresh}
  />);
  return { ...view, onNavigate, onCommand };
}

describe("compact Home controls", () => {
  it("starts with a compact list of light buttons and no inline light settings", () => {
    renderHome();
    expect(screen.getByRole("button", { name: "Edit Pendant" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit Counter" })).toBeVisible();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mood room or zone")).not.toBeInTheDocument();
  });
  it("opens only the chosen light and applies a single combined change on request", async () => {
    const { onCommand } = renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Edit Pendant" }));
    const panel = screen.getByRole("dialog", { name: "Pendant settings" });
    fireEvent.click(within(panel).getByRole("button", { name: "On" }));
    fireEvent.change(within(panel).getByRole("slider", { name: "Brightness" }), { target: { value: "78" } });
    expect(onCommand).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Apply changes" }));
    expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "set-light", lightId: "light-pendant", on: true, brightnessPercent: 78 });
    await waitFor(() => expect(within(panel).getByText("Applied")).toHaveTextContent("Applied"));
  });
  it("discards unapplied changes on close and restores focus", () => {
    const { onCommand } = renderHome();
    const tile = screen.getByRole("button", { name: "Edit Pendant" }); tile.focus();
    fireEvent.click(tile);
    fireEvent.change(screen.getByRole("slider", { name: "Brightness" }), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Close light settings" }));
    expect(tile).toHaveFocus();
    fireEvent.click(tile);
    expect(screen.getByRole("slider", { name: "Brightness" })).toHaveValue("48");
    expect(onCommand).not.toHaveBeenCalled();
  });
  it("keeps failed changes available for retry and blocks duplicate submits", async () => {
    let reject!: (error: Error) => void;
    const onCommand = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
    renderHome({ onCommand });
    fireEvent.click(screen.getByRole("button", { name: "Edit Pendant" }));
    fireEvent.change(screen.getByRole("slider", { name: "Brightness" }), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect(screen.getByRole("button", { name: "Applying…" })).toBeDisabled();
    await act(async () => reject(new Error("offline")));
    expect(screen.getByRole("slider", { name: "Brightness" })).toHaveValue("80");
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent(/could not confirm/i);
    expect(screen.getByRole("button", { name: "Apply changes" })).toBeEnabled();
    expect(onCommand).toHaveBeenCalledTimes(1);
  });
  it("shows cached lights and unreachable lights as inspectable but read-only", () => {
    const { onCommand } = renderHome({ connection: offlineConnection });
    fireEvent.click(screen.getByRole("button", { name: "Edit Pendant" }));
    expect(screen.getByRole("slider", { name: "Brightness" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Apply changes" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Close light settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit Counter" }));
    expect(screen.queryByRole("slider", { name: "White warmth" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Color wheel" })).not.toBeInTheDocument();
    expect(onCommand).not.toHaveBeenCalled();
  });
  it("respects temperature capabilities and switches from color to white without mixing commands", async () => {
    const { onCommand } = renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Edit Pendant" }));
    fireEvent.click(screen.getByRole("button", { name: "White" }));
    const warmth = screen.getByRole("slider", { name: "White warmth" });
    expect(warmth).toHaveAttribute("min", "153");
    expect(warmth).toHaveAttribute("max", "500");
    fireEvent.change(warmth, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    await waitFor(() => expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "set-light", lightId: "light-pendant", colorTemperatureMirek: 500 }));
  });
  it("filters and searches lights without sending commands", () => {
    const other = { id: "bedroom", name: "Bedroom", lightIds: ["bed-light"] };
    const { onCommand } = renderHome({ snapshot: { ...inventory, rooms: [...inventory.rooms, other], lights: [...inventory.lights, { id: "bed-light", name: "Bed lamp", reachable: true, on: true, brightnessPercent: 50 }] } });
    fireEvent.change(screen.getByLabelText("Control room or zone"), { target: { value: "bedroom" } });
    expect(screen.getByRole("button", { name: "Edit Bed lamp" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Edit Pendant" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Find a light"), { target: { value: "missing" } });
    expect(screen.getByText("No lights match that name in this selection.")).toBeVisible();
    expect(onCommand).not.toHaveBeenCalled();
  });
  it("keeps room controls, scenes and moods accessible in their own views", async () => {
    const { onCommand } = renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Rooms" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn Kitchen off" }));
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ kind: "set-group", groupId: "room-kitchen", on: false }));
    fireEvent.click(screen.getByRole("button", { name: "Scenes" }));
    fireEvent.click(screen.getByRole("button", { name: "Activate Dinner glow" }));
    await waitFor(() => expect(onCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "scene-dinner" }));
    fireEvent.click(screen.getByRole("button", { name: "Moods" }));
    expect(screen.getByLabelText("Mood room or zone")).toBeVisible();
  });
  it("commits room brightness once and cancels an abandoned gesture", () => {
    const { onCommand } = renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Rooms" }));
    const slider = screen.getByRole("slider", { name: "Kitchen brightness" });
    fireEvent.pointerDown(slider);
    fireEvent.input(slider, { target: { value: "75" } });
    fireEvent.pointerCancel(slider); fireEvent.blur(slider);
    expect(onCommand).not.toHaveBeenCalled();
    expect(slider).toHaveValue("48");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.input(slider, { target: { value: "55" } });
    fireEvent.keyUp(slider, { key: "ArrowRight" }); fireEvent.blur(slider);
    expect(onCommand).toHaveBeenCalledExactlyOnceWith({ kind: "set-group", groupId: "room-kitchen", brightnessPercent: 55 });
  });
  it("refreshes offline inventory without opening settings", async () => {
    const onRefresh = vi.fn(async () => undefined);
    renderHome({ connection: offlineConnection, onRefresh });
    fireEvent.click(screen.getByRole("button", { name: "Refresh Hue" }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
  });
  it("keeps disconnected setup inside WallTouch", () => {
    const { onNavigate } = renderHome({ snapshot: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] }, connection: disconnectedConnection });
    fireEvent.click(screen.getByRole("button", { name: "Set up Home controls" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });
});
