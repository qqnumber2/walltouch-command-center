import { describe, expect, it, vi } from "vitest";
import { computeCoverCrop, computeSweptBounds, domRectToStagePhysical, measureLiveProtectedGeometry, projectNormalizedRect, resolveProtectedConflict, resolveProtectedUnion, protectedRegionUnion, sweptMaskPieces } from "./protectedRegions";

describe("protected scene regions", () => {
  it("masks Gallery 2 daylight and disables rooted plants behind live content", () => {
    const bounds = { x: 0, y: 0, width: 40, height: 40 };
    const regions = [{ x: 10, y: 10, width: 20, height: 20 }];
    expect(resolveProtectedUnion(bounds, regions, "gallery-two-daylight")).toMatchObject({ action: "mask" });
    expect(resolveProtectedUnion(bounds, regions, "gallery-two-plant-sway")).toEqual({ action: "disable-recipe" });
  });

  it("projects padded asset, transform extrema, crop, anchor, and DPR into stage-local physical bounds", () => {
    expect(computeSweptBounds({ asset: { x: 10, y: 20, width: 30, height: 40 }, physicalMotionExtrema: { left: -2, right: 4, top: -3, bottom: 5 }, paintPadding: 1, crop: { x: 5, y: 10, scale: 2 }, anchor: { x: 100, y: 200 }, dpr: 1.5 })).toEqual({ x: 160, y: 324, width: 102, height: 134 });
  });

  it("clips only an allowed continuous field and disables a discrete recipe without relocation or retiming", () => {
    const protectedRegion = { x: 10, y: 10, width: 20, height: 20 };
    expect(resolveProtectedConflict({ x: 0, y: 0, width: 40, height: 40 }, protectedRegion, 1, 1, "open-house-daylight")).toMatchObject({ action: "mask" });
    expect(resolveProtectedConflict({ x: 0, y: 0, width: 40, height: 40 }, protectedRegion, 2, 2, "techno-reactor-breathe")).toEqual({ action: "disable-recipe" });
  });

  it("fails closed for a caller-supplied mode that is not build-approved for that recipe", () => {
    expect(() => resolveProtectedConflict({ x: 0, y: 0, width: 40, height: 40 }, { x: 10, y: 10, width: 20, height: 20 }, 1, 1, "unknown")).toThrow("Unknown");
  });

  it("unions physical text, hit, and focus protection and rejects non-finite geometry", () => {
    expect(protectedRegionUnion({ text: [{ x: 10, y: 10, width: 10, height: 10 }], hits: [{ x: 40, y: 10, width: 10, height: 10 }], focus: [{ x: 70, y: 10, width: 10, height: 10 }] })).toEqual([{ x: -2, y: -2, width: 34, height: 34 }, { x: 40, y: 10, width: 10, height: 10 }, { x: 66, y: 6, width: 18, height: 18 }]);
    expect(() => computeSweptBounds({ asset: { x: 0, y: 0, width: Number.NaN, height: 10 }, physicalMotionExtrema: { left: 0, right: 0, top: 0, bottom: 0 }, paintPadding: 0, crop: { x: 0, y: 0, scale: 1 }, anchor: { x: 0, y: 0 }, dpr: 1 })).toThrow("finite");
  });

  it("derives a continuous mask and disables the field when protected geometry consumes it", () => {
    expect(sweptMaskPieces({ x: 0, y: 0, width: 20, height: 20 }, [{ x: 5, y: 0, width: 10, height: 20 }])).toEqual([{ x: 0, y: 0, width: 5, height: 20 }, { x: 15, y: 0, width: 5, height: 20 }]);
    expect(resolveProtectedConflict({ x: 0, y: 0, width: 20, height: 20 }, { x: 0, y: 0, width: 20, height: 20 }, 1, 1, "open-house-daylight")).toEqual({ action: "disable-recipe" });
  });

  it("converts DOM CSS rectangles to stage-local physical pixels before protection expansion", () => {
    expect(domRectToStagePhysical({ x: 110, y: 220, width: 20, height: 10 }, { x: 100, y: 200, width: 400, height: 600 }, 1.5)).toEqual({ x: 15, y: 30, width: 30, height: 15 });
  });

  it("uses the complete protected union and disables any conflicting discrete or rooted recipe", () => {
    expect(resolveProtectedUnion({ x: 0, y: 0, width: 20, height: 20 }, [{ x: 0, y: 0, width: 5, height: 20 }, { x: 15, y: 0, width: 5, height: 20 }], "open-house-daylight")).toMatchObject({ action: "mask" });
    expect(resolveProtectedUnion({ x: 0, y: 0, width: 20, height: 20 }, [{ x: 10, y: 10, width: 1, height: 1 }], "open-house-plant-sway")).toEqual({ action: "disable-recipe" });
  });

  it("does not mask a continuous field when its swept bounds clear every protected region", () => {
    expect(resolveProtectedUnion({ x: 0, y: 0, width: 20, height: 20 }, [{ x: 30, y: 30, width: 5, height: 5 }], "open-house-daylight")).toEqual({ action: "none" });
  });

  it("projects a reviewed normalized recipe corridor into live stage physical pixels", () => {
    expect(projectNormalizedRect({ x: .25, y: .1, width: .5, height: .3 }, { width: 400, height: 800 })).toEqual({ x: 100, y: 80, width: 200, height: 240 });
  });

  it("derives live text, hit-target, and focus bounds from rendered interface geometry", () => {
    const stage = document.createElement("section");
    const interfaceRoot = document.createElement("div");
    const button = document.createElement("button");
    button.textContent = "Recipes";
    interfaceRoot.append(button);
    stage.append(interfaceRoot);
    stage.getBoundingClientRect = () => ({ x: 10, y: 20, left: 10, top: 20, right: 210, bottom: 420, width: 200, height: 400, toJSON: () => ({}) });
    button.getBoundingClientRect = () => ({ x: 50, y: 70, left: 50, top: 70, right: 90, bottom: 100, width: 40, height: 30, toJSON: () => ({}) });
    const range = document.createRange();
    range.getClientRects = () => [{ x: 55, y: 75, left: 55, top: 75, right: 75, bottom: 85, width: 20, height: 10, toJSON: () => ({}) }] as unknown as DOMRectList;
    const createRange = vi.spyOn(document, "createRange").mockReturnValue(range);

    expect(measureLiveProtectedGeometry(stage, interfaceRoot, 2)).toEqual({
      stageSize: { width: 400, height: 800 },
      regions: [
        { x: 76, y: 96, width: 88, height: 68 }
      ]
    });
    createRange.mockRestore();
  });

  it("computes deterministic portrait cover crop with focal placement", () => {
    expect(computeCoverCrop({ width: 100, height: 100 }, { width: 100, height: 200 }, { x: .5, y: .5 })).toEqual({ x: 25, y: 0, scale: 2 });
    expect(computeCoverCrop({ width: 200, height: 100 }, { width: 100, height: 100 }, { x: 1, y: .5 })).toEqual({ x: 100, y: 0, scale: 1 });
  });

  it("conservatively projects scale and off-center rotation around explicit physical origins", () => {
    const base = { asset: { x: 0, y: 0, width: 20, height: 10 }, physicalMotionExtrema: { left: 0, right: 0, top: 0, bottom: 0 }, paintPadding: 0, crop: { x: 0, y: 0, scale: 1 }, anchor: { x: 0, y: 0 }, dpr: 1 } as const;
    const scaled = computeSweptBounds({ ...base, scaleExtrema: { min: .88, max: 1.08, origin: { x: 10, y: 5 } } });
    expect(scaled).toMatchObject({ width: 21.6, height: 10.8 });
    expect(scaled.x).toBeCloseTo(-.8);
    expect(scaled.y).toBeCloseTo(-.4);
    const rotated = computeSweptBounds({ ...base, rotation: { degrees: 90, origin: { x: 0, y: 0 } } });
    expect(rotated.x).toBeLessThanOrEqual(-Math.sqrt(500));
    expect(rotated.width).toBeGreaterThanOrEqual(20 + Math.sqrt(500));
  });

  it("encloses a full rotation around an off-center physical origin before motion, path, and orbit expansion", () => {
    const input = { asset: { x: 100, y: 40, width: 20, height: 10 }, physicalMotionExtrema: { left: -4, right: 6, top: -2, bottom: 5 }, paintPadding: 0, crop: { x: 0, y: 0, scale: 1 }, anchor: { x: 0, y: 0 }, dpr: 1, rotation: { degrees: 180, origin: { x: 0, y: 0 } }, orbitRadius: 7, pathExtrema: { left: -3, right: 4, top: -5, bottom: 8 } } as const;
    const halfTurn = computeSweptBounds(input);
    expect(halfTurn.x).toBeLessThanOrEqual(-120);
    expect(halfTurn.x + halfTurn.width).toBeGreaterThanOrEqual(120);
    expect(halfTurn.y).toBeLessThanOrEqual(-50);
    expect(halfTurn.y + halfTurn.height).toBeGreaterThanOrEqual(50);
    const quarterTurn = computeSweptBounds({ ...input, rotation: { degrees: 90, origin: { x: 0, y: 0 } } });
    const fullTurn = computeSweptBounds({ ...input, rotation: { degrees: 360, origin: { x: 0, y: 0 } } });
    expect(quarterTurn.x).toBeLessThanOrEqual(-120);
    expect(fullTurn.x + fullTurn.width).toBeGreaterThanOrEqual(120);
  });

  it.each([1, 1.25, 1.5])("keeps cover, focal and grid placement finite in physical pixels at DPR %s", (dpr) => {
    const crop = computeCoverCrop({ width: 400, height: 200 }, { width: 160, height: 320 }, { x: .75, y: .25 });
    const result = computeSweptBounds({ asset: { x: 50, y: 30, width: 80, height: 70 }, physicalMotionExtrema: { left: -4, right: 6, top: -2, bottom: 5 }, paintPadding: 3, crop, anchor: { x: 20, y: 30 }, focal: { x: 8, y: -4 }, grid: { x: 12, y: 16 }, dpr, orbitRadius: 10, pathExtrema: { left: -5, right: 7, top: -6, bottom: 8 } });
    expect(Number.isFinite(result.x) && Number.isFinite(result.y) && result.width > 0 && result.height > 0).toBe(true);
  });
});
