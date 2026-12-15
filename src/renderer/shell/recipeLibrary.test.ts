import { describe, expect, it } from "vitest";
import { buildIngredientCatalog, filterRecipes, ingredientSearchMatches } from "./recipeLibrary";
import type { Recipe } from "../../shared/contracts";

const recipes: Recipe[] = [
  { id: "roast", title: "Roast", description: "", ingredients: ["Chicken", "Lemon"], minutes: 60 },
  { id: "soup", title: "Soup", description: "", ingredients: ["Tomato", "Water", "Salt"], minutes: 20 },
  { id: "rice", title: "Rice", description: "", ingredients: ["Rice"], minutes: 30 }
].map(recipe => ({ ...recipe, servings: 2, steps: ["Cook"], sourceUrl: "", updatedAt: "2026-09-01T00:00:00.000Z" }));

function recipe(id: string, ingredients: string[], minutes = 20): Recipe {
  return { ...recipes[0], id, title: id, ingredients, minutes };
}

describe("recipe library controls", () => {
  it("matches either poultry choice inclusively, preserves other filters, and supports all", () => {
    const library = [
      recipe("chicken", ["900 g boneless, skinless chicken breasts, raw (about 3 large breasts)"], 45),
      recipe("turkey", ["1 lb ground turkey"], 15),
      recipe("both", ["Chicken thighs", "Turkey breast"], 25),
      recipe("broth", ["Chicken broth", "Turkey stock"])
    ];
    expect(filterRecipes(library, "", false, "library", ["chicken", "turkey"], "any").map(item => item.id)).toEqual(["chicken", "turkey", "both"]);
    expect(filterRecipes(library, "", false, "library", ["chicken", "turkey"], "all").map(item => item.id)).toEqual(["both"]);
    expect(filterRecipes(library, "", true, "time", ["chicken", "turkey"], "any").map(item => item.id)).toEqual(["turkey", "both"]);
    expect(filterRecipes(library, "ground", false, "library", ["chicken", "turkey"], "any").map(item => item.id)).toEqual(["turkey"]);
    expect(filterRecipes(library, "", false, "library", [], "any")).toHaveLength(4);
  });
  it("sorts by total minutes and ingredient count without mutating the library", () => {
    expect(filterRecipes(recipes, "", false, "time").map(recipe => recipe.id)).toEqual(["soup", "rice", "roast"]);
    expect(filterRecipes(recipes, "", false, "ingredients").map(recipe => recipe.id)).toEqual(["rice", "roast", "soup"]);
    expect(recipes.map(recipe => recipe.id)).toEqual(["roast", "soup", "rice"]);
  });
  it("searches ingredient names case insensitively and keeps the under-30 boundary strict", () => {
    expect(filterRecipes(recipes, "  LEMON ", false, "library").map(recipe => recipe.id)).toEqual(["roast"]);
    expect(filterRecipes(recipes, "", true, "library").map(recipe => recipe.id)).toEqual(["soup"]);
    expect(filterRecipes(recipes, "chicken", true, "library")).toEqual([]);
  });
  it("requires every selected ingredient while allowing extra ingredients", () => {
    const library = [
      recipe("chicken-rice", ["2 cups rice", "500 g chicken", "Salt"]),
      recipe("chicken-only", ["Chicken", "Lemon"]),
      recipe("rice-only", ["Rice", "Beans"]),
      recipe("slow-chicken-rice", ["Chicken", "Rice"], 60)
    ];

    expect(filterRecipes(library, "", false, "library", ["chicken", "rice"]).map(item => item.id))
      .toEqual(["chicken-rice", "slow-chicken-rice"]);
    expect(filterRecipes(library, "", true, "library", ["chicken", "rice"]).map(item => item.id))
      .toEqual(["chicken-rice"]);
    expect(filterRecipes(library, "slow", false, "library", ["chicken", "rice"]).map(item => item.id))
      .toEqual(["slow-chicken-rice"]);
    expect(filterRecipes(library, "", false, "library", ["missing-ingredient"])).toEqual([]);
  });
  it("matches selected names across amounts, preparation, and common plurals", () => {
    const library = [
      recipe("sauce", ["2 (14.5-ounce) cans diced tomatoes, drained", "1 large onion, finely chopped", "2 cloves garlic, minced"]),
      recipe("salad", ["½ cup chopped tomatoes", "3 small onions (sliced)", "1 tablespoon minced garlic"]),
      recipe("rice", ["Rice"])
    ];

    expect(filterRecipes(library, "", false, "library", ["tomato", "onion", "garlic"]).map(item => item.id))
      .toEqual(["sauce", "salad"]);
    expect(library[0].ingredients[0]).toBe("2 (14.5-ounce) cans diced tomatoes, drained");
  });
  it("keeps compound ingredients distinct from their component words", () => {
    const library = [
      recipe("compound", ["1 tsp onion powder", "2 tbsp peanut butter", "1 cup coconut milk"]),
      recipe("simple", ["1 onion", "2 tbsp butter", "1 cup milk"])
    ];

    for (const ingredient of ["onion", "butter", "milk"]) {
      expect(filterRecipes(library, "", false, "library", [ingredient]).map(item => item.id)).toEqual(["simple"]);
    }
    expect(filterRecipes(library, "", false, "library", ["onion powder", "peanut butter", "coconut milk"]).map(item => item.id))
      .toEqual(["compound"]);
  });
  it("searches plural ingredient queries against singular names and keeps original-text search", () => {
    const library = [recipe("stew", ["1 tomato", "2 potatoes", "Chopped onion"]), recipe("toast", ["Bread"])];

    expect(filterRecipes(library, "tomatoes potato onions", false, "library").map(item => item.id)).toEqual(["stew"]);
    expect(filterRecipes(library, "chopped", false, "library").map(item => item.id)).toEqual(["stew"]);
  });
});

