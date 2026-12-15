import type { CSSProperties, JSX } from "react";
import starfallEnvironmentUrl from "../../../../assets/themes/deep-space/starfall-environment.webp";
import starfallOrbitUrl from "../../../../assets/themes/deep-space/starfall-orbit-overlay.webp";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { StarfallLightEffects } from "../../../design/StarfallLightEffects";
import {
  AgendaList,
  BriefingPanel,
  HeroClock,
  HouseStatusStrip,
  PhotoMoment,
  PortfolioPanel,
  RecipeMoment,
  TaskList,
  WeatherScene
} from "../../modules/TodayModules";
import "./deep-space.css";

export function StarfallTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const hasBriefing = model.signals.headlines.length > 0;
  const hasLivingContent = hasBriefing || model.living.recipe !== null || model.living.photo !== null;
  return <section
    className="today-composition starfall-command"
    data-testid="starfall-command"
    data-composition="starfall-command"
    data-ambient-motion={motion.ambientMotion}
    data-weather-motion={motion.weatherMotion}
    style={{
      "--starfall-environment": `url(${starfallEnvironmentUrl})`,
      "--starfall-orbit": `url(${starfallOrbitUrl})`
    } as CSSProperties}
  >
    <span className="starfall-orbit-layer" data-testid="starfall-orbit-layer" aria-hidden="true" />
    <StarfallLightEffects animated={motion.ambientMotion === "drift"} />
    <header className="starfall-hero">
      <HeroClock hero={model.hero} variant="instrument" />
      <WeatherScene hero={model.hero} variant="instrument" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <HouseStatusStrip
      testId="starfall-status-rail"
      className="starfall-status-rail"
      items={model.quickControls.items}
      variant="instrument-rail"
      onOpenModule={() => interactions.openRoute("home-control")}
      onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute("home-control"); }}
    />
    <div className="starfall-agenda-band">
      <AgendaList
        testId="starfall-timeline"
        className="starfall-luminous-timeline"
        schedule={model.schedule}
        interactions={interactions}
        variant="timeline"
      />
      <TaskList
        testId="starfall-up-next"
        className="starfall-up-next"
        tasks={model.tasks}
        interactions={interactions}
        variant="up-next"
      />
    </div>
    <PortfolioPanel
      testId="starfall-portfolio"
      className="starfall-portfolio"
      portfolio={model.signals.portfolio}
      status={model.signals.portfolioState}
      variant="quote-band"
      onOpen={() => interactions.openRoute("robinhood")}
    />
    {hasLivingContent && <div className="starfall-briefing-band" data-testid="starfall-briefing-band">
      {hasBriefing && <BriefingPanel
        testId="starfall-briefing"
        className="starfall-command-row starfall-briefing"
        headlines={model.signals.headlines}
        interactions={interactions}
        variant="command-rows"
      />}
      <RecipeMoment
        testId="starfall-recipe"
        className="starfall-command-row starfall-recipe"
        recipe={model.living.recipe}
        variant="command-rows"
        interactions={interactions}
      />
      <PhotoMoment
        testId="starfall-photo"
        className="starfall-command-row starfall-photo"
        photo={model.living.photo}
        variant="command-rows"
        onOpen={() => interactions.openRoute("photos")}
      />
    </div>}
  </section>;
}

export const starfallTodayComposition = {
  themeId: "deep-space",
  compositionId: "starfall-command",
  maturity: "authored-v2",
  Component: StarfallTodayComposition
} as const satisfies TodayCompositionDefinition;
