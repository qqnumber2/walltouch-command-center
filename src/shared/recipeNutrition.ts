import { z } from "zod";
import type { Recipe } from "./contracts";
const amount = z.number().finite().min(0).max(10_000_000).nullable();
export const nutrientTotalsSchema = z.strictObject({
  calories: amount, protein: amount, carbs: amount, fat: amount,
  fiber: amount, sugar: amount, saturatedFat: amount, sodium: amount
});
export type NutrientTotals = z.infer<typeof nutrientTotalsSchema>;
export const recipeNutritionSchema = z.strictObject({
  version: z.literal(1),
  basisIngredients: z.array(z.string().min(1).max(200)).min(1).max(100),
  basisServings: z.number().int().min(1).max(100),
  batch: nutrientTotalsSchema,
  ingredients: z.array(z.strictObject({
    id: z.string().min(1).max(80),
    label: z.string().min(1).max(200),
    amount: z.number().finite().min(0).max(10_000_000),
    unit: z.string().min(1).max(30),
    contribution: z.string().min(1).max(600),
    batch: nutrientTotalsSchema,
    additionId: z.string().min(1).max(80).optional()
  })).min(1).max(150).optional(),
  additions: z.array(z.strictObject({
    id: z.string().min(1).max(80), label: z.string().min(1).max(160), batch: nutrientTotalsSchema
  })).max(30).refine(items => new Set(items.map(item => item.id)).size === items.length, "Duplicate additions"),
  assumptions: z.array(z.string().min(1).max(600)).min(1).max(30),
  sources: z.array(z.strictObject({
    label: z.string().min(1).max(240),
    url: z.string().url().max(500).refine(value => new URL(value).protocol === "https:", "HTTPS source required")
  })).min(1).max(100),
  estimatedAt: z.string().max(35).datetime({ offset: true })
}).refine(data => !data.ingredients || (new Set(data.ingredients.map(item => item.id)).size === data.ingredients.length
  && data.ingredients.every(item => !item.additionId || data.additions.some(extra => extra.id === item.additionId))), "Invalid ingredient identity or optional addition");
export type RecipeNutritionData = z.infer<typeof recipeNutritionSchema>;
export function nutritionIsCurrent(recipe: Pick<Recipe, "ingredients" | "servings" | "nutrition">): boolean {
  const data = recipe.nutrition;
  return !!data && recipe.servings === data.basisServings
    && recipe.ingredients.length === data.basisIngredients.length
    && recipe.ingredients.every((line, index) => line === data.basisIngredients[index]);
}
export function nutritionForPortion(data: RecipeNutritionData, servings: number, selected: readonly string[]): NutrientTotals | null {
  if (!Number.isFinite(servings) || servings <= 0 || servings > 100 || data.basisServings <= 0) return null;
  const additions = data.additions.filter(item => selected.includes(item.id));
  const totals = { ...data.batch };
  for (const key of Object.keys(totals) as (keyof NutrientTotals)[]) {
    const values = [data.batch[key], ...additions.map(item => item.batch[key])];
    totals[key] = values.some(value => value === null) ? null
      : values.reduce<number>((sum, value) => sum + (value ?? 0), 0) * servings / data.basisServings;
  }
  return totals;
}
