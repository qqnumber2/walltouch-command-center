export interface Rect { readonly x: number; readonly y: number; readonly width: number; readonly height: number; }
export interface StageSize { readonly width: number; readonly height: number; }
export interface LiveProtectedGeometry { readonly stageSize: StageSize; readonly regions: readonly Rect[]; }
export interface SweptBoundsInput { readonly asset: Rect; readonly physicalMotionExtrema: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }; readonly paintPadding: number; readonly crop: { readonly x: number; readonly y: number; readonly scale: number }; readonly anchor: { readonly x: number; readonly y: number }; readonly dpr: number; readonly rotationRadius?: number; readonly rotation?: { readonly degrees: number; readonly origin: { readonly x: number; readonly y: number } }; readonly scaleExtrema?: { readonly min: number; readonly max: number; readonly origin: { readonly x: number; readonly y: number } }; readonly orbitRadius?: number; readonly pathExtrema?: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }; readonly focal?: { readonly x: number; readonly y: number }; readonly grid?: { readonly x: number; readonly y: number }; }
export type ProtectedConflict = { readonly action: "none" | "mask" | "disable-instance" | "disable-recipe"; readonly mask?: readonly Rect[] };

const continuous = new Set(["open-house-daylight", "gallery-two-daylight", "deep-space-stellar-parallax", "deep-sea-current", "nature-mist-drift", "bathysphere-current"]);
const rooted = new Set(["open-house-plant-sway", "gallery-two-plant-sway", "nature-branch-sway", "living-canopy-branch-sway"]);
const discrete = new Set(["colorful-orbits", "colorful-ribbon-pass", "techno-reactor-breathe", "techno-conduit-pulse", "techno-transport-streak", "deep-space-orbital-rings", "deep-space-vessel-passage", "deep-space-meteor", "deep-sea-fish-passage", "deep-sea-bubbles", "fantasy-cloud-drift", "fantasy-halo-turn", "fantasy-waterfall-flow", "fantasy-creature-passage", "nature-waterfall-flow", "nature-leaf-drift", "nature-fireflies", "nature-wildlife-passage", "signal-lattice-ring-turn", "signal-lattice-node-pulse", "signal-lattice-data-pass", "bathysphere-fish-passage", "bathysphere-bubble-columns", "moonlit-archive-astrolabe-turn", "moonlit-archive-page-drift", "moonlit-archive-rune-glow", "living-canopy-leaf-drift", "living-canopy-fireflies"]);
function finite(value: number, name: string, positive = false): void { if (!Number.isFinite(value) || (positive && value <= 0)) throw new Error(`${name} must be finite${positive ? " and positive" : ""}`); }
function rect(value: Rect, name: string): void { finite(value.x, `${name}.x`); finite(value.y, `${name}.y`); finite(value.width, `${name}.width`, true); finite(value.height, `${name}.height`, true); }
function mode(recipeId: string): "continuous" | "rooted" | "discrete" { if (continuous.has(recipeId)) return "continuous"; if (rooted.has(recipeId)) return "rooted"; if (discrete.has(recipeId)) return "discrete"; throw new Error(`Unknown protected recipe: ${recipeId}`); }
export function computeCoverCrop(source: { readonly width: number; readonly height: number }, target: { readonly width: number; readonly height: number }, focal: { readonly x: number; readonly y: number }): { readonly x: number; readonly y: number; readonly scale: number } { finite(source.width, "source.width", true); finite(source.height, "source.height", true); finite(target.width, "target.width", true); finite(target.height, "target.height", true); finite(focal.x, "focal.x"); finite(focal.y, "focal.y"); if (focal.x < 0 || focal.x > 1 || focal.y < 0 || focal.y > 1) throw new Error("focal must be normalized"); const scale = Math.max(target.width / source.width, target.height / source.height); const visibleWidth = target.width / scale, visibleHeight = target.height / scale; return { x: Math.max(0, Math.min(source.width - visibleWidth, source.width * focal.x - visibleWidth / 2)), y: Math.max(0, Math.min(source.height - visibleHeight, source.height * focal.y - visibleHeight / 2)), scale }; }

