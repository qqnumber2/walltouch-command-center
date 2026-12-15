import { MoonStar } from "lucide-react";
import type { SmartHomeSnapshot } from "../../../shared/contracts";
import { xyToCss } from "./lightColor";

// Display approximation of white warmth, interpolated across Hue's supported range.
function whiteCss(mirek: number): string {
  const warmth = Math.max(0, Math.min(1, (mirek - 153) / (500 - 153)));
  return `rgb(${Math.round(225 + 30 * warmth)} ${Math.round(239 - 62 * warmth)} ${Math.round(255 - 141 * warmth)})`;
}

export function HueScenePreview({ scene }: { scene: SmartHomeSnapshot["scenes"][number] }) {
  const colors = (scene.palette ?? []).map(color => "xy" in color ? xyToCss(color.xy) : whiteCss(color.mirek));
  if (!colors.length) return <span className="home-scene-preview home-scene-preview-empty" title="Color preview unavailable" aria-hidden="true"><MoonStar /></span>;
  const stops = colors.length === 1 ? [colors[0], colors[0]] : colors;
  return <span className="home-scene-preview" role="img" aria-label={`${scene.name} color preview`}
    style={{ backgroundImage: `radial-gradient(ellipse at 25% 10%, #ffffff40, transparent 65%), linear-gradient(125deg, ${stops.join(", ")})` }} />;
}
