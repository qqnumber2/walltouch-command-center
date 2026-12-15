import { canonicalHomeLayout } from "../../../shared/homeLayout";
import { buildLiveHomeGeometryFrame } from "./liveHomeGeometry";

describe("buildLiveHomeGeometryFrame", () => {
  it("orders visible cards row-major and projects stage-relative rectangles with normalized anchors", () => {
    const layout = {
      ...canonicalHomeLayout,
      activeItems: [
        canonicalHomeLayout.activeItems[3],
        canonicalHomeLayout.activeItems[0],
        canonicalHomeLayout.activeItems[2],
        { ...canonicalHomeLayout.activeItems[1], visible: false }
      ]
    };
    const frame = buildLiveHomeGeometryFrame(layout, rect(100, 200, 400, 1200), new Map([
      ["today", rect(100, 200, 400, 300)],
      ["news", rect(100, 500, 400, 300)],
      ["photos", rect(100, 800, 200, 300)],
      ["recipes", rect(300, 800, 200, 300)]
    ]));

    expect(frame.map((entry) => entry.moduleId)).toEqual(["today", "photos", "recipes"]);
    expect(frame[0]).toEqual({
      moduleId: "today",
      rect: { x: 0, y: 0, width: 400, height: 300 },
      anchor: { x: 0, y: 0 },
      span: { width: 1, height: 0.25 }
    });
    expect(frame[2]).toEqual({
      moduleId: "recipes",
      rect: { x: 200, y: 600, width: 200, height: 300 },
      anchor: { x: 0.5, y: 0.5 },
      span: { width: 0.5, height: 0.25 }
    });
    expect(Object.isFrozen(frame)).toBe(true);
    expect(frame.every(Object.isFrozen)).toBe(true);
  });

  it("omits detached, zero-size, and non-finite card rectangles", () => {
    const frame = buildLiveHomeGeometryFrame(canonicalHomeLayout, rect(0, 0, 400, 1200), new Map([
      ["today", rect(0, 0, 400, 300)],
      ["news", rect(0, 300, 0, 300)],
      ["photos", rect(Number.NaN, 600, 200, 300)]
    ]));

    expect(frame.map((entry) => entry.moduleId)).toEqual(["today"]);
  });

  it("returns an empty frame for a non-finite or zero-size stage", () => {
    expect(buildLiveHomeGeometryFrame(canonicalHomeLayout, rect(0, 0, 0, 1200), new Map())).toEqual([]);
    expect(buildLiveHomeGeometryFrame(canonicalHomeLayout, rect(0, 0, 400, Number.NaN), new Map())).toEqual([]);
  });
});

function rect(left: number, top: number, width: number, height: number): DOMRectReadOnly {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRectReadOnly;
}
