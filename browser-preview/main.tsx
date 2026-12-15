import { createRoot } from "react-dom/client";
import { App } from "../src/renderer/shell/App";
import { todayProofSnapshot } from "../src/renderer/shell/today/TodayProofFixture";
import { applicationCatalog } from "../src/shared/applications";
import { wallTouchSnapshotSchema } from "../src/shared/contracts";
import { visualThemeIdSchema } from "../src/shared/themeContracts";
import { themeManifestSchema } from "../src/shared/themeManifest";
import manifestJson from "../src/renderer/assets/themes/manifest.json";
import compositionJson from "../src/renderer/assets/themes/composition.json";
import { createRuntimeThemeAssetLoader, installedRuntimeThemeIds } from "../src/renderer/shell/design/runtimeThemeAssets";
import { parseRuntimeThemeComposition } from "../src/renderer/shell/design/runtimeThemeComposition";
import "../src/renderer/shell/styles.css";
import "../src/renderer/shell/native-scrolling.css";
import "./preview.css";

const manifest = themeManifestSchema.parse(manifestJson);
const previewParams = new URLSearchParams(window.location.search);
const previewTheme = visualThemeIdSchema.safeParse(previewParams.get("theme"));
const snapshot = wallTouchSnapshotSchema.parse({
  ...todayProofSnapshot,
  settings: { ...todayProofSnapshot.settings, visualTheme: previewTheme.success ? previewTheme.data : "voltage", colorScheme: previewParams.get("scheme") === "day" ? "day" : "night", motionLevel: "still" },
  today: { ...todayProofSnapshot.today, photo: null },
  applications: { applications: applicationCatalog.map(item => ({ ...item })) }
});

createRoot(document.getElementById("root")!).render(<>
  <App browserSnapshot={snapshot} themeAssetLoader={createRuntimeThemeAssetLoader({ manifest })}
    runtimeThemeComposition={parseRuntimeThemeComposition(compositionJson, manifest.assets)} installedRuntimeThemes={installedRuntimeThemeIds} />
  <div className="browser-preview-indicator" title="Current source renderer with sample data. No installed profile or Windows services are connected.">Browser preview · Sample data</div>
</>);
