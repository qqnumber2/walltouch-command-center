import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RecipeIngredientPicker, useSavedRecipeIngredients } from "./RecipeIngredientPicker";

const options = [{ id: "chicken", label: "Chicken", recipeCount: 2 }, { id: "onion", label: "Onion", recipeCount: 3 }, { id: "rice", label: "Rice", recipeCount: 1 }];
function Pantry() {
  const [selected, onChange, matchMode, onMatchModeChange] = useSavedRecipeIngredients();
  return <RecipeIngredientPicker options={options} selected={selected} onChange={onChange} matchMode={matchMode} onMatchModeChange={onMatchModeChange} />;
}
afterEach(() => { localStorage.removeItem("walltouch-recipe-ingredients-v1"); localStorage.removeItem("walltouch-recipe-ingredient-match-v1"); });

describe("ingredient checklist", () => {
  it("explains inclusive any matching and restores the selected mode", () => {
    let view = render(<Pantry />);
    expect(screen.getByRole("button", { name: "Match all" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Match any" }));
    expect(screen.getByText("at least one checked ingredient")).toBeVisible();
    view.unmount();
    view = render(<Pantry />);
    expect(screen.getByRole("button", { name: "Match any" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Ingredients I have/ }));
    expect(screen.getByRole("button", { name: "Match any" })).toBeVisible();
    view.unmount();
  });
  it("migrates and deduplicates previously saved preparation variants", () => {
    localStorage.setItem("walltouch-recipe-ingredients-v1", JSON.stringify(["chicken breast thawed", "chicken breast about 3 large breast"]));
    render(<Pantry />);
    expect(screen.getAllByRole("button", { name: /Remove chicken breast/ })).toHaveLength(1);
    expect(screen.getByText("1 selected")).toBeVisible();
  });
  it("searches the checklist independently without clearing selected ingredients", async () => {
    render(<Pantry />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Chicken" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search ingredient checklist" }), { target: { value: "onions" } });
    expect(screen.getByRole("checkbox", { name: "Onion" })).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: "Chicken" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Chicken" })).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove Chicken" })); });
    expect(JSON.parse(localStorage.getItem("walltouch-recipe-ingredients-v1")!)).toEqual([]);
    expect(screen.getByRole("searchbox")).toHaveValue("onions");
  });

  it("keeps selection removable with the panel collapsed and after an ingredient is removed from the library", async () => {
    localStorage.setItem("walltouch-recipe-ingredients-v1", JSON.stringify(["chicken", "retired ingredient"]));
    render(<Pantry />);
    expect(screen.getByText("Not in current library")).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Ingredients I have/ })); });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Chicken" })).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Clear ingredients" })); });
    expect(screen.queryByRole("button", { name: "Remove Chicken" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("walltouch-recipe-ingredients-v1")!)).toEqual([]);
  });

  it.each(['not-json', '{}', '[null,3,{}]'])("recovers from invalid saved selections: %s", stored => {
    localStorage.setItem("walltouch-recipe-ingredients-v1", stored);
    render(<Pantry />);
    expect(screen.getByRole("checkbox", { name: "Chicken" })).not.toBeChecked();
    expect(screen.queryByRole("button", { name: "Clear ingredients" })).toBeNull();
  });
});
