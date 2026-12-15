import type { CSSProperties, JSX } from "react";
import prismEnvironmentUrl from "../../../../assets/themes/colorful/daybook-environment.webp";
import { Pressable } from "../../../../shared/interaction/Pressable";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { openScheduleEntry } from "../../TodayInteractions";
import { PrismLightEffects } from "../../../design/PrismLightEffects";
import {
  AgendaList,
  BriefingPanel,
  CompactStateLine,
  HeroClock,
  HouseStatusStrip,
  PortfolioPanel,
  RecipeMoment,
  TaskList,
  WeatherScene
} from "../../modules/TodayModules";
import "./colorful.css";

const horizonLabels = ["Now", "Next", "Later"] as const;
const horizonKeys = ["now", "next", "later"] as const;
const filmstripFrames = [0, 1, 2, 3] as const;

function PrismHorizon({ model, interactions }: Pick<TodayCompositionProps, "model" | "interactions">): JSX.Element {
  return <section className="prism-horizon" data-testid="prism-now-next-later" aria-label="Now, next, and later">
    {horizonLabels.map((label, index) => {
      const entry = model.schedule.horizon[horizonKeys[index]!];
      return <article className={`prism-horizon-cell prism-horizon-cell-${label.toLocaleLowerCase()}`} key={label}>
        <span className="prism-horizon-label">{label}</span>
        {entry
          ? <Pressable className="prism-horizon-action" aria-label={`Open ${entry.kind === "reminder" ? "reminder" : "calendar item"} ${entry.title}`} onClick={() => openScheduleEntry(entry, interactions)}>
            <span className="today-entry-copy"><strong>{entry.title}</strong><small>{entry.meta}</small></span>
          </Pressable>
          : <span className="prism-horizon-empty">No item scheduled</span>}
        {index === 2 && <CompactStateLine state={model.schedule.state} onAction={() => interactions.openRoute("settings")} />}
      </article>;
    })}
  </section>;
}

function PrismPhotoFilmstrip({ model, interactions }: Pick<TodayCompositionProps, "model" | "interactions">): JSX.Element | null {
  const photo = model.living.photo;
  if (!photo) return null;
  return <section
    className="today-module today-photo-moment today-module-filmstrip prism-photo-filmstrip"
    data-testid="prism-photo-filmstrip"
    data-module-variant="filmstrip"
  >
    <Pressable className="prism-filmstrip-action" aria-label={`Open Photos for ${photo.title}`} onClick={() => interactions.openRoute("photos")}>
      <span className="prism-filmstrip-frames" aria-hidden="true">
        {filmstripFrames.map((frame) => <span className="prism-filmstrip-frame" data-testid="prism-photo-frame" key={frame}>
          <img src={photo.assetUrl} alt="" />
        </span>)}
      </span>
    </Pressable>
  </section>;
}

function PrismCalendar({ model, interactions }: Pick<TodayCompositionProps, "model" | "interactions">): JSX.Element {
  const month = model.calendarMonth;
  return <section className="prism-daybook-section prism-calendar" data-testid="prism-calendar" data-module-variant="month-and-list">
    <Pressable className="prism-mini-month" aria-label={`Open calendar, ${month.label}`} onClick={() => interactions.openRoute("calendar")}>
      <strong className="prism-month-label">{month.label}</strong>
      <span className="prism-month-grid">
        {month.weekdays.map((weekday, index) => <span className="prism-month-weekday" aria-hidden="true" key={index}>{weekday}</span>)}
        {month.days.map((day) => <time
          className="prism-month-day"
          key={day.date}
          dateTime={day.date}
          aria-current={day.isToday ? "date" : undefined}
          data-outside-month={!day.inMonth || undefined}
        >{day.label}</time>)}
      </span>
    </Pressable>
    <AgendaList className="prism-calendar-agenda" schedule={model.schedule} interactions={interactions} variant="month-and-list" />
  </section>;
}

export function PrismTodayComposition({ model, interactions, motion }: TodayCompositionProps): JSX.Element {
  return <section
    className="today-composition prism-daybook"
    data-testid="prism-daybook"
    data-composition="prism-daybook"
    data-ambient-motion={motion.ambientMotion}
    data-weather-motion={motion.weatherMotion}
    style={{ "--prism-environment": `url(${prismEnvironmentUrl})` } as CSSProperties}
  >
    <span className="prism-color-layer" aria-hidden="true" />
    <PrismLightEffects animated={motion.ambientMotion === "drift"} />
    <header className="prism-hero" data-testid="prism-hero">
      <HeroClock hero={model.hero} variant="editorial" />
      <WeatherScene hero={model.hero} variant="illustrated" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />
    </header>
    <PrismHorizon model={model} interactions={interactions} />
    <main className="prism-daybook-body" data-testid="prism-daybook-body">
      <PrismCalendar model={model} interactions={interactions} />
      <TaskList testId="prism-tasks" className="prism-daybook-section prism-tasks" tasks={model.tasks} interactions={interactions} variant="editorial" />
      {model.signals.headlines.length > 0 && <BriefingPanel testId="prism-news-brief" className="prism-daybook-section prism-news" headlines={model.signals.headlines} interactions={interactions} variant="ruled" />}
      <RecipeMoment testId="prism-recipe" className="prism-daybook-section prism-recipe" recipe={model.living.recipe} variant="ruled" interactions={interactions} />
    </main>
    <PortfolioPanel
      testId="prism-investments"
      className="prism-investments"
      portfolio={model.signals.portfolio}
      status={model.signals.portfolioState}
      variant="wide-editorial"
      onOpen={() => interactions.openRoute("robinhood")}
    />
    <PrismPhotoFilmstrip model={model} interactions={interactions} />
    <HouseStatusStrip
      testId="prism-house-cells"
      className="prism-house-cells"
      items={model.quickControls.items}
      variant="cells"
      onOpenModule={() => interactions.openRoute("home-control")}
      onOpen={(item) => { if (interactions.selectQuickControl) interactions.selectQuickControl(item.id); else interactions.openRoute("home-control"); }}
    />
  </section>;
}

export const prismTodayComposition = {
  themeId: "colorful",
  compositionId: "prism-daybook",
  maturity: "authored-v2",
  Component: PrismTodayComposition
} as const satisfies TodayCompositionDefinition;