export function computeSweptBounds({ asset, physicalMotionExtrema, paintPadding, crop, anchor, dpr, rotationRadius = 0, rotation, scaleExtrema, orbitRadius = 0, pathExtrema = { left: 0, right: 0, top: 0, bottom: 0 }, focal = { x: 0, y: 0 }, grid = { x: 0, y: 0 } }: SweptBoundsInput): Rect {
  rect(asset, "asset"); for (const [name, value] of Object.entries(physicalMotionExtrema)) finite(value, `physicalMotionExtrema.${name}`); if (physicalMotionExtrema.left > physicalMotionExtrema.right || physicalMotionExtrema.top > physicalMotionExtrema.bottom) throw new Error("motion extrema are inverted"); for (const [name, value] of Object.entries(pathExtrema)) finite(value, `pathExtrema.${name}`); if (pathExtrema.left > pathExtrema.right || pathExtrema.top > pathExtrema.bottom) throw new Error("path extrema are inverted"); finite(paintPadding, "paintPadding"); if (paintPadding < 0) throw new Error("paintPadding must be nonnegative"); finite(crop.scale, "crop.scale", true); finite(dpr, "dpr", true); for (const [name, value] of Object.entries({ ...crop, ...anchor, ...focal, ...grid, rotationRadius, orbitRadius })) finite(value, name); if (rotationRadius < 0 || orbitRadius < 0) throw new Error("radius must be nonnegative");
  const baseLeft = (anchor.x + grid.x + focal.x + (asset.x - paintPadding - crop.x) * crop.scale) * dpr; const baseTop = (anchor.y + grid.y + focal.y + (asset.y - paintPadding - crop.y) * crop.scale) * dpr; const baseWidth = (asset.width + paintPadding * 2) * crop.scale * dpr; const baseHeight = (asset.height + paintPadding * 2) * crop.scale * dpr;
  let scaled = { x: baseLeft, y: baseTop, width: baseWidth, height: baseHeight };
  if (scaleExtrema) { const { min, max, origin } = scaleExtrema; for (const [name, value] of Object.entries({ min, max, ...origin })) finite(value, `scaleExtrema.${name}`); if (min <= 0 || max < min) throw new Error("scale extrema are invalid"); const xs = [baseLeft, baseLeft + baseWidth], ys = [baseTop, baseTop + baseHeight], factors = [min, max]; const points = factors.flatMap((factor) => xs.flatMap((x) => ys.map((y) => ({ x: origin.x + (x - origin.x) * factor, y: origin.y + (y - origin.y) * factor })))); const minX = Math.min(...points.map((point) => point.x)), maxX = Math.max(...points.map((point) => point.x)), minY = Math.min(...points.map((point) => point.y)), maxY = Math.max(...points.map((point) => point.y)); scaled = { x: minX, y: minY, width: maxX - minX, height: maxY - minY }; }
  let rotated = scaled;
  if (rotation) { const { degrees, origin } = rotation; for (const [name, value] of Object.entries({ degrees, ...origin })) finite(value, `rotation.${name}`); if (degrees !== 0) { const corners = [[scaled.x, scaled.y], [scaled.x + scaled.width, scaled.y], [scaled.x, scaled.y + scaled.height], [scaled.x + scaled.width, scaled.y + scaled.height]]; const radius = Math.max(...corners.map(([x, y]) => Math.hypot(x - origin.x, y - origin.y))); rotated = { x: origin.x - radius, y: origin.y - radius, width: radius * 2, height: radius * 2 }; } }
  const radius = rotationRadius + orbitRadius; const result = { x: rotated.x + physicalMotionExtrema.left + pathExtrema.left - radius, y: rotated.y + physicalMotionExtrema.top + pathExtrema.top - radius, width: rotated.width + physicalMotionExtrema.right - physicalMotionExtrema.left + pathExtrema.right - pathExtrema.left + radius * 2, height: rotated.height + physicalMotionExtrema.bottom - physicalMotionExtrema.top + pathExtrema.bottom - pathExtrema.top + radius * 2 }; rect(result, "swept bounds"); return result;
}
function overlap(a: Rect, b: Rect): boolean { return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y; }
function overlapOrTouch(a: Rect, b: Rect): boolean { return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y; }
function coalesceRegions(regions: readonly Rect[]): readonly Rect[] {
  const merged = [...regions];
  for (let leftIndex = 0; leftIndex < merged.length; leftIndex += 1) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let rightIndex = leftIndex + 1; rightIndex < merged.length; rightIndex += 1) {
        const left = merged[leftIndex];
        const right = merged[rightIndex];
        if (!overlapOrTouch(left, right)) continue;
        const x = Math.min(left.x, right.x);
        const y = Math.min(left.y, right.y);
        const farX = Math.max(left.x + left.width, right.x + right.width);
        const farY = Math.max(left.y + left.height, right.y + right.height);
        merged[leftIndex] = { x, y, width: farX - x, height: farY - y };
        merged.splice(rightIndex, 1);
        changed = true;
        break;
      }
    }
  }
  return merged;
}
export function domRectToStagePhysical(domRect: Rect, stageCssRect: Rect, dpr: number): Rect { rect(domRect, "domRect"); rect(stageCssRect, "stageCssRect"); finite(dpr, "dpr", true); return { x: (domRect.x - stageCssRect.x) * dpr, y: (domRect.y - stageCssRect.y) * dpr, width: domRect.width * dpr, height: domRect.height * dpr }; }
export function expandTextRegion(region: Rect): Rect { rect(region, "text"); return { x: region.x - 12, y: region.y - 12, width: region.width + 24, height: region.height + 24 }; }
export function expandFocusRegion(region: Rect): Rect { rect(region, "focus"); return { x: region.x - 4, y: region.y - 4, width: region.width + 8, height: region.height + 8 }; }
export function protectedRegionUnion({ text, hits, focus }: { readonly text: readonly Rect[]; readonly hits: readonly Rect[]; readonly focus: readonly Rect[] }): readonly Rect[] { return coalesceRegions([...text.map(expandTextRegion), ...hits.map((region) => { rect(region, "hit"); return region; }), ...focus.map(expandFocusRegion)]); }

