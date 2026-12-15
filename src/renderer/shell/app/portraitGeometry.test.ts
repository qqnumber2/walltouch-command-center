import { describe, expect, it } from "vitest";
import { selectPortraitGeometry } from "./portraitGeometry";

describe("selectPortraitGeometry", () => {
  it.each([
    { devicePixelRatio: 1, viewportWidth: 1440, viewportHeight: 2560, dockColumns: 12 },
    { devicePixelRatio: 1.25, viewportWidth: 1152, viewportHeight: 2048, dockColumns: 12 },
    { devicePixelRatio: 1.5, viewportWidth: 960, viewportHeight: 1706, dockColumns: 8 }
  ])("reserves one compact dock band at supported display scale $devicePixelRatio", (input) => {
    const geometry = selectPortraitGeometry({ ...input, textScale: 1 });

    expect(geometry.mode).toBe("grid");
    expect(geometry.columns).toBe(4);
    expect(geometry.compactColumns).toBe(2);
    expect(geometry.dockColumns).toBe(input.dockColumns);
    expect(geometry.dockRows).toBe(1);
    expect(geometry.controlBandCssPx).toBe(84);
    expect(geometry.rows).toBe(12);
    expect(geometry.minimumTargetCssPx).toBeGreaterThanOrEqual(72);
    expect(geometry.gapCssPx).toBeGreaterThanOrEqual(12);
  });

  it("selects a one-column reflow before 200 percent text can clip primary controls", () => {
    expect(selectPortraitGeometry({ viewportWidth: 1440, viewportHeight: 2560, devicePixelRatio: 1, textScale: 2 }).mode).toBe("single-column");
  });

  it("selects a one-column reflow when the stage cannot fit twelve target rows", () => {
    const geometry = selectPortraitGeometry({ viewportWidth: 320, viewportHeight: 1000, devicePixelRatio: 1, textScale: 1 });
    expect(geometry.mode).toBe("single-column");
    expect(geometry.compactColumns).toBe(1);
    expect(geometry.dockColumns).toBe(8);
  });
});
