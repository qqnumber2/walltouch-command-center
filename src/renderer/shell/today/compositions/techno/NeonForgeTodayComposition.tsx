import type { CSSProperties, JSX } from "react";
import baseUrl from "../../../../assets/themes/techno/base.webp";
import reactorUrl from "../../../../assets/themes/techno/reactor.webp";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { AgendaList, BriefingPanel, CompactStateLine, HeroClock, HouseStatusStrip, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList, WeatherScene } from "../../modules/TodayModules";
import "./techno.css";

export function NeonForgeTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  return <section className="today-composition forge-operations" data-testid="forge-operations" data-composition="forge-operations" data-weather-motion={motion.weatherMotion} data-ambient-motion={motion.ambientMotion}
    style={{ "--forge-art": `url(${baseUrl})` } as CSSProperties}>
    <div className="forge-atmosphere" aria-hidden="true"><i className="forge-conduit forge-conduit-left" /><i className="forge-conduit forge-conduit-right" /></div>
    <header className="forge-hero">
      <div><p className="forge-eyebrow">Neon Forge <span>/ Today</span></p><HeroClock hero={model.hero} variant="operations" /></div>
      <WeatherScene hero={model.hero} variant="operations" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <div className="forge-reactor-band" data-testid="forge-reactor-band">
      <div className="forge-system-status"><span className="forge-eyebrow">Home systems</span><strong>{model.hero.houseLabel}</strong><span className="forge-connectivity"><i aria-hidden="true" />{model.hero.online ? "Network available" : "Network offline"}</span></div>
      <div className="forge-reactor-art" aria-hidden="true"><img src={reactorUrl} alt="" /><i className="forge-reactor-glow" /></div>
      <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="operations" className="forge-portfolio" onOpen={() => interactions.openRoute("robinhood")} />
    </div>
    <div className="forge-operations-grid">
      <div className="forge-planning-column">
        <AgendaList schedule={model.schedule} interactions={interactions} variant="operations" className="forge-panel forge-agenda" />
        <div className="forge-panel forge-briefing">{model.signals.headlines.length > 0 && <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="operations" />}<CompactStateLine state={model.signals.state} onAction={() => interactions.openRoute("settings")} /></div>
      </div>
      <div className="forge-action-column">
        <TaskList tasks={model.tasks} interactions={interactions} variant="operations" className="forge-panel forge-tasks" />
        {(model.living.recipe || model.living.photo) && <div className="forge-living">
          <RecipeMoment recipe={model.living.recipe} variant="operations" className="forge-panel forge-recipe" interactions={interactions} />
          <PhotoMoment photo={model.living.photo} variant="operations" className="forge-photo" onOpen={() => interactions.openRoute("photos")} />
        </div>}
      </div>
    </div>
    <footer className="forge-house-conduit"><span className="forge-eyebrow">House controls</span><HouseStatusStrip items={model.quickControls.items} variant="operations" onOpenModule={() => interactions.openRoute("home-control")} onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute(item.action.kind === "route" ? item.action.route : "home-control"); }} /></footer>
  </section>;
}

export const neonForgeTodayComposition = { themeId: "techno", compositionId: "forge-operations", maturity: "authored-v2", Component: NeonForgeTodayComposition } as const satisfies TodayCompositionDefinition;
