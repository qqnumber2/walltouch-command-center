import { dragTarget } from "./layoutEngine";
import { logicalGridCellPhysicalSize } from "./homeGridGeometry";

describe("logicalGridCellPhysicalSize", () => {
  it("keeps drag mapping aligned to twelve persisted rows when compact cards have different rendered heights", () => {
    const cell = logicalGridCellPhysicalSize({ width: 400, height: 1200 }, 1.5);

    expect(cell).toEqual({ width: 150, height: 150 });
    if (!cell) throw new Error("Expected a valid logical cell size.");
    expect(dragTarget({ x: 0, y: 6 }, { x: 150, y: -150 }, cell)).toEqual({ x: 1, y: 5 });
  });
});
