import { createHash } from "node:crypto";
import type { Recipe, RecipeImageResult } from "../shared/contracts";
import type { RecipeImageLoadResult } from "./recipeImageService";

type RecipeSummary = Pick<Recipe, "id" | "title">;
type RecipeImagePayload = Readonly<{ bytes: Buffer; contentType: string }>;

export interface RecipeImageRuntimeOptions {
  readonly recipes: { list(): Promise<readonly Recipe[]>; listVerified?(): Promise<readonly Recipe[]> };
  readonly images: {
    load(recipe: RecipeSummary): Promise<RecipeImageLoadResult>;
    preview?(recipe: RecipeSummary): Promise<RecipeImageLoadResult>;
    accept?(recipe: RecipeSummary): Promise<RecipeImageLoadResult>;
    discard?(recipe: RecipeSummary): Promise<RecipeImageLoadResult>;
    prune?(recipes: readonly RecipeSummary[]): Promise<void>;
  };
  readonly maxTotalBytes?: number;
}

export class RecipeImageRuntime {
  private readonly capabilities = new Map<string, RecipeImagePayload>();
  private readonly maxTotalBytes: number;
  private totalBytes = 0;
  private readonly previews = new Map<string, { title: string; assetUrl: string }>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: RecipeImageRuntimeOptions) {
    this.maxTotalBytes = options.maxTotalBytes ?? 64 * 1024 * 1024;
  }

  get(recipeId: string, action: "current" | "preview" | "accept" | "discard" = "current", previewUrl?: string): Promise<RecipeImageResult> {
    const next = this.queue.then(() => this.performGet(recipeId, action, previewUrl));
    this.queue = next.catch(() => undefined);
    return next;
  }

  prune(): Promise<void> {
    const next = this.queue.then(async () => {
      if (!this.options.recipes.listVerified || !this.options.images.prune) return;
      const recipes = await this.options.recipes.listVerified();
      await this.options.images.prune(recipes.map(({ id, title }) => ({ id, title })));
      for (const [id, preview] of this.previews) {
        if (!recipes.some(recipe => recipe.id === id && recipe.title === preview.title)) this.previews.delete(id);
      }
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async performGet(recipeId: string, action: "current" | "preview" | "accept" | "discard", previewUrl?: string): Promise<RecipeImageResult> {
    try {
      const recipe = (await this.options.recipes.list()).find((candidate) => candidate.id === recipeId);
      if (!recipe) return { status: "no-image" };
      if (action === "accept") {
        const preview = this.previews.get(recipeId);
        if (!preview || preview.title !== recipe.title || preview.assetUrl !== previewUrl) return { status: "no-image" };
      }
      if (action === "preview" || action === "discard") this.previews.delete(recipeId);
      const load = action === "current" ? this.options.images.load : this.options.images[action];
      if (!load) return { status: "no-image" };
      const loaded = await load.call(this.options.images, { id: recipe.id, title: recipe.title });
      if (loaded.status !== "ready") return { status: loaded.status };
      const capability = createHash("sha256").update(loaded.bytes).digest("hex");
      this.publish(capability, { bytes: Buffer.from(loaded.bytes), contentType: loaded.contentType });
      const assetUrl = `walltouch-media://recipe/${capability}`;
      if (action === "preview") {
        while (this.previews.size >= 8) this.previews.delete(this.previews.keys().next().value!);
        this.previews.set(recipeId, { title: recipe.title, assetUrl });
      }
      if (action === "accept") this.previews.delete(recipeId);
      return { status: "ready", assetUrl };
    } catch {
      return { status: "error" };
    }
  }

  read(capability: string): RecipeImagePayload | null {
    const payload = this.capabilities.get(capability);
    return payload ? { bytes: Buffer.from(payload.bytes), contentType: payload.contentType } : null;
  }

  private publish(capability: string, payload: RecipeImagePayload): void {
    if (payload.bytes.byteLength > this.maxTotalBytes) throw new Error("Recipe image exceeds the runtime cache limit");
    const existing = this.capabilities.get(capability);
    if (existing) {
      this.capabilities.delete(capability);
      this.totalBytes -= existing.bytes.byteLength;
    }
    while (this.totalBytes + payload.bytes.byteLength > this.maxTotalBytes) {
      const oldest = this.capabilities.entries().next().value as [string, RecipeImagePayload] | undefined;
      if (!oldest) break;
      this.capabilities.delete(oldest[0]);
      this.totalBytes -= oldest[1].bytes.byteLength;
    }
    this.capabilities.set(capability, payload);
    this.totalBytes += payload.bytes.byteLength;
  }
}

export async function handleRecipeImageProtocolRequest(
  rawUrl: string,
  read: (capability: string) => RecipeImagePayload | null | Promise<RecipeImagePayload | null>
): Promise<Response | null> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "walltouch-media:" || url.hostname !== "recipe" || !/^\/[a-f0-9]{64}$/.test(url.pathname)
    || url.username || url.password || url.port || url.search || url.hash) return null;
  const payload = await read(url.pathname.slice(1));
  if (!payload) return new Response("Not found", { status: 404 });
  return new Response(Uint8Array.from(payload.bytes), {
    headers: { "Content-Type": payload.contentType, "Cache-Control": "private, max-age=300" }
  });
}
