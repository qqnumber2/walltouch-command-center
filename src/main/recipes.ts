import { randomUUID } from "node:crypto";
import { z } from "zod";
import { recipeFeedbackInputSchema, recipeIdSchema, recipeInputSchema, recipeSchema, type Recipe, type RecipeInput, type RecipeFeedbackInput } from "../shared/contracts";
import { AtomicJsonStore } from "./storage";

const recipeListSchema = z.array(recipeSchema).max(500);
const recipeLibrarySchema = z.strictObject({
  version: z.literal(1),
  recipes: recipeListSchema
});
const storedRecipeLibrarySchema = z.preprocess(
  (value) => Array.isArray(value) ? { version: 1, recipes: value } : value,
  recipeLibrarySchema
);
export const recipeExportDocumentSchema = z.strictObject({
  format: z.literal("walltouch-recipes"),
  version: z.literal(1),
  exportedAt: z.string().max(35).datetime({ offset: true }),
  recipes: recipeListSchema
});

export type RecipeExportDocument = z.infer<typeof recipeExportDocumentSchema>;
type RecipeLibrary = z.infer<typeof recipeLibrarySchema>;

export const MAX_RECIPE_LIBRARY_BYTES = 50 * 1024 * 1024;

const starterRecipes: Recipe[] = [
  {
    id: "weeknight-lemon-chicken",
    title: "Weeknight lemon chicken",
    description: "A straightforward skillet dinner with a bright pan sauce.",
    minutes: 35,
    servings: 4,
    ingredients: ["4 chicken cutlets", "1 lemon", "2 cloves garlic", "1 cup chicken stock", "2 tablespoons butter"],
    steps: [
      "Pat the chicken dry, season it, and sear it in a hot skillet until browned on both sides.",
      "Lower the heat, add garlic, then pour in the stock and lemon juice.",
      "Simmer until the chicken is cooked through and finish the sauce with butter."
    ],
    sourceUrl: "",
    updatedAt: "2026-08-27T12:00:00.000Z"
  },
  {
    id: "crispy-breakfast-potatoes",
    title: "Crispy breakfast potatoes",
    description: "Oven-roasted potatoes with crisp edges and soft centers.",
    minutes: 45,
    servings: 4,
    ingredients: ["2 pounds Yukon Gold potatoes", "2 tablespoons olive oil", "1 teaspoon smoked paprika", "Salt and pepper"],
    steps: [
      "Heat the oven to 450°F and preheat a rimmed sheet pan.",
      "Cut the potatoes into one-inch pieces and toss with oil and seasoning.",
      "Roast on the hot pan for 35 minutes, turning once."
    ],
    sourceUrl: "",
    updatedAt: "2026-08-27T12:00:00.000Z"
  }
];

export class RecipeService {
  private readonly store: AtomicJsonStore<RecipeLibrary>;
  private operationQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.store = new AtomicJsonStore(filePath, storedRecipeLibrarySchema, { version: 1, recipes: starterRecipes });
  }

  list(): Promise<Recipe[]> {
    return this.serialize(async () => structuredClone((await this.store.read()).recipes));
  }

  /** Cleanup must never treat a recovery fallback as the owner's current library. */
  listVerified(): Promise<Recipe[]> {
    return this.serialize(async () => {
      const { primary } = await this.store.inspect();
      if (primary.status !== "valid") throw new Error("Recipe library is unavailable for image cleanup.");
      return structuredClone(primary.value.recipes);
    });
  }

  save(input: RecipeInput): Promise<Recipe[]> {
    const validated = recipeInputSchema.parse(input);
    return this.serialize(async () => {
      const library = await this.store.read();
      const next = [{ ...validated, id: randomUUID(), updatedAt: new Date().toISOString() }, ...library.recipes].slice(0, 500);
      const document = { version: 1 as const, recipes: next };
      assertWithinRecipeStorageBudget(document);
      await this.store.write(document);
      return structuredClone(next);
    });
  }

  saveFeedback(id: string, input: RecipeFeedbackInput): Promise<Recipe[]> {
    const recipeId = recipeIdSchema.parse(id);
    const feedback = recipeFeedbackInputSchema.parse(input);
    return this.serialize(async () => {
      const { primary, backup } = await this.store.inspect();
      // A first-run library may still be in memory; never replace an invalid primary.
      if (primary.status !== "valid" && !(primary.status === "missing" && backup.status === "missing")) {
        throw new Error("Recipe library is unavailable. Notes have not been saved.");
      }
      const library = primary.status === "valid" ? primary.value : { version: 1 as const, recipes: starterRecipes };
      if (!library.recipes.some(recipe => recipe.id === recipeId)) throw new Error("This recipe is no longer in the library.");
      const next = library.recipes.map(recipe => recipe.id === recipeId
        ? { ...recipe, feedback: { ...feedback, updatedAt: new Date().toISOString() } }
        : recipe);
      const document = { version: 1 as const, recipes: next };
      assertWithinRecipeStorageBudget(document);
      await this.store.write(document);
      return structuredClone(next);
    });
  }

  delete(id: string): Promise<Recipe[]> {
    return this.serialize(async () => {
      const library = await this.store.read();
      const next = library.recipes.filter((recipe) => recipe.id !== id);
      const document = { version: 1 as const, recipes: next };
      await this.store.write(document);
      return structuredClone(next);
    });
  }

  exportDocument(now = new Date()): Promise<RecipeExportDocument> {
    return this.serialize(async () => recipeExportDocumentSchema.parse({
      format: "walltouch-recipes",
      version: 1,
      exportedAt: now.toISOString(),
      recipes: (await this.store.read()).recipes
    }));
  }

  restoreDocument(input: unknown): Promise<Recipe[]> {
    return this.serialize(async () => {
      const restored = recipeExportDocumentSchema.parse(input);
      const document = { version: 1 as const, recipes: restored.recipes };
      assertWithinRecipeStorageBudget(document);
      await this.store.write(document);
      return structuredClone(document.recipes);
    });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(operation, operation);
    this.operationQueue = result.then(() => undefined, () => undefined);
    return result;
  }
}

function assertWithinRecipeStorageBudget(document: RecipeLibrary): void {
  if (Buffer.byteLength(JSON.stringify(document), "utf8") > MAX_RECIPE_LIBRARY_BYTES) {
    throw new Error("Recipe library exceeds the 50 MB storage limit");
  }
}
