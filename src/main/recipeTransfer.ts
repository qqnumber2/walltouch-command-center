import { open } from "node:fs/promises";
import { basename, extname, isAbsolute } from "node:path";
import writeFileAtomic from "write-file-atomic";
import type { Recipe } from "../shared/contracts";
import { recipeExportDocumentSchema, type RecipeExportDocument } from "./recipes";

export const MAX_RECIPE_TRANSFER_BYTES = 50 * 1024 * 1024;

export interface RecipeTransferDialog {
  showSaveDialog(options: {
    title: string;
    defaultPath: string;
    filters: readonly [{ name: string; extensions: readonly ["json"] }];
  }): Promise<{ canceled: boolean; filePath?: string }>;
  showOpenDialog(options: {
    title: string;
    properties: readonly ["openFile"];
    filters: readonly [{ name: string; extensions: readonly ["json"] }];
  }): Promise<{ canceled: boolean; filePaths: readonly string[] }>;
}

export interface RecipeTransferDependencies {
  dialog: RecipeTransferDialog;
  recipes: {
    exportDocument(now: Date): Promise<RecipeExportDocument>;
    restoreDocument(input: unknown): Promise<Recipe[]>;
  };
  now?: () => Date;
}

export type RecipeExportResult =
  | { status: "canceled" }
  | { status: "saved"; filename: string; recipeCount: number };

export type RecipeRestoreResult =
  | { status: "canceled" }
  | { status: "restored"; filename: string; recipeCount: number };

export class RecipeTransferService {
  private readonly now: () => Date;

  constructor(private readonly dependencies: RecipeTransferDependencies) {
    this.now = dependencies.now ?? (() => new Date());
  }

  async exportRecipes(): Promise<RecipeExportResult> {
    const now = this.now();
    const result = await this.dependencies.dialog.showSaveDialog({
      title: "Export WallTouch recipes",
      defaultPath: `WallTouch-recipes-${now.toISOString().slice(0, 10)}.json`,
      filters: [{ name: "WallTouch recipe files", extensions: ["json"] }]
    });
    if (result.canceled || !result.filePath) return { status: "canceled" };
    const filename = assertSafeJsonPath(result.filePath);
    const document = recipeExportDocumentSchema.parse(await this.dependencies.recipes.exportDocument(now));
    const encoded = `${JSON.stringify(document, null, 2)}\n`;
    assertWithinTransferBudget(Buffer.byteLength(encoded, "utf8"));
    await writeFileAtomic(result.filePath, encoded, { encoding: "utf8", fsync: true });
    return { status: "saved", filename, recipeCount: document.recipes.length };
  }

  async restoreRecipes(): Promise<RecipeRestoreResult> {
    const result = await this.dependencies.dialog.showOpenDialog({
      title: "Restore WallTouch recipes",
      properties: ["openFile"],
      filters: [{ name: "WallTouch recipe files", extensions: ["json"] }]
    });
    if (result.canceled || result.filePaths.length === 0) return { status: "canceled" };
    if (result.filePaths.length !== 1) throw new Error("Recipe restore requires exactly one selected file");
    const path = result.filePaths[0]!;
    const filename = assertSafeJsonPath(path);
    const handle = await open(path, "r");
    try {
      const before = await handle.stat();
      if (!before.isFile()) throw new Error("Recipe restore selection is not a file");
      assertWithinTransferBudget(before.size);
      const bytes = await handle.readFile();
      const after = await handle.stat();
      if (bytes.byteLength !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
        throw new Error("Recipe restore file changed while it was being read");
      }
      let raw: unknown;
      try {
        raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
      } catch {
        throw new Error("Recipe restore document is not valid UTF-8 JSON");
      }
      const document = recipeExportDocumentSchema.parse(raw);
      const restored = await this.dependencies.recipes.restoreDocument(document);
      return { status: "restored", filename, recipeCount: restored.length };
    } finally {
      await handle.close();
    }
  }
}

function assertSafeJsonPath(path: string): string {
  if (!isAbsolute(path)) throw new Error("Recipe transfer path must come from an absolute main-process dialog selection");
  const filename = basename(path);
  if (
    filename.length < 1 || filename.length > 255 ||
    extname(filename).toLowerCase() !== ".json" ||
    [...filename].some((character) => character.charCodeAt(0) <= 31) ||
    /[<>:"/\\|?*]/.test(filename) ||
    /[ .]$/.test(filename) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(filename)
  ) throw new Error("Recipe transfer filename is not safe");
  return filename;
}

function assertWithinTransferBudget(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_RECIPE_TRANSFER_BYTES) {
    throw new Error("Recipe transfer document exceeds the 50 MB limit");
  }
}
