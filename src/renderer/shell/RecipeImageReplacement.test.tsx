import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RecipeImageReplacement } from "./RecipeImageReplacement";
import type { RecipeImageResult } from "../../shared/contracts";

const preview: RecipeImageResult = { status: "ready", assetUrl: `walltouch-media://recipe/${"a".repeat(64)}` };
function finishImageLoad(image: HTMLElement): void {
  // JSDOM does not decode local media; supply the browser's decoded dimensions.
  Object.defineProperties(image, { naturalWidth: { value: 1280 }, naturalHeight: { value: 720 } });
  fireEvent.load(image);
}

describe("recipe image replacement", () => {
  it("cannot accept a preview before the image has actually loaded", async () => {
    const request = vi.fn(async () => preview);
    const accepted = vi.fn();
    render(<RecipeImageReplacement api={{ getRecipeImage: request }} recipe={{ id: "soup", title: "Soup" }} onAccepted={accepted} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Replace image" })); });
    const image = await screen.findByAltText("New image for Soup");
    const keep = screen.getByRole("button", { name: "Keep new image" });
    expect(keep).toBeDisabled();
    fireEvent.click(keep);
    expect(accepted).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    finishImageLoad(image);
    await waitFor(() => expect(keep).toBeEnabled());
    fireEvent.click(keep);
    await waitFor(() => expect(accepted).toHaveBeenCalledWith(preview));
  });

  it("keeps the old image when a returned preview cannot be decoded", async () => {
    const request = vi.fn(async () => preview);
    const accepted = vi.fn();
    render(<RecipeImageReplacement api={{ getRecipeImage: request }} recipe={{ id: "soup", title: "Soup" }} onAccepted={accepted} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Replace image" })); });
    fireEvent.error(await screen.findByAltText("New image for Soup"));
    expect(screen.queryByRole("button", { name: "Keep new image" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/current image is unchanged/i);
    expect(accepted).not.toHaveBeenCalled();
  });

  it("waits for each replacement to load even after an earlier preview loaded", async () => {
    const next: RecipeImageResult = { status: "ready", assetUrl: `walltouch-media://recipe/${"b".repeat(64)}` };
    const request = vi.fn().mockResolvedValueOnce(preview).mockResolvedValueOnce(next);
    render(<RecipeImageReplacement api={{ getRecipeImage: request }} recipe={{ id: "soup", title: "Soup" }} onAccepted={vi.fn()} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Replace image" })); });
    finishImageLoad(await screen.findByAltText("New image for Soup"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Keep new image" })).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Find another image" })); });
    await waitFor(() => expect(screen.getByAltText("New image for Soup")).toHaveAttribute("src", next.assetUrl));
    expect(screen.getByRole("button", { name: "Keep new image" })).toBeDisabled();
    finishImageLoad(screen.getByAltText("New image for Soup"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Keep new image" })).toBeEnabled());
  });

  it("shows a preview and persists only when the owner chooses Keep", async () => {
    const request = vi.fn(async (_id: string, action?: string) => action === "preview" || action === "accept" ? preview : { status: "no-image" as const });
    const accepted = vi.fn();
    render(<RecipeImageReplacement api={{ getRecipeImage: request }} recipe={{ id: "soup", title: "Soup" }} onAccepted={accepted} />);
    // Settle the async preview and the newly mounted Pressables' click-admission effects.
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Replace image" })); });
    const image = await screen.findByAltText("New image for Soup");
    expect(image).toBeVisible();
    finishImageLoad(image);
    expect(accepted).not.toHaveBeenCalled();
    const keep = screen.getByRole("button", { name: "Keep new image" });
    await waitFor(() => expect(keep).toBeEnabled());
    fireEvent.click(keep);
    await waitFor(() => expect(accepted).toHaveBeenCalledWith(preview));
    expect(request).toHaveBeenLastCalledWith("soup", "accept", preview.assetUrl);
  });
  it("keeps the old image on discard and on failed lookup", async () => {
    const request = vi.fn(async (_id: string, action?: string) => action === "preview" ? preview : { status: "no-image" as const });
    const accepted = vi.fn();
    render(<RecipeImageReplacement api={{ getRecipeImage: request }} recipe={{ id: "soup", title: "Soup" }} onAccepted={accepted} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Replace image" })); });
    await screen.findByAltText("New image for Soup");
    const keep = screen.getByRole("button", { name: "Keep old image" });
    await waitFor(() => expect(keep).toBeEnabled());
    fireEvent.click(keep);
    await waitFor(() => expect(screen.queryByAltText("New image for Soup")).toBeNull());
    expect(accepted).not.toHaveBeenCalled();
    request.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Replace image" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/current image is unchanged/i);
    expect(accepted).not.toHaveBeenCalled();
  });
});
