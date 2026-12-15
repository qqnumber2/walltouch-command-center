import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SmartHomeSnapshot } from "../../../shared/contracts";
import { HueMoodPanel } from "./HueMoodPanel";

const snapshot: SmartHomeSnapshot = {
  bridges: [{ id: "bridge", name: "Home", reachable: true }],
  rooms: [{ id: "room", name: "Living room", lightIds: ["color", "white", "offline"] }],
  zones: [], scenes: [], recentCommands: [],
  lights: [
    { id: "color", name: "Color lamp", on: false, reachable: true, brightnessPercent: 30, color: { x: .3, y: .3 } },
    { id: "white", name: "White lamp", on: false, reachable: true, brightnessPercent: 30, minimumColorTemperatureMirek: 200, maximumColorTemperatureMirek: 400 },
    { id: "offline", name: "Offline lamp", on: false, reachable: false, brightnessPercent: 30 },
    { id: "outside", name: "Other room", on: false, reachable: true, brightnessPercent: 30 }
  ]
};
beforeEach(() => localStorage.clear());

it("creates a second mood without overwriting the first and restores its room", async () => {
  const command = vi.fn(async () => undefined);
  const view = render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "New mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "Movie night" } });
  fireEvent.click(screen.getByRole("button", { name: "Save mood" }));
  fireEvent.click(screen.getByRole("button", { name: "New mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "Reading" } });
  fireEvent.click(screen.getByRole("button", { name: "Save mood" }));
  view.unmount();
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Movie night" }));
  expect(screen.getByLabelText("Mood room or zone")).toHaveValue("room");
  expect(screen.getByRole("button", { name: "Reading" })).toBeVisible();
  expect(command).not.toHaveBeenCalled();
});

it("saves and applies explicitly, retaining the saved mood if the bridge rejects it", async () => {
  const command = vi.fn(async () => { throw Error("offline"); });
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "New mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "My sunset" } });
  fireEvent.click(screen.getByRole("button", { name: "Save & apply" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm/);
  expect(JSON.parse(localStorage.getItem("walltouch.hue-moods.v1")!).moods[0].name).toBe("My sunset");
  expect(command).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/^Applied /)).not.toBeInTheDocument();
});

it("spreads palette colors across color bulbs without white-only bulbs consuming a color", async () => {
  const command = vi.fn(async () => undefined);
  const mixed = { ...snapshot, rooms: [{...snapshot.rooms[0]!, lightIds: ["white", "color", "second"]}], lights: [snapshot.lights[1]!, snapshot.lights[0]!, {...snapshot.lights[0]!, id: "second"}] };
  render(<HueMoodPanel snapshot={mixed} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Sunset" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await waitFor(() => expect(command).toHaveBeenCalled());
  expect(command).toHaveBeenCalledWith(expect.objectContaining({ lights: expect.arrayContaining([
    expect.objectContaining({ lightId: "color", color: {x: .56, y: .38} }),
    expect.objectContaining({ lightId: "second", color: {x: .51, y: .414} })
  ]) }));
});

it("does not apply or replace existing saved data when storage fails", () => {
  const command = vi.fn(async () => undefined);
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "New mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "Keep me" } });
  fireEvent.click(screen.getByRole("button", { name: "Save mood" }));
  const original = localStorage.getItem("walltouch.hue-moods.v1");
  fireEvent.click(screen.getByRole("button", { name: "New mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "Will not save" } });
  const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("quota"); });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Save & apply" }));
    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
    expect(localStorage.getItem("walltouch.hue-moods.v1")).toBe(original);
    expect(command).not.toHaveBeenCalled();
  } finally { storage.mockRestore(); }
});

it.each(["Relax", "Night"])("applies uniform %s through one group command", async name => {
  const command = vi.fn(async () => undefined);
  const grouped: SmartHomeSnapshot = { ...snapshot,
    rooms: [{ ...snapshot.rooms[0]!, groupedLightId: "grouped-room", lightIds: ["color", "second"] }],
    lights: ["color", "second"].map(id => ({ ...snapshot.lights[0]!, id, minimumColorTemperatureMirek: 153, maximumColorTemperatureMirek: 500 }))
  };
  render(<HueMoodPanel snapshot={grouped} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name }));
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await screen.findByText(new RegExp(`Applied ${name} to 2 lights`));
  expect(command.mock.calls).toEqual([[{ kind: "set-group", groupId: "room", on: true,
    brightnessPercent: name === "Relax" ? 40 : 12,
    ...(name === "Relax" ? { colorTemperatureMirek: 450 } : { color: { x: .51, y: .414 } })
  }]]);
});

it("sends a mixed palette as one synchronized mood with each bulb's adapted color", async () => {
  const command = vi.fn(async () => undefined);
  const grouped = { ...snapshot, rooms: [{ ...snapshot.rooms[0]!, groupedLightId: "grouped-room" }] };
  render(<HueMoodPanel snapshot={grouped} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Sunset" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await screen.findByText(/Applied Sunset to 2 lights/);
  expect(command.mock.calls).toEqual([[{ kind: "apply-mood", groupId: "room", lights: [
    { lightId: "color", on: true, brightnessPercent: 55, color: { x: .56, y: .38 } },
    { lightId: "white", on: true, brightnessPercent: 55, colorTemperatureMirek: 400 }
  ] }]]);
});

it("reports a failed group mood without falling back to duplicate light writes", async () => {
  const command = vi.fn(async () => { throw Error("bridge unavailable"); });
  const grouped = { ...snapshot, rooms: [{ ...snapshot.rooms[0]!, groupedLightId: "grouped-room" }] };
  render(<HueMoodPanel snapshot={grouped} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/group|room/i);
  expect(command).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Apply mood" })).toBeEnabled();
});

it("applies a selected mood only on explicit Apply, skips offline lights and adapts white bulbs", async () => {
  const command = vi.fn(async () => undefined);
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Sunset" }));
  expect(command).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await screen.findByText(/Applied Sunset to 2 lights/);
  expect(command.mock.calls).toEqual([[{ kind: "apply-mood", groupId: "room", lights: [
    { lightId: "color", on: true, brightnessPercent: 55, color: { x: .56, y: .38 } },
    { lightId: "white", on: true, brightnessPercent: 55, colorTemperatureMirek: 400 }
  ] }]]);
  expect(screen.getByText(/1 unreachable light skipped/)).toBeVisible();
});

it("switches a cool Focus mood to warm white when that palette option is selected", async () => {
  const command = vi.fn(async () => undefined);
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Focus" }));
  fireEvent.click(screen.getByRole("button", { name: "Customize mood" }));
  const warmWhite = screen.getByRole("button", { name: "Warm white" });
  expect(warmWhite).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(warmWhite);
  expect(warmWhite).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  await screen.findByText(/Applied Focus to 2 lights/);

  expect(command).toHaveBeenCalledWith(expect.objectContaining({ kind: "apply-mood", lights: expect.arrayContaining([
    { lightId: "white", on: true, brightnessPercent: 90, colorTemperatureMirek: 400 }
  ]) }));
});

it("saves a custom mood across remounts without changing the lights", async () => {
  const command = vi.fn(async () => undefined);
  const view = render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Customize mood" }));
  fireEvent.change(screen.getByLabelText("Mood name"), { target: { value: "Movie night" } });
  fireEvent.change(screen.getByLabelText("Mood brightness"), { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "Save mood" }));
  expect(command).not.toHaveBeenCalled();
  view.unmount();
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Movie night" }));
  expect(screen.getByLabelText("Mood brightness")).toHaveValue("25");
});

it("reports failed scene staging honestly and blocks duplicate Apply while it settles", async () => {
  let settle!: () => void;
  const command = vi.fn(() => new Promise<void>((_resolve, reject) => { settle = () => reject(Error("unreachable")); }));
  const busy = vi.fn();
  render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={busy} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  expect(screen.getByRole("button", { name: "Applying mood…" })).toBeDisabled();
  expect(busy).toHaveBeenCalledWith(true);
  await act(async () => settle());
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm|apply/i);
  expect(screen.getByRole("alert")).not.toHaveTextContent(/restored|rolled back/i);
  expect(command).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false));
});

