import type { Recipe } from "../../shared/contracts";

export type RecipeIngredientOption = { id: string; label: string; recipeCount: number };
export type RecipeIngredientMatch = "all" | "any";

// Deliberately use known ingredient plurals: removing a trailing "s" also changes
// ingredient identities such as couscous and asparagus.
const ingredientPlurals: Record<string, string> = {
  tomatoes: "tomato", potatoes: "potato", onions: "onion", cloves: "clove",
  carrots: "carrot", peppers: "pepper", mushrooms: "mushroom", eggs: "egg",
  lemons: "lemon", limes: "lime", apples: "apple", bananas: "banana",
  breasts: "breast", thighs: "thigh", cutlets: "cutlet", leaves: "leaf", wings: "wing", drumsticks: "drumstick", tenderloins: "tenderloin",
  beans: "bean", peas: "pea", lentils: "lentil", chickpeas: "chickpea",
  strawberries: "strawberry", blueberries: "blueberry", raspberries: "raspberry",
  cherries: "cherry", peaches: "peach", avocados: "avocado", cucumbers: "cucumber",
  scallions: "scallion", shallots: "shallot", leeks: "leek", olives: "olive",
  almonds: "almond", walnuts: "walnut", peanuts: "peanut", cashews: "cashew",
  noodles: "noodle", tortillas: "tortilla", fillets: "fillet", jalapeños: "jalapeño"
};
const fractions: Record<string, string> = { "¼": "1/4", "½": "1/2", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8" };
const measurementUnits = "cups?|tablespoons?|teaspoons?|tbsp|tbs|tsp|ounces?|oz|pounds?|lbs?|grams?|g|kilograms?|kg|milliliters?|ml|liters?|litres?|l|pints?|quarts?|gallons?|cans?|packages?|packets?|jars?|bottles?|bags?|bunch(?:es)?|slices?|pieces?|sticks?|pinch(?:es)?|dashes|dash|handfuls?";
const ingredientPrefix = new RegExp(`^(?:\\d+(?:[./]\\d+)?|one|two|three|four|a|an|of|x|${measurementUnits}|small|medium|large|extra-large)\\b[\\s.-]*`);
const completeAlternatives = new Set(["chicken broth", "water", "ground beef", "italian sausage"]);

function singularizeIngredients(text: string): string {
  return text.replace(/\p{L}+/gu, word => ingredientPlurals[word] ?? word);
}

export function normalizeIngredient(line: string): string {
  let value = line.toLowerCase()
    .replace(/;.*$/, "")
    .replace(/,\s*plus\b.*$/, "")
    .replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, fraction => ` ${fractions[fraction]} `)
    .replace(/[–—−]/g, "-")
    .replace(/\([^)]*\)/g, note => /^\(\s*(?:(?:about|approximately|roughly)\s+)?(?:\d|one\b|two\b|three\b)/.test(note) ? " " : ` ${note.slice(1, -1)} `)
    .replace(/(\d)[-×](?=\d)/g, "$1 ")
    .replace(/(\d)(?=[a-z])/g, "$1 ")
    .trim();
  let previous = "";
  while (value !== previous) {
    previous = value;
    value = value.replace(ingredientPrefix, "").trim();
  }
  return singularizeIngredients(value
    // Leading preparation may itself contain commas ("boneless, skinless").
    // After that, comma-separated text describes preparation, not identity.
    .replace(/^(?:(?:raw|boneless|skinless|fresh|frozen|thawed)\b[\s,]*)+/, "")
    .replace(/,.*$/, "")
    .replace(/\b(?:about|approximately)\s+\d.*$/, "")
    .replace(/\b(?:loosely|firmly|tightly)?\s*packed\b/g, " ")
    .replace(/\b(?:garlic cloves?|cloves? (?:of )?garlic)\b/g, "garlic")
    .replace(/\bcut into\b.*$/, " ")
    .replace(/\b(?:finely|roughly|coarsely|thinly|freshly)\s+(?=chopped|diced|minced|sliced|grated|shredded|crushed)/g, "")
    .replace(/\b(?:chopped|diced|minced|sliced|grated|shredded|crushed|peeled|seeded|deseeded|rinsed|drained|divided|optional|boneless|skinless|cooked|uncooked|raw|melted|softened|thawed|frozen|fresh|dry|canned)\b/g, " ")
    .replace(/\b(?:to taste|as needed|for serving|for garnish|for spread\/sauce|for boiling|for rice|for couscous|for chicken|for glaze|for sauce)\b.*$/g, " ")
    .replace(/[,;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^and\s+|\s+and$/g, "")
    .trim());
}

function ingredientMatchIds(line: string): string[] {
  return ingredientIds(line).flatMap(id => {
    // Whole-word meat forms only: broth, stock, seasoning and sausage are
    // different ingredients and must not satisfy a chicken/turkey meat filter.
    const poultry = /^(?:(?:ground|lean|extra-lean|whole|roasted|rotisserie)\s+)*(chicken|turkey)(?:\s+(?:breast|thigh|cutlet|wing|drumstick|tenderloin|meat))*$/.exec(id);
    return poultry && poultry[1] !== id ? [id, poultry[1]] : [id];
  });
}

function ingredientIds(line: string): string[] {
  // Only explicit lists and known complete alternatives are split. For example,
  // "short-grain or microwavable white rice" has a shared noun and stays intact.
  const optionalList = /^\s*optional\s*:\s*/i;
  const items = optionalList.test(line) ? line.replace(optionalList, "").split(",") : [line];
  return items.flatMap(item => {
    const ingredient = normalizeIngredient(item);
    if (!ingredient) return [];
    if (ingredient === "salt and pepper") return ["salt", "pepper"];
    const alternatives = ingredient.split(/\s+or\s+/);
    return alternatives.length > 1 && alternatives.every(alternative => completeAlternatives.has(alternative))
      ? alternatives
      : [ingredient];
  });
}

export function buildIngredientCatalog(recipes: readonly Recipe[]): RecipeIngredientOption[] {
  const counts = new Map<string, number>();
  for (const recipe of recipes) {
    for (const ingredient of new Set(recipe.ingredients.flatMap(ingredientMatchIds))) {
      counts.set(ingredient, (counts.get(ingredient) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right, "en"))
    .map(([id, recipeCount]) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1), recipeCount }));
}

