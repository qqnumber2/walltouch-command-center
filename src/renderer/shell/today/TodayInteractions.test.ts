import { createTodayInteractions } from "./TodayInteractions";

describe("createTodayInteractions", () => {
  it("preserves the frozen navigation and selection boundary", () => {
    const openRoute = vi.fn();
    const interactions = createTodayInteractions({
      openRoute,
      selectCalendarItem: vi.fn(),
      selectTaskItem: vi.fn(),
      selectHeadline: vi.fn(),
      toggleTask: vi.fn()
    });

    interactions.openRoute("calendar");

    expect(openRoute).toHaveBeenCalledOnce();
    expect(openRoute).toHaveBeenCalledWith("calendar");
    expect(Object.isFrozen(interactions)).toBe(true);
  });
});
