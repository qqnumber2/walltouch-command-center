import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellApi } from "../../../shared/contracts";
import type { ScreenBrightness } from "../../../shared/screenControls";
import { ScreenSettings } from "./ScreenSettings";

afterEach(() => { cleanup(); delete window.wallTouch; });

describe("screen settings", () => {
  it("labels the software fallback honestly", async () => {
    render(<ScreenSettings />);
    await vi.waitFor(() => expect(screen.getByRole("slider")).toBeEnabled());
    expect(screen.getByText("Software dimming")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "40" } });
    await vi.waitFor(() => expect(document.documentElement.style.getPropertyValue("--screen-dim-opacity")).toBe("0.6"));
  });
  it("coalesces writes and preserves the last slider value", async () => {
    const initial: ScreenBrightness = { mode: "hardware", percent: 80, description: "Monitor backlight brightness" };
    let finish!: (value: ScreenBrightness) => void;
    const set = vi.fn<(percent: number) => Promise<ScreenBrightness>>()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockImplementation(async percent => ({ ...initial, percent }));
    window.wallTouch = {
      getScreenBrightness: async () => initial, setScreenBrightness: set,
      getDisplayMetrics: () => new Promise(() => undefined),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    render(<ScreenSettings />);
    await vi.waitFor(() => expect(screen.getByRole("slider")).toBeEnabled());
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "70" } });
    fireEvent.change(slider, { target: { value: "50" } });
    fireEvent.change(slider, { target: { value: "30" } });
    expect(set).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...initial, percent: 70 }));
    await vi.waitFor(() => expect(set).toHaveBeenLastCalledWith(30));
    expect(set).toHaveBeenCalledTimes(2);
    expect(slider).toHaveValue("30");
  });
  it("retains one queue when Quick Settings closes and reopens during a write", async () => {
    const initial: ScreenBrightness = { mode: "hardware", percent: 80, description: "Monitor backlight brightness" };
    let finish!: (value: ScreenBrightness) => void;
    const set = vi.fn<(percent: number) => Promise<ScreenBrightness>>()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockImplementation(async percent => ({ ...initial, percent }));
    window.wallTouch = {
      getScreenBrightness: async () => initial, setScreenBrightness: set,
      getDisplayMetrics: () => new Promise(() => undefined),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    const first = render(<ScreenSettings />);
    await vi.waitFor(() => expect(screen.getByRole("slider")).toBeEnabled());
    fireEvent.change(screen.getByRole("slider"), { target: { value: "70" } });
    fireEvent.change(screen.getByRole("slider"), { target: { value: "50" } });
    first.unmount();
    render(<ScreenSettings />);
    fireEvent.change(screen.getByRole("slider"), { target: { value: "25" } });
    expect(set).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...initial, percent: 70 }));
    await vi.waitFor(() => expect(set).toHaveBeenLastCalledWith(25));
    expect(set).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("slider")).toHaveValue("25");
  });
});
