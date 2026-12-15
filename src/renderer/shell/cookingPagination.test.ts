import { describe, expect, it } from "vitest";
import { paginateCookingSteps } from "./cookingPagination";

describe("cooking step pagination", () => {
  it("fits consecutive complete steps including their spacing", () => {
    expect(paginateCookingSteps([100, 100, 180, 90], 310, 16)).toEqual([[0, 1], [2, 3]]);
    expect(paginateCookingSteps([100, 100], 216, 16)).toEqual([[0, 1]]);
  });
  it("gives an oversized step its own scrollable page without losing later steps", () => {
    expect(paginateCookingSteps([70, 600, 80, 90], 300, 16)).toEqual([[0], [1], [2, 3]]);
  });
  it("reflows when the viewport changes and retains every step exactly once", () => {
    const heights = [110, 90, 150, 80, 120];
    expect(paginateCookingSteps(heights, 450, 16)).toEqual([[0, 1, 2], [3, 4]]);
    expect(paginateCookingSteps(heights, 240, 16)).toEqual([[0, 1], [2], [3, 4]]);
  });
  it("handles an empty recipe and an unmeasured viewport safely", () => {
    expect(paginateCookingSteps([], 300, 16)).toEqual([]);
    expect(paginateCookingSteps([100, 100], 0, 16)).toEqual([[0], [1]]);
  });
});
