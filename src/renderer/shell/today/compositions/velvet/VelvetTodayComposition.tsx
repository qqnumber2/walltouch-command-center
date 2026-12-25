import { useState, type JSX } from "react";
import { ChevronRight, Lightbulb, TrendingUp, X } from "lucide-react";
import { Pressable } from "../../../../shared/interaction/Pressable";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { ClubDiary } from "../concepts/ClubDiary";
import { ConceptLighting, ConceptMedia } from "../concepts/ConceptTodayComposition";
import { useConceptRuntime } from "../concepts/ConceptRuntimeContext";
import { StudioHomeBoard } from "../concepts/StudioHomeBoard";
import "./velvet.css";

function StageLights(): JSX.Element {
  return <div className="vh-effects" aria-hidden="true">
    <i className="vh-beam" /><i className="vh-beam vh-beam-right" />
    <i className="vh-haze" /><i className="vh-haze vh-haze-right" />
    <i className="vh-glow" /><i className="vh-spark" />
    <div className="vh-bulbs">{Array.from({ length: 26 }, (_, i) =>
      <i key={i} style={{ animationDelay: `-${(26 - i) * .14}s` }} />
    )}</div>
  </div>;
}

function VelvetTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const [lighting, setLighting] = useState(false);
  const { snapshot } = useConceptRuntime();
  const { hero, signals: { portfolio, portfolioState } } = model;
  const uv = snapshot.today.weather?.uvIndexMax;
  return <section className="today-composition velvet-home" data-composition="velvet-stage">
    {motion.ambientMotion === "drift" && <StageLights />}
    <header className="vh-billing">
      <h1>Velvet Hour</h1>
      <time aria-label={hero.time}>{hero.timeParts.map((part, index) =>
        part.type === "dayPeriod" ? <small key={index}>{part.value}</small> : part.value.trim()
      )}</time>
      <div>{hero.date}</div>
      <Pressable aria-label="Open Weather widget" onClick={interactions.openWeather}>
        {hero.temperatureLabel ? `${hero.temperatureLabel}  ·  ${hero.weatherLabel}` : "Weather"}
        {uv != null && <small>UV {uv.toFixed(1)}</small>}
      </Pressable>
    </header>
    <section className="vh-marquee" aria-label="Music">
      {motion.mediaMotion === "playing" && <div className="vh-meter" aria-hidden="true"><i /><i /><i /><i /><i /></div>}
      <ConceptMedia theme="orbital" interactions={interactions} />
      <div className="vh-library">
        <Pressable onClick={() => interactions.openSpotify?.("search")}>Search</Pressable>
        <Pressable onClick={() => interactions.openRoute("media")}>Recent</Pressable>
        <Pressable onClick={() => interactions.openSpotify?.("library")}>My playlists</Pressable>
      </div>
    </section>
    <ClubDiary model={model} interactions={interactions} />
    <Pressable className="vh-lamp" aria-label="Lighting presets" aria-expanded={lighting} onClick={() => setLighting(!lighting)}>
      <span><Lightbulb />Lights</span>
    </Pressable>
    {lighting && <section className="nc-light vh-light-panel" aria-label="House lights">
      <div>
        <Pressable onClick={() => interactions.openRoute("home-control")}>House lights <ChevronRight /></Pressable>
        <Pressable aria-label="Close lighting presets" onClick={() => setLighting(false)}><X /></Pressable>
      </div>
      <ConceptLighting interactions={interactions} />
    </section>}
    <Pressable className="vh-chips" aria-label="Open Robinhood portfolio" onClick={() => interactions.openRoute("robinhood")}>
      <span><TrendingUp /> Portfolio</span>
      <strong>{portfolio?.value ?? portfolioState.label}</strong>
      <small>{portfolio?.change}</small>
    </Pressable>
    <div className="nc-pad vh-folio"><StudioHomeBoard appearance="dark" onOpenBoard={() => interactions.openRoute("board")} /></div>
  </section>;
}

export const velvetTodayComposition: TodayCompositionDefinition = {
  themeId: "velvet", compositionId: "velvet-stage", maturity: "authored-v2", Component: VelvetTodayComposition
};
