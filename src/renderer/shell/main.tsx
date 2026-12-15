import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installWindowWakeGuard } from "../shared/interaction/WakeGuard";
import manifestJson from "../assets/themes/manifest.json";
import compositionJson from "../assets/themes/composition.json";
import { themeManifestSchema } from "../../shared/themeManifest";
import { createRuntimeThemeAssetLoader, installedRuntimeThemeIds } from "./design/runtimeThemeAssets";
import { parseRuntimeThemeComposition } from "./design/runtimeThemeComposition";
import "./styles.css";
import "./native-scrolling.css";

if (window.wallTouch) installWindowWakeGuard(window.wallTouch);
const runtimeManifest = themeManifestSchema.parse(manifestJson);
const runtimeComposition = parseRuntimeThemeComposition(compositionJson, runtimeManifest.assets);
const runtimeThemeAssetLoader = createRuntimeThemeAssetLoader({ manifest: runtimeManifest });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App themeAssetLoader={runtimeThemeAssetLoader} runtimeThemeComposition={runtimeComposition} installedRuntimeThemes={installedRuntimeThemeIds} />
  </StrictMode>
);
