export type QualificationDisplayScale = "100" | "125" | "150";

export interface QualificationDisplayGeometry {
  readonly scale: QualificationDisplayScale;
  readonly dpr: number;
  readonly logicalViewport: Readonly<{ width: number; height: number }>;
  readonly screenshotClip: Readonly<{ x: number; y: number; width: number; height: number }>;
  readonly expectedRawPhysicalDimensions: Readonly<{ width: number; height: number }>;
  readonly normalizedPhysicalDimensions: Readonly<{ width: 1440; height: 2560 }>;
  readonly normalization: Readonly<{
    method: "identity" | "crop-bottom-row";
    crop: Readonly<{ left: 0; top: 0; width: 1440; height: 2560 }>;
    removedBottomRows: 0 | 1;
    resampled: false;
  }>;
}

export function qualificationDisplayGeometry(scale: QualificationDisplayScale | string): QualificationDisplayGeometry;
