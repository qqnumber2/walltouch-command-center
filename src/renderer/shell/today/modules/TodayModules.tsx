import {
  CalendarDays,
  Check,
  Circle,
  CloudOff,
  House,
  Newspaper,
  Soup
} from "lucide-react";
import { useContext, useState, type JSX, type ReactNode } from "react";
import { Pressable } from "../../../shared/interaction/Pressable";
import { openScheduleEntry, type TodayInteractions } from "../TodayInteractions";
import type { RecipeImageResult } from "../../../../shared/contracts";
import type { CompactState, TodayQuickControl, TodayViewModel } from "../TodayViewModel";
import { allocationSegments } from "../../portfolio/portfolioCharts";
import { HomePortfolioHistory } from "./HomePortfolioHistory";
import "../today-shared.css";
import "./TodayPortfolio.css";
import { WeatherArtwork } from "./WeatherArtwork";
import { HomeTasksWidgetContext } from "../../home/HomeTasksWidgetContext";
import { HomeTasksControls } from "../../home/HomeTasksControls";
import { HomeCalendarWidgetContext } from "../../home/HomeCalendarWidgetContext";
import { HomeCalendarGrid } from "../../home/HomeCalendarGrid";
import { homeCalendarModeLabels, homeCalendarModes, type HomeCalendarMode } from "../../../../shared/homeWidgets";

export type TodayModuleVariant = "gallery" | "editorial" | "illustrated" | "instrument" | "summary-strip" | "month-and-list" | "timeline" | "up-next" | "glass" | "wide-editorial" | "quote-band" | "ruled" | "command-rows" | "filmstrip" | "cells" | "instrument-rail" | "operations" | "observatory" | "porthole" | "vista" | "archive" | "sanctuary" | "canopy";

export interface TodayModuleChrome {
  readonly variant: TodayModuleVariant;
  readonly className?: string;
  readonly testId?: string;
}

export type HeroClockProps = TodayModuleChrome & { readonly hero: TodayViewModel["hero"] };
export type WeatherSceneProps = TodayModuleChrome & { readonly hero: TodayViewModel["hero"]; readonly onChooseLocation: () => void; readonly onOpen?: () => void };
export type AgendaListProps = TodayModuleChrome & { readonly schedule: TodayViewModel["schedule"]; readonly interactions: TodayInteractions; readonly primaryCalendar?: boolean };
export type TaskListProps = TodayModuleChrome & { readonly tasks: TodayViewModel["tasks"]; readonly interactions: TodayInteractions; readonly maxEntries?: number };
export type PortfolioPanelProps = TodayModuleChrome & { readonly portfolio: TodayViewModel["signals"]["portfolio"]; readonly status: TodayViewModel["signals"]["portfolioState"]; readonly onOpen?: () => void };
export type BriefingPanelProps = TodayModuleChrome & { readonly headlines: TodayViewModel["signals"]["headlines"]; readonly interactions: TodayInteractions };
export type PhotoMomentProps = TodayModuleChrome & { readonly photo: TodayViewModel["living"]["photo"]; readonly onOpen: () => void };
export type RecipeMomentProps = TodayModuleChrome & { readonly recipe: TodayViewModel["living"]["recipe"]; readonly interactions: TodayInteractions };
export type HouseStatusStripProps = TodayModuleChrome & { readonly items: TodayViewModel["quickControls"]["items"]; readonly onOpen: (item: TodayQuickControl) => void; readonly onOpenModule?: () => void };

function chrome(moduleName: string, { variant, className }: TodayModuleChrome): string {
  return ["today-module", `today-${moduleName}`, `today-module-${variant}`, className].filter(Boolean).join(" ");
}

function moduleProps(moduleName: string, props: TodayModuleChrome): { className: string; "data-module-variant": TodayModuleVariant; "data-testid"?: string } {
  return {
    className: chrome(moduleName, props),
    "data-module-variant": props.variant,
    ...(props.testId ? { "data-testid": props.testId } : {})
  };
}

function openableModuleProps(moduleName: string, props: TodayModuleChrome): ReturnType<typeof moduleProps> {
  const base = moduleProps(moduleName, props);
  return { ...base, className: `${base.className} today-openable-module` };
}

function ModuleOpenSurface({ label, onOpen, keyboardReachable = false }: { readonly label: string; readonly onOpen: () => void; readonly keyboardReachable?: boolean }): JSX.Element {
  return <Pressable className="today-module-open-surface" aria-label={`Open ${label} widget`} tabIndex={keyboardReachable ? undefined : -1} onClick={onOpen} />;
}

