import { fireEvent, render, screen, within } from "@testing-library/react";
import { RecipeNutrition } from "./RecipeNutrition";
import { nutritionRecipe } from "../../test/nutritionFixture";

describe("recipe nutrition dialog", () => {
  it("shows separate ingredients on demand and scales them with portions and extras", () => {
    const recipe = structuredClone(nutritionRecipe);
    const ingredients = [
      { id: "chicken", label: "Chicken", amount: 454, unit: "g", contribution: "Provides protein and some fat.", batch: recipe.nutrition.batch },
      { id: "ranch", label: "Ranch", amount: 4, unit: "tbsp", contribution: "Adds fat and sodium.", batch: recipe.nutrition.additions[0].batch, additionId: "ranch" }
    ];
    render(<RecipeNutrition recipe={{ ...recipe, nutrition: { ...recipe.nutrition, ingredients } }} />);
    fireEvent.click(screen.getByRole("button", { name: /Nutrition/ }));
    const breakdown = screen.getByText("Ingredient breakdown").closest("details")!;
    expect(breakdown).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Ingredient breakdown"));
    const chicken = screen.getByRole("article", { name: "Chicken" });
    expect(within(chicken).getByText("113.5 g in this portion")).toBeVisible();
    expect(within(chicken).getByText("Provides protein and some fat.")).toBeVisible();
    expect(screen.queryByRole("article", { name: "Ranch" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "2 servings" }));
    expect(within(chicken).getByText("227 g in this portion")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "1 tbsp ranch per serving" }));
    expect(within(screen.getByRole("article", { name: "Ranch" })).getByText("50 kcal")).toBeVisible();
  });
  it("starts hidden, opens estimates in a dialog and restores focus after close or Escape", () => {
    render(<RecipeNutrition recipe={nutritionRecipe} />);
    const toggle = screen.getByRole("button", { name: /Nutrition/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: "Nutrition facts" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const region = screen.getByRole("region", { name: "Nutrition facts" });
    expect(screen.getByRole("dialog", { name: "Nutrition" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Close nutrition" })).toHaveFocus();
    expect(within(region).getByText("250")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close nutrition" }));
    expect(screen.queryByRole("region", { name: "Nutrition facts" })).toBeNull();
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toggle).toHaveFocus();
  });
  it("updates visible totals for portions and selected additions", () => {
    render(<RecipeNutrition recipe={nutritionRecipe} />);
    fireEvent.click(screen.getByRole("button", { name: /Nutrition/ }));
    fireEvent.click(screen.getByRole("button", { name: "2 servings" }));
    expect(screen.getByText("500")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "1 tbsp ranch per serving" }));
    expect(screen.getByText("550")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Whole recipe" }));
    expect(screen.getByText("1,100")).toBeVisible();
    expect(screen.getByText("Not available")).toBeVisible();
  });
  it("does not show stale or unavailable nutrition as numbers", () => {
    render(<RecipeNutrition recipe={{ ...nutritionRecipe, servings: 5 }} />);
    fireEvent.click(screen.getByRole("button", { name: /Nutrition/ }));
    expect(screen.getByText(/ingredients or serving count changed/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "2 servings" })).toBeNull();
  });
});
