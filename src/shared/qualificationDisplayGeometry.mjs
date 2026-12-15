const PHYSICAL_WIDTH = 1440;
const PHYSICAL_HEIGHT = 2560;

const geometries = Object.freeze({
  "100": createGeometry("100", 1, 1440, 2560),
  "125": createGeometry("125", 1.25, 1152, 2048),
  "150": createGeometry("150", 1.5, 960, 1707)
});

export function qualificationDisplayGeometry(scale) {
  const geometry = geometries[scale];
  if (!geometry) throw new Error(`Unsupported qualification display scale: ${String(scale)}`);
  return geometry;
}

function createGeometry(scale, dpr, logicalWidth, logicalHeight) {
  const rawWidth = Math.ceil(logicalWidth * dpr);
  const rawHeight = Math.ceil(logicalHeight * dpr);
  const removedBottomRows = rawHeight - PHYSICAL_HEIGHT;
  if (rawWidth !== PHYSICAL_WIDTH || removedBottomRows < 0 || removedBottomRows > 1) {
    throw new Error(`Invalid qualification display geometry for ${scale} percent`);
  }
  return Object.freeze({
    scale,
    dpr,
    logicalViewport: Object.freeze({ width: logicalWidth, height: logicalHeight }),
    screenshotClip: Object.freeze({ x: 0, y: 0, width: logicalWidth, height: logicalHeight }),
    expectedRawPhysicalDimensions: Object.freeze({ width: rawWidth, height: rawHeight }),
    normalizedPhysicalDimensions: Object.freeze({ width: PHYSICAL_WIDTH, height: PHYSICAL_HEIGHT }),
    normalization: Object.freeze({
      method: removedBottomRows === 0 ? "identity" : "crop-bottom-row",
      crop: Object.freeze({ left: 0, top: 0, width: PHYSICAL_WIDTH, height: PHYSICAL_HEIGHT }),
      removedBottomRows,
      resampled: false
    })
  });
}
