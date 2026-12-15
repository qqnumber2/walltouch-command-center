import { render } from "@testing-library/react";
import { themeCatalog, visualThemeIdSchema } from "../../../shared/themeContracts";
import { themeManifestSchema } from "../../../shared/themeManifest";
import manifest from "../../assets/themes/manifest.json";
import composition from "../../assets/themes/composition.json";
import { createRuntimeThemeAssetLoader } from "./runtimeThemeAssets";
import { packageForTheme, parseRuntimeThemeComposition } from "./runtimeThemeComposition";
import { ThemeStage } from "./ThemeStage";
import { ThemePreview } from "../settings/ThemePreview";

describe("approved concept theme registration", () => {
  it.each([["solstice", 949, 1658], ["orbital", 948, 1659], ["studio", 986, 1596]] as const)("loads and previews %s without another theme's scenery", async (id, width, height) => {
    expect(visualThemeIdSchema.safeParse(id).success).toBe(true);
    const theme = visualThemeIdSchema.parse(id);
    expect(themeCatalog.find(entry => entry.id === theme)?.collection).toBe("illustrated");
    const loader = createRuntimeThemeAssetLoader({ decode: async (_source, asset) => ({
      width: asset.width, height: asset.height, bytes: asset.decodedBytes, sha256: asset.sha256, image: document.createElement("img")
    }) });
    const handle = await loader.load(theme);
    expect(handle.surfaces.map(surface => surface.id)).toEqual([`${id}-scene-master`]);
    expect(handle.decodedBytes).toBe(width * height * 4);
    const ownedComposition = packageForTheme(parseRuntimeThemeComposition(composition, themeManifestSchema.parse(manifest).assets), theme)!;
    expect(ownedComposition.layers.header).toBeNull();
    expect(ownedComposition.layers.frame).toBeNull();
    const view = render(<ThemeStage visualTheme={theme} composition={ownedComposition} surfaces={handle.surfaces} sceneMotionOwner="content">Home</ThemeStage>);
    expect(view.container.querySelector("[data-decoded-theme-surface]")).toBeNull();
    view.rerender(<ThemeStage visualTheme={theme} composition={ownedComposition} surfaces={handle.surfaces} sceneMotionOwner="stage">Settings</ThemeStage>);
    expect(view.container.querySelector(`[data-decoded-theme-surface='${id}-scene-master']`)).toBeTruthy();
    view.rerender(<ThemePreview visualTheme={theme} colorScheme="day" motionLevel="still" candidate={{ theme, generation: 1, composition: ownedComposition, handle }} />);
    expect(view.getByLabelText(`Theme preview: ${id[0].toUpperCase()}${id.slice(1)}`)).toHaveAttribute("data-preview-status", "ready");
    view.unmount();
    handle.release();
  });
});
