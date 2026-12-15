import { useState, type JSX, type ReactNode } from "react";
import { ArrowDown, ArrowRight, Image, Plus, Search, Sparkles } from "lucide-react";
import { worldThemeIds, type WorldThemeId } from "../../../../../shared/themeContracts";
import type { HomeCalendarMode } from "../../../../../shared/homeWidgets";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { HomeCalendarWidgetProvider } from "../../../home/HomeCalendarWidgetContext";
import { zonedDateKey } from "../../../information/calendarGrid";
import { HomeCalendarGrid } from "../../../home/HomeCalendarGrid";
import { AgendaList, BriefingPanel, HeroClock, PhotoMoment, PortfolioPanel, RecipeMoment, TaskList } from "../../modules/TodayModules";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { useConceptRuntime } from "../concepts/ConceptRuntimeContext";
import { ConceptLighting, ConceptMedia, ConceptWeather } from "../concepts/ConceptTodayComposition";
import { StudioHomeBoard } from "../concepts/StudioHomeBoard";
import "./world-themes.css";

type Widget = "clock" | "weather" | "house" | "calendar" | "tasks" | "spotify" | "portfolio" | "board" | "photos" | "news" | "recipes" | "ai" | "queue";
const featured: Record<WorldThemeId, readonly Widget[]> = {
  regatta: ["calendar", "weather", "clock", "tasks", "spotify"],
  rainwild: ["weather", "house", "clock", "photos", "tasks"],
  edition: ["news", "portfolio", "calendar", "clock", "weather", "photos"],
  spellbound: ["weather", "clock", "calendar", "tasks", "ai"],
  mixtape: ["spotify", "queue", "clock", "weather", "house", "tasks"],
  patchwork: ["clock", "tasks", "board", "weather", "recipes"]
};
const essentials: readonly Widget[] = ["clock", "weather", "house", "spotify", "calendar", "tasks", "portfolio", "board"];
const sceneUrls: Record<WorldThemeId, string> = {
  regatta: new URL("../../../../assets/themes/regatta/scene-master.webp", import.meta.url).href,
  rainwild: new URL("../../../../assets/themes/rainwild/scene-master.webp", import.meta.url).href,
  edition: new URL("../../../../assets/themes/edition/scene-master.webp", import.meta.url).href,
  spellbound: new URL("../../../../assets/themes/spellbound/scene-master.webp", import.meta.url).href,
  mixtape: new URL("../../../../assets/themes/mixtape/scene-master.webp", import.meta.url).href,
  patchwork: new URL("../../../../assets/themes/patchwork/scene-master.webp", import.meta.url).href
};

function WorldCalendar({ theme, model, interactions }: TodayCompositionProps & { theme: WorldThemeId }): JSX.Element {
  const { snapshot, now } = useConceptRuntime();
  const [mode, setMode] = useState<HomeCalendarMode>(theme === "spellbound" ? "month" : "week");
  if (theme !== "regatta" && theme !== "spellbound") return <AgendaList schedule={model.schedule} interactions={interactions} variant="glass" />;
  return <HomeCalendarWidgetProvider mode={mode} disabled={false} changeMode={setMode} api={window.wallTouch} refreshKey={snapshot.today.generatedAt} now={now} timeZone={snapshot.today.timeZone}>
    <section className="world-calendar-grid" aria-label="Calendar"><HomeCalendarGrid interactions={interactions} />
      <Pressable className="world-add-event" onClick={() => interactions.openCalendar ? interactions.openCalendar({ date: zonedDateKey(now, snapshot.today.timeZone), create: true }) : interactions.openRoute("calendar")}><Plus /> Event</Pressable>
    </section>
  </HomeCalendarWidgetProvider>;
}

