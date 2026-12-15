import type { JSX } from "react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./living-canopy.css";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { ConceptLighting, ConceptMedia, ConceptWeather } from "../concepts/ConceptTodayComposition";
import { StudioHomeBoard } from "../concepts/StudioHomeBoard";

export function LivingCanopyTodayComposition({ model, interactions, motion, cinematic = false, identity }: TodayCompositionProps & { cinematic?: boolean; identity?: "aurora-falls" }): JSX.Element {
  const hasBriefing = model.signals.headlines.length > 0;
  const hasLiving = model.living.recipe !== null || model.living.photo !== null;
  const compositionId = identity === "aurora-falls" ? "aurora-falls-atrium" : cinematic ? "canopy-cinematic-atrium" : "canopy-atrium";
  const themeTitle = identity === "aurora-falls" ? "Aurora Falls" : cinematic ? "Living Canopy Cinematic" : "Living Canopy";
  const reference = identity !== "aurora-falls";
  const content = <>
    <header className="canopy-hero">
      <span className="canopy-eyebrow">{themeTitle}</span>
      <HeroClock hero={model.hero} variant="canopy" />
      {reference ? <ConceptWeather hero={model.hero} interactions={interactions} /> : <WeatherScene hero={model.hero} variant="canopy" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />}
    </header>
    <div className="canopy-household-ribbons" data-testid="canopy-household-ribbons">
      <HouseStatusStrip className="canopy-house" items={model.quickControls.items} variant="canopy" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} />
      <AgendaList primaryCalendar className="canopy-agenda" schedule={model.schedule} interactions={interactions} variant="summary-strip" />
    </div>
    <div className="canopy-day-columns">
      <TaskList className="canopy-paper canopy-tasks" tasks={model.tasks} interactions={interactions} variant="canopy" />
      {hasBriefing ? <BriefingPanel className="canopy-paper canopy-briefing" headlines={model.signals.headlines} interactions={interactions} variant="canopy" /> : reference && <section className="canopy-paper canopy-briefing"><h2>Morning briefing</h2><p>Your headlines will appear here.</p><Pressable onClick={() => interactions.openRoute("news")}>Open briefing</Pressable></section>}
    </div>
    <PortfolioPanel className="canopy-paper canopy-portfolio canopy-portfolio-ribbon" portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="canopy" onOpen={() => interactions.openRoute("robinhood")} />
    {(hasLiving || reference) && <div className="canopy-living-band">
      {model.living.recipe ? <RecipeMoment className="canopy-paper canopy-recipe" recipe={model.living.recipe} variant="canopy" interactions={interactions} /> : reference && <Pressable className="canopy-paper canopy-empty" onClick={() => interactions.openRoute("recipes")}><span>Recipe for tonight</span><strong>Choose something delicious</strong><span>Open recipes →</span></Pressable>}
      {model.living.photo ? <PhotoMoment className="canopy-paper canopy-photo" photo={model.living.photo} variant="canopy" onOpen={() => interactions.openRoute("photos")} /> : reference && <Pressable className="canopy-paper canopy-empty" onClick={() => interactions.openRoute("photos")}><span>Family photos</span><strong>Your favorite moments</strong><span>Choose photos →</span></Pressable>}
    </div>}
    </>;
  return <section className={`today-composition canopy-atrium${reference ? " canopy-reference" : ""}`} data-testid={compositionId} data-composition={compositionId} data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}>
    {reference ? <><div className="canopy-reference-frame">{content}<a className="canopy-more-link" href="#canopy-more">Music, lighting & drawing ↓</a></div><section className="canopy-more" id="canopy-more" aria-label="More Home widgets">
      <section className="canopy-paper"><h2>Set the mood</h2><ConceptLighting interactions={interactions} /></section>
      <section className="canopy-paper canopy-music"><h2>Spotify</h2><div className="canopy-music-links"><Pressable onClick={() => interactions.openSpotify?.("search")}>Search</Pressable><Pressable onClick={() => interactions.openRoute("media")}>Recent choices</Pressable><Pressable onClick={() => interactions.openSpotify?.("library")}>Your playlists</Pressable></div><ConceptMedia theme="orbital" referenceInstrument="stillwater" interactions={interactions} /></section>
      <section className="canopy-paper canopy-drawing"><h2>A little room to create</h2><StudioHomeBoard onOpenBoard={() => interactions.openRoute("board")} /></section>
    </section></> : content}
  </section>;
}

export const livingCanopyTodayComposition = { themeId: "living-canopy", compositionId: "canopy-atrium", maturity: "authored-v2", Component: LivingCanopyTodayComposition } as const satisfies TodayCompositionDefinition;

function LivingCanopyCinematicTodayComposition(props: TodayCompositionProps): JSX.Element {
  return <LivingCanopyTodayComposition {...props} cinematic />;
}

export const livingCanopyCinematicTodayComposition = { themeId: "living-canopy-cinematic", compositionId: "canopy-cinematic-atrium", maturity: "authored-v2", Component: LivingCanopyCinematicTodayComposition } as const satisfies TodayCompositionDefinition;

function AuroraFallsTodayComposition(props: TodayCompositionProps): JSX.Element {
  return <LivingCanopyTodayComposition {...props} cinematic identity="aurora-falls" />;
}

export const auroraFallsTodayComposition = { themeId: "aurora-falls-cinematic", compositionId: "aurora-falls-atrium", maturity: "authored-v2", Component: AuroraFallsTodayComposition } as const satisfies TodayCompositionDefinition;