export function ingredientSearchMatches(label: string, query: string): boolean {
  const searchable = singularizeIngredients(label.toLowerCase());
  const terms = singularizeIngredients(query.toLowerCase()).split(/\s+/).filter(Boolean);
  return terms.every(term => searchable.includes(term));
}

export function filterRecipes(recipes: readonly Recipe[], query: string, underThirty: boolean, sort: "library" | "time" | "ingredients", selectedIngredients: readonly string[] = [], matchMode: RecipeIngredientMatch = "all"): Recipe[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const selected = selectedIngredients.map(normalizeIngredient).filter(Boolean);
  const visible = recipes.filter(recipe => {
    const ingredients = new Set(recipe.ingredients.flatMap(ingredientMatchIds));
    const searchable = [recipe.title, ...recipe.ingredients].join(" ").toLocaleLowerCase();
    const normalizedSearchable = [...ingredients].join(" ");
    return (!underThirty || recipe.minutes < 30)
      && (!selected.length || (matchMode === "any" ? selected.some(ingredient => ingredients.has(ingredient)) : selected.every(ingredient => ingredients.has(ingredient))))
      && terms.every(term => searchable.includes(term) || normalizedSearchable.includes(singularizeIngredients(term)));
  });
  if (sort === "time") visible.sort((left, right) => left.minutes - right.minutes);
  if (sort === "ingredients") visible.sort((left, right) => left.ingredients.length - right.ingredients.length);
  return visible;
}
