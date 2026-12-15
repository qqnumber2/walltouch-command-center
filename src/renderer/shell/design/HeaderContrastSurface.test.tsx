import { render, screen } from "@testing-library/react";
import { themeDefinitions } from "./themeDefinitions";
import { HeaderContrastSurface } from "./HeaderContrastSurface";

describe("HeaderContrastSurface", () => {
  it("keeps every status child on one static declared semantic surface", () => {
    const palette = themeDefinitions[0].palettes.day;
    render(<HeaderContrastSurface palette={palette} surfaceRole="surfaceElevated"><time>9:41</time><span>Friday</span><span>Online</span><span>Private apps locked</span></HeaderContrastSurface>);

    const surface = screen.getByTestId("header-contrast-surface");
    expect(surface).toHaveAttribute("data-static-contrast", "true");
    expect(surface).toHaveAttribute("data-contrast-role", "surfaceElevated");
    expect(surface).toHaveStyle({ backgroundColor: palette.surfaceElevated });
    expect(screen.getByTestId("header-contrast-content")).toHaveStyle({
      backgroundColor: palette.surfaceElevated,
      color: palette.surfaceText
    });
    expect(surface).toContainElement(screen.getByText("Friday"));
    expect(surface).toContainElement(screen.getByText("Online"));
    expect(surface).toContainElement(screen.getByText("Private apps locked"));
  });
});
