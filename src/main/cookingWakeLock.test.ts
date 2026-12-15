import * as cookingWakeLockModule from "./cookingWakeLock";
import { CookingWakeLock } from "./cookingWakeLock";

describe("CookingWakeLock", () => {
  it("exports only the cooking display-sleep blocker and never a Windows lock policy", () => {
    expect(Object.keys(cookingWakeLockModule)).toEqual(["CookingWakeLock"]);
  });

  it("starts one display-sleep blocker and stops it on exit", () => {
    const start = vi.fn(() => 41);
    const stop = vi.fn();
    const isStarted = vi.fn((id: number) => id === 41);
    const lock = new CookingWakeLock({ start, stop, isStarted });

    expect(lock.setActive(true)).toEqual({ active: true });
    expect(lock.setActive(true)).toEqual({ active: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith("prevent-display-sleep");

    expect(lock.setActive(false)).toEqual({ active: false });
    expect(stop).toHaveBeenCalledWith(41);
    expect(lock.isActive()).toBe(false);
  });

  it("fails closed when Electron does not start a valid blocker", () => {
    const lock = new CookingWakeLock({
      start: vi.fn(() => -1),
      stop: vi.fn(),
      isStarted: vi.fn(() => false)
    });

    expect(lock.setActive(true)).toEqual({ active: false });
    expect(lock.isActive()).toBe(false);
  });

  it("clears the blocker when the renderer is lost", () => {
    const stop = vi.fn();
    const lock = new CookingWakeLock({
      start: vi.fn(() => 7),
      stop,
      isStarted: vi.fn((id: number) => id === 7)
    });
    lock.setActive(true);

    lock.clear();

    expect(stop).toHaveBeenCalledWith(7);
    expect(lock.isActive()).toBe(false);
  });
});
