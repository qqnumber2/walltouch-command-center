import { mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MAX_RECIPE_TRANSFER_BYTES,
  RecipeTransferService,
  type RecipeTransferDialog
} from "./recipeTransfer";

const fixedNow = new Date("2026-09-01T12:34:56.000Z");
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function canceledDialog(): RecipeTransferDialog {
  return {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] })
  };
}

describe("RecipeTransferService", () => {
  it("returns a semantic cancellation without reading the recipe library", async () => {
    const service = new RecipeTransferService({
      dialog: canceledDialog(),
      recipes: {
        exportDocument: async () => { throw new Error("recipe export must not run after cancellation"); },
        restoreDocument: async () => { throw new Error("restore is not part of this operation"); }
      },
      now: () => fixedNow
    });

    await expect(service.exportRecipes()).resolves.toEqual({ status: "canceled" });
  });

  it("atomically exports validated JSON with a safe default filename and a path-free result", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-transfer-"));
    temporaryDirectories.push(directory);
    const destination = join(directory, "WallTouch-recipes-2026-09-01.json");
    const document = {
      format: "walltouch-recipes" as const,
      version: 1 as const,
      exportedAt: fixedNow.toISOString(),
      recipes: [{
        id: "recipe-1",
        title: "Portable soup",
        description: "A portable recipe",
        minutes: 30,
        servings: 4,
        ingredients: ["1 ingredient"],
        steps: ["Complete the step"],
        sourceUrl: "",
        updatedAt: "2026-08-31T12:00:00.000Z"
      }]
    };
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async (options) => {
          expect(options).toEqual({
            title: "Export WallTouch recipes",
            defaultPath: "WallTouch-recipes-2026-09-01.json",
            filters: [{ name: "WallTouch recipe files", extensions: ["json"] }]
          });
          return { canceled: false, filePath: destination };
        },
        showOpenDialog: async () => ({ canceled: true, filePaths: [] })
      },
      recipes: {
        exportDocument: async () => document,
        restoreDocument: async () => { throw new Error("restore is not part of this operation"); }
      },
      now: () => fixedNow
    });

    await expect(service.exportRecipes()).resolves.toEqual({
      status: "saved",
      filename: "WallTouch-recipes-2026-09-01.json",
      recipeCount: 1
    });
    const encoded = await readFile(destination, "utf8");
    expect(encoded.endsWith("\n")).toBe(true);
    expect(JSON.parse(encoded)).toEqual(document);
  });

  it("returns a semantic restore cancellation without reading or mutating recipes", async () => {
    const service = new RecipeTransferService({
      dialog: canceledDialog(),
      recipes: {
        exportDocument: async () => { throw new Error("export is not part of this operation"); },
        restoreDocument: async () => { throw new Error("recipe restore must not run after cancellation"); }
      },
      now: () => fixedNow
    });

    await expect(service.restoreRecipes()).resolves.toEqual({ status: "canceled" });
  });

  it("restores one validated versioned document selected by the main-owned open dialog", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-transfer-"));
    temporaryDirectories.push(directory);
    const source = join(directory, "family-recipes.json");
    const document = {
      format: "walltouch-recipes" as const,
      version: 1 as const,
      exportedAt: "2026-09-01T12:34:56.000Z",
      recipes: [{
        id: "recipe-1",
        title: "Portable soup",
        description: "A portable recipe",
        minutes: 30,
        servings: 4,
        ingredients: ["1 ingredient"],
        steps: ["Complete the step"],
        sourceUrl: "",
        updatedAt: "2026-08-31T12:00:00.000Z"
      }]
    };
    await writeFile(source, JSON.stringify(document), "utf8");
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async () => ({ canceled: true }),
        showOpenDialog: async (options) => {
          expect(options).toEqual({
            title: "Restore WallTouch recipes",
            properties: ["openFile"],
            filters: [{ name: "WallTouch recipe files", extensions: ["json"] }]
          });
          return { canceled: false, filePaths: [source] };
        }
      },
      recipes: {
        exportDocument: async () => { throw new Error("export is not part of this operation"); },
        restoreDocument: async (input) => {
          expect(input).toEqual(document);
          return document.recipes;
        }
      }
    });

    await expect(service.restoreRecipes()).resolves.toEqual({
      status: "restored",
      filename: "family-recipes.json",
      recipeCount: 1
    });
  });

  it("rejects an unsupported restore version before mutating the recipe library", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-transfer-"));
    temporaryDirectories.push(directory);
    const source = join(directory, "future-recipes.json");
    await writeFile(source, JSON.stringify({
      format: "walltouch-recipes",
      version: 2,
      exportedAt: fixedNow.toISOString(),
      recipes: []
    }), "utf8");
    let mutated = false;
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async () => ({ canceled: true }),
        showOpenDialog: async () => ({ canceled: false, filePaths: [source] })
      },
      recipes: {
        exportDocument: async () => { throw new Error("export is not part of this operation"); },
        restoreDocument: async () => { mutated = true; return []; }
      }
    });

    await expect(service.restoreRecipes()).rejects.toThrow();
    expect(mutated).toBe(false);
  });

  it("rejects a restore file larger than 50 MB before reading or mutating it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-transfer-"));
    temporaryDirectories.push(directory);
    const source = join(directory, "oversized-recipes.json");
    await writeFile(source, "{}", "utf8");
    await truncate(source, MAX_RECIPE_TRANSFER_BYTES + 1);
    let mutated = false;
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async () => ({ canceled: true }),
        showOpenDialog: async () => ({ canceled: false, filePaths: [source] })
      },
      recipes: {
        exportDocument: async () => { throw new Error("export is not part of this operation"); },
        restoreDocument: async () => { mutated = true; return []; }
      }
    });

    await expect(service.restoreRecipes()).rejects.toThrow("Recipe transfer document exceeds the 50 MB limit");
    expect(mutated).toBe(false);
  });

  it("rejects a relative save path before reading recipes", async () => {
    let accessedRecipes = false;
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async () => ({ canceled: false, filePath: "renderer-supplied.json" }),
        showOpenDialog: async () => ({ canceled: true, filePaths: [] })
      },
      recipes: {
        exportDocument: async () => {
          accessedRecipes = true;
          throw new Error("unsafe path reached the recipe service");
        },
        restoreDocument: async () => { throw new Error("restore is not part of this operation"); }
      },
      now: () => fixedNow
    });

    await expect(service.exportRecipes()).rejects.toThrow(
      "Recipe transfer path must come from an absolute main-process dialog selection"
    );
    expect(accessedRecipes).toBe(false);
  });

  it("rejects an unsafe Windows device filename before reading recipes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-transfer-"));
    temporaryDirectories.push(directory);
    let accessedRecipes = false;
    const service = new RecipeTransferService({
      dialog: {
        showSaveDialog: async () => ({ canceled: false, filePath: join(directory, "CON.json") }),
        showOpenDialog: async () => ({ canceled: true, filePaths: [] })
      },
      recipes: {
        exportDocument: async () => {
          accessedRecipes = true;
          throw new Error("unsafe filename reached the recipe service");
        },
        restoreDocument: async () => { throw new Error("restore is not part of this operation"); }
      },
      now: () => fixedNow
    });

    await expect(service.exportRecipes()).rejects.toThrow("Recipe transfer filename is not safe");
    expect(accessedRecipes).toBe(false);
  });
});
