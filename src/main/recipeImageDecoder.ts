import { nativeImage, type WebContents } from "electron";

const IMAGE_DECODE_WORLD = 1001;
const IMAGE_DECODE_TIMEOUT_MS = 1500;

/** Decode search artwork without mounting an image or allowing renderer network requests. */
export function createRecipeImageDecoder(getContents: () => WebContents | null | undefined) {
  return async (bytes: Buffer, contentType: string): Promise<{ width: number; height: number } | null> => {
    if (contentType === "image/png" || contentType === "image/jpeg") {
      const image = nativeImage.createFromBuffer(bytes);
      return image.isEmpty() ? null : image.getSize();
    }
    if (contentType !== "image/webp" && contentType !== "image/gif") return null;
    const contents = getContents();
    if (!contents || contents.isDestroyed()) return null;
    const dataUrl = `data:${contentType};base64,${bytes.toString("base64")}`;
    try {
      const size: unknown = await contents.executeJavaScriptInIsolatedWorld(IMAGE_DECODE_WORLD, [{ code: `
        (async () => {
          const image = new Image();
          let timeout;
          try {
            image.src = ${JSON.stringify(dataUrl)};
            await Promise.race([
              image.decode(),
              new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("Image decode timed out")), ${IMAGE_DECODE_TIMEOUT_MS}); })
            ]);
            return { width: image.naturalWidth, height: image.naturalHeight };
          } catch { return null; }
          finally { clearTimeout(timeout); image.src = ""; }
        })()
      ` }]);
      if (!size || typeof size !== "object" || !("width" in size) || !("height" in size)) return null;
      return typeof size.width === "number" && typeof size.height === "number"
        ? { width: size.width, height: size.height } : null;
    } catch {
      // The shell may close or navigate while an image is being decoded.
      return null;
    }
  };
}
