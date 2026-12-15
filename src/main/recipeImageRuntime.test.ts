import { describe, expect, it, vi } from "vitest";
import { RecipeImageRuntime, handleRecipeImageProtocolRequest } from "./recipeImageRuntime";

const recipe = {
  id: "weeknight-lemon-chicken",
  title: "Weeknight lemon chicken",
  description: "Bright and simple",
  minutes: 30,
  servings: 4,
  ingredients: ["chicken"],
  steps: ["cook"],
  sourceUrl: "",
  updatedAt: "2026-09-01T00:00:00.000Z"
};

describe("RecipeImageRuntime", () => {
  it("accepts only the displayed preview for the current recipe title", async () => {
    let title = recipe.title;
    let kept = false;
    const runtime = new RecipeImageRuntime({
      recipes: { list: async () => [{ ...recipe, title }] },
      images: {
        load: async () => ({ status: "no-image" }),
        preview: async () => ({ status: "ready", source: "google-first", bytes: Buffer.from(title), contentType: "image/jpeg" }),
        accept: async () => { kept = true; return { status: "ready", source: "google-first", bytes: Buffer.from(title), contentType: "image/jpeg" }; },
        discard: async () => ({ status: "no-image" })
      }
    });
    const preview = await runtime.get(recipe.id, "preview");
    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") throw new Error("Preview unavailable");
    await expect(runtime.get(recipe.id, "accept", `walltouch-media://recipe/${"0".repeat(64)}`)).resolves.toEqual({ status: "no-image" });
    expect(kept).toBe(false);
    title = "Renamed recipe";
    await expect(runtime.get(recipe.id, "accept", preview.assetUrl)).resolves.toEqual({ status: "no-image" });
    expect(kept).toBe(false);
    const latest = await runtime.get(recipe.id, "preview");
    if (latest.status !== "ready") throw new Error("Preview unavailable");
    await expect(runtime.get(recipe.id, "accept", latest.assetUrl)).resolves.toEqual(latest);
    expect(kept).toBe(true);
  });
  it.each(["invalid-key", "rate-limited", "provider-unavailable", "image-unavailable"] as const)("preserves %s without forwarding private provider fields", async (status) => {
    const runtime = new RecipeImageRuntime({
      recipes: { list: vi.fn().mockResolvedValue([recipe]) },
      images: { load: vi.fn().mockResolvedValue({ status, message: "private provider details" }) }
    });
    await expect(runtime.get(recipe.id)).resolves.toEqual({ status });
  });

  it("loads by semantic recipe id and publishes only a deterministic local capability", async () => {
    const load = vi.fn().mockResolvedValue({ status: "ready", source: "google-first", bytes: Buffer.from("image"), contentType: "image/jpeg" });
    const runtime = new RecipeImageRuntime({ recipes: { list: vi.fn().mockResolvedValue([recipe]) }, images: { load } });

    const result = await runtime.get("weeknight-lemon-chicken");

    expect(load).toHaveBeenCalledWith({ id: recipe.id, title: recipe.title });
    expect(result).toEqual({ status: "ready", assetUrl: `walltouch-media://recipe/${"6105d6cc76af400325e94d588ce511be5bfdbb73b437dc51eca43917d7a43e3d"}` });
    expect(JSON.stringify(result)).not.toMatch(/google|https?:|api.?key/i);
  });

  it("preserves honest non-ready states and converts failures to a stable error", async () => {
    const list = vi.fn().mockResolvedValue([recipe]);
    const images = { load: vi.fn() };
    const runtime = new RecipeImageRuntime({ recipes: { list }, images });
    images.load.mockResolvedValueOnce({ status: "missing-key" });
    await expect(runtime.get(recipe.id)).resolves.toEqual({ status: "missing-key" });
    images.load.mockResolvedValueOnce({ status: "no-image", reason: "no-result" });
    await expect(runtime.get(recipe.id)).resolves.toEqual({ status: "no-image" });
    images.load.mockRejectedValueOnce(new Error("provider secret"));
    await expect(runtime.get(recipe.id)).resolves.toEqual({ status: "error" });
    await expect(runtime.get("unknown-recipe")).resolves.toEqual({ status: "no-image" });
  });

  it("serves only known recipe capabilities without URL parameters", async () => {
    const runtime = new RecipeImageRuntime({
      recipes: { list: vi.fn().mockResolvedValue([recipe]) },
      images: { load: vi.fn().mockResolvedValue({ status: "ready", source: "google-first", bytes: Buffer.from("image"), contentType: "image/webp" }) }
    });
    const result = await runtime.get(recipe.id);
    if (result.status !== "ready") throw new Error("Expected image");

    const response = await handleRecipeImageProtocolRequest(result.assetUrl, (capability) => runtime.read(capability));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("Content-Type")).toBe("image/webp");
    expect(await response?.text()).toBe("image");
    await expect(handleRecipeImageProtocolRequest(`${result.assetUrl}?key=secret`, (capability) => runtime.read(capability))).resolves.toBeNull();
    await expect(handleRecipeImageProtocolRequest(`walltouch-media://recipe/${"0".repeat(64)}`, (capability) => runtime.read(capability))).resolves.toMatchObject({ status: 404 });
    await expect(handleRecipeImageProtocolRequest(result.assetUrl.replace("recipe", "photo"), (capability) => runtime.read(capability))).resolves.toBeNull();
  });

  it("bounds in-memory capabilities independently of the durable cache", async () => {
    const secondRecipe = { ...recipe, id: "roasted-tomatoes", title: "Roasted tomatoes" };
    const load = vi.fn()
      .mockResolvedValueOnce({ status: "ready", source: "google-first", bytes: Buffer.from("one!"), contentType: "image/jpeg" })
      .mockResolvedValueOnce({ status: "ready", source: "google-first", bytes: Buffer.from("two!"), contentType: "image/jpeg" });
    const runtime = new RecipeImageRuntime({ recipes: { list: vi.fn().mockResolvedValue([recipe, secondRecipe]) }, images: { load }, maxTotalBytes: 5 });
    const first = await runtime.get(recipe.id);
    const second = await runtime.get(secondRecipe.id);
    if (first.status !== "ready" || second.status !== "ready") throw new Error("Expected images");

    expect(runtime.read(first.assetUrl.split("/").at(-1)!)).toBeNull();
    expect(runtime.read(second.assetUrl.split("/").at(-1)!)).not.toBeNull();
  });
});
