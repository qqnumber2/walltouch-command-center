import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteSwipeGesture } from "./RouteSwipeGesture";
import { useState } from "react";
import type { ModuleId } from "../../../shared/contracts";

function setWidth(element: HTMLElement, width = 400): void {
  Object.defineProperty(element, "clientWidth", { configurable: true, value: width });
}

function swipe(element: Element, from: { x: number; y: number }, to: { x: number; y: number }, pointerId = 1): void {
  fireEvent.pointerDown(element, { pointerId, pointerType: "touch", isPrimary: true, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(element, { pointerId, pointerType: "touch", clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(element, { pointerId, pointerType: "touch", clientX: to.x, clientY: to.y });
}

describe("RouteSwipeGesture", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.documentElement.removeAttribute("data-touch-keyboard-open");
  });

  it("commits one adjacent route and waits for both navigation and the active route change", async () => {
    let finishNavigation!: () => void;
    const onNavigate = vi.fn(() => new Promise<void>((resolve) => { finishNavigation = resolve; }));
    const view = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Home</p></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);

    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 });
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("media");

    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 }, 2);
    expect(onNavigate).toHaveBeenCalledOnce();
    finishNavigation();
    await Promise.resolve();
    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 }, 3);
    expect(onNavigate).toHaveBeenCalledOnce();

    view.rerender(<RouteSwipeGesture active="media" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Media</p></RouteSwipeGesture>);
    swipe(region, { x: 100, y: 200 }, { x: 210, y: 205 }, 4);
    expect(onNavigate).toHaveBeenNthCalledWith(2, "today");
  });

  it("keeps vertical scroll native and ignores controls, horizontal scrollers, Board, editing, dialogs, and the keyboard", () => {
    const onNavigate = vi.fn(async () => undefined);
    const { rerender } = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}>
      <button>Control</button><div data-testid="horizontal" style={{ overflowX: "auto" }}>Carousel</div>
    </RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    const horizontal = screen.getByTestId("horizontal");
    Object.defineProperties(horizontal, { clientWidth: { configurable: true, value: 100 }, scrollWidth: { configurable: true, value: 300 } });

    swipe(region, { x: 200, y: 100 }, { x: 205, y: 230 });
    swipe(screen.getByRole("button", { name: "Control" }), { x: 300, y: 200 }, { x: 180, y: 205 }, 2);
    swipe(horizontal, { x: 300, y: 200 }, { x: 180, y: 205 }, 3);
    expect(onNavigate).not.toHaveBeenCalled();

    rerender(<RouteSwipeGesture active="board" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><canvas /></RouteSwipeGesture>);
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 205 }, 4);
    expect(onNavigate).not.toHaveBeenCalled();

    rerender(<RouteSwipeGesture active="today" reducedMotion={false} disabled onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Edit mode</p></RouteSwipeGesture>);
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 205 }, 5);
    expect(onNavigate).not.toHaveBeenCalled();

    rerender(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><dialog open>Modal</dialog></RouteSwipeGesture>);
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 205 }, 6);
    expect(onNavigate).not.toHaveBeenCalled();

    rerender(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Home</p></RouteSwipeGesture>);
    document.documentElement.setAttribute("data-touch-keyboard-open", "true");
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 205 }, 7);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("still waits for navigation when the active route changes first", async () => {
    let finishNavigation!: () => void;
    const onNavigate = vi.fn(() => new Promise<void>((resolve) => { finishNavigation = resolve; }));
    const view = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Home</p></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);

    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 });
    view.rerender(<RouteSwipeGesture active="media" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Media</p></RouteSwipeGesture>);
    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 }, 2);
    expect(onNavigate).toHaveBeenCalledOnce();

    await act(async () => { finishNavigation(); });
    swipe(region, { x: 300, y: 200 }, { x: 190, y: 205 }, 3);
    expect(onNavigate).toHaveBeenNthCalledWith(2, "home-control");
  });

  it("cancels on a second contact and when the active route changes", () => {
    const onNavigate = vi.fn(async () => undefined);
    const view = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Home</p></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);

    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "pen", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "pen", clientX: 230, clientY: 202 });
    fireEvent.pointerDown(document.body, { pointerId: 2, pointerType: "touch", isPrimary: false, clientX: 220, clientY: 202 });
    fireEvent.pointerUp(region, { pointerId: 1, pointerType: "pen", clientX: 150, clientY: 204 });
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.pointerDown(region, { pointerId: 3, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 3, pointerType: "touch", clientX: 230, clientY: 202 });
    view.rerender(<RouteSwipeGesture active="media" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Media</p></RouteSwipeGesture>);
    fireEvent.pointerUp(region, { pointerId: 3, pointerType: "touch", clientX: 150, clientY: 204 });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("rejects a non-primary contact when the first contact started on an excluded control", () => {
    const onNavigate = vi.fn(async () => undefined);
    render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><button>Excluded control</button></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);

    fireEvent.pointerDown(screen.getByRole("button", { name: "Excluded control" }), { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 100, clientY: 200 });
    fireEvent.pointerDown(region, { pointerId: 2, pointerType: "touch", isPrimary: false, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 2, pointerType: "touch", isPrimary: false, clientX: 180, clientY: 204 });
    fireEvent.pointerUp(region, { pointerId: 2, pointerType: "touch", isPrimary: false, clientX: 180, clientY: 204 });

    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("accepts a fresh contact after blur ends an unterminated touch", () => {
    const onNavigate = vi.fn(async () => undefined);
    render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><p>Home</p></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);

    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent(window, new Event("blur"));
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 204 }, 2);

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("media");
  });

  it.each(["modal", "keyboard", "disabled"] as const)("cancels a captured swipe when %s activates", (blocker) => {
    const onNavigate = vi.fn(async () => undefined);
    const view = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><div data-testid="content">Home</div></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "touch", clientX: 220, clientY: 204 });

    if (blocker === "modal") view.rerender(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><dialog open>Modal</dialog></RouteSwipeGesture>);
    if (blocker === "keyboard") document.documentElement.setAttribute("data-touch-keyboard-open", "true");
    if (blocker === "disabled") view.rerender(<RouteSwipeGesture active="today" reducedMotion={false} disabled onNavigate={onNavigate} onOpenQuickSettings={vi.fn()}><div>Editing</div></RouteSwipeGesture>);

    fireEvent.pointerUp(region, { pointerId: 1, pointerType: "touch", clientX: 180, clientY: 205 });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("leaves downward pulls to native scrolling without an invisible screen-edge target", () => {
    const onOpenQuickSettings = vi.fn();
    const view = render(<RouteSwipeGesture active="today" reducedMotion={false} onNavigate={vi.fn(async () => undefined)} onOpenQuickSettings={onOpenQuickSettings}><p>Home</p></RouteSwipeGesture>);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    expect(getComputedStyle(region).touchAction).toBe("pan-y");
    expect(screen.queryByTestId("route-top-pull-zone")).not.toBeInTheDocument();

    swipe(region, { x: 200, y: 20 }, { x: 204, y: 115 });
    expect(onOpenQuickSettings).not.toHaveBeenCalled();
    swipe(region, { x: 200, y: 20 }, { x: 204, y: 116 }, 2);
    expect(onOpenQuickSettings).not.toHaveBeenCalled();

    view.rerender(<RouteSwipeGesture active="board" reducedMotion={false} onNavigate={vi.fn(async () => undefined)} onOpenQuickSettings={onOpenQuickSettings}><canvas /></RouteSwipeGesture>);
    swipe(region, { x: 200, y: 20 }, { x: 204, y: 130 }, 3);
    expect(onOpenQuickSettings).not.toHaveBeenCalled();
  });

  it("reveals the resident adjacent page under the finger and preserves its local state across commits", async () => {
    function Media(): React.JSX.Element {
      const [count, setCount] = useState(0);
      return <button onClick={() => setCount(count + 1)}>Media plays {count}</button>;
    }
    function Pager(): React.JSX.Element {
      const [active, setActive] = useState<ModuleId>("today");
      return <RouteSwipeGesture active={active} pages={[{ id: "today", content: <p>Resident Home</p> }, { id: "media", content: <Media /> }]} reducedMotion={false} onNavigate={async (id) => { setActive(id); }} onOpenQuickSettings={vi.fn()} />;
    }
    render(<Pager />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    const media = screen.getByText("Media plays 0");
    const page = media.closest("[data-route-page]")!;
    expect(page).toHaveAttribute("inert");
    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "touch", clientX: 200, clientY: 202 });
    const strip = region.querySelector(".route-pager-strip")!;
    expect(strip).toHaveAttribute("data-route-pager-phase", "dragging");
    expect(strip).toHaveStyle({ transform: "translate3d(calc(0% + -100px), 0, 0)" });
    expect(media).toBeInTheDocument();
    await act(async () => { fireEvent.pointerUp(region, { pointerId: 1, pointerType: "touch", clientX: 190, clientY: 202 }); });
    expect(strip).toHaveStyle({ transform: "translate3d(calc(-100% + 0px), 0, 0)" });
    expect(region).toHaveAttribute("data-route-swipe-busy", "true");
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    expect(page).not.toHaveAttribute("inert");
    fireEvent.click(media);
    await act(async () => { swipe(region, { x: 100, y: 200 }, { x: 220, y: 202 }, 2); });
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    await act(async () => { swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 }, 3); });
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    expect(screen.getByRole("button", { name: "Media plays 1" })).toBe(media);
  });

  it.each(["guard", "error"] as const)("smoothly returns home and unlocks after a navigation %s", async (result) => {
    vi.useFakeTimers();
    const onNavigate = vi.fn(async () => { if (result === "error") throw new Error("offline"); });
    render(<RouteSwipeGesture active="today" pages={[{ id: "today", content: <p>Home</p> }, { id: "media", content: <p>Media</p> }]} reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()} />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    await act(async () => { swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 }); });
    await act(async () => { vi.advanceTimersByTime(20); });
    const strip = region.querySelector(".route-pager-strip")!;
    expect(strip).toHaveStyle({ transform: "translate3d(calc(0% + 0px), 0, 0)" });
    expect(strip).toHaveAttribute("data-route-pager-phase", "settling");
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    expect(region).not.toHaveAttribute("data-route-swipe-busy");
    if (result === "error") expect(screen.getByRole("alert")).toBeInTheDocument();
    else expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("snaps a canceled short drag back without navigating", () => {
    const onNavigate = vi.fn(async () => undefined);
    render(<RouteSwipeGesture active="today" pages={[{ id: "today", content: <p>Home</p> }, { id: "media", content: <p>Media</p> }]} reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()} />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    swipe(region, { x: 300, y: 200 }, { x: 265, y: 202 });
    expect(onNavigate).not.toHaveBeenCalled();
    const strip = region.querySelector(".route-pager-strip")!;
    expect(strip).toHaveAttribute("data-route-pager-phase", "settling");
    expect(strip).toHaveStyle({ transform: "translate3d(calc(0% + 0px), 0, 0)" });
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    expect(region).not.toHaveAttribute("data-route-swipe-busy");
  });

  it("allows Board swiping only from its explicit in-app handle and preserves canvas ownership", () => {
    const onNavigate = vi.fn(async () => undefined);
    render(<RouteSwipeGesture active="board" pages={[{ id: "home-control", content: <p>Controls</p> }, { id: "board", content: <><div data-route-swipe-handle>Swipe between pages</div><canvas data-testid="board-canvas" /></> }]} reducedMotion={false} onNavigate={onNavigate} onOpenQuickSettings={vi.fn()} />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    swipe(screen.getByTestId("board-canvas"), { x: 100, y: 200 }, { x: 220, y: 205 });
    expect(onNavigate).not.toHaveBeenCalled();
    swipe(screen.getByText("Swipe between pages"), { x: 100, y: 200 }, { x: 220, y: 205 }, 2);
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("home-control");
  });

  it("keeps primary pages mounted and inert while a secondary route is displayed", () => {
    const props = { reducedMotion: true, onNavigate: vi.fn(async () => undefined), onOpenQuickSettings: vi.fn(), pages: [{ id: "today" as const, content: <div data-testid="home-scroll">Home content</div> }] };
    const view = render(<RouteSwipeGesture {...props} active="today" />);
    const home = screen.getByTestId("home-scroll");
    home.scrollTop = 80;
    view.rerender(<RouteSwipeGesture {...props} active="settings"><p>Settings screen</p></RouteSwipeGesture>);
    expect(screen.getByText("Settings screen")).toBeVisible();
    expect(home.closest("[data-route-page]")).toHaveAttribute("inert");
    expect(home).not.toBeVisible();
    view.rerender(<RouteSwipeGesture {...props} active="today" />);
    expect(screen.getByTestId("home-scroll")).toBe(home);
    expect(home.scrollTop).toBe(80);
    expect(home).toBeVisible();
  });

  it("finishes a reduced-motion commit without waiting for a transition event", async () => {
    function Pager(): React.JSX.Element {
      const [active, setActive] = useState<ModuleId>("today");
      return <RouteSwipeGesture active={active} pages={[{ id: "today", content: <p>Home</p> }, { id: "media", content: <p>Media</p> }]} reducedMotion onNavigate={async (id) => { setActive(id); }} onOpenQuickSettings={vi.fn()} />;
    }
    render(<Pager />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    await act(async () => { swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 }); });
    expect(screen.getByText("Media").closest("[data-route-page]")).not.toHaveAttribute("inert");
    expect(region).not.toHaveAttribute("data-route-swipe-busy");
  });

  it("honors an external destination during a pending swipe and stays locked until navigation settles", async () => {
    let finishNavigation!: () => void;
    const props = { reducedMotion: false, onNavigate: vi.fn(() => new Promise<void>((resolve) => { finishNavigation = resolve; })), onOpenQuickSettings: vi.fn(), pages: [{ id: "today" as const, content: <p>Home</p> }, { id: "media" as const, content: <p>Media</p> }, { id: "home-control" as const, content: <p>Controls</p> }] };
    const view = render(<RouteSwipeGesture {...props} active="today" />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 });
    view.rerender(<RouteSwipeGesture {...props} active="home-control" />);
    const strip = region.querySelector(".route-pager-strip")!;
    expect(strip).toHaveStyle({ transform: "translate3d(calc(-200% + 0px), 0, 0)" });
    fireEvent.transitionEnd(strip, { propertyName: "transform" });
    expect(region).toHaveAttribute("data-route-swipe-busy", "true");
    await act(async () => { finishNavigation(); });
    expect(region).not.toHaveAttribute("data-route-swipe-busy");
  });

  it.each(["editor", "modal"] as const)("ignores a retained inactive Home %s on Media and protects it again on return", async (blocker) => {
    function Pager(): React.JSX.Element {
      const [active, setActive] = useState<ModuleId>("today");
      const home = blocker === "editor"
        ? <div data-home-editing="true"><input aria-label="Home draft" defaultValue="Unsaved arrangement" /></div>
        : <div role="dialog" aria-modal="true">Home dialog</div>;
      return <><button onClick={() => setActive("media")}>Media dock</button><RouteSwipeGesture active={active} pages={[{ id: "today", content: home }, { id: "media", content: <p>Media page</p> }]} reducedMotion onNavigate={async (id) => { setActive(id); }} onOpenQuickSettings={vi.fn()} /></>;
    }
    render(<Pager />);
    const region = screen.getByTestId("route-swipe-region");
    const homePage = region.querySelector('[data-route-page="today"]')!;
    setWidth(region);
    await act(async () => { swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 }); });
    expect(homePage).toHaveAttribute("data-route-page-active", "true");
    fireEvent.click(screen.getByRole("button", { name: "Media dock" }));
    expect(homePage).toHaveAttribute("inert");
    await act(async () => { swipe(region, { x: 100, y: 200 }, { x: 220, y: 202 }, 2); });
    expect(homePage).toHaveAttribute("data-route-page-active", "true");
    await act(async () => { swipe(region, { x: 300, y: 200 }, { x: 180, y: 202 }, 3); });
    expect(homePage).toHaveAttribute("data-route-page-active", "true");
    if (blocker === "editor") expect(screen.getByRole("textbox", { name: "Home draft" })).toHaveValue("Unsaved arrangement");
  });

  it("cancels a captured drag immediately when its active Home page enters editing", async () => {
    const onNavigate = vi.fn(async () => undefined);
    const props = { active: "today" as const, reducedMotion: false, onNavigate, onOpenQuickSettings: vi.fn() };
    const view = render(<RouteSwipeGesture {...props} pages={[{ id: "today", content: <div data-home-editing="false">Home</div> }, { id: "media", content: <p>Media</p> }]} />);
    const region = screen.getByTestId("route-swipe-region");
    setWidth(region);
    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "touch", clientX: 220, clientY: 202 });
    await act(async () => { view.rerender(<RouteSwipeGesture {...props} pages={[{ id: "today", content: <div data-home-editing="true">Home</div> }, { id: "media", content: <p>Media</p> }]} />); });
    expect(region.querySelector(".route-pager-strip")).toHaveStyle({ transform: "translate3d(calc(0% + 0px), 0, 0)" });
    fireEvent.pointerUp(region, { pointerId: 1, pointerType: "touch", clientX: 180, clientY: 202 });
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
