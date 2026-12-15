export const nutritionRecipe = {
  id: "nutrition-fixture", title: "Chicken bowl", description: "Fixture", minutes: 30, servings: 4,
  ingredients: ["1 lb chicken", "1 cup rice"], steps: ["Cook."], sourceUrl: "", updatedAt: "2026-10-07T12:00:00.000Z",
  nutrition: {
    version: 1 as const, basisIngredients: ["1 lb chicken", "1 cup rice"], basisServings: 4,
    batch: { calories: 1000, protein: 80, carbs: 100, fat: 32, fiber: 8, sugar: 4, saturatedFat: 8, sodium: null },
    additions: [{ id: "ranch", label: "1 tbsp ranch per serving", batch: { calories: 100, protein: 4, carbs: 2, fat: 4, fiber: 0, sugar: 1, saturatedFat: 1, sodium: 100 } }],
    assumptions: ["Includes rice. Optional ranch excluded until selected."],
    sources: [{ label: "USDA FoodData Central", url: "https://fdc.nal.usda.gov/" }],
    estimatedAt: "2026-10-07T12:00:00.000Z"
  }
};
