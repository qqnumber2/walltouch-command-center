import { useLayoutEffect, useRef, type JSX } from "react";
import { attachGalleryGlass } from "./galleryGlass";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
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
import "./open-house.css";
import "./gallery-two.css";

export function GalleryTodayComposition({ model, interactions, motion, variant = "open-house" }: TodayCompositionProps & { variant?: "open-house" | "gallery-two" }): JSX.Element {
  const rootRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => rootRef.current ? attachGalleryGlass(rootRef.current) : undefined, []);
  const hasLivingContent = model.living.recipe !== null || model.living.photo !== null;
  return <section
    ref={rootRef}
    className={`today-composition gallery-dashboard${variant === "gallery-two" ? " gallery-two-dashboard" : ""}`}
    data-testid="gallery-dashboard"
    data-composition={variant === "gallery-two" ? "gallery-two-dashboard" : "gallery-dashboard"}
    data-ambient-motion={motion.ambientMotion}
    data-weather-motion={motion.weatherMotion}
  >
    <span className="gallery-daylight-layer" aria-hidden="true" />
    <header className="gallery-hero" data-testid="gallery-hero">
      <span className="gallery-hero-scrim" data-testid="gallery-hero-scrim" aria-hidden="true" />
      <HeroClock hero={model.hero} variant="gallery" />
      <WeatherScene hero={model.hero} variant="gallery" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <div className="gallery-grid">
      <div className="gallery-reading-column">
        <AgendaList
          testId="gallery-calendar"
          className="gallery-panel gallery-panel-major gallery-calendar"
          schedule={model.schedule}
          interactions={interactions}
          variant="gallery"
        />
        <PortfolioPanel
          testId="gallery-investments"
          className="gallery-panel gallery-panel-major gallery-investments"
          portfolio={model.signals.portfolio}
          status={model.signals.portfolioState}
          variant="glass"
          onOpen={() => interactions.openRoute("robinhood")}
        />
        {model.signals.headlines.length > 0 && <BriefingPanel
          testId="gallery-briefing"
          className="gallery-panel gallery-briefing"
          headlines={model.signals.headlines}
          interactions={interactions}
          variant="gallery"
        />}
      </div>
      <div className="gallery-action-column">
        <TaskList
          testId="gallery-tasks"
          className="gallery-panel gallery-tasks"
          tasks={model.tasks}
          interactions={interactions}
          variant="gallery"
        />
        {hasLivingContent && <div data-testid="gallery-side-stack" className="gallery-side-stack">
          {model.living.recipe && <div className="gallery-panel gallery-recipe-card">
            <RecipeMoment
              testId="gallery-recipe"
              recipe={model.living.recipe}
              variant="gallery"
              interactions={interactions}
            />
          </div>}
          <PhotoMoment
            testId="gallery-photo"
            className="gallery-panel gallery-photo"
            photo={model.living.photo}
            variant="gallery"
            onOpen={() => interactions.openRoute("photos")}
          />
        </div>}
      </div>
    </div>
    <HouseStatusStrip
      testId="gallery-house-strip"
      className="gallery-house-dock"
      items={model.quickControls.items}
      variant="glass"
      onOpenModule={() => interactions.openRoute("home-control")}
      onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute("home-control"); }}
    />
  </section>;
}

export const galleryTodayComposition = {
  themeId: "open-house",
  compositionId: "gallery-dashboard",
  maturity: "authored-v2",
  Component: GalleryTodayComposition
} as const satisfies TodayCompositionDefinition;

export function GalleryTwoTodayComposition(props: TodayCompositionProps): JSX.Element {
  return <GalleryTodayComposition {...props} variant="gallery-two" />;
}

export const galleryTwoTodayComposition = {
  themeId: "gallery-two",
  compositionId: "gallery-two-dashboard",
  maturity: "authored-v2",
  Component: GalleryTwoTodayComposition
} as const satisfies TodayCompositionDefinition;
