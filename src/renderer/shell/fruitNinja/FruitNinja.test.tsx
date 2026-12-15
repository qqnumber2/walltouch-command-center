import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FruitNinja } from "./FruitNinja";

beforeEach(() => {
  localStorage.clear();
  // Real canvas drawing is browser-verified; retain simulation and lifecycle here.
  const context = new Proxy({}, { get: (_target, property) => property === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Fruit Ninja controls", () => {
  it("starts, pauses, resumes and restarts a session", () => {
    render(<FruitNinja onExit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Start slicing" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("heading", { name: /BREATHER/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resume slicing" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(screen.getByLabelText("Score")).toHaveTextContent("0");
    expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
  });

  it("changes difficulty and blade while playing and restores those preferences", () => {
    const { unmount } = render(<FruitNinja onExit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Start slicing" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider", { name: "Difficulty" }), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /Ice Shards/ }));
    expect(screen.getByRole("button", { name: /Ice Shards/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("slider", { name: "Difficulty" })).toHaveValue("10");
    unmount();
    render(<FruitNinja onExit={() => undefined} />);
    expect(screen.getByRole("slider", { name: "Difficulty" })).toHaveValue("10");
    expect(screen.getByRole("button", { name: /Ice Shards/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("pauses on blur and suspension and never auto-resumes", () => {
    const { rerender } = render(<FruitNinja onExit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Start slicing" }));
    fireEvent(window, new Event("blur"));
    expect(screen.getByRole("button", { name: "Resume slicing" })).toBeVisible();
    fireEvent(window, new Event("focus"));
    expect(screen.getByRole("button", { name: "Resume slicing" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Resume slicing" }));
    rerender(<FruitNinja onExit={() => undefined} suspended />);
    expect(screen.getByRole("button", { name: "Resume slicing" })).toBeDisabled();
    rerender(<FruitNinja onExit={() => undefined} suspended={false} />);
    expect(screen.getByRole("button", { name: "Resume slicing" })).toBeEnabled();
  });

  it("offers arcade and endless modes and preserves their choice", () => {
    const view=render(<FruitNinja onExit={() => undefined} />);
    expect(screen.getByRole("button", {name:/Score attack/})).toHaveAttribute("aria-pressed","true");
    fireEvent.click(screen.getByRole("button", {name:/Endless/}));
    fireEvent.click(screen.getByRole("button", {name:"Start slicing"}));
    expect(screen.getByLabelText("Endless mode")).toBeVisible();
    view.unmount();
    render(<FruitNinja onExit={() => undefined} />);
    expect(screen.getByRole("button", {name:/Endless/})).toHaveAttribute("aria-pressed","true");
  });

  it("remains playable when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("unavailable"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("unavailable"); });
    render(<FruitNinja onExit={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Start slicing" }));
    expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
  });

  it("runs real simulation through captured swipes, cancellation, pause and exit", () => {
    // Only the drawing surface and browser clock are doubled; collision and scoring are real.
    const context = new Proxy({}, { get: (_target, property) => property === "createRadialGradient" ? () => ({ addColorStop: () => undefined }) : () => undefined });
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(context as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 650, width: 800, height: 650, toJSON: () => ({}) });
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; this.pointerType = init.pointerType ?? "touch"; }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    const { unmount } = render(<FruitNinja onExit={() => undefined} />);
    const canvas = screen.getByLabelText(/Fruit slicing arena/);
    Object.assign(canvas, { setPointerCapture: () => undefined, hasPointerCapture: () => false, releasePointerCapture: () => undefined });
    const advance = (from: number, to: number): void => {
      for (let time = from; time <= to; time += 20) act(() => { const batch = [...frames.values()]; frames.clear(); batch.forEach((frame) => frame(time)); });
    };
    fireEvent.click(screen.getByRole("button", { name: "Start slicing" }));
    advance(20, 820);
    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 50, clientY: 380 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 750, clientY: 380 });
    expect(screen.getByLabelText("Score")).toHaveTextContent("45");
    fireEvent.pointerCancel(canvas, { pointerId: 1 });
    advance(840, 2000);
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 0, clientY: 0 });
    expect(screen.getByLabelText("Score")).toHaveTextContent("45");
    advance(2020, 6000);
    expect(Number(screen.getByLabelText("Fruit missed").textContent?.replace(/\D/g, ""))).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(frames.size).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Resume slicing" }));
    expect(frames.size).toBe(1);
    advance(6020, 6040);
    advance(66080, 66080);
    expect(screen.getByRole("button", {name:"Play again"})).toBeVisible();
    expect(screen.getByLabelText("Time remaining")).toHaveTextContent("0s");
    expect(frames.size).toBe(0);
    unmount();
    expect(frames.size).toBe(0);
  });
});

it("paints touch feedback immediately, including raw samples, without waiting for animation", () => {
  const stroke=vi.fn();
  const context=new Proxy({stroke},{get:(target,key)=>key==="stroke"?target.stroke:key==="createRadialGradient"?()=>({addColorStop:()=>undefined}):()=>undefined});
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype,"getBoundingClientRect").mockReturnValue({left:0,top:0,width:800,height:1000} as DOMRect);
  vi.stubGlobal("requestAnimationFrame",vi.fn(()=>1));vi.stubGlobal("cancelAnimationFrame",vi.fn());
  render(<FruitNinja onExit={()=>undefined}/>);
  fireEvent.click(screen.getByRole("button",{name:"Start slicing"}));
  const canvas=screen.getByLabelText(/Fruit slicing arena/);
  Object.assign(canvas,{setPointerCapture:()=>undefined,hasPointerCapture:()=>false});
  const send=(type:string,x:number)=>{const event=new Event(type,{bubbles:true,cancelable:true});Object.assign(event,{pointerId:1,pointerType:"touch",button:0,clientX:x,clientY:400});fireEvent(canvas,event);};
  stroke.mockClear();send("pointerdown",100);expect(stroke).toHaveBeenCalled();
  stroke.mockClear();send("pointerrawupdate",150);expect(stroke).toHaveBeenCalled();
  stroke.mockClear();send("pointermove",150);expect(stroke).not.toHaveBeenCalled();
  send("pointercancel",150);send("pointerrawupdate",200);expect(stroke).not.toHaveBeenCalled();
});
