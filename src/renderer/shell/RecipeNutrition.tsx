import { useId, useRef, useState, type JSX } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import type { Recipe } from "../../shared/contracts";
import { nutritionForPortion, nutritionIsCurrent, type NutrientTotals } from "../../shared/recipeNutrition";
import { Pressable } from "../shared/interaction/Pressable";
import { RecipeActionDialog } from "./RecipeActionDialog";
import "./recipe-nutrition.css";
const format = (value: number | null, unit = ""): string => value === null ? "Not available"
  : value > 0 && value < 1 ? `<1${unit}` : `${Math.round(value).toLocaleString("en-US")}${unit}`;
export function RecipeNutrition({ recipe }: { recipe: Recipe }): JSX.Element {
  return <NutritionPanel key={recipe.id + recipe.updatedAt} recipe={recipe} />;
}
function NutritionPanel({ recipe }: { recipe: Recipe }): JSX.Element {
  const [dialogHost, setDialogHost] = useState<HTMLElement | null>(null);
  const open = dialogHost !== null;
  const [portion, setPortion] = useState<number | "batch">(1);
  const [extras, setExtras] = useState<string[]>([]);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const data = recipe.nutrition;
  const current = nutritionIsCurrent(recipe);
  const servingCount = portion === "batch" ? recipe.servings : portion;
  const totals = current && data ? nutritionForPortion(data, servingCount, extras) : null;
  const nutrients: { key: keyof NutrientTotals; label: string; unit: string }[] = [
    { key: "fiber", label: "Fiber", unit: " g" }, { key: "sugar", label: "Total sugars", unit: " g" },
    { key: "saturatedFat", label: "Saturated fat", unit: " g" }, { key: "sodium", label: "Sodium", unit: " mg" }
  ];
  return <>
    <Pressable ref={trigger} type="button" className="secondary-button recipe-popup-action nutrition-toggle" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={event => setDialogHost(event.currentTarget.closest<HTMLElement>("[data-theme]") ?? document.body)}>
      <ChartNoAxesColumn aria-hidden="true" /><span>Nutrition</span>
    </Pressable>
    {dialogHost && <RecipeActionDialog id={id} title="Nutrition" recipeTitle={recipe.title} closeLabel="Close nutrition" host={dialogHost} trigger={trigger} onClose={() => setDialogHost(null)}><div role="region" aria-label="Nutrition facts" className="nutrition-body">
      {!totals || !data ? <p className="nutrition-empty">{data
        ? "The ingredients or serving count changed. This nutrition estimate needs updating."
        : "Nutrition has not been calculated for this recipe yet."}</p> : <>
        <div className="nutrition-heading"><p className="nutrition-eyebrow">ESTIMATED NUTRITION</p>
          <h3>{portion === "batch" ? "Whole recipe" : portion === 1 ? "Per serving" : `For ${portion === 0.5 ? "½" : portion} servings`}</h3>
          <p className="nutrition-basis">1 serving = {recipe.servings === 1 ? "the whole recipe" : `1 of ${recipe.servings} equal portions`}</p>
        </div>
        <div className="nutrition-portions" role="group" aria-label="Nutrition portion size">
          {([0.5, 1, 2, "batch"] as const).map(value => <button key={value} type="button" aria-pressed={portion === value}
            onClick={() => setPortion(value)}>{value === "batch" ? "Whole recipe" : value === 0.5 ? "½ serving" : value === 1 ? "1 serving" : "2 servings"}</button>)}
        </div>
        <div className="nutrition-summary" aria-live="polite" aria-atomic="true">
          <div className="nutrition-calories"><strong>{format(totals.calories)}</strong><span>Calories <small>kcal</small></span></div>
          <dl className="nutrition-macros">{(["protein", "carbs", "fat"] as const).map(key => <div key={key}>
            <dt>{key === "protein" ? "Protein" : key === "carbs" ? "Carbs" : "Fat"}</dt><dd>{format(totals[key], " g")}</dd>
          </div>)}</dl>
        </div>
        <dl className="nutrition-secondary">{nutrients.map(({ key, label, unit }) => <div key={key}><dt>{label}</dt><dd>{format(totals[key], unit)}</dd></div>)}</dl>
        {data.additions.length > 0 && <fieldset className="nutrition-extras"><legend>Include optional ingredients</legend>
          <p>Amounts below are for one serving. Totals follow your portion choice.</p>
          {data.additions.map(extra => <label key={extra.id}><input type="checkbox" checked={extras.includes(extra.id)}
            onChange={event => setExtras(values => event.target.checked ? [...values, extra.id] : values.filter(id => id !== extra.id))} /><span>{extra.label}</span></label>)}
        </fieldset>}
        {data.ingredients && <details className="nutrition-assumptions nutrition-ingredients"><summary>Ingredient breakdown</summary>
          <p>Each ingredient’s estimated contribution to your selected portion. Amounts use the recipe’s raw or dry weights unless noted. Optional ingredients appear when selected above. Rounding can make displayed amounts differ slightly from the meal total.</p>
          {data.ingredients.filter(item => !item.additionId || extras.includes(item.additionId)).map(item => {
            const scale = servingCount / data.basisServings;
            const nutrient = (key: keyof NutrientTotals, unit: string): string => format(item.batch[key] === null ? null : item.batch[key] * scale, unit);
            const quantity = item.amount * scale;
            return <article key={item.id} aria-label={item.label} className="nutrition-ingredient">
              <div className="nutrition-ingredient-heading"><h4>{item.label}</h4><strong>{nutrient("calories", " kcal")}</strong></div>
              <p className="nutrition-ingredient-amount">{quantity > 0 && quantity < 0.1 ? "<0.1" : quantity.toLocaleString("en-US", { maximumFractionDigits: 1 })} {item.unit} in this portion</p>
              <p className="nutrition-ingredient-role">{item.contribution}</p>
              <dl>{[{ key: "protein" as const, label: "Protein", unit: " g" }, { key: "carbs" as const, label: "Carbs", unit: " g" }, { key: "fat" as const, label: "Fat", unit: " g" }, ...nutrients].map(({ key, label, unit }) => <div key={key}><dt>{label}</dt><dd>{nutrient(key, unit)}</dd></div>)}</dl>
            </article>;
          })}
        </details>}
        <details className="nutrition-assumptions"><summary>What’s included & sources</summary>
          <p>Estimates vary with brands, substitutions, and cooking losses. Optional ingredients are excluded unless selected above. These are meal estimates, not a certified nutrition label.</p>
          <ul>{data.assumptions.map(line => <li key={line}>{line}</li>)}</ul>
          <p>Calculated {new Date(data.estimatedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}.</p>
          <ul className="nutrition-sources">{data.sources.map(source => <li key={source.url + source.label}><span>{source.label}</span><small>{source.url}</small></li>)}</ul>
        </details>
      </>}
    </div></RecipeActionDialog>}
  </>;
}
