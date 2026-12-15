import type { JSX } from "react";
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
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import "./fantasy.css";

export function SkykeepTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const hasLiving = model.living.recipe !== null || model.living.photo !== null;
  const hasBriefing = model.signals.headlines.length > 0;
  return <section
    className="today-composition skykeep-briefing"
    data-testid="skykeep-briefing"
    data-composition="skykeep-briefing"
    data-weather-motion={motion.weatherMotion}
    data-ambient-motion={motion.ambientMotion}
  >
    <div className="skykeep-world" aria-hidden="true">
      <span className="skykeep-halo" />
      <span className="skykeep-cloud-layer" data-testid="skykeep-cloud-layer" />
      <span className="skykeep-fall skykeep-fall-a" />
      <span className="skykeep-fall skykeep-fall-b" />
      <span className="skykeep-frame" />
    </div>

    <header className="skykeep-hero">
      <HeroClock hero={model.hero} variant="vista" />
      <WeatherScene hero={model.hero} variant="vista" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>

    <main className="skykeep-content">
      <section className="skykeep-vista" data-testid="skykeep-vista" aria-label="Skykeep outlook">
        <div className="skykeep-vista-title">
          <span>Upper court</span>
          <strong>Household briefing</strong>
        </div>
        <AgendaList testId="skykeep-agenda" className="skykeep-agenda carved-glass" schedule={model.schedule} interactions={interactions} variant="vista" />
      </section>

      <div className="skykeep-briefing-columns" data-testid="skykeep-briefing-columns">
        <TaskList testId="skykeep-tasks" className="skykeep-tasks carved-glass" tasks={model.tasks} interactions={interactions} variant="vista" />
        <div className="skykeep-signal-column">
          <PortfolioPanel testId="skykeep-portfolio" className="skykeep-portfolio carved-glass" portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="vista" onOpen={() => interactions.openRoute("robinhood")} />
          {hasBriefing && <BriefingPanel testId="skykeep-news" className="skykeep-news carved-glass" headlines={model.signals.headlines} interactions={interactions} variant="vista" />}
        </div>
        {hasLiving && <div className="skykeep-living-column">
          <RecipeMoment testId="skykeep-recipe" className="skykeep-recipe carved-glass" recipe={model.living.recipe} variant="vista" interactions={interactions} />
          <PhotoMoment testId="skykeep-photo" className="skykeep-photo carved-glass" photo={model.living.photo} variant="vista" onOpen={() => interactions.openRoute("photos")} />
        </div>}
      </div>
    </main>

    <HouseStatusStrip
      testId="skykeep-house-strip"
      className="skykeep-house-strip carved-glass"
      items={model.quickControls.items}
      variant="vista"
      onOpenModule={() => interactions.openRoute("home-control")}
      onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }}
    />
  </section>;
}

export const skykeepTodayComposition = {
  themeId: "fantasy",
  compositionId: "skykeep-briefing",
  maturity: "authored-v2",
  Component: SkykeepTodayComposition
} as const satisfies TodayCompositionDefinition;
