import type { JSX } from "react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./nature.css";

export function WildheartTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  const hasBriefing = model.signals.headlines.length > 0;
  const hasLiving = hasBriefing || model.living.recipe !== null || model.living.photo !== null;
  return <section className="today-composition wildheart-sanctuary" data-testid="wildheart-sanctuary" data-composition="wildheart-sanctuary" data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}>
    <header className="wildheart-hero">
      <div className="wildheart-atmosphere" aria-hidden="true"><span className="wildheart-mist" data-ambient-art aria-hidden="true" /></div>
      <div><span className="wildheart-eyebrow">Wildheart · daily sanctuary</span><HeroClock hero={model.hero} variant="sanctuary" /></div>
      <WeatherScene hero={model.hero} variant="sanctuary" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <div className="wildheart-clearings" data-testid="wildheart-clearings">
      <div className="wildheart-day-path">
        <AgendaList className="wildheart-glass wildheart-agenda" schedule={model.schedule} interactions={interactions} variant="sanctuary" />
        <PortfolioPanel className="wildheart-glass wildheart-portfolio" portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="sanctuary" onOpen={() => interactions.openRoute("robinhood")} />
      </div>
      <TaskList className="wildheart-glass wildheart-tasks" tasks={model.tasks} interactions={interactions} variant="sanctuary" />
    </div>
    {hasLiving && <div className="wildheart-living">
      {hasBriefing && <BriefingPanel className="wildheart-glass wildheart-briefing" headlines={model.signals.headlines} interactions={interactions} variant="sanctuary" />}
      {(model.living.recipe || model.living.photo) && <div className="wildheart-moments">
        <RecipeMoment className="wildheart-glass wildheart-recipe" recipe={model.living.recipe} variant="sanctuary" interactions={interactions} />
        <PhotoMoment className="wildheart-glass wildheart-photo" photo={model.living.photo} variant="sanctuary" onOpen={() => interactions.openRoute("photos")} />
      </div>}
    </div>}
    <HouseStatusStrip className="wildheart-house" items={model.quickControls.items} variant="sanctuary" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} />
  </section>;
}

export const wildheartTodayComposition = { themeId: "nature", compositionId: "wildheart-sanctuary", maturity: "authored-v2", Component: WildheartTodayComposition } as const satisfies TodayCompositionDefinition;
