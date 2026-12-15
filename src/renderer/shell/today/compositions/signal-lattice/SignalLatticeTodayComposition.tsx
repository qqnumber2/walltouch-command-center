import type { CSSProperties, JSX } from "react";
import baseUrl from "../../../../assets/themes/signal-lattice/base.webp";
import instrumentUrl from "../../../../assets/themes/signal-lattice/instrument-a.webp";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, CompactStateLine, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./signal-lattice.css";

export function SignalLatticeTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  return <section className="today-composition lattice-instrument" data-testid="lattice-instrument" data-composition="lattice-instrument" data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}
    style={{ "--lattice-art": `url(${baseUrl})` } as CSSProperties}>
    <div className="lattice-atmosphere" aria-hidden="true"><i className="lattice-packet" /><i className="lattice-pulse" /></div>
    <header className="lattice-hero">
      <div><p className="lattice-caption">Signal Lattice <span>/ Daily instrument</span></p><HeroClock hero={model.hero} variant="instrument" /></div>
      <WeatherScene hero={model.hero} variant="instrument" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <div className="lattice-node-map" data-testid="lattice-node-map">
      <div className="lattice-node-title"><img className="lattice-ring" src={instrumentUrl} alt="" aria-hidden="true" /><span className="lattice-caption">Home network</span><strong>{model.hero.online ? "Network available" : "Network offline"}</strong></div>
      <HouseStatusStrip items={model.quickControls.items} variant="instrument" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} />
    </div>
    <div className="lattice-routes" data-testid="lattice-routes">
      <AgendaList schedule={model.schedule} interactions={interactions} variant="instrument" className="lattice-agenda" />
      <TaskList tasks={model.tasks} interactions={interactions} variant="instrument" className="lattice-tasks" />
    </div>
    <div className="lattice-signal-ledger" data-testid="lattice-signal-ledger">
      <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="instrument" className="lattice-portfolio" onOpen={() => interactions.openRoute("robinhood")} />
      <div className="lattice-briefing">{model.signals.headlines.length > 0 && <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="instrument" />}<CompactStateLine state={model.signals.state} onAction={() => interactions.openRoute("settings")} /></div>
    </div>
    {(model.living.recipe || model.living.photo) && <div className="lattice-moments" data-testid="lattice-moments" data-has-photo={Boolean(model.living.photo)} data-has-recipe={Boolean(model.living.recipe)}>
      <RecipeMoment recipe={model.living.recipe} variant="instrument" className="lattice-recipe" interactions={interactions} />
      <PhotoMoment photo={model.living.photo} variant="instrument" className="lattice-photo" onOpen={() => interactions.openRoute("photos")} />
    </div>}
  </section>;
}

export const signalLatticeTodayComposition = { themeId: "signal-lattice", compositionId: "lattice-instrument", maturity: "authored-v2", Component: SignalLatticeTodayComposition } as const satisfies TodayCompositionDefinition;