export function CompactStateLine({ state, onAction }: { readonly state: CompactState; readonly onAction: () => void }): JSX.Element {
  return <div className="today-compact-state" data-state-tone={state.tone} aria-live={state.tone === "quiet" ? undefined : "polite"}>
    <span aria-hidden="true" className="today-state-mark" />
    <span>{state.label}{state.ageLabel ? ` · ${state.ageLabel}` : ""}</span>
    {state.action && <Pressable className="today-compact-action" aria-label="Open Settings" onClick={onAction}>Connect</Pressable>}
  </div>;
}

export function HeroClock(props: HeroClockProps): JSX.Element {
  const { hero } = props;
  return <section {...moduleProps("hero-clock", { ...props, testId: props.testId ?? "today-clock" })} aria-label="Current date and time">
    <span className="today-hero-period">{hero.period}</span>
    <time role="timer" aria-label={`Current time, ${hero.time}`}>
      {hero.timeParts.map((part, index) => part.type === "dayPeriod"
        ? <span className="today-clock-day-period" key={index}>{part.value}</span>
        : part.value)}
    </time>
    <p className="today-hero-date">{hero.date}</p>
  </section>;
}

export function WeatherScene(props: WeatherSceneProps): JSX.Element {
  const { hero, onChooseLocation, onOpen } = props;
  const unavailable = hero.temperatureLabel === null;
  return <section {...(onOpen ? openableModuleProps("weather-scene", props) : moduleProps("weather-scene", props))} aria-label={unavailable ? "Weather unavailable" : hero.weatherUpdatedLabel ? "Cached weather" : undefined}>
    {onOpen && <ModuleOpenSurface label="Weather" onOpen={onOpen} keyboardReachable />}
    {unavailable
      ? <div className="today-weather-unavailable"><CloudOff aria-hidden="true" /><span>Weather unavailable</span><Pressable onClick={onChooseLocation}>Choose location</Pressable></div>
      : <>
        <div className="today-weather-condition" role="img" aria-label={`${hero.weatherLabel} weather${hero.weatherIsDay === false ? " at night" : ""}`}><WeatherArtwork label={hero.weatherLabel} isDay={hero.weatherIsDay} /></div>
        <strong className="today-weather-temperature">{hero.temperatureLabel}</strong>
        <span className="today-weather-label">{hero.weatherLabel}</span>
        {hero.rangeLabel && <span className="today-weather-range">{hero.rangeLabel}</span>}
        {(hero.location || hero.weatherUpdatedLabel) && <span className="today-weather-location">{hero.location}
          {hero.weatherUpdatedLabel && <small className="today-weather-freshness">{hero.weatherUpdatedLabel}</small>}
        </span>}
        {hero.forecast.length > 0 && <ul className="today-weather-forecast" aria-label="Upcoming weather forecast">
          {hero.forecast.map(day => <li className="today-forecast-day" key={day.date}>
            <time dateTime={day.date}>{day.dayLabel}</time>
            <span className="today-forecast-art" role="img" aria-label={day.weatherLabel}><WeatherArtwork label={day.weatherLabel} /></span>
            <strong>{day.rangeLabel}</strong>
            {day.precipitationLabel && <small>{day.precipitationLabel}</small>}
          </li>)}
        </ul>}
      </>}
  </section>;
}

function ModuleHeading({ icon, label, openLabel, onOpen }: { readonly icon: ReactNode; readonly label: string; readonly openLabel: string; readonly onOpen: () => void }): JSX.Element {
  return <h2 className="today-module-heading" aria-label={label}><span aria-hidden="true">{icon}</span>{label}<Pressable className="today-module-heading-action" aria-label={`Open ${openLabel}`} onClick={onOpen} /></h2>;
}

function EntryCopy({ title, meta }: { readonly title: string; readonly meta: string }): JSX.Element {
  return <span className="today-entry-copy"><strong>{title}</strong><small>{meta}</small></span>;
}

function CalendarModePicker({ mode, disabled, onChange }: { readonly mode: HomeCalendarMode; readonly disabled: boolean; readonly onChange: (mode: HomeCalendarMode) => void }): JSX.Element {
  return <div className="today-calendar-mode-picker" role="group" aria-label="Home calendar widget shows">
    {homeCalendarModes.map(value => <Pressable key={value} className="today-calendar-mode-option" data-calendar-mode-option={value} aria-pressed={mode === value} disabled={disabled} onClick={() => onChange(value)}>{homeCalendarModeLabels[value]}</Pressable>)}
  </div>;
}

