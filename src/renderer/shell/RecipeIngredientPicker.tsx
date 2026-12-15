import { useCallback, useId, useState, type JSX } from "react";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { Pressable } from "../shared/interaction/Pressable";
import { ingredientSearchMatches, normalizeIngredient, type RecipeIngredientMatch, type RecipeIngredientOption } from "./recipeLibrary";

const storageKey = "walltouch-recipe-ingredients-v1";
const matchStorageKey = "walltouch-recipe-ingredient-match-v1";

export function useSavedRecipeIngredients(): [string[], (next: string[]) => void, RecipeIngredientMatch, (next: RecipeIngredientMatch) => void] {
  const [selected, setSelected] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(stored) ? [...new Set(stored.filter((item): item is string => typeof item === "string").map(normalizeIngredient).filter(Boolean))] : [];
    } catch { return []; }
  });
  const [matchMode, setMatchMode] = useState<RecipeIngredientMatch>(() => {
    try { return localStorage.getItem(matchStorageKey) === "any" ? "any" : "all"; } catch { return "all"; }
  });
  const updateMatchMode = useCallback((next: RecipeIngredientMatch) => {
    setMatchMode(next);
    try { localStorage.setItem(matchStorageKey, next); } catch { /* Session-only fallback. */ }
  }, []);
  const update = useCallback((next: string[]) => {
    setSelected(next);
    // Filtering remains usable if this device's storage is temporarily unavailable.
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session-only fallback. */ }
  }, []);
  return [selected, update, matchMode, updateMatchMode];
}

export function RecipeIngredientPicker({ options, selected, onChange, matchMode, onMatchModeChange, initiallyExpanded = true }: {
  matchMode: RecipeIngredientMatch;
  onMatchModeChange: (next: RecipeIngredientMatch) => void;
  initiallyExpanded?: boolean;
  options: readonly RecipeIngredientOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
}): JSX.Element {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [query, setQuery] = useState("");
  const panelId = useId();
  const descriptionId = useId();
  const visible = options.filter(option => ingredientSearchMatches(option.label, query));
  const chosen = new Set(selected);
  const remove = (id: string): void => onChange(selected.filter(item => item !== id));
  return <section className="recipe-ingredient-picker" aria-label="Filter recipes by available ingredients">
    <div className="recipe-ingredient-heading">
      <Pressable className="recipe-ingredient-toggle" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(current => !current)}>
        <SlidersHorizontal aria-hidden="true" /><span>Ingredients I have<small>{selected.length ? `${selected.length} selected` : `${options.length} ingredients in your library`}</small></span><ChevronDown aria-hidden="true" />
      </Pressable>
      {selected.length > 0 && <Pressable className="text-action" onClick={() => onChange([])}>Clear ingredients</Pressable>}
    </div>
    <div className="recipe-ingredient-match" role="group" aria-label="Ingredient matching">
      <Pressable aria-pressed={matchMode === "any"} onClick={() => onMatchModeChange("any")}>Match any</Pressable>
      <Pressable aria-pressed={matchMode === "all"} onClick={() => onMatchModeChange("all")}>Match all</Pressable>
    </div>
    <p id={descriptionId} className="recipe-ingredient-help">Recipes must use <strong>{matchMode === "any" ? "at least one checked ingredient" : "every checked ingredient"}</strong> and may need others. Amounts and preparation notes don’t matter.</p>
    {selected.length > 0 && <div className="recipe-ingredient-chips" aria-label="Selected ingredients">
      {selected.map(id => {
        const option = options.find(item => item.id === id);
        const label = option?.label ?? id;
        return <Pressable key={id} aria-label={`Remove ${label}`} onClick={() => remove(id)}>{label}{!option && <small>Not in current library</small>}<X aria-hidden="true" /></Pressable>;
      })}
    </div>}
    <div id={panelId} hidden={!expanded}>
      <div className="recipe-ingredient-search-row">
        <label>Search ingredient checklist<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find onion, rice, chicken…" /></label>
        <span>{visible.length} of {options.length} ingredients</span>
      </div>
      <div className="recipe-ingredient-options" role="group" aria-label="All recipe ingredients" aria-describedby={descriptionId} tabIndex={0}>
        {visible.map(option => <label key={option.id} className={chosen.has(option.id) ? "is-selected" : ""}>
          <input type="checkbox" aria-label={option.label} checked={chosen.has(option.id)} onChange={event => event.target.checked ? onChange([...selected, option.id]) : remove(option.id)} />
          <span>{option.label}</span><small aria-hidden="true">{option.recipeCount} {option.recipeCount === 1 ? "recipe" : "recipes"}</small>
        </label>)}
        {!visible.length && <p className="recipe-ingredient-empty">{options.length ? "No ingredients match this checklist search." : "Ingredients from your saved recipes will appear here."}</p>}
      </div>
    </div>
  </section>;
}
