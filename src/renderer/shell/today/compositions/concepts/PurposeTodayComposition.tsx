import type { JSX } from "react";
import { Leaf, Zap } from "lucide-react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { ConceptWeather } from "./ConceptTodayComposition";
import { useConceptRuntime } from "./ConceptRuntimeContext";
import { PurposeClock, type PurposeThemeId } from "./PurposeClock";
import { CinematicThemeBackground } from "../../../design/CinematicThemeBackground";
import "./purpose-themes.css";
import { VoltageReferenceBody } from "./VoltageReferenceBody";
import { StillwaterReferenceBody } from "./StillwaterReferenceBody";
import { PlayhouseReferenceBody } from "./PlayhouseReferenceBody";
import "./reference-fidelity.css";

const sceneUrls = {
  voltage: new URL("../../../../assets/themes/voltage/scene-master.webp", import.meta.url).href,
  stillwater: new URL("../../../../assets/themes/stillwater/scene-master.webp", import.meta.url).href,
  playhouse: new URL("../../../../assets/themes/playhouse/scene-master.webp", import.meta.url).href
};
const compositionIds = { voltage: "voltage-penthouse", stillwater: "stillwater-retreat", playhouse: "playhouse-family" } as const;
const bodies = { voltage: VoltageReferenceBody, stillwater: StillwaterReferenceBody, playhouse: PlayhouseReferenceBody };

function PurposeComposition({ theme, model, interactions, motion }: TodayCompositionProps & { theme: PurposeThemeId }): JSX.Element {
  const { now, snapshot, cinematicMotionAllowed, cinematicFixedPhaseMs } = useConceptRuntime();
  const Body = bodies[theme];
  return <section className={`today-composition concept-theme purpose-theme purpose-${theme}`} data-purpose-theme={theme} data-concept-theme={theme}
    data-testid={`${theme}-home`} data-composition={compositionIds[theme]} data-ambient-motion={motion.ambientMotion}>
    {snapshot.settings.motionLevel === "cinematic"
      ? <div className="concept-scene concept-cinematic-scene purpose-scene"><CinematicThemeBackground themeId={theme} animated={cinematicMotionAllowed ?? motion.ambientMotion !== "static"} fixedPhaseMs={cinematicFixedPhaseMs} /></div>
      : <img className="concept-scene purpose-scene" src={sceneUrls[theme]} alt="" draggable={false} />}
    <header className="purpose-brand">{theme === "voltage" ? <Zap /> : theme === "stillwater" ? <Leaf /> : null}<div><strong>{theme.toUpperCase()}</strong><small>WallTouch</small></div></header>
    <div className="purpose-clock-slot" data-purpose-widget="clock"><PurposeClock hero={model.hero} theme={theme} now={now} timeZone={snapshot.today.timeZone} /></div>
    <ConceptWeather hero={model.hero} interactions={interactions} />
    <Body model={model} interactions={interactions} motion={motion} />
  </section>;
}

export const voltageTodayComposition: TodayCompositionDefinition = { themeId: "voltage", compositionId: "voltage-penthouse", maturity: "authored-v2", Component: props => <PurposeComposition theme="voltage" {...props} /> };
export const stillwaterTodayComposition: TodayCompositionDefinition = { themeId: "stillwater", compositionId: "stillwater-retreat", maturity: "authored-v2", Component: props => <PurposeComposition theme="stillwater" {...props} /> };
export const playhouseTodayComposition: TodayCompositionDefinition = { themeId: "playhouse", compositionId: "playhouse-family", maturity: "authored-v2", Component: props => <PurposeComposition theme="playhouse" {...props} /> };