export function projectNormalizedRect(normalized: Rect, stageSize: StageSize): Rect {
  rect(normalized, "normalized");
  finite(stageSize.width, "stageSize.width", true);
  finite(stageSize.height, "stageSize.height", true);
  if (normalized.x < 0 || normalized.y < 0 || normalized.x + normalized.width > 1 || normalized.y + normalized.height > 1) throw new Error("normalized rect must remain within the stage");
  return { x: normalized.x * stageSize.width, y: normalized.y * stageSize.height, width: normalized.width * stageSize.width, height: normalized.height * stageSize.height };
}

const hitTargetSelector = "button:not(:disabled),input:not(:disabled):not([type='hidden']),select:not(:disabled),textarea:not(:disabled),a[href],[role='button']:not([aria-disabled='true']),[role='link'],[role='checkbox']:not([aria-disabled='true']),[role='radio']:not([aria-disabled='true']),[role='switch']:not([aria-disabled='true']),[role='slider']:not([aria-disabled='true']),[role='tab']:not([aria-disabled='true']),[role='menuitem']:not([aria-disabled='true']),[contenteditable='true'],[data-protected-hit-target]";
// Keyboard-scrollable panels are containers, not viewport-sized controls.
// Their actual text, buttons and fields are still measured individually.
const focusTargetSelector = `${hitTargetSelector},summary,[tabindex]:not([tabindex='-1']):not([data-route-scroll-owner='true']),[data-protected-focus]`;

function usableDomRect(value: Pick<DOMRectReadOnly, "x" | "y" | "width" | "height">): Rect | null {
  const candidate = { x: value.x, y: value.y, width: value.width, height: value.height };
  return Object.values(candidate).every(Number.isFinite) && candidate.width > 0 && candidate.height > 0 ? candidate : null;
}

function rendered(element: Element): boolean {
  if (element.closest("[hidden],[aria-hidden='true']")) return false;
  const view = element.ownerDocument.defaultView;
  if (!view) return true;
  const style = view.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && style.contentVisibility !== "hidden";
}