export function WorldTodayComposition({ theme, ...props }: TodayCompositionProps & { theme: WorldThemeId }): JSX.Element {
  const { model, interactions } = props;
  const { snapshot } = useConceptRuntime();
  const uv = snapshot.today.weather?.uvIndexMax;
  const renderWidget = (id: Widget): ReactNode => {
    switch (id) {
      case "clock": return <HeroClock hero={model.hero} variant="canopy" />;
      case "weather": return <><ConceptWeather hero={model.hero} interactions={interactions} /><Pressable className="world-uv" onClick={interactions.openWeather}>{snapshot.today.weather?.stale || model.hero.weatherUpdatedLabel ? "Cached UV peak" : "UV peak"} {uv == null ? "unavailable" : uv.toFixed(1)}</Pressable></>;
      case "house": return <><h2>Set the mood</h2><ConceptLighting interactions={interactions} /></>;
      case "calendar": return <WorldCalendar {...props} theme={theme} />;
      case "tasks": return <TaskList tasks={model.tasks} interactions={interactions} variant="glass" />;
      case "spotify": return <><Pressable className="world-search" aria-label="Search Spotify" onClick={() => interactions.openSpotify?.("search")}><Search /><span>Search songs, artists, audiobooks</span></Pressable><ConceptMedia theme="orbital" referenceInstrument="stillwater" fallbackArtworkUrl={theme === "mixtape" ? sceneUrls.mixtape : undefined} interactions={interactions} /><div className="world-music-links"><Pressable onClick={() => interactions.openRoute("media")}>Recent choices</Pressable><Pressable onClick={() => interactions.openSpotify?.("library")}>Your playlists <ArrowRight /></Pressable></div></>;
      case "queue": return <><h2>Up next</h2>{snapshot.media.queuePreview.length ? <ol>{snapshot.media.queuePreview.slice(0, 3).map((item, index) => <li key={`${item.id}-${index}`}><strong>{item.title}</strong><small>{item.subtitle}</small></li>)}</ol> : <p>Your queue will appear here.</p>}<Pressable onClick={() => interactions.openSpotify?.("queue")}><Plus /> Open queue</Pressable></>;
      case "portfolio": return <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="canopy" onOpen={() => interactions.openRoute("robinhood")} />;
      case "board": return <><h2>Make room for ideas</h2><div className="world-board-canvas"><StudioHomeBoard onOpenBoard={() => interactions.openRoute("board")} /></div></>;
      case "photos": return model.living.photo ? <PhotoMoment photo={model.living.photo} variant="canopy" onOpen={() => interactions.openRoute("photos")} /> : <Pressable className="world-empty-photo" onClick={() => interactions.openRoute("photos")}><Image /><strong>Little moments</strong><span>Choose your photos <ArrowRight /></span></Pressable>;
      case "news": return <><img className="world-editorial-image" src={new URL("../../../../assets/world-accents/edition-city.webp", import.meta.url).href} alt="City park and footbridge" /><h2 className="world-news-title">Your daily edition</h2>{model.signals.headlines.length ? <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="editorial" /> : <Pressable onClick={() => interactions.openRoute("news")}>Open your briefing <ArrowRight /></Pressable>}</>;
      case "recipes": return model.living.recipe ? <RecipeMoment recipe={model.living.recipe} variant="canopy" interactions={interactions} /> : <Pressable className="world-empty-recipe" onClick={() => interactions.openRoute("recipes")}><span>Tonight’s recipe</span><strong>Something delicious</strong><span>Choose a recipe <ArrowRight /></span></Pressable>;
      case "ai": return <><h2><Sparkles /> Ask AI</h2><p>A little help for your day.</p><Pressable onClick={() => interactions.openRoute("chatgpt")}>Start a conversation <ArrowRight /></Pressable></>;
    }
  };
  const slot = (id: Widget) => <section key={id} className={`world-widget world-${id}`} data-world-widget={id} aria-label={id === "board" ? "Drawing board" : undefined}>{renderWidget(id)}</section>;
  return <section className={`today-composition world-home world-${theme}`} data-world-theme={theme} data-composition={`${theme}-world`} data-testid={`${theme}-home`}>
    <div className="world-stage"><img className="world-scene" src={sceneUrls[theme]} alt="" draggable={false} />
      <header className="world-brand"><h1>{theme.toUpperCase()}</h1>{theme === "edition" && <p>{model.hero.date}</p>}</header>
      {featured[theme].map(slot)}
      <a className="world-more-link" href={`#${theme}-more`}>More at home <ArrowDown /></a>
    </div>
    <section className="world-more" id={`${theme}-more`} aria-label="More Home widgets"><h2>Your home, together</h2>{essentials.filter(id => !featured[theme].includes(id)).map(slot)}</section>
  </section>;
}

export const worldTodayCompositions = Object.fromEntries(worldThemeIds.map(theme => [theme, {
  themeId: theme, compositionId: `${theme}-world`, maturity: "authored-v2",
  Component: (props: TodayCompositionProps) => <WorldTodayComposition theme={theme} {...props} />
}])) as Record<WorldThemeId, TodayCompositionDefinition>;
