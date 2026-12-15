import { useEffect, useRef, useState, type JSX } from "react";
import type { Recipe, RecipeImageResult, ShellApi } from "../../shared/contracts";
import { Pressable } from "../shared/interaction/Pressable";

export function RecipeImageReplacement({ recipe, onAccepted, api = window.wallTouch }: {
  recipe: Pick<Recipe, "id" | "title">;
  onAccepted: (image: RecipeImageResult) => void;
  api?: Pick<ShellApi, "getRecipeImage">;
}): JSX.Element {
  const [preview, setPreview] = useState<Extract<RecipeImageResult, { status: "ready" }> | null>(null);
  const [loadedPreviewUrl, setLoadedPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const previewLoaded = !!preview && preview.assetUrl === loadedPreviewUrl;

  const act = async (action: "preview" | "accept" | "discard"): Promise<void> => {
    if (inFlight.current || !api?.getRecipeImage) return;
    if (action === "accept" && !previewLoaded) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.getRecipeImage(recipe.id, action, action === "accept" ? preview!.assetUrl : undefined);
      if (!mounted.current) return;
      if (action === "discard") setPreview(null);
      else if (result.status === "ready") {
        if (action === "preview") { setLoadedPreviewUrl(null); setPreview(result); }
        else { onAccepted(result); setPreview(null); }
      } else {
        if (action === "preview") setPreview(null);
        const reason = result.status === "missing-key" || result.status === "invalid-key"
          ? "Check the recipe image search key in Settings."
          : result.status === "rate-limited" ? "Image search is temporarily rate limited. Try again later."
          : action === "accept" ? "This preview could not be saved. Try finding another image."
          : result.status === "image-unavailable" ? "No different image with enough resolution could be loaded. Try again later."
          : "A different image could not be found. Try again later.";
        setMessage(`${reason} Your current image is unchanged.`);
      }
    } catch {
      if (mounted.current) setMessage("Image search is unavailable. Your current image is unchanged.");
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return <section className="recipe-image-replacement" aria-label="Recipe image search">
    <Pressable className="secondary-button" disabled={busy || !api?.getRecipeImage} onClick={() => void act("preview")}>
      {busy ? "Working…" : preview ? "Find another image" : "Replace image"}
    </Pressable>
    {preview && <div className="recipe-image-preview">
      <p aria-live="polite">{previewLoaded ? "Google image search preview" : "Loading image preview…"}</p>
      <img key={preview.assetUrl} src={preview.assetUrl} alt={`New image for ${recipe.title}`}
        onLoad={event => { if (event.currentTarget.naturalWidth > 0 && event.currentTarget.naturalHeight > 0) setLoadedPreviewUrl(preview.assetUrl); }}
        onError={() => { setPreview(null); setLoadedPreviewUrl(null); setMessage("The preview could not be displayed. Your current image is unchanged."); }} />
      <div className="recipe-image-preview-actions">
        <Pressable className="primary-button" disabled={busy || !previewLoaded} onClick={() => void act("accept")}>Keep new image</Pressable>
        <Pressable className="secondary-button" disabled={busy} onClick={() => void act("discard")}>Keep old image</Pressable>
      </div>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>;
}
