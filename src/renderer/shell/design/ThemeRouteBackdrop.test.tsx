import { render } from "@testing-library/react";
import { visualThemeIds } from "../../../shared/themeContracts";
import { ThemeStage } from "./ThemeStage";

describe("shared route artwork", () => {
  it.each(visualThemeIds)("shows %s artwork even before decoded Home surfaces are ready", (visualTheme) => {
    const view = render(<ThemeStage visualTheme={visualTheme} routeBackdrop motionLevel="cinematic">Apps</ThemeStage>);
    const image = view.container.querySelector<HTMLImageElement>(".theme-route-backdrop img");
    expect(image).toHaveAttribute("alt", "");
    expect(image?.src).toContain(`/themes/${visualTheme}/`);
    expect(view.container.querySelector("video, [data-scene-runtime]")).toBeNull();
  });
  it("switches artwork with the theme and respects forced colors and Home ownership", () => {
    const view = render(<ThemeStage visualTheme="stillwater" routeBackdrop>Apps</ThemeStage>);
    view.rerender(<ThemeStage visualTheme="jarvis" routeBackdrop>Apps</ThemeStage>);
    expect(view.container.querySelector(".theme-route-backdrop img")).toHaveAttribute("src", expect.stringContaining("/jarvis/"));
    view.rerender(<ThemeStage visualTheme="jarvis" routeBackdrop forcedColors>Apps</ThemeStage>);
    expect(view.container.querySelector(".theme-route-backdrop")).toBeNull();
    view.rerender(<ThemeStage visualTheme="jarvis" sceneMotionOwner="content">Home</ThemeStage>);
    expect(view.container.querySelector(".theme-route-backdrop")).toBeNull();
  });
});