describe("ingredient catalog", () => {
  it("collects every ingredient with stable names and counts each recipe once", () => {
    const library = [
      recipe("first", ["2 onions, chopped", "½ onion", "1 cup rice"]),
      recipe("second", ["1 large onion", "2 chicken cutlets"]),
      recipe("third", ["1 lemon"])
    ];
    const expected = [
      { id: "chicken", label: "Chicken", recipeCount: 1 },
      { id: "chicken cutlet", label: "Chicken cutlet", recipeCount: 1 },
      { id: "lemon", label: "Lemon", recipeCount: 1 },
      { id: "onion", label: "Onion", recipeCount: 2 },
      { id: "rice", label: "Rice", recipeCount: 1 }
    ];

    expect(buildIngredientCatalog(library)).toEqual(expected);
    expect(buildIngredientCatalog([...library].reverse())).toEqual(expected);
    expect(buildIngredientCatalog([])).toEqual([]);
  });
  it("handles mixed fractions, package sizes, ranges, and parenthetical preparation", () => {
    const library = [recipe("pantry", [
      "1½ cups all-purpose flour", "1 1/2 cups all-purpose flour",
      "2 x 400g cans chopped tomatoes", "One 14-ounce can tomatoes (drained)",
      "2–3 garlic cloves, minced", "2 cloves garlic",
      "¼ teaspoon salt, to taste", "Salt (optional)",
      "3 bay leaves", "1 bay leaf"
    ])];

    expect(buildIngredientCatalog(library)).toEqual([
      { id: "all-purpose flour", label: "All-purpose flour", recipeCount: 1 },
      { id: "bay leaf", label: "Bay leaf", recipeCount: 1 },
      { id: "garlic", label: "Garlic", recipeCount: 1 },
      { id: "salt", label: "Salt", recipeCount: 1 },
      { id: "tomato", label: "Tomato", recipeCount: 1 }
    ]);
  });
  it("retains ingredient identities that look like measurements or contain descriptors", () => {
    const library = [recipe("distinct", [
      "1 tsp cloves", "Cloves", "2 cups whole milk", "1 cup coconut milk",
      "1 tsp ground cinnamon", "1 cup asparagus", "1 cup couscous", "Milk (coconut)"
    ])];

    expect(buildIngredientCatalog(library).map(option => option.id)).toEqual([
      "asparagus", "clove", "coconut milk", "couscous", "ground cinnamon", "milk coconut", "whole milk"
    ]);
  });
  it("searches checkbox labels with case, partial names, and common plurals", () => {
    expect(ingredientSearchMatches("Tomato", "  TOMATOES ")).toBe(true);
    expect(ingredientSearchMatches("Red onion", "oni red")).toBe(true);
    expect(ingredientSearchMatches("Red onion", "red garlic")).toBe(false);
    expect(ingredientSearchMatches("Coconut milk", "")).toBe(true);
  });
  it("ignores common preparation instructions before and after the ingredient", () => {
    const library = [recipe("prepared", [
      "2 boneless, skinless chicken breasts, cut into cubes", "Chicken breast",
      "1 cup cooked rice", "Rice (uncooked)",
      "2 carrots, peeled and finely chopped", "Carrot",
      "1 tbsp butter, melted", "2 tablespoons softened butter"
    ])];

    expect(buildIngredientCatalog(library).map(option => option.id)).toEqual(["butter", "carrot", "chicken", "chicken breast", "rice"]);
  });
  it("lists each ingredient from explicit optional lists and salt and pepper", () => {
    const library = [recipe("toppings", [
      "Optional: Greek yogurt, shredded cheese, hot sauce, jalapeños, green onion, cilantro, lime",
      "Salt and pepper", "1 lime"
    ])];

    expect(buildIngredientCatalog(library).map(option => option.id)).toEqual([
      "cheese", "cilantro", "greek yogurt", "green onion", "hot sauce", "jalapeño", "lime", "pepper", "salt"
    ]);
    expect(buildIngredientCatalog(library).find(option => option.id === "lime")?.recipeCount).toBe(1);
    expect(filterRecipes(library, "", false, "library", ["cheese", "pepper", "salt", "lime"]).map(item => item.id))
      .toEqual(["toppings"]);
  });
  it("recognizes full ingredient alternatives without splitting ambiguous modifiers", () => {
    const library = [recipe("alternatives", [
      "1/4 cup chicken broth or water", "1 lb ground beef or Italian sausage", "1 cup short-grain or microwavable white rice"
    ])];

    expect(buildIngredientCatalog(library).map(option => option.id)).toEqual([
      "chicken broth", "ground beef", "italian sausage", "short-grain or microwavable white rice", "water"
    ]);
    expect(filterRecipes(library, "", false, "library", ["chicken broth", "water", "italian sausage"]).map(item => item.id))
      .toEqual(["alternatives"]);
  });
  it("removes package and method wording from saved recipe lines", () => {
    const library = [recipe("dinner", [
      "1 bag mixed vegetables", "1–1.5 lb raw chicken breast, diced",
      "2 tsp soy sauce for spread/sauce, plus extra as needed",
      "2–4 tablespoons Hidden Valley Original Ranch seasoning mix; start with 2 tablespoons",
      "1/4–1/2 cup skim milk, plus more only if needed for pouring"
    ])];

    expect(buildIngredientCatalog(library).map(option => option.id)).toEqual([
      "chicken", "chicken breast", "hidden valley original ranch seasoning mix", "mixed vegetables", "skim milk", "soy sauce"
    ]);
  });
  it("groups real library preparation and quantity variants without changing recipe text", () => {
    const lines = [
      "900 g boneless, skinless chicken breasts, raw (about 3 large breasts)",
      "1 1/2 lb (680 g) raw boneless skinless chicken breasts, thawed",
      "1 1/2 lb (680 g) boneless skinless chicken breast, thawed, cut into 3/4-inch cubes",
      "Chicken Breast about 3 large breast"
    ];
    const library = lines.map((line, index) => recipe(String(index), [line]));
    expect(buildIngredientCatalog(library)).toEqual([
      { id: "chicken", label: "Chicken", recipeCount: 4 },
      { id: "chicken breast", label: "Chicken breast", recipeCount: 4 }
    ]);
    expect(filterRecipes(library, "", false, "library", ["chicken breast thawed"])).toHaveLength(4);
    expect(library.map(item => item.ingredients[0])).toEqual(lines);
  });
  it("removes common trailing notes across vegetables, beans, and herbs", () => {
    const library = [recipe("notes", [
      "1 can diced tomatoes (14.5 oz / 411 g), drained to about 240 g",
      "Tomatoes, with juices", "1 can black beans, drained and rinsed (about 255 g drained)",
      "Black beans", "1/2 cup loosely packed cilantro (8 g), chopped", "Cilantro",
      "1 red bell pepper (150 g trimmed), cut into chunks", "Red bell pepper"
    ])];
    expect(buildIngredientCatalog(library).map(item => item.id)).toEqual(["black bean", "cilantro", "red bell pepper", "tomato"]);
  });
});
