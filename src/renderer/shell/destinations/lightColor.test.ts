import { hsvToRgb, hsvToXy, xyToHsv, xyToCss, wheelPointToHsv, wheelColorName } from "./lightColor";

it("previews known light colors and labels low intensity as white", () => {
  expect(xyToCss({ x: .64, y: .33 })).toBe("rgb(255 0 0)");
  expect(xyToCss({ x: .3127, y: .329 })).toBe("rgb(255 255 255)");
  expect(wheelColorName({ h: 240, s: 1 })).toBe("Blue");
  expect(wheelColorName({ h: 240, s: 0 })).toBe("White");
});

it("converts displayed red and white to their D65 chromaticity", () => {
  expect(hsvToXy({ h: 0, s: 1 }).x).toBeCloseTo(.64, 5);
  expect(hsvToXy({ h: 0, s: 1 }).y).toBeCloseTo(.33, 5);
  expect(hsvToXy({ h: 220, s: 0 }).x).toBeCloseTo(.3127, 5);
  expect(hsvToXy({ h: 220, s: 0 }).y).toBeCloseTo(.329, 5);
  expect(hsvToRgb({ h: 120, s: 1 })).toEqual({ r: 0, g: 1, b: 0 });
});

it.each([{ h: 20, s: .2 }, { h: 155, s: .7 }, { h: 275, s: 1 }])("preserves hue and intensity on an xy round trip: %j", hsv => {
  const restored = xyToHsv(hsvToXy(hsv));
  expect(restored.h).toBeCloseTo(hsv.h, 5);
  expect(restored.s).toBeCloseTo(hsv.s, 5);
});

it.each([{ x: NaN, y: Infinity }, { x: -1, y: 0 }, { x: 1, y: 1 }, { x: .7, y: .3 }])("bounds unusual or out-of-display-gamut colors: %j", xy => {
  const hsv = xyToHsv(xy);
  expect(hsv.h).toBeGreaterThanOrEqual(0);
  expect(hsv.h).toBeLessThan(360);
  expect(hsv.s).toBeGreaterThanOrEqual(0);
  expect(hsv.s).toBeLessThanOrEqual(1);
  const result = hsvToXy(hsv);
  expect(result.x).toBeGreaterThan(0);
  expect(result.y).toBeGreaterThan(0);
  expect(result.x + result.y).toBeLessThanOrEqual(1);
});

it("clamps wheel touches to the edge and preserves the hue at white", () => {
  expect(wheelPointToHsv(0, -100, 50, 70)).toEqual({ h: 0, s: 1 });
  expect(wheelPointToHsv(50, 0, 50, 70)).toEqual({ h: 90, s: 1 });
  expect(wheelPointToHsv(0, 0, 50, 70)).toEqual({ h: 70, s: 0 });
  expect(wheelPointToHsv(Infinity, 0, 50, 70)).toEqual({ h: 70, s: 0 });
  expect(wheelPointToHsv(10, 10, 0, 70)).toEqual({ h: 70, s: 0 });
  expect(hsvToRgb({ h: NaN, s: Infinity })).toEqual({ r: 1, g: 1, b: 1 });
  expect(hsvToRgb({ h: 480, s: 5 })).toEqual({ r: 0, g: 1, b: 0 });
});
