import type { JSX } from "react";
import { isConceptTheme, isPurposeTheme, isWorldTheme, type ConceptThemeId, type PurposeThemeId, type VisualThemeId } from "../../../shared/themeContracts";
import { PurposeClock } from "../today/compositions/concepts/PurposeClock";
import { useConceptRuntime } from "../today/compositions/concepts/ConceptRuntimeContext";
import { ConceptClock } from "../today/compositions/concepts/ConceptClock";
import { HeroClock, type TodayModuleVariant } from "../today/modules/TodayModules";
import type { TodayViewModel } from "../today/TodayViewModel";
import "./home-themed-clock.css";

interface ClockIdentity {
  variant: TodayModuleVariant;
  nameplate?: string;
}

// Use the same clock variants and labels as the authored compositions. Only
// their containing chrome adapts to the movable widget's dimensions.
const clockIdentities: Record<Exclude<VisualThemeId, ConceptThemeId>, ClockIdentity> = {
  "open-house": { variant: "gallery" },
  "gallery-two": { variant: "gallery" },
  colorful: { variant: "editorial" },
  techno: { variant: "operations", nameplate: "Neon Forge" },
  "deep-space": { variant: "instrument" },
  "deep-sea": { variant: "observatory", nameplate: "Abyssal Kingdom" },
  fantasy: { variant: "vista" },
  nature: { variant: "sanctuary", nameplate: "Wildheart" },
  "signal-lattice": { variant: "instrument", nameplate: "Signal Lattice" },
  bathysphere: { variant: "porthole", nameplate: "Bathysphere" },
  "moonlit-archive": { variant: "archive", nameplate: "The household archive" },
  "living-canopy": { variant: "canopy", nameplate: "Living Canopy" },
  "living-canopy-cinematic": { variant: "canopy", nameplate: "Living Canopy" },
  "aurora-falls-cinematic": { variant: "canopy", nameplate: "Aurora Falls" }
};

export function HomeThemedClock({ hero, visualTheme }: {
  readonly hero: TodayViewModel["hero"];
  readonly visualTheme: VisualThemeId;
}): JSX.Element {
  if (visualTheme === "velvet" || visualTheme === "nightcap") return <div className="home-themed-clock" data-clock-theme={visualTheme}><HeroClock hero={hero} variant="editorial" /></div>;
  if (visualTheme === "jarvis") return <div className="home-themed-clock" data-clock-theme={visualTheme}><HeroClock hero={hero} variant="instrument" /></div>;
  if (isWorldTheme(visualTheme)) return <div className="home-themed-clock world-widget" data-clock-theme={visualTheme}><HeroClock hero={hero} variant="canopy" /></div>;
  if (isPurposeTheme(visualTheme)) {
    return <HomePurposeClock hero={hero} theme={visualTheme} />;
  }
  if (isConceptTheme(visualTheme)) {
    return <div className="home-themed-clock home-concept-clock" data-clock-theme={visualTheme}>
      <div className="home-concept-clock-scene">
        <div className="home-concept-clock-ink"><ConceptClock hero={hero} theme={visualTheme} /></div>
      </div>
    </div>;
  }
  const identity = clockIdentities[visualTheme];
  return <div className="home-themed-clock" data-clock-theme={visualTheme}>
    <div className={`home-themed-clock-face${visualTheme === "bathysphere" ? " bathysphere-clock-porthole" : ""}`}>
      {identity.nameplate && <p className="home-themed-clock-nameplate">{identity.nameplate}</p>}
      <HeroClock hero={hero} variant={identity.variant} />
    </div>
  </div>;
}

function HomePurposeClock({ hero, theme }: { hero: TodayViewModel["hero"]; theme: PurposeThemeId }): JSX.Element {
  const { now, snapshot } = useConceptRuntime();
  return <div className="home-themed-clock home-purpose-clock" data-clock-theme={theme}><PurposeClock hero={hero} theme={theme} now={now} timeZone={snapshot.today.timeZone} /></div>;
}
