import { z } from "zod";
import { recipeSourceUrlSchema, type Recipe } from "../shared/contracts";

const recipeIdSchema = z.union([
  z.enum(["weeknight-lemon-chicken", "crispy-breakfast-potatoes"]),
  z.uuid()
]);

export type RecipeLaunchErrorCode = "RECIPE_ID_INVALID" | "RECIPE_SOURCE_UNKNOWN" | "RECIPE_SOURCE_INVALID" | "EXTERNAL_LAUNCH_BLOCKED";

export class RecipeLaunchError extends Error {
  constructor(readonly code: RecipeLaunchErrorCode) {
    super(code);
    Object.defineProperty(this, "name", { value: "RecipeLaunchError", configurable: true });
  }
}

export interface RecipeLaunchPorts {
  listRecipes(): Promise<Recipe[]>;
  isSafeMode(): boolean;
  hasRecentGesture(): boolean;
  openExternal(url: string): Promise<void>;
}

export async function openRecipeSource(rawRecipeId: unknown, ports: RecipeLaunchPorts): Promise<void> {
  const recipeId = recipeIdSchema.safeParse(rawRecipeId);
  if (!recipeId.success) throw new RecipeLaunchError("RECIPE_ID_INVALID");
  if (ports.isSafeMode()) throw new RecipeLaunchError("EXTERNAL_LAUNCH_BLOCKED");
  if (!ports.hasRecentGesture()) throw new RecipeLaunchError("EXTERNAL_LAUNCH_BLOCKED");

  const recipe = (await ports.listRecipes()).find((candidate) => candidate.id === recipeId.data);
  if (!recipe) throw new RecipeLaunchError("RECIPE_SOURCE_UNKNOWN");

  const sourceUrl = recipeSourceUrlSchema.safeParse(recipe.sourceUrl);
  if (!sourceUrl.success || !sourceUrl.data) throw new RecipeLaunchError("RECIPE_SOURCE_INVALID");
  // Recheck after reading the store so delayed work cannot surprise the user.
  if (ports.isSafeMode() || !ports.hasRecentGesture()) throw new RecipeLaunchError("EXTERNAL_LAUNCH_BLOCKED");
  await ports.openExternal(new URL(sourceUrl.data).toString());
}
