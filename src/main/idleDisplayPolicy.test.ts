import { shouldRequestIdleDisplayOff } from "./idleDisplayPolicy";

describe("automatic display-off policy", () => {
  it.each([0, 900, 86400])("Never keeps the display on after %s idle seconds", (idleSeconds) => {
    expect(shouldRequestIdleDisplayOff({ displayOffMinutes: 0, idleSeconds, cookingActive: false, displayOffRequested: false })).toBe(false);
  });
  it.each([
    { minutes: 15, idleSeconds: 899, expected: false },
    { minutes: 15, idleSeconds: 900, expected: true },
    { minutes: 45, idleSeconds: 2700, expected: true },
    { minutes: 120, idleSeconds: 7199, expected: false }
  ])("preserves the $minutes-minute boundary at $idleSeconds seconds", ({ minutes, idleSeconds, expected }) => {
    expect(shouldRequestIdleDisplayOff({ displayOffMinutes: minutes, idleSeconds, cookingActive: false, displayOffRequested: false })).toBe(expected);
  });
  it("keeps cooking awake and does not repeat a pending screen-off command", () => {
    expect(shouldRequestIdleDisplayOff({ displayOffMinutes: 15, idleSeconds: 1000, cookingActive: true, displayOffRequested: false })).toBe(false);
    expect(shouldRequestIdleDisplayOff({ displayOffMinutes: 15, idleSeconds: 1000, cookingActive: false, displayOffRequested: true })).toBe(false);
  });
});
