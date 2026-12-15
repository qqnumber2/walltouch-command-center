import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecipeService } from "./recipes";
import { nutritionRecipe } from "../test/nutritionFixture";

const recipeInput = (title: string) => ({
  title,
  description: `${title} description`,
  minutes: 30,
  servings: 4,
  ingredients: ["1 ingredient"],
  steps: ["Complete the step"],
  sourceUrl: ""
});

describe("RecipeService", () => {
  let directory = "";
  let path = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-recipes-"));
    path = join(directory, "recipes.json");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("preserves nutrition and optional additions through save, disk reload, export and restore", async () => {
    const service = new RecipeService(path);
    const nutrition = { ...nutritionRecipe.nutrition, ingredients: [{ id: "chicken", label: "Chicken", amount: 454, unit: "g", contribution: "Provides protein.", batch: nutritionRecipe.nutrition.batch }] };
    await service.save({ ...recipeInput("Nutrition"), ingredients: nutritionRecipe.ingredients, nutrition });
    const exported = await new RecipeService(path).exportDocument();
    expect(exported.recipes[0]?.nutrition).toEqual(nutrition);
    await service.delete(exported.recipes[0]!.id);
    await service.restoreDocument(exported);
    expect((await new RecipeService(path).list())[0]?.nutrition).toEqual(nutrition);
  });

  it("verified reads never substitute defaults or backups for an unreadable primary", async () => {
    const service = new RecipeService(path);
    await expect(service.listVerified()).rejects.toThrow("unavailable");
    const saved = await service.save(recipeInput("Keep my image"));
    await expect(service.listVerified()).resolves.toEqual(saved);
    await service.save(recipeInput("Backup exists"));
    await writeFile(path, '{"version":99}');
    await expect(service.listVerified()).rejects.toThrow("unavailable");
    expect(await readFile(path, "utf8")).toBe('{"version":99}');
  });

  it("loads the legacy recipe array and migrates it on the next mutation", async () => {
    const legacy = [{
      id: "legacy-recipe",
      ...recipeInput("Legacy recipe"),
      updatedAt: "2026-08-27T12:00:00.000Z"
    }];
    await writeFile(path, JSON.stringify(legacy), "utf8");
    const service = new RecipeService(path);

    expect(await service.list()).toEqual(legacy);
    await service.save(recipeInput("New recipe"));

    expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
      version: 1,
      recipes: [{ title: "New recipe" }, { title: "Legacy recipe" }]
    });
  });

  it("serializes concurrent read-modify-write operations without losing recipes", async () => {
    const service = new RecipeService(path);

    await Promise.all(Array.from({ length: 12 }, (_, index) => service.save(recipeInput(`Recipe ${index}`))));

    const titles = (await service.list()).map((recipe) => recipe.title);
    for (let index = 0; index < 12; index += 1) expect(titles).toContain(`Recipe ${index}`);
  }, 20000);

  it("exports a versioned portable document and restores it atomically", async () => {
    const service = new RecipeService(path);
    const saved = await service.save(recipeInput("Portable recipe"));

    const exported = await service.exportDocument(new Date("2026-09-01T12:00:00.000Z"));
    expect(exported).toEqual({
      format: "walltouch-recipes",
      version: 1,
      exportedAt: "2026-09-01T12:00:00.000Z",
      recipes: saved
    });

    await service.delete(saved[0]!.id);
    await expect(service.restoreDocument(exported)).resolves.toEqual(saved);
    await expect(service.list()).resolves.toEqual(saved);
  });

  it("rejects an invalid restore document without changing the current library", async () => {
    const service = new RecipeService(path);
    const before = await service.save(recipeInput("Keep me"));

    await expect(service.restoreDocument({
      format: "walltouch-recipes",
      version: 2,
      exportedAt: "2026-09-01T12:00:00.000Z",
      recipes: []
    })).rejects.toThrow();
    await expect(service.list()).resolves.toEqual(before);
  });
});
