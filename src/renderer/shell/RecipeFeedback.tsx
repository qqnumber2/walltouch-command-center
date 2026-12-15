import { useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Star } from "lucide-react";
import type { Recipe, RecipeFeedbackInput } from "../../shared/contracts";
import { Pressable } from "../shared/interaction/Pressable";
import { RecipeActionDialog } from "./RecipeActionDialog";
import "./recipe-feedback.css";

type SaveState = "saving" | "saved" | "error";

// Owned by App so switching recipes, cooking mode or destinations retains drafts.
export function useRecipeFeedback(setRecipes: Dispatch<SetStateAction<Recipe[]>>) {
  const [drafts, setDrafts] = useState<Record<string, RecipeFeedbackInput>>({});
  const [states, setStates] = useState<Record<string, SaveState | undefined>>({});
  const pending = useRef(new Set<string>());
  const change = (id: string, draft: RecipeFeedbackInput): void => {
    if (pending.current.has(id)) return;
    setDrafts(current => ({ ...current, [id]: draft }));
    setStates(current => ({ ...current, [id]: undefined }));
  };
  const save = async (id: string, draft: RecipeFeedbackInput): Promise<void> => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setStates(current => ({ ...current, [id]: "saving" }));
    try {
      if (!window.wallTouch) throw new Error("Saving requires the installed app");
      const recipes = await window.wallTouch.saveRecipeFeedback(id, draft);
      const updated = recipes.find(recipe => recipe.id === id);
      if (!updated?.feedback) throw new Error("Saved feedback was not returned");
      setRecipes(current => current.map(recipe => recipe.id === id ? updated : recipe));
      setDrafts(current => {
        if (current[id] !== draft) return current;
        const next = { ...current }; delete next[id]; return next;
      });
      setStates(current => ({ ...current, [id]: "saved" }));
    } catch {
      setStates(current => ({ ...current, [id]: "error" }));
    } finally { pending.current.delete(id); }
  };
  return { drafts, states, change, save };
}

export type RecipeFeedbackController = ReturnType<typeof useRecipeFeedback>;

export function RecipeFeedback({ recipe, controller }: { recipe: Recipe; controller: RecipeFeedbackController }) {
  const [dialogHost, setDialogHost] = useState<HTMLElement | null>(null);
  const expanded = dialogHost !== null;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const saved = { rating: recipe.feedback?.rating ?? null, notes: recipe.feedback?.notes ?? "" };
  const draft = Object.hasOwn(controller.drafts, recipe.id) ? controller.drafts[recipe.id] : saved;
  const state = Object.hasOwn(controller.states, recipe.id) ? controller.states[recipe.id] : undefined;
  const pending = state === "saving";
  const dirty = draft.rating !== saved.rating || draft.notes !== saved.notes;
  const rating = draft.rating === null ? "Not rated" : `${draft.rating} / 5`;
  return <>
    <Pressable ref={trigger} type="button" className="secondary-button recipe-popup-action recipe-feedback-toggle" aria-haspopup="dialog" aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={event => setDialogHost(event.currentTarget.closest<HTMLElement>("[data-theme]") ?? document.body)}>
      <Star aria-hidden="true" /><span>My rating & notes{dirty ? " · Unsaved" : ""}</span>
    </Pressable>
    {dialogHost && <RecipeActionDialog id={id} title="My rating & notes" recipeTitle={recipe.title} closeLabel="Close rating & notes" host={dialogHost} trigger={trigger} onClose={() => setDialogHost(null)}><div className="recipe-feedback-body">
      <p>How did it turn out? Keep your score and ideas for the next time you cook this recipe.</p>
      <div className="recipe-rating-stars" role="group" aria-label="Your rating out of five stars">
        {[1, 2, 3, 4, 5].map(star => <Pressable key={star} type="button" disabled={pending} aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
          aria-pressed={draft.rating === star} data-filled={draft.rating !== null && star <= draft.rating}
          onClick={() => controller.change(recipe.id, { ...draft, rating: star })}><Star aria-hidden="true" /></Pressable>)}
      </div>
      <div className="recipe-rating-caption"><span>{rating}</span><Pressable type="button" disabled={pending || draft.rating === null}
        onClick={() => controller.change(recipe.id, { ...draft, rating: null })}>Clear rating</Pressable></div>
      <label htmlFor={`${id}-notes`}>Notes for next time</label>
      <textarea id={`${id}-notes`} rows={5} maxLength={6000} disabled={pending} value={draft.notes}
        placeholder="Less salt, more lemon, cook a little longer…" onChange={event => controller.change(recipe.id, { ...draft, notes: event.target.value })} />
      <small>{draft.notes.length.toLocaleString()} / 6,000 characters · Saved with this recipe on WallTouch</small>
      <div className="recipe-feedback-footer"><Pressable type="button" className="primary-button" disabled={pending || !dirty}
        onClick={() => void controller.save(recipe.id, draft)}>{pending ? "Saving…" : "Save rating & notes"}</Pressable>
        {state === "error" ? <p role="alert">Could not save. Your changes are still here; try Save again.</p>
          : <p role="status">{pending ? "Saving…" : dirty ? "Unsaved changes — tap Save before closing WallTouch." : state === "saved" || recipe.feedback ? "Saved" : "No rating or notes yet."}</p>}
      </div>
    </div></RecipeActionDialog>}
  </>;
}