export function AgendaList(props: AgendaListProps): JSX.Element {
  const { schedule, interactions } = props;
  const entries = props.variant === "summary-strip" ? schedule.summary : schedule.entries;
  const calendar = useContext(HomeCalendarWidgetContext);
  if (props.variant === "summary-strip" && !props.primaryCalendar) {
    return <section {...openableModuleProps("agenda-list", props)} aria-label="Now, next, and later">
      <ModuleOpenSurface label="Calendar" onOpen={() => interactions.openRoute("calendar")} keyboardReachable />
      {entries.map((entry) => <Pressable className="today-dense-action" key={`${entry.kind}:${entry.id}`} aria-label={`Open ${entry.kind === "reminder" ? "reminder" : "calendar item"} ${entry.title}`} onClick={() => openScheduleEntry(entry, interactions)}><EntryCopy title={entry.title} meta={entry.meta} /></Pressable>)}
      <CompactStateLine state={schedule.state} onAction={() => interactions.openRoute("settings")} />
    </section>;
  }
  const mode = calendar?.mode ?? "agenda";
  if (props.variant === "summary-strip") {
    return <section {...openableModuleProps("agenda-list", props)} aria-label={mode === "agenda" ? "Now, next, and later" : "Home calendar"} data-home-calendar-mode={mode} data-home-calendar-primary="true">
      <ModuleOpenSurface label="Calendar" onOpen={() => interactions.openRoute("calendar")} keyboardReachable />
      {calendar && <CalendarModePicker mode={mode} disabled={calendar.disabled} onChange={calendar.changeMode} />}
      {mode === "agenda" ? <>
        {entries.map((entry) => <Pressable className="today-dense-action" key={`${entry.kind}:${entry.id}`} aria-label={`Open ${entry.kind === "reminder" ? "reminder" : "calendar item"} ${entry.title}`} onClick={() => openScheduleEntry(entry, interactions)}><EntryCopy title={entry.title} meta={entry.meta} /></Pressable>)}
        <CompactStateLine state={schedule.state} onAction={() => interactions.openRoute("settings")} />
      </> : <HomeCalendarGrid interactions={interactions} />}
    </section>;
  }
  return <section {...openableModuleProps("agenda-list", props)} data-home-calendar-mode={mode}>
    <ModuleOpenSurface label="Calendar" onOpen={() => interactions.openRoute("calendar")} />
    <div className="today-calendar-toolbar">
      <ModuleHeading icon={<CalendarDays />} label={homeCalendarModeLabels[mode]} openLabel="Calendar" onOpen={() => interactions.openRoute("calendar")} />
      {calendar && <CalendarModePicker mode={mode} disabled={calendar.disabled} onChange={calendar.changeMode} />}
    </div>
    {mode === "agenda" ? <>
      <div className="today-dense-rows">
        {entries.map((entry) => <Pressable className="today-dense-action" key={`${entry.kind}:${entry.id}`} aria-label={`Open ${entry.kind === "reminder" ? "reminder" : "calendar item"} ${entry.title}`} onClick={() => openScheduleEntry(entry, interactions)}><EntryCopy title={entry.title} meta={entry.meta} /></Pressable>)}
      </div>
      <CompactStateLine state={schedule.state} onAction={() => interactions.openRoute("settings")} />
    </> : <HomeCalendarGrid interactions={interactions} />}
  </section>;
}

export function TaskList(props: TaskListProps): JSX.Element {
  const { tasks, interactions } = props;
  const widget = useContext(HomeTasksWidgetContext);
  const mode = widget?.mode ?? "tasks";
  if (widget) return <section {...openableModuleProps("task-list", props)} data-home-tasks-mode={mode} data-home-task-controls>
    <HomeTasksControls key={mode} widget={widget} tasks={tasks} interactions={interactions} />
  </section>;
  return <section {...openableModuleProps("task-list", props)} data-home-tasks-mode={mode}>
    <ModuleOpenSurface label="Tasks" onOpen={() => interactions.openRoute("tasks")} />
    <ModuleHeading icon={<Check />} label="Tasks" openLabel="Tasks" onOpen={() => interactions.openRoute("tasks")} />
    <div className="today-dense-rows">
      {tasks.entries.map((entry) => <article className="today-task-row" key={entry.id} data-task-completed={entry.completed || undefined} data-task-important={entry.important || undefined}>
        <Pressable className="today-task-toggle" aria-label={`Mark ${entry.title} ${entry.completed ? "incomplete" : "complete"}`} aria-pressed={entry.completed} onClick={() => interactions.toggleTask(entry.id)}>{entry.completed ? <Check aria-hidden="true" /> : <Circle aria-hidden="true" />}</Pressable>
        <Pressable className="today-dense-action" aria-label={`Open task ${entry.title}`} onClick={() => interactions.selectTaskItem(entry.id)}><EntryCopy title={entry.title} meta={entry.meta} /></Pressable>
      </article>)}
    </div>
    <CompactStateLine state={tasks.state} onAction={() => interactions.openRoute("settings")} />
  </section>;
}

