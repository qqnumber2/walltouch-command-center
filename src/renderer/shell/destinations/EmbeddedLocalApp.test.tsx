import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmbeddedLocalApp } from "./EmbeddedLocalApp";
import type { EmbeddedLocalViewport } from "../../../shared/embeddedLocalApps";
import { QuickSettingsSheet } from "../app/QuickSettingsSheet";

describe("EmbeddedLocalApp", () => {
  it("keeps Quick Settings above the native child and restores the child on close", () => {
    const setEmbeddedLocalViewport = vi.fn<(viewport: EmbeddedLocalViewport) => Promise<void>>(async () => undefined);
    const child = render(<EmbeddedLocalApp moduleId="trafficLab" status="loading" api={{ setEmbeddedLocalViewport }} onNavigate={vi.fn()} />);
    screen.getByTestId("embedded-local-viewport").getBoundingClientRect = () => rect(10, 60, 780, 840);
    act(() => window.dispatchEvent(new Event("resize")));
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).not.toBeNull();
    const sheet = render(<QuickSettingsSheet soundFeedback="off" onClose={vi.fn()} onNavigate={vi.fn()} />);
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toBeNull();
    sheet.unmount();
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toEqual({ x: 10, y: 60, width: 780, height: 840 });
    child.unmount();
  });
  it("hides the native child throughout blackout and restores its viewport on wake", () => {
    const setEmbeddedLocalViewport = vi.fn<(viewport: EmbeddedLocalViewport) => Promise<void>>(async () => undefined);
    const { unmount } = render(<EmbeddedLocalApp moduleId="trafficLab" status="loading" api={{ setEmbeddedLocalViewport }} onNavigate={vi.fn()} />);
    const viewport = screen.getByTestId("embedded-local-viewport");
    viewport.getBoundingClientRect = () => rect(10, 60, 780, 840);
    act(() => window.dispatchEvent(new Event("resize")));
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).not.toBeNull();
    act(() => {
      document.documentElement.dataset.walltouchBlackout = "true";
      window.dispatchEvent(new CustomEvent("walltouch:blackout", { detail: { active: true } }));
    });
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toBeNull();
    act(() => window.dispatchEvent(new Event("resize")));
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toBeNull();
    act(() => {
      document.documentElement.dataset.walltouchWakeInput = "true";
      window.dispatchEvent(new Event("walltouch:wake-input"));
      document.documentElement.dataset.walltouchBlackout = "false";
      window.dispatchEvent(new CustomEvent("walltouch:blackout", { detail: { active: false } }));
    });
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toBeNull();
    act(() => {
      document.documentElement.dataset.walltouchWakeInput = "false";
      window.dispatchEvent(new Event("walltouch:wake-input"));
    });
    expect(setEmbeddedLocalViewport.mock.lastCall?.[0].bounds).toEqual({ x: 10, y: 60, width: 780, height: 840 });
    unmount();
  });
  it("reports measured viewport geometry, observes the dock, and clears on unmount", () => {
    const setEmbeddedLocalViewport = vi.fn(async () => undefined);
    const observe = vi.fn();
    const disconnect = vi.fn();
    class TestResizeObserver {
      observe = observe;
      disconnect = disconnect;
      constructor(readonly callback: ResizeObserverCallback) {}
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);
    const dock = document.createElement("div");
    dock.dataset.portraitDock = "";
    dock.getBoundingClientRect = () => rect(0, 920, 800, 80);
    document.body.append(dock);
    const { unmount } = render(<EmbeddedLocalApp moduleId="trafficLab" status="loading" api={{ setEmbeddedLocalViewport }} onNavigate={vi.fn()} />);
    const viewport = screen.getByTestId("embedded-local-viewport");
    viewport.getBoundingClientRect = () => rect(10, 60, 780, 840);
    act(() => window.dispatchEvent(new Event("resize")));
    expect(setEmbeddedLocalViewport).toHaveBeenLastCalledWith({
      moduleId: "trafficLab",
      bounds: { x: 10, y: 60, width: 780, height: 840 },
      dockTop: 920
    });
    expect(observe).toHaveBeenCalledWith(viewport);
    expect(observe).toHaveBeenCalledWith(dock);
    unmount();
    expect(setEmbeddedLocalViewport).toHaveBeenLastCalledWith({ moduleId: "trafficLab", bounds: null, dockTop: 920 });
    expect(disconnect).toHaveBeenCalledOnce();
    dock.remove();
    vi.unstubAllGlobals();
  });

  it("renders local loading and failure controls without an iframe or webview", () => {
    const onNavigate = vi.fn();
    const { rerender } = render(<EmbeddedLocalApp moduleId="pokemon" status="loading" api={undefined} onNavigate={onNavigate} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading Pokemon Guide");
    expect(document.querySelector("iframe, webview")).not.toBeInTheDocument();
    rerender(<EmbeddedLocalApp moduleId="pokemon" status="error" api={undefined} onNavigate={onNavigate} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Pokemon Guide could not be loaded");
    fireEvent.click(screen.getByRole("button", { name: "Retry Pokemon Guide" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to Apps" }));
    expect(onNavigate.mock.calls).toEqual([["pokemon"], ["apps"]]);
  });
});

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, top: y, right: x + width, bottom: y + height, left: x, toJSON: () => ({}) } as DOMRect;
}
