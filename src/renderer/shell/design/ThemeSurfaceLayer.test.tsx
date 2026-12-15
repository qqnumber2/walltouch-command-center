import { render } from "@testing-library/react";
import { ThemeSurfaceLayer } from "./ThemeSurfaceLayer";
import type { ThemeAssetSurface } from "./themeAssetLoader";

describe("ThemeSurfaceLayer", () => {
  it("mounts retained decoded surfaces by identity and exposes qualification markers only when requested", () => {
    const image = document.createElement("img");
    const surfaces: readonly ThemeAssetSurface[] = [{
      id: "gallery-base", role: "basePlate", sha256: "a".repeat(64), width: 1440, height: 2560, kind: "image", image
    }];
    const { container, rerender } = render(<ThemeSurfaceLayer surfaces={surfaces} role="basePlate" qualificationDiagnosticsEnabled />);

    expect(container.querySelector("img")).toBe(image);
    expect(container.querySelector('[data-theme-surface-owner="stage"]')).toHaveAttribute("data-theme-asset-sha256", "a".repeat(64));

    rerender(<ThemeSurfaceLayer surfaces={surfaces} role="basePlate" qualificationDiagnosticsEnabled={false} />);
    expect(container.querySelector("[data-theme-surface-owner]")).not.toBeInTheDocument();
  });

  it("never creates a second image or URL for a retained surface", () => {
    const image = document.createElement("img");
    const clone = vi.spyOn(image, "cloneNode");
    render(<ThemeSurfaceLayer surfaces={[{ id: "gallery-base", role: "basePlate", sha256: "b".repeat(64), width: 1, height: 1, kind: "image", image }]} role="basePlate" />);
    expect(clone).not.toHaveBeenCalled();
  });
});
