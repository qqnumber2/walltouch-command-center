import { dockLayoutForScale } from "./layout";

describe("shared dock geometry", () => {
  it.each([
    { scale: 1, dock: 112, separation: 12, safeArea: 124 },
    { scale: 1.5, dock: 80, separation: 8, safeArea: 88 }
  ])("keeps the shell safe area aligned with the main dock at $scale scaling", ({ scale, dock, separation, safeArea }) => {
    expect(dockLayoutForScale(scale)).toEqual({ dockHeightCss: dock, separationCss: separation, safeAreaCss: safeArea });
  });

  it("fails closed to 100 percent geometry for an invalid scale", () => {
    expect(dockLayoutForScale(0)).toEqual({ dockHeightCss: 112, separationCss: 12, safeAreaCss: 124 });
  });
});
