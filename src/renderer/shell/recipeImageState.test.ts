import { describe, expect, it } from "vitest";
import { recipeImageKey } from "./recipeImageState";

describe("recipeImageKey", () => {
  it("invalidates artwork when a restored recipe keeps its id but changes title", () => {
    expect(recipeImageKey({ id: "family-soup", title: "Tomato soup" }))
      .not.toBe(recipeImageKey({ id: "family-soup", title: "Pumpkin soup" }));
  });
});
