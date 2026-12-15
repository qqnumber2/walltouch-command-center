export function recipeImageKey(recipe: Readonly<{ id: string; title: string }>): string {
  return `${recipe.id}\0${recipe.title}`;
}
