import { useLayoutEffect, useRef, type JSX } from "react";
import type { ThemeAssetSurface } from "../design/themeAssetLoader";

export function cloneThemeSurfaceForPreview(surface: ThemeAssetSurface): ThemeAssetSurface {
  if (surface.kind === "bitmap") return surface;
  const image = surface.image.cloneNode(true) as HTMLImageElement;
  image.alt = "";
  image.draggable = false;
  return Object.freeze({ ...surface, image });
}

export function PreviewBaseSurface({ surface }: { readonly surface: ThemeAssetSurface }): JSX.Element {
  const imageHost = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const previewSurface = cloneThemeSurfaceForPreview(surface);
  useLayoutEffect(() => {
    if (previewSurface.kind === "image") {
      const host = imageHost.current;
      if (!host) return;
      host.replaceChildren(previewSurface.image);
      return () => {
        if (previewSurface.image.parentElement === host) host.removeChild(previewSurface.image);
      };
    }
    const context = canvas.current?.getContext("2d", { alpha: true });
    if (!context) return;
    context.clearRect(0, 0, previewSurface.width, previewSurface.height);
    context.drawImage(previewSurface.bitmap, 0, 0, previewSurface.width, previewSurface.height);
  }, [previewSurface]);
  const markers = { "data-decoded-theme-surface": previewSurface.id, "data-theme-asset-role": previewSurface.role };
  return previewSurface.kind === "image"
    ? <div ref={imageHost} className="theme-preview-art" data-preview-base aria-hidden="true" {...markers} />
    : <canvas ref={canvas} className="theme-preview-art" data-preview-base aria-hidden="true" width={previewSurface.width} height={previewSurface.height} {...markers} />;
}
