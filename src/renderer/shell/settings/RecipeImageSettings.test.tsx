import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RecipeImageSettings } from "./RecipeImageSettings";

function api() {
  return {
    getRecipeImageSettings: vi.fn(async () => ({ configured: false, source: "none" as const })),
    configureRecipeImageKey: vi.fn<(key: string | null) => Promise<{ configured: boolean; source: "saved" | "environment" }>>(async () => ({ configured: true, source: "saved" })),
    openRecipeImageSetup: vi.fn(async () => undefined)
  };
}

describe("RecipeImageSettings", () => {
  it("does not let a delayed initial read overwrite a newly saved key", async () => {
    const actions = api();
    let finishRead!: (value: { configured: false; source: "none" }) => void;
    actions.getRecipeImageSettings.mockReturnValue(new Promise((resolve) => { finishRead = resolve; }));
    render(<RecipeImageSettings api={actions} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Set up recipe images" }));
    fireEvent.change(screen.getByLabelText("SerpApi key"), { target: { value: "synthetic-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe image key" }));
    expect(await screen.findByText(/Key saved on this PC/)).toBeVisible();
    await act(async () => finishRead({ configured: false, source: "none" }));
    expect(screen.getByText(/Key saved on this PC/)).toBeVisible();
  });

  it("keeps setup external navigation explicit and reports failures without raw exceptions", async () => {
    const actions = api();
    actions.openRecipeImageSetup.mockRejectedValue(new Error("sensitive provider detail"));
    render(<RecipeImageSettings api={actions} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Set up recipe images" }));
    expect(actions.openRecipeImageSetup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Get SerpApi key/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The setup page could not open");
    expect(screen.queryByText(/sensitive provider detail/)).not.toBeInTheDocument();
    expect(actions.openRecipeImageSetup).toHaveBeenCalledOnce();
  });

  it("reports environment fallback after removing a saved key", async () => {
    const actions = api();
    const onChanged = vi.fn();
    actions.configureRecipeImageKey.mockResolvedValueOnce({ configured: true, source: "saved" }).mockResolvedValueOnce({ configured: true, source: "environment" });
    render(<RecipeImageSettings api={actions} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: "Set up recipe images" }));
    fireEvent.change(screen.getByLabelText("SerpApi key"), { target: { value: "synthetic-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe image key" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove saved key" }));
    await waitFor(() => expect(actions.configureRecipeImageKey).toHaveBeenLastCalledWith(null));
    expect(await screen.findByText("Using the key from your Windows environment.")).toBeVisible();
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
