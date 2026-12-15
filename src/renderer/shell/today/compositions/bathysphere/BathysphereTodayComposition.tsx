import type { JSX } from "react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./bathysphere.css";

export function BathysphereTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  return <section className="today-composition bathysphere-console" data-testid="bathysphere-console" data-composition="bathysphere-console" data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}>
    <div className="bathysphere-porthole-gauges" data-testid="bathysphere-porthole-gauges">
      <header className="bathysphere-instruments">
        <div className="bathysphere-clock-porthole"><p className="bathysphere-nameplate">Bathysphere</p><HeroClock hero={model.hero} variant="porthole" /></div>
        <div className="bathysphere-readouts">
      <WeatherScene hero={model.hero} variant="porthole" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
          <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="porthole" onOpen={() => interactions.openRoute("robinhood")} />
        </div>
      </header>
      <HouseStatusStrip className="bathysphere-switchboard" items={model.quickControls.items} variant="porthole" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} />
    </div>
    <div className="bathysphere-logbook">
      <div className="bathysphere-dispatch">
        <AgendaList schedule={model.schedule} interactions={interactions} variant="porthole" />
        {model.signals.headlines.length > 0 && <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="porthole" />}
      </div>
      <div className="bathysphere-cabin">
        <TaskList tasks={model.tasks} interactions={interactions} variant="porthole" />
        {(model.living.recipe || model.living.photo) && <div className="bathysphere-living" data-testid="bathysphere-living">
          <RecipeMoment recipe={model.living.recipe} variant="porthole" interactions={interactions} />
          <PhotoMoment photo={model.living.photo} variant="porthole" onOpen={() => interactions.openRoute("photos")} />
        </div>}
      </div>
    </div>
  </section>;
}

export const bathysphereTodayComposition = {
  themeId: "bathysphere",
  compositionId: "bathysphere-console",
  maturity: "authored-v2",
  Component: BathysphereTodayComposition
} as const satisfies TodayCompositionDefinition;
