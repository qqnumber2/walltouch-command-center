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
import "./moonlit-archive.css";

export function MoonlitArchiveTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const hasLedger = model.living.recipe !== null || model.living.photo !== null;
  return <section
    className="today-composition archive-daybook"
    data-testid="archive-daybook"
    data-composition="archive-daybook"
    data-weather-motion={motion.weatherMotion}
    data-ambient-motion={motion.ambientMotion}
  >
    <header className="archive-hero">
      <div className="archive-masthead"><span>The household archive</span><strong>Today’s daybook</strong></div>
      <HeroClock hero={model.hero} variant="archive" />
      <WeatherScene hero={model.hero} variant="archive" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>

    <main className="archive-content">
      <div className="archive-reading-columns" data-testid="archive-reading-columns">
        <div className="archive-planning-column">
          <AgendaList testId="archive-agenda" className="archive-agenda archive-leaf" schedule={model.schedule} interactions={interactions} variant="archive" />
          {model.signals.headlines.length > 0 && <BriefingPanel testId="archive-briefing" className="archive-briefing archive-leaf" headlines={model.signals.headlines} interactions={interactions} variant="archive" />}
        </div>
        <div className="archive-action-column">
          <TaskList testId="archive-tasks" className="archive-tasks archive-leaf" tasks={model.tasks} interactions={interactions} variant="archive" />
          <PortfolioPanel testId="archive-portfolio" className="archive-portfolio archive-leaf" portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="archive" onOpen={() => interactions.openRoute("robinhood")} />
        </div>
      </div>

      {hasLedger && <div className="archive-ledger" aria-label="Evening ledger">
        <RecipeMoment testId="archive-recipe" className="archive-recipe archive-leaf" recipe={model.living.recipe} variant="archive" interactions={interactions} />
        <PhotoMoment testId="archive-photo" className="archive-photo archive-leaf" photo={model.living.photo} variant="archive" onOpen={() => interactions.openRoute("photos")} />
      </div>}
    </main>

    <HouseStatusStrip
      testId="archive-house-strip"
      className="archive-house-strip archive-leaf"
      items={model.quickControls.items}
      variant="archive"
      onOpenModule={() => interactions.openRoute("home-control")}
      onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }}
    />
  </section>;
}

export const moonlitArchiveTodayComposition = {
  themeId: "moonlit-archive",
  compositionId: "archive-daybook",
  maturity: "authored-v2",
  Component: MoonlitArchiveTodayComposition
} as const satisfies TodayCompositionDefinition;