export function PortfolioPanel(props: PortfolioPanelProps): JSX.Element {
  const { portfolio, status, onOpen } = props;
  const [graphSelection, setGraphSelection] = useState<string | null>(null);
  if (!portfolio) return <section {...(onOpen ? openableModuleProps("portfolio-panel", props) : moduleProps("portfolio-panel", props))} data-portfolio-empty="true">
    {onOpen && <ModuleOpenSurface label="Portfolio" onOpen={onOpen} />}
    <div className="today-portfolio-copy" role="status">
      <span>Portfolio</span><p className="today-portfolio-status">{status.label}</p><small>{status.detail}</small>
    </div>
    {onOpen && <Pressable className="today-module-open" aria-label="Open portfolio" onClick={onOpen}>Open</Pressable>}
  </section>;
  const charts = portfolio.charts ?? (portfolio.chart ? [portfolio.chart] : []);
  const chart = charts.find(item => item.symbol === graphSelection) ?? charts[0];
  const chartLabel = chart ? `${chart.symbol} · Stock price · ${chart.range}` : null;
  const allocation = allocationSegments(portfolio.allocation ?? [], 4).segments;
  const allocationLabel = (segment: typeof allocation[number]) => `${segment.label} ${segment.percent < 1 ? "<1" : Math.round(segment.percent)}%`;
  const visual = onOpen ? graphSelection === "allocation" && allocation.length ? "allocation" : chartLabel ? "history" : allocation.length ? "allocation" : undefined : undefined;
  const graphPicker = charts.length + (allocation.length ? 1 : 0) > 1 ? <select className="today-portfolio-graph-picker" aria-label="Home portfolio graph" value={visual === "allocation" ? "allocation" : chart?.symbol} onChange={event => setGraphSelection(event.target.value)}>
    {charts.map(item => <option key={item.symbol} value={item.symbol}>{item.symbol} graph</option>)}
    {allocation.length > 0 && <option value="allocation">Allocation</option>}
  </select> : null;
  return <section {...(onOpen ? openableModuleProps("portfolio-panel", props) : moduleProps("portfolio-panel", props))} data-portfolio-visual={visual}>
    {onOpen && <ModuleOpenSurface label="Portfolio" onOpen={onOpen} />}
    <div className="today-portfolio-copy"><span>Portfolio</span><strong>{portfolio.value}</strong><small>{portfolio.change}</small></div>
    {onOpen && Boolean(portfolio.holdings?.length) && <div className="today-portfolio-holdings" aria-label="Top holdings">{portfolio.holdings!.slice(0, 3).map(holding => <div key={holding.symbol}><strong>{holding.symbol}</strong><span>{holding.value}</span>{holding.dayChange !== "Unavailable" && <small>{holding.dayChange} today</small>}</div>)}</div>}
    {onOpen && <Pressable className="today-module-open" aria-label="Open portfolio" onClick={onOpen}>Charts</Pressable>}
    {visual === "history" && chart && chartLabel && <figure className="today-portfolio-visual">
      <figcaption><div><span>{chartLabel}</span><small>Through {new Intl.DateTimeFormat(portfolio.locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(chart.samples.at(-1)!.at))}</small></div>{graphPicker}</figcaption>
      <HomePortfolioHistory samples={chart.samples} label={chartLabel} currency={portfolio.currency ?? "USD"} locale={portfolio.locale ?? "en-US"} />
    </figure>}
    {visual === "allocation" && <figure className="today-portfolio-visual today-portfolio-allocation">
      <figcaption><div><span>Asset allocation</span>{portfolio.historyNote && <small>{portfolio.historyNote}</small>}</div>{graphPicker}</figcaption>
      <div className="today-portfolio-allocation-bar" role="img" aria-label={`Asset allocation: ${allocation.map(allocationLabel).join(", ")}`}>
        {allocation.map((segment, index) => <span key={segment.label} data-allocation-color={index} style={{ width: `${segment.percent}%` }} />)}
      </div>
      <ul className="today-portfolio-allocation-legend" aria-label="Asset allocation legend">
        {allocation.map((segment, index) => <li key={segment.label}><i aria-hidden="true" data-allocation-color={index} />{allocationLabel(segment)}</li>)}
      </ul>
      <small>Share of positive reported values</small>
    </figure>}
    {onOpen && !visual && portfolio.historyNote && <p className="today-portfolio-history-note">{portfolio.historyNote}</p>}
    <p className="today-portfolio-context">{portfolio.updatedLabel}</p>
  </section>;
}

