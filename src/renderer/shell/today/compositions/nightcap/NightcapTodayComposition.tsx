import { useState, type JSX } from "react";
import { Martini, TrendingUp, X } from "lucide-react";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { ClubDiary } from "../concepts/ClubDiary";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { useConceptRuntime } from "../concepts/ConceptRuntimeContext";
import { ConceptLighting, ConceptMedia } from "../concepts/ConceptTodayComposition";
import { StudioHomeBoard } from "../concepts/StudioHomeBoard";
import "./nightcap.css";

function WindowLight(): JSX.Element {
  return <div className="nc-effects" aria-hidden="true">
    <div className="nc-glass">{Array.from({ length: 45 }, (_, i) =>
      <i key={i} style={{ left: `${(i * 37 + 3) % 100}%`, animationDuration: `${3 + (i * 13 % 31) / 6}s`, animationDelay: `-${i * 1.73}s` }} />
    )}</div>
    <div className="nc-river" />
    <div className="nc-lamp" /><div className="nc-lamp nc-right" />
    <div className="nc-glint" />
  </div>;
}

function NightcapTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const [lightsOpen, setLightsOpen] = useState(false);
  const { snapshot } = useConceptRuntime();
  const { hero, signals: { portfolio, portfolioState } } = model;
  const clock = hero.timeParts.filter(part => part.type !== "dayPeriod").map(part => part.value).join("").trim();
  const period = hero.timeParts.find(part => part.type === "dayPeriod")?.value;
  const uv = snapshot.today.weather?.uvIndexMax;
  return <section className="today-composition nightcap-home" data-composition="nightcap-lounge"
    data-ambient-motion={motion.ambientMotion} data-record={motion.mediaMotion}>
    <header className="nc-bar">
      {motion.ambientMotion === "drift" && <WindowLight />}
      <div className="nc-lettering">
        <h1><Martini aria-hidden="true" />Nightcap</h1>
        <time aria-label={hero.time}>{clock}<small>{period}</small></time>
        <div className="nc-date">{hero.date}</div>
      </div>
      <Pressable className="nc-weather" aria-label="Open Weather widget" onClick={interactions.openWeather}>
          <span>{hero.temperatureLabel ?? "Weather"} <em>{hero.temperatureLabel ? hero.weatherLabel : "Choose location"}</em></span>
          <small>{[hero.location, uv != null ? `UV peak ${uv.toFixed(1)}` : null].filter(Boolean).join("  ·  ")}</small>
      </Pressable>
      <Pressable aria-label="House lights" className="nc-sconce nc-left" onClick={() => interactions.openRoute("home-control")}>Lights</Pressable>
      <Pressable aria-label="Lighting presets" aria-expanded={lightsOpen} className="nc-sconce nc-right" onClick={() => setLightsOpen(!lightsOpen)}>Moods</Pressable>
      {lightsOpen && <section className="nc-light" aria-label="Lighting presets">
        <Pressable className="nc-close" aria-label="Close lighting presets" onClick={() => setLightsOpen(false)}><X /></Pressable>
        <ConceptLighting interactions={interactions} />
      </section>}
    </header>
    <section className="nc-music">
      <Pressable className="nc-vinyl" aria-label="The record room" onClick={() => interactions.openRoute("media")}><span /></Pressable>
      <ConceptMedia theme="orbital" interactions={interactions} />
      <div className="nc-links">
        <Pressable onClick={() => interactions.openSpotify?.("search")}>Search</Pressable>
        <Pressable onClick={() => interactions.openRoute("media")}>Recent</Pressable>
        <Pressable onClick={() => interactions.openSpotify?.("library")}>My playlists</Pressable>
      </div>
    </section>
    <ClubDiary model={model} interactions={interactions} />
    <Pressable className="nc-account" aria-label="Open Robinhood portfolio" onClick={() => interactions.openRoute("robinhood")}>
      <span><TrendingUp /> Portfolio</span><strong>{portfolio?.value ?? portfolioState.label}</strong><small>{portfolio?.change}</small>
    </Pressable>
    <div className="nc-pad"><StudioHomeBoard appearance="dark" onOpenBoard={() => interactions.openRoute("board")} /></div>
  </section>;
}

export const nightcapTodayComposition: TodayCompositionDefinition = {
  themeId: "nightcap", compositionId: "nightcap-lounge", maturity: "authored-v2", Component: NightcapTodayComposition
};
