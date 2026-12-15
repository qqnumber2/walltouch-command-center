import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { HueRuntimeSnapshot } from "../../../shared/hue";
import { HueSettings, type HueSettingsActions } from "./HueSettings";

const emptySmartHome: HueRuntimeSnapshot["smartHome"] = {
  bridges: [],
  rooms: [],
  zones: [],
  lights: [],
  scenes: [],
  recentCommands: []
};

function hueSnapshot(overrides: Partial<HueRuntimeSnapshot> = {}): HueRuntimeSnapshot {
  return {
    connection: {
      state: "unconfigured",
      bridge: null,
      candidates: [],
      linkButtonDeadline: null,
      message: null,
      updatedAt: null
    },
    smartHome: emptySmartHome,
    ...overrides
  };
}

function actions(overrides: Partial<HueSettingsActions> = {}): HueSettingsActions {
  return {
    discover: vi.fn(async () => undefined),
    pair: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    ...overrides
  };
}

describe("HueSettings", () => {
  afterEach(() => vi.useRealTimers());

  it("keeps discovery explicit and entirely inside WallTouch", () => {
    const hueActions = actions();
    const open = vi.spyOn(window, "open");

    render(<HueSettings snapshot={hueSnapshot()} actions={hueActions} />);

    expect(screen.getByRole("heading", { name: "Philips Hue" })).toBeInTheDocument();
    expect(screen.getByText("Connect your Hue Bridge without leaving WallTouch.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Find bridges" })).toBeInTheDocument();
    expect(hueActions.discover).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("discovers on tap and supports a direct bridge address with 72px controls", async () => {
    const hueActions = actions();
    const user = userEvent.setup();
    render(<HueSettings snapshot={hueSnapshot()} actions={hueActions} />);

    const discover = screen.getByRole("button", { name: "Find bridges" });
    await user.click(discover);
    expect(hueActions.discover).toHaveBeenCalledWith();

    const address = screen.getByRole("textbox", { name: "Bridge IP address" });
    await user.type(address, "192.168.1.42");
    await user.click(screen.getByRole("button", { name: "Use this address" }));
    expect(hueActions.discover).toHaveBeenLastCalledWith({ manualAddress: "192.168.1.42" });

    expect(discover).toHaveStyle({ minHeight: "72px" });
    expect(address).toHaveStyle({ minHeight: "72px" });
    expect(screen.getByRole("button", { name: "Use this address" })).toHaveStyle({ minHeight: "72px" });
  });

  it("pairs the bridge selected from discovered candidates", async () => {
    const hueActions = actions();
    const user = userEvent.setup();
    const first = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const second = { id: "bridge-two", name: "Studio Bridge", address: "192.168.1.21", port: 443 };
    render(<HueSettings snapshot={hueSnapshot({ connection: { ...hueSnapshot().connection, candidates: [first, second] } })} actions={hueActions} />);

    await user.click(screen.getByRole("radio", { name: /Studio Bridge/ }));
    await user.click(screen.getByRole("button", { name: "Continue with Studio Bridge" }));

    expect(hueActions.pair).toHaveBeenCalledWith({ bridgeId: "bridge-two" });
  });

  it("keeps pairing available without claiming to know when the physical button was pressed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-02T18:00:00.000Z"));
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const hueActions = actions();
    render(<HueSettings snapshot={hueSnapshot({
      connection: {
        state: "link-button-required",
        bridge,
        candidates: [bridge],
        linkButtonDeadline: "2026-09-02T18:00:30.000Z",
        message: null,
        updatedAt: "2026-09-02T18:00:00.000Z"
      }
    })} actions={hueActions} />);

    expect(screen.getByText("Press the round button on your Hue Bridge, then tap Pair")).toBeInTheDocument();
    expect(screen.getByText(/Kitchen Bridge.*192\.168\.1\.20/)).toBeInTheDocument();
    expect(screen.queryByText(/Pairing window:/)).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("button", { name: "Pair" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Pair" }));
    expect(hueActions.pair).toHaveBeenCalledWith({ bridgeId: "bridge-one" });
    vi.useRealTimers();
  });

  it.each(["link-button-required", "error"] as const)("can leave %s to select another bridge or enter an IP address", async (state) => {
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const second = { id: "bridge-two", name: "Studio Bridge", address: "192.168.1.21", port: 443 };
    let finishDiscovery!: () => void;
    const discover = vi.fn(() => new Promise<void>((resolve) => { finishDiscovery = resolve; }));
    const hueActions = actions({ discover });
    const user = userEvent.setup();
    const { rerender } = render(<HueSettings snapshot={hueSnapshot({
      connection: {
        state,
        bridge,
        candidates: [bridge],
        linkButtonDeadline: state === "link-button-required" ? "2026-09-02T18:00:40.000Z" : null,
        message: null,
        updatedAt: "2026-09-02T18:00:10.000Z"
      }
    })} actions={hueActions} />);

    const changeBridge = screen.getByRole("button", { name: "Find bridges again" });
    expect(changeBridge).toHaveStyle({ minHeight: "72px" });
    expect(discover).not.toHaveBeenCalled();
    await user.click(changeBridge);
    expect(discover).toHaveBeenCalledWith();
    expect(screen.getByRole("button", { name: /Finding bridges/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^(Pair|Retry pairing)$/ })).toBeDisabled();

    // The main service clears connection.bridge when rediscovery completes.
    rerender(<HueSettings snapshot={hueSnapshot({ connection: { ...hueSnapshot().connection, candidates: [second] } })} actions={hueActions} />);
    await act(async () => finishDiscovery());
    expect(screen.getByRole("textbox", { name: "Bridge IP address" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Continue with Studio Bridge" }));
    expect(hueActions.pair).toHaveBeenCalledWith({ bridgeId: "bridge-two" });
  });

  it("lets the user recover from failed rediscovery using a manual address", async () => {
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const discover = vi.fn().mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValue(undefined);
    const hueActions = actions({ discover });
    const user = userEvent.setup();
    const { rerender } = render(<HueSettings snapshot={hueSnapshot({ connection: {
      ...hueSnapshot().connection, state: "error", bridge, candidates: [bridge]
    } })} actions={hueActions} />);

    await user.click(screen.getByRole("button", { name: "Find bridges again" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Check your network/);
    rerender(<HueSettings snapshot={hueSnapshot({ connection: {
      ...hueSnapshot().connection, state: "error", message: "Hue discovery failed."
    } })} actions={hueActions} />);
    await user.type(screen.getByRole("textbox", { name: "Bridge IP address" }), "192.168.1.21");
    await user.click(screen.getByRole("button", { name: "Use this address" }));
    expect(discover).toHaveBeenLastCalledWith({ manualAddress: "192.168.1.21" });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("turns a pairing error into an in-place retry", async () => {
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const pair = vi.fn().mockRejectedValueOnce(new Error("button not pressed")).mockResolvedValue(undefined);
    const hueActions = actions({ pair });
    const user = userEvent.setup();
    const { rerender } = render(<HueSettings snapshot={hueSnapshot({
      connection: {
        state: "link-button-required",
        bridge,
        candidates: [bridge],
        linkButtonDeadline: "2099-09-02T18:00:30.000Z",
        message: null,
        updatedAt: "2026-09-02T18:00:00.000Z"
      }
    })} actions={hueActions} />);

    await user.click(screen.getByRole("button", { name: "Pair" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hue pairing could not be completed. Try again.");
    rerender(<HueSettings snapshot={hueSnapshot({
      connection: {
        state: "error",
        bridge,
        candidates: [bridge],
        linkButtonDeadline: null,
        message: "The bridge did not accept the pairing request.",
        updatedAt: "2026-09-02T18:00:05.000Z"
      }
    })} actions={hueActions} />);
    await user.click(screen.getByRole("button", { name: "Retry pairing" }));
    await waitFor(() => expect(pair).toHaveBeenCalledTimes(2));
  });

  it("shows connected inventory and exposes refresh and disconnect", async () => {
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    const hueActions = actions();
    const user = userEvent.setup();
    render(<HueSettings snapshot={hueSnapshot({
      connection: {
        state: "connected",
        bridge,
        candidates: [],
        linkButtonDeadline: null,
        message: null,
        updatedAt: "2026-09-02T18:00:00.000Z"
      },
      smartHome: {
        bridges: [{ id: "bridge-one", name: "Kitchen Bridge", reachable: true }],
        rooms: [{ id: "room-one", name: "Kitchen", lightIds: ["light-one", "light-two"] }],
        zones: [],
        lights: [
          { id: "light-one", name: "Pendant", reachable: true, on: true, brightnessPercent: 70 },
          { id: "light-two", name: "Counter", reachable: true, on: false, brightnessPercent: 40 }
        ],
        scenes: [{ id: "scene-one", name: "Dinner", roomId: "room-one" }],
        recentCommands: []
      }
    })} actions={hueActions} />);

    expect(screen.getByText("1 room")).toBeInTheDocument();
    expect(screen.getByText("2 lights")).toBeInTheDocument();
    expect(screen.getByText("1 on")).toBeInTheDocument();
    expect(screen.getByText("1 scene")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh Hue" }));
    await user.click(screen.getByRole("button", { name: "Disconnect Hue" }));
    expect(hueActions.refresh).toHaveBeenCalledTimes(1);
    expect(hueActions.disconnect).toHaveBeenCalledTimes(1);
  });
});
