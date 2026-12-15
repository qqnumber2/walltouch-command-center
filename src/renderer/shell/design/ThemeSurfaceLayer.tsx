import { useLayoutEffect, useMemo, useRef, type JSX } from "react";
import type { AssetRole } from "../../../shared/themeManifest";
import type { ThemeAssetSurface } from "./themeAssetLoader";

function drawSoftenedSurface(context: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number, blurPx: number): void {
  const padding = Math.ceil(blurPx * 3);
  const padded = document.createElement("canvas");
  padded.width = width + padding * 2;
  padded.height = height + padding * 2;
  const buffer = padded.getContext("2d");
  if (!buffer) { context.drawImage(source, 0, 0, width, height); return; }
  // Extend the original perimeter rather than blending against transparent
  // pixels outside the canvas. Transparent artwork keeps its transparent edge.
  const bands = (size: number) => [
    { source: 0, length: 1, destination: 0, extent: padding },
    { source: 0, length: size, destination: padding, extent: size },
    { source: size - 1, length: 1, destination: padding + size, extent: padding }
  ];
  for (const x of bands(width)) for (const y of bands(height)) {
    buffer.drawImage(source, x.source, y.source, x.length, y.length, x.destination, y.destination, x.extent, y.extent);
  }
  context.filter = `blur(${blurPx}px)`;
  context.drawImage(padded, -padding, -padding);
  context.filter = "none";
}

export interface ThemeSurfaceLayerProps {
  readonly surfaces: readonly ThemeAssetSurface[];
  readonly role?: AssetRole;
  readonly assetIds?: readonly string[];
  readonly className?: string;
  readonly qualificationDiagnosticsEnabled?: boolean;
  readonly owner?: "stage" | "transition";
  readonly blurPx?: number;
}

export function RetainedThemeSurface({ surface, qualificationDiagnosticsEnabled = false, owner = "stage", blurPx = 0 }: {
  readonly surface: ThemeAssetSurface;
  readonly qualificationDiagnosticsEnabled?: boolean;
  readonly owner?: "stage" | "transition";
  readonly blurPx?: number;
}): JSX.Element {
  const imageHost = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (surface.kind === "image" && blurPx === 0) {
      const host = imageHost.current;
      if (!host) return;
      host.replaceChildren(surface.image);
      return () => {
        if (surface.image.parentElement === host) host.removeChild(surface.image);
      };
    }
    const context = canvas.current?.getContext("2d", { alpha: true });
    if (!context) return;
    context.clearRect(0, 0, surface.width, surface.height);
    // Bake the material into retained pixels once. A live CSS/backdrop filter
    // on a long Settings page otherwise re-filters it on every scenery frame.
    const source = surface.kind === "bitmap" ? surface.bitmap : surface.image;
    if (blurPx > 0) drawSoftenedSurface(context, source, surface.width, surface.height, blurPx);
    else context.drawImage(source, 0, 0, surface.width, surface.height);
  }, [surface, blurPx]);
  const markers = qualificationDiagnosticsEnabled ? {
    "data-theme-surface-owner": owner,
    "data-theme-asset-id": surface.id,
    "data-theme-asset-sha256": surface.sha256
  } : {};
  const retainedMarkers = {
    "data-decoded-theme-surface": surface.id,
    "data-theme-asset-role": surface.role
  };
  return surface.kind === "image" && blurPx === 0
    ? <div ref={imageHost} className="theme-retained-surface" aria-hidden="true" {...retainedMarkers} {...markers} />
    : <canvas ref={canvas} className="theme-retained-surface" aria-hidden="true" width={surface.width} height={surface.height} {...retainedMarkers} {...markers} />;
}

export function ThemeSurfaceLayer({ surfaces, role, assetIds, className = "", qualificationDiagnosticsEnabled = false, owner = "stage", blurPx = 0 }: ThemeSurfaceLayerProps): JSX.Element {
  const allowedIds = useMemo(() => assetIds ? new Set(assetIds) : null, [assetIds]);
  const selected = surfaces.filter((surface) => (role === undefined || surface.role === role) && (allowedIds === null || allowedIds.has(surface.id)));
  return (
    <div className={`theme-surface-layer ${className}`.trim()} aria-hidden="true" style={{ pointerEvents: "none" }}>
      {selected.map((surface) => <RetainedThemeSurface key={surface.id} surface={surface} owner={owner} blurPx={blurPx} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />)}
    </div>
  );
}
