import { recipeSchema } from "./contracts";
import { nutritionForPortion, nutritionIsCurrent } from "./recipeNutrition";
import { nutritionRecipe } from "../test/nutritionFixture";

describe("recipe nutrition", () => {
  it("preserves separate ingredients and rejects invalid optional links or duplicate identities", () => {
    const ingredient = { id: "chicken", label: "Chicken", amount: 454, unit: "g", contribution: "Provides protein.", batch: nutritionRecipe.nutrition.batch };
    const nutrition = { ...nutritionRecipe.nutrition, ingredients: [ingredient] };
    expect(recipeSchema.parse({ ...nutritionRecipe, nutrition }).nutrition).toEqual(nutrition);
    expect(recipeSchema.safeParse({ ...nutritionRecipe, nutrition: { ...nutrition, ingredients: [ingredient, ingredient] } }).success).toBe(false);
    expect(recipeSchema.safeParse({ ...nutritionRecipe, nutrition: { ...nutrition, ingredients: [{ ...ingredient, additionId: "unknown" }] } }).success).toBe(false);
  });
  it("accepts optional nutrition while preserving existing recipes without it", () => {
    expect(recipeSchema.safeParse(nutritionRecipe).success).toBe(true);
    const legacy: Partial<typeof nutritionRecipe> = structuredClone(nutritionRecipe);
    delete legacy.nutrition;
    expect(recipeSchema.parse(legacy)).not.toHaveProperty("nutrition");
  });
  it("scales the batch and selected extras by portion without counting extras twice", () => {
    expect(nutritionForPortion(nutritionRecipe.nutrition, 2, ["ranch", "ranch"])).toMatchObject({ calories: 550, protein: 42, carbs: 51, fat: 18 });
    expect(nutritionForPortion(nutritionRecipe.nutrition, 0.5, [])?.calories).toBe(125);
    expect(nutritionForPortion(nutritionRecipe.nutrition, 4, ["missing"])?.calories).toBe(1000);
  });
  it("does not present missing nutrients as zero", () => {
    expect(nutritionForPortion(nutritionRecipe.nutrition, 1, [])?.sodium).toBeNull();
  });
  it("hides outdated estimates after ingredient or serving edits", () => {
    expect(nutritionIsCurrent(nutritionRecipe)).toBe(true);
    expect(nutritionIsCurrent({ ...nutritionRecipe, servings: 5 })).toBe(false);
    expect(nutritionIsCurrent({ ...nutritionRecipe, ingredients: ["2 lb chicken"] })).toBe(false);
  });
  it("rejects unsafe or ambiguous nutrition payloads", () => {
    const mutate = (nutrition: unknown) => recipeSchema.safeParse({ ...nutritionRecipe, nutrition }).success;
    expect(mutate({ ...nutritionRecipe.nutrition, basisServings: 0 })).toBe(false);
    expect(mutate({ ...nutritionRecipe.nutrition, batch: { ...nutritionRecipe.nutrition.batch, calories: -5 } })).toBe(false);
    expect(mutate({ ...nutritionRecipe.nutrition, additions: [nutritionRecipe.nutrition.additions[0], nutritionRecipe.nutrition.additions[0]] })).toBe(false);
    expect(mutate({ ...nutritionRecipe.nutrition, sources: [{ label: "Bad", url: "javascript:alert(1)" }] })).toBe(false);
    expect(nutritionForPortion(nutritionRecipe.nutrition, 0, [])).toBeNull();
  });
});