export function measureLiveProtectedGeometry(stage: HTMLElement, interfaceRoot: HTMLElement, dpr: number): LiveProtectedGeometry {
  finite(dpr, "dpr", true);
  const stageCss = usableDomRect(stage.getBoundingClientRect());
  if (!stageCss) return { stageSize: { width: 0, height: 0 }, regions: [] };
  const toPhysical = (value: Pick<DOMRectReadOnly, "x" | "y" | "width" | "height">): Rect | null => {
    const css = usableDomRect(value);
    return css ? domRectToStagePhysical(css, stageCss, dpr) : null;
  };
  const text: Rect[] = [];
  const walker = interfaceRoot.ownerDocument.createTreeWalker(interfaceRoot, interfaceRoot.ownerDocument.defaultView?.NodeFilter.SHOW_TEXT ?? 4);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || !node.parentElement || !rendered(node.parentElement)) continue;
    const range = interfaceRoot.ownerDocument.createRange();
    range.selectNodeContents(node);
    const clientRects = typeof range.getClientRects === "function" ? Array.from(range.getClientRects()) : [];
    for (const clientRect of clientRects) {
      const physical = toPhysical(clientRect);
      if (physical) text.push(physical);
    }
  }
  const measureElements = (selector: string): Rect[] => Array.from(interfaceRoot.querySelectorAll(selector))
    .filter(rendered)
    .map((element) => toPhysical(element.getBoundingClientRect()))
    .filter((region): region is Rect => region !== null);
  return {
    stageSize: { width: stageCss.width * dpr, height: stageCss.height * dpr },
    regions: protectedRegionUnion({ text, hits: measureElements(hitTargetSelector), focus: measureElements(focusTargetSelector) })
  };
}
export function sweptMaskPieces(bounds: Rect, protectedRegions: readonly Rect[]): readonly Rect[] { rect(bounds, "bounds"); let pieces: Rect[] = [bounds]; for (const protectedRegion of protectedRegions) { rect(protectedRegion, "protected"); pieces = pieces.flatMap((piece) => { if (!overlap(piece, protectedRegion)) return [piece]; const left = Math.max(piece.x, protectedRegion.x), right = Math.min(piece.x + piece.width, protectedRegion.x + protectedRegion.width), top = Math.max(piece.y, protectedRegion.y), bottom = Math.min(piece.y + piece.height, protectedRegion.y + protectedRegion.height); return [{ x: piece.x, y: piece.y, width: left - piece.x, height: piece.height }, { x: right, y: piece.y, width: piece.x + piece.width - right, height: piece.height }, { x: left, y: piece.y, width: right - left, height: top - piece.y }, { x: left, y: bottom, width: right - left, height: piece.y + piece.height - bottom }].filter((candidate) => candidate.width > 0 && candidate.height > 0); }); } return pieces; }
export function resolveProtectedConflict(bounds: Rect, protectedRegion: Rect, remainingRecipeInstances: number, exactRecipeCount: number, recipeId: string): ProtectedConflict { rect(bounds, "bounds"); rect(protectedRegion, "protected"); finite(remainingRecipeInstances, "remainingRecipeInstances"); finite(exactRecipeCount, "exactRecipeCount"); const kind = mode(recipeId); if (!overlap(bounds, protectedRegion)) return { action: "none" }; if (kind === "continuous") { const mask = sweptMaskPieces(bounds, [protectedRegion]); return mask.length ? { action: "mask", mask } : { action: "disable-recipe" }; } return remainingRecipeInstances - 1 < exactRecipeCount ? { action: "disable-recipe" } : { action: "disable-instance" }; }
export function resolveProtectedUnion(bounds: Rect, protectedRegions: readonly Rect[], recipeId: string): ProtectedConflict { rect(bounds, "bounds"); const kind = mode(recipeId); for (const region of protectedRegions) rect(region, "protected"); const conflicts = protectedRegions.filter((region) => overlap(bounds, region)); if (conflicts.length === 0) return { action: "none" }; if (kind !== "continuous") return { action: "disable-recipe" }; const mask = sweptMaskPieces(bounds, conflicts); return mask.length ? { action: "mask", mask } : { action: "disable-recipe" }; }
