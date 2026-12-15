import { describe, expect, it } from "vitest";
import { qualificationDisplayGeometry } from "./qualificationDisplayGeometry.mjs";

describe("qualification display geometry", () => {
  it.each([
    ["100", 1, 1440, 2560, 1440, 2560, "identity"],
    ["125", 1.25, 1152, 2048, 1440, 2560, "identity"],
    ["150", 1.5, 960, 1707, 1440, 2561, "crop-bottom-row"]
  ] as const)("binds %s percent scale to one logical, raw, and normalized frame contract", (scale, dpr, logicalWidth, logicalHeight, rawWidth, rawHeight, normalizationMethod) => {
    expect(qualificationDisplayGeometry(scale)).toEqual({
      scale,
      dpr,
      logicalViewport: { width: logicalWidth, height: logicalHeight },
      screenshotClip: { x: 0, y: 0, width: logicalWidth, height: logicalHeight },
      expectedRawPhysicalDimensions: { width: rawWidth, height: rawHeight },
      normalizedPhysicalDimensions: { width: 1440, height: 2560 },
      normalization: {
        method: normalizationMethod,
        crop: { left: 0, top: 0, width: 1440, height: 2560 },
        removedBottomRows: rawHeight - 2560,
        resampled: false
      }
    });
  });

  it("rejects unapproved display scales", () => {
    expect(() => qualificationDisplayGeometry("175")).toThrow(/display scale/i);
  });
});