export function BriefingPanel(props: BriefingPanelProps): JSX.Element {
  const { headlines, interactions } = props;
  return <section {...openableModuleProps("briefing-panel", props)}>
    <ModuleOpenSurface label="News" onOpen={() => interactions.openRoute("news")} />
    <ModuleHeading icon={<Newspaper />} label="Briefing" openLabel="News" onOpen={() => interactions.openRoute("news")} />
    <div className="today-dense-rows">
      {headlines.map((headline) => <Pressable className="today-dense-action" key={headline.id} aria-label={`Open headline ${headline.title}`} onClick={() => interactions.selectHeadline(headline.id)}><EntryCopy title={headline.title} meta={headline.meta} /></Pressable>)}
    </div>
  </section>;
}

export function PhotoMoment(props: PhotoMomentProps): JSX.Element | null {
  const { photo, onOpen } = props;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!photo) return null;
  return <section {...moduleProps("photo-moment", props)}>
    <Pressable className="today-photo-action" aria-label={`Open photo ${photo.title}`} onClick={onOpen}>
      {failedUrl === photo.assetUrl
        ? <strong className="today-photo-unavailable">Open photo frame</strong>
        : <img key={photo.assetUrl} src={photo.assetUrl} alt={photo.title} draggable={false} onError={() => setFailedUrl(photo.assetUrl)} />}
    </Pressable>
  </section>;
}

export function RecipeMoment(props: RecipeMomentProps): JSX.Element | null {
  const { recipe, interactions } = props;
  if (!recipe) return null;
  const selectRecipe = (): void => interactions.selectRecipeItem ? interactions.selectRecipeItem(recipe.id) : interactions.openRoute("recipes");
  return <section {...openableModuleProps("recipe-moment", props)}>
    <ModuleOpenSurface label="Recipes" onOpen={() => interactions.openRoute("recipes")} />
    <ModuleHeading icon={<Soup />} label="Recipe" openLabel="Recipes" onOpen={() => interactions.openRoute("recipes")} />
    {recipe.image?.status === "ready"
      ? <img className="today-recipe-image" data-testid="gallery-recipe-art" src={recipe.image.assetUrl} alt={`${recipe.title} recipe`} />
      : <p className="today-recipe-image-state" aria-live={recipe.image === null ? "polite" : undefined}>{recipeImageStateCopy(recipe.image)}</p>}
    <Pressable className="today-recipe-action" aria-label={`Open recipe ${recipe.title}`} onClick={selectRecipe}><EntryCopy title={recipe.title} meta={`${recipe.summary} · ${recipe.meta}`} /></Pressable>
  </section>;
}

export function recipeImageStateCopy(image: RecipeImageResult | null): string {
  if (!image) return "Finding the first Google image…";
  if (image.status === "missing-key") return "Set up recipe images in Recipes or Settings.";
  if (image.status === "invalid-key") return "The image-search key was rejected. Update it in recipe image setup.";
  if (image.status === "rate-limited") return "Image search allowance or rate limit reached. Check your SerpApi account, then retry.";
  if (image.status === "provider-unavailable") return "Image search is temporarily unavailable. Try again shortly.";
  if (image.status === "image-unavailable") return "The first image is unavailable or too small. Open Recipes to find another.";
  if (image.status === "no-image") return "No Google image was available for this recipe.";
  if (image.status === "error") return "Recipe image is temporarily unavailable.";
  return "";
}

export function HouseStatusStrip(props: HouseStatusStripProps): JSX.Element {
  const { items, onOpen, onOpenModule } = props;
  return <section {...(onOpenModule ? openableModuleProps("house-status-strip", props) : moduleProps("house-status-strip", props))} aria-label="House status">
    {onOpenModule && <ModuleOpenSurface label="Home controls" onOpen={onOpenModule} keyboardReachable />}
    {items.map((item) => <Pressable className="today-house-action" key={item.id} aria-label={quickControlLabel(item)} onClick={() => onOpen(item)}><House aria-hidden="true" /><EntryCopy title={item.title} meta={item.meta} /></Pressable>)}
  </section>;
}

function quickControlLabel(item: TodayQuickControl): string {
  if (item.action.kind === "activate-scene") return `Activate favorite ${item.title}`;
  if (item.action.route === "settings") return "Set up Philips Hue";
  return `Open ${item.title}`;
}
