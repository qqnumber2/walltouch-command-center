import type { JSX } from "react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./deep-sea.css";

export function AbyssalKingdomTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  return <section className="today-composition abyssal-observatory" data-testid="abyssal-observatory" data-composition="abyssal-observatory" data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}>
    <div className="abyssal-current" data-testid="abyssal-current" aria-hidden="true"><i /><i /><i /></div>
    <header className="abyssal-hero">
      <div className="abyssal-clock-column"><p className="abyssal-overline">Abyssal Kingdom <span> / Today</span></p><HeroClock hero={model.hero} variant="observatory" /></div>
      <WeatherScene hero={model.hero} variant="observatory" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <div className="abyssal-pressure-columns" data-testid="abyssal-pressure-columns">
      <div className="abyssal-pressure-column abyssal-observation-column">
        <AgendaList schedule={model.schedule} interactions={interactions} variant="observatory" />
        <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="observatory" onOpen={() => interactions.openRoute("robinhood")} />
        {model.signals.headlines.length > 0 && <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="observatory" />}
      </div>
      <div className="abyssal-pressure-column abyssal-personal-column">
        <TaskList tasks={model.tasks} interactions={interactions} variant="observatory" />
        {(model.living.recipe || model.living.photo) && <div className="abyssal-living" data-testid="abyssal-living">
          <RecipeMoment recipe={model.living.recipe} variant="observatory" interactions={interactions} />
          <PhotoMoment photo={model.living.photo} variant="observatory" onOpen={() => interactions.openRoute("photos")} />
        </div>}
      </div>
    </div>
    <HouseStatusStrip className="abyssal-house-rail" items={model.quickControls.items} variant="observatory" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} />
  </section>;
}

export const abyssalKingdomTodayComposition = {
  themeId: "deep-sea",
  compositionId: "abyssal-observatory",
  maturity: "authored-v2",
  Component: AbyssalKingdomTodayComposition
} as const satisfies TodayCompositionDefinition;
