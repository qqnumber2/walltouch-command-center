import { vi } from "vitest";
import type { Recipe } from "../shared/contracts";
import { openRecipeSource, RecipeLaunchError } from "./recipeLaunch";

const recipe: Recipe = {
  id: "123e4567-e89b-12d3-a456-426614174000",
  title: "Tomato soup",
  description: "A simple soup.",
  minutes: 30,
  servings: 4,
  ingredients: ["Tomatoes"],
  steps: ["Simmer"],
  sourceUrl: "https://example.com/tomato-soup",
  updatedAt: "2026-09-01T12:00:00.000Z"
};

type TestPorts = Parameters<typeof openRecipeSource>[1] & { getProvisioningReady(): Promise<boolean> };

function ports(overrides: Partial<TestPorts> = {}) {
  return {
    listRecipes: vi.fn(async () => [recipe]),
    getProvisioningReady: vi.fn(async () => true),
    isSafeMode: vi.fn(() => false),
    hasRecentGesture: vi.fn(() => true),
    openExternal: vi.fn(async () => undefined),
    ...overrides
  };
}

describe("recipe source launch", () => {
  it("resolves a semantic recipe ID to its stored credential-free HTTPS source", async () => {
    const dependencies = ports();

    await openRecipeSource(recipe.id, dependencies);

    expect(dependencies.openExternal).toHaveBeenCalledWith("https://example.com/tomato-soup");
  });

  it("rejects unknown, missing, or unsafe stored sources without launching", async () => {
    for (const sourceUrl of ["", "http://example.com/recipe", "https://owner:secret@example.com/recipe"]) {
      const dependencies = ports({ listRecipes: vi.fn(async () => [{ ...recipe, sourceUrl }]) });
      await expect(openRecipeSource(recipe.id, dependencies)).rejects.toBeInstanceOf(RecipeLaunchError);
      expect(dependencies.openExternal).not.toHaveBeenCalled();
    }

    const unknown = ports();
    await expect(openRecipeSource("crispy-breakfast-potatoes", unknown)).rejects.toMatchObject({ code: "RECIPE_SOURCE_UNKNOWN" });
    expect(unknown.openExternal).not.toHaveBeenCalled();
  });

  it("blocks source launch during safe recovery", async () => {
    const safeMode = ports({ isSafeMode: () => true });
    await expect(openRecipeSource(recipe.id, safeMode)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" });
    expect(safeMode.listRecipes).not.toHaveBeenCalled();

  });

  it("opens an explicitly selected recipe source even when unrelated setup is incomplete", async () => {
    const dependencies = ports({ getProvisioningReady: async () => false });
    await openRecipeSource(recipe.id, dependencies);
    expect(dependencies.openExternal).toHaveBeenCalledExactlyOnceWith("https://example.com/tomato-soup");
  });

  it("requires fresh activation before resolving the stored recipe source", async () => {
    const dependencies = ports({ hasRecentGesture: vi.fn(() => false) });

    await expect(openRecipeSource(recipe.id, dependencies)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" });
    expect(dependencies.listRecipes).not.toHaveBeenCalled();
    expect(dependencies.openExternal).not.toHaveBeenCalled();
  });

  it("rechecks activation and recovery after resolving the stored target", async () => {
    const order: string[] = [];
    const dependencies = ports({
      getProvisioningReady: vi.fn(async () => { order.push("provisioning"); return true; }),
      isSafeMode: vi.fn(() => { order.push("safe-home"); return false; }),
      hasRecentGesture: vi.fn(() => { order.push("activation"); return true; }),
      listRecipes: vi.fn(async () => { order.push("target"); return [recipe]; }),
      openExternal: vi.fn(async () => { order.push("launch"); })
    });

    await openRecipeSource(recipe.id, dependencies);

    expect(order).toEqual(["safe-home", "activation", "target", "safe-home", "activation", "launch"]);
  });

  it.each(["gesture expired", "recovery started"])("does not launch after lookup if %s", async (change) => {
    let allowed = true;
    const dependencies = ports({
      hasRecentGesture: () => change !== "gesture expired" || allowed,
      isSafeMode: () => change === "recovery started" && !allowed,
      listRecipes: async () => {
        await Promise.resolve();
        allowed = false;
        return [recipe];
      }
    });
    await expect(openRecipeSource(recipe.id, dependencies)).rejects.toMatchObject({ code: "EXTERNAL_LAUNCH_BLOCKED" });
    expect(dependencies.openExternal).not.toHaveBeenCalled();
  });

  it("accepts only code-owned starter slugs or generated UUID recipe IDs", async () => {
    const dependencies = ports();

    for (const recipeId of ["https://example.com/recipe", "powershell.exe", "../../recipe", ""]) {
      await expect(openRecipeSource(recipeId, dependencies)).rejects.toMatchObject({ code: "RECIPE_ID_INVALID" });
    }
    expect(dependencies.listRecipes).not.toHaveBeenCalled();
  });
});
