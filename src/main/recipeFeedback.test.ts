import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecipeService } from "./recipes";
import { nutritionRecipe } from "../test/nutritionFixture";

describe("personal recipe feedback", () => {
  let directory: string;
  let path: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-feedback-"));
    path = join(directory, "recipes.json");
    await writeFile(path, JSON.stringify({ version: 1, recipes: [nutritionRecipe, { ...nutritionRecipe, id: "other-recipe" }] }));
  });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

  it("patches only personal feedback and preserves it through reload, export and restore", async () => {
    const service = new RecipeService(path);
    const saved = await service.saveFeedback(nutritionRecipe.id, { rating: 4, notes: "Less salt next time.\nTry lemon." });
    expect(saved[0].feedback).toMatchObject({ rating: 4, notes: "Less salt next time.\nTry lemon." });
    expect(saved[0].feedback?.updatedAt).toEqual(expect.any(String));
    expect({ ...saved[0], feedback: undefined }).toEqual({ ...nutritionRecipe, feedback: undefined });
    expect(saved[1]).toEqual({ ...nutritionRecipe, id: "other-recipe" });
    const exported = await new RecipeService(path).exportDocument();
    await service.delete(nutritionRecipe.id);
    await service.restoreDocument(exported);
    expect(await new RecipeService(path).list()).toEqual(saved);
  });

  it("supports notes without a score and clearing existing feedback", async () => {
    const service = new RecipeService(path);
    await service.saveFeedback(nutritionRecipe.id, { rating: null, notes: "Cook a little longer" });
    const saved = await service.saveFeedback(nutritionRecipe.id, { rating: null, notes: "" });
    expect(saved[0].feedback).toMatchObject({ rating: null, notes: "" });
  });

  it("rejects invalid ratings, oversized notes, extra fields and missing recipes without a write", async () => {
    const service = new RecipeService(path);
    const before = await readFile(path, "utf8");
    for (const feedback of [{ rating: 6, notes: "" }, { rating: 0, notes: "" }, { rating: 2.5, notes: "" }, { rating: 3, notes: "x".repeat(6001) }, { rating: 3, notes: "", title: "Changed" }]) {
      await expect(Promise.resolve().then(() => service.saveFeedback(nutritionRecipe.id, feedback))).rejects.toThrow();
    }
    await expect(service.saveFeedback("missing-recipe", { rating: 5, notes: "" })).rejects.toThrow(/no longer/i);
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("does not overwrite unreadable primary data using a recovered older library", async () => {
    const service = new RecipeService(path);
    await service.saveFeedback(nutritionRecipe.id, { rating: 4, notes: "Keep" });
    await writeFile(path, "corrupt primary");
    await expect(service.saveFeedback(nutritionRecipe.id, { rating: 5, notes: "New" })).rejects.toThrow(/unavailable/i);
    expect(await readFile(path, "utf8")).toBe("corrupt primary");
  });

  it("serializes feedback changes with other library changes", async () => {
    const service = new RecipeService(path);
    await Promise.all([
      service.saveFeedback(nutritionRecipe.id, { rating: 5, notes: "Keep this version" }),
      service.saveFeedback("other-recipe", { rating: 2, notes: "Try again" })
    ]);
    expect((await service.list()).map(recipe => recipe.feedback?.rating)).toEqual([5, 2]);
  });
});