it.each(["unavailable", "unmount"] as const)("does not send per-light followups after %s during a synchronized mood", async (transition) => {
  let settle!: () => void;
  const firstCommand = new Promise<void>(resolve => { settle = resolve; });
  const command = vi.fn(() => firstCommand);
  const busy = vi.fn();
  const view = render(<HueMoodPanel snapshot={snapshot} available onCommand={command} onBusyChange={busy} />);
  fireEvent.change(screen.getByLabelText("Mood room or zone"), { target: { value: "room" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply mood" }));
  expect(command).toHaveBeenCalledTimes(1);

  if (transition === "unavailable") {
    view.rerender(<HueMoodPanel snapshot={snapshot} available={false} onCommand={command} onBusyChange={busy} />);
  } else {
    view.unmount();
  }
  await act(async () => settle());

  expect(command).toHaveBeenCalledTimes(1);
  expect(busy).toHaveBeenLastCalledWith(false);
  if (transition === "unavailable") {
    expect(screen.getByRole("button", { name: "Apply mood" })).toBeDisabled();
  }
});

it("keeps offline moods read-only and handles damaged saved data", () => {
  localStorage.setItem("walltouch.hue-moods.v1", "{invalid");
  const command = vi.fn();
  render(<HueMoodPanel snapshot={snapshot} available={false} onCommand={command} onBusyChange={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Apply mood" })).toBeDisabled();
  expect(command).not.toHaveBeenCalled();
});
