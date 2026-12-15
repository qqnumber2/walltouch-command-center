import { afterEach, describe, expect, it, vi } from "vitest";
import { startBlackout } from "./screenControls";
import { installWindowWakeGuard } from "../../shared/interaction/WakeGuard";

afterEach(() => { vi.runAllTimers(); vi.useRealTimers(); document.body.innerHTML = ""; });

describe("blackout", () => {
  it("wakes on the same contact consumed by the earlier physical-display guard", () => {
    vi.useFakeTimers();
    const removeGuard = installWindowWakeGuard({ onWakeGeneration: callback => {
      callback({ generation: 1, mode: "consume-next" });
      return () => undefined;
    } });
    const button = document.createElement("button");
    const press = vi.fn();
    button.addEventListener("click", press);
    document.body.append(button);
    startBlackout();
    button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    expect(document.documentElement.dataset.walltouchBlackout).toBe("false");
    vi.advanceTimersByTime(900);
    button.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true }));
    button.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, cancelable: true }));
    expect(press).not.toHaveBeenCalled();
    vi.advanceTimersByTime(501);
    button.click();
    expect(press).toHaveBeenCalledOnce();
    removeGuard();
  });
  it("covers the app and consumes the complete waking contact and compatibility click", () => {
    vi.useFakeTimers();
    const button = document.createElement("button");
    const press = vi.fn();
    button.addEventListener("click", press);
    document.body.append(button);
    const state = vi.fn();
    window.addEventListener("walltouch:blackout", state);
    startBlackout();
    expect(document.querySelector("dialog.screen-blackout")).not.toBeNull();
    expect(document.documentElement.dataset.walltouchBlackout).toBe("true");
    button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    expect(document.documentElement.dataset.walltouchBlackout).toBe("false");
    vi.advanceTimersByTime(900);
    button.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, cancelable: true }));
    button.click();
    expect(press).not.toHaveBeenCalled();
    vi.advanceTimersByTime(501);
    button.click();
    expect(press).toHaveBeenCalledOnce();
    expect(state).toHaveBeenCalledTimes(2);
    window.removeEventListener("walltouch:blackout", state);
  });
  it("allows Escape recovery", () => {
    vi.useFakeTimers();
    startBlackout();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(document.querySelector("dialog.screen-blackout")).toBeNull();
    expect(document.documentElement.dataset.walltouchBlackout).toBe("false");
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true, cancelable: true }));
  });
  it("consumes a held waking key and releases after its keyup despite mouse movement", () => {
    vi.useFakeTimers();
    const keyup = vi.fn();
    document.body.addEventListener("keyup", keyup);
    startBlackout();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(1000);
    document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }));
    expect(keyup).not.toHaveBeenCalled();
    for (let index = 0; index < 6; index++) {
      vi.advanceTimersByTime(100);
      document.body.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, cancelable: true }));
    }
    document.body.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, cancelable: true }));
    expect(keyup).toHaveBeenCalledOnce();
    document.body.removeEventListener("keyup", keyup);
  });
});
