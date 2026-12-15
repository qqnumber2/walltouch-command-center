import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { recipeFeedbackInputSchema, type Recipe } from "../../shared/contracts";
import { nutritionRecipe } from "../../test/nutritionFixture";
import { RecipeFeedback, useRecipeFeedback } from "./RecipeFeedback";
import { TouchKeyboard } from "../shared/keyboard/TouchKeyboard";

function Harness({ firstRecipe = nutritionRecipe }: { firstRecipe?: Recipe }) {
  const [recipes, setRecipes] = useState<Recipe[]>([firstRecipe, { ...nutritionRecipe, id: "other", title: "Other" }]);
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const feedback = useRecipeFeedback(setRecipes);
  return <><button onClick={() => setIndex(index ? 0 : 1)}>Switch recipe</button><button onClick={() => setVisible(!visible)}>Toggle page</button>
    {visible && <RecipeFeedback key={recipes[index].id} recipe={recipes[index]} controller={feedback} />}</>;
}

describe("recipe rating and notes", () => {
  afterEach(() => { delete (window as Partial<Window>).wallTouch; });
  it("opens a dialog from one action button, retains edits when dismissed and restores focus", () => {
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: /My rating & notes/ });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByLabelText("Notes for next time")).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "My rating & notes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Close rating & notes" })).toHaveFocus();
    fireEvent.change(screen.getByLabelText("Notes for next time"), { target: { value: "Keep this draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Close rating & notes" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("Keep this draft");
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });
  it("keeps the dialog themed and the touch keyboard usable for notes", async () => {
    render(<main data-theme="open-house"><TouchKeyboard /><div className="recipe-actions"><Harness /></div></main>);
    const trigger = screen.getByRole("button", { name: /My rating & notes/ });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    expect(dialog.parentElement).toHaveAttribute("data-theme", "open-house");
    expect(dialog.closest(".recipe-actions")).toBeNull();
    fireEvent.click(screen.getByLabelText("Notes for next time"));
    expect(screen.getByRole("region", { name: "On-screen keyboard" }).closest("dialog")).toBe(dialog);
    fireEvent.click(screen.getByRole("button", { name: "Type a" }));
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("a");
    fireEvent.click(screen.getByRole("button", { name: "Close rating & notes" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "On-screen keyboard" })).toBeNull());
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("a");
  });
  it("saves a five-star score and multiline notes, with drafts isolated across recipes and navigation", async () => {
    const save = vi.fn().mockImplementation(async (_id, feedback) => [{ ...nutritionRecipe, feedback: { ...recipeFeedbackInputSchema.parse(feedback), updatedAt: new Date().toISOString() } }, { ...nutritionRecipe, id: "other", title: "Other" }]);
    window.wallTouch = { saveRecipeFeedback: save, getDisplayMetrics: vi.fn().mockResolvedValue(null), onDisplayMetrics: () => () => undefined, onInteractionCancellation: () => () => undefined } as unknown as Window["wallTouch"];
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /My rating & notes/ }));
    fireEvent.click(screen.getByRole("button", { name: "4 stars" }));
    fireEvent.change(screen.getByLabelText("Notes for next time"), { target: { value: "Less salt.\nMore lemon." } });
    fireEvent.click(screen.getByText("Switch recipe"));
    fireEvent.click(screen.getByRole("button", { name: /My rating & notes/ }));
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("");
    fireEvent.click(screen.getByText("Switch recipe"));
    fireEvent.click(screen.getByText("Toggle page"));
    fireEvent.click(screen.getByText("Toggle page"));
    fireEvent.click(screen.getByRole("button", { name: /My rating & notes/ }));
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("Less salt.\nMore lemon.");
    expect(screen.getByRole("button", { name: "4 stars" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Save rating & notes" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(nutritionRecipe.id, { rating: 4, notes: "Less salt.\nMore lemon." }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(screen.getByRole("button", { name: "Save rating & notes" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Notes for next time"), { target: { value: "Second cooking attempt" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rating & notes" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(save).toHaveBeenLastCalledWith(nutritionRecipe.id, { rating: 4, notes: "Second cooking attempt" });
  });
  it("handles valid imported IDs that match inherited object keys", () => {
    render(<Harness firstRecipe={{ ...nutritionRecipe, id: "constructor" }} />);
    fireEvent.click(screen.getByRole("button", { name: /My rating & notes/ }));
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("");
  });
  it("retains failed edits for retry and allows notes without a rating", async () => {
    const save = vi.fn().mockRejectedValue(new Error("Disk failure"));
    window.wallTouch = { saveRecipeFeedback: save, getDisplayMetrics: vi.fn().mockResolvedValue(null), onDisplayMetrics: () => () => undefined, onInteractionCancellation: () => () => undefined } as unknown as Window["wallTouch"];
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: /My rating & notes/ }));
    fireEvent.click(screen.getByRole("button", { name: "5 stars" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear rating" }));
    fireEvent.change(screen.getByLabelText("Notes for next time"), { target: { value: "Longer in the oven" } });
    fireEvent.click(screen.getByRole("button", { name: "Save rating & notes" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/could not save/i));
    expect(screen.getByLabelText("Notes for next time")).toHaveValue("Longer in the oven");
    expect(save).toHaveBeenCalledWith(nutritionRecipe.id, { rating: null, notes: "Longer in the oven" });
    expect(screen.getByRole("button", { name: "Save rating & notes" })).toBeEnabled();
  });
});
