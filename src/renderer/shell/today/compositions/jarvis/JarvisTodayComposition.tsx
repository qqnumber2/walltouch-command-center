import type { JSX, ReactNode } from "react";
import { ArrowUpRight, Mic, Search, ListMusic } from "lucide-react";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import { useConceptRuntime } from "../concepts/ConceptRuntimeContext";
import { ConceptLighting, ConceptMedia, ConceptWeatherIcon } from "../concepts/ConceptTodayComposition";
import { StudioHomeBoard } from "../concepts/StudioHomeBoard";
import { AgendaList, PortfolioPanel, TaskList } from "../../modules/TodayModules";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { openVoiceAssistant } from "../../../voice/VoiceAssistant";
import "./jarvis.css";

function Panel({ id, label, status, children }: { id: string; label: string; status?: string; children: ReactNode }): JSX.Element {
  return <section className={`jarvis-panel jarvis-${id}`} data-jarvis-widget={id}>
    <div className="jarvis-panel-heading"><span>{label}</span>{status && <span className="jarvis-connection">{status}</span>}</div>{children}
  </section>;
}

function JarvisTodayComposition({ model, interactions }: TodayCompositionProps): JSX.Element {
  const { snapshot, now } = useConceptRuntime();
  const weather = snapshot.today.weather;
  const time = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: snapshot.today.timeZone }).format(now);
  const date = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: snapshot.today.timeZone }).format(now);
  const connectionLabel = (state: string) => state === "live" ? "Connected" : state.replaceAll("-", " ");
  return <section className="today-composition jarvis-home" data-testid="jarvis-home" data-composition="jarvis-command-center">
    <div className="jarvis-observatory">
      <header className="jarvis-masthead"><span>WALLTOUCH</span><h1>J.A.R.V.I.S.</h1><small>YOUR HOME. AT YOUR COMMAND.</small></header>
      <Pressable className="jarvis-voice-setup" aria-label="Open JARVIS voice assistant" onClick={openVoiceAssistant}><Mic aria-hidden="true" /><span>Microphone setup</span><ArrowUpRight aria-hidden="true" /></Pressable>
      <div className="jarvis-instruments">
        <div className="jarvis-clock" data-jarvis-widget="clock"><time className="jarvis-time">{time}</time><span>{date}</span></div>
        <div className="jarvis-weather" data-jarvis-widget="weather">
          <Pressable aria-label="Open Weather widget" onClick={interactions.openWeather}>
            <span className="jarvis-weather-reading"><ConceptWeatherIcon label={model.hero.weatherLabel} isDay={model.hero.weatherIsDay} /><strong>{model.hero.temperatureLabel ?? "—°"}</strong></span>
            <span className="jarvis-conditions">{model.hero.temperatureLabel ? model.hero.weatherLabel : "Choose location"}</span>
            <span className="jarvis-weather-detail">UV peak {weather?.uvIndexMax == null ? "—" : weather.uvIndexMax.toFixed(1)}<span>{model.hero.location ?? "Open weather"}</span></span>
          </Pressable>
        </div>
      </div>
    </div>
    <div className="jarvis-grid">
      <Panel id="house" label="01 / LIGHTING" status={`Hue / ${connectionLabel(snapshot.connections.hue.state)}`}><ConceptLighting interactions={interactions} /></Panel>
      <Panel id="spotify" label="02 / MUSIC" status={`Spotify / ${connectionLabel(snapshot.connections.spotify.state)}`}>
        <ConceptMedia theme="orbital" interactions={interactions} />
        <div className="jarvis-music-links"><Pressable onClick={() => interactions.openSpotify?.("search")}><Search aria-hidden="true" />Search</Pressable><Pressable onClick={() => interactions.openRoute("media")}>Recent</Pressable><Pressable onClick={() => interactions.openSpotify?.("library")}><ListMusic aria-hidden="true" />My playlists</Pressable></div>
      </Panel>
      <Panel id="calendar" label="03 / CALENDAR"><AgendaList schedule={model.schedule} interactions={interactions} variant="glass" /></Panel>
      <Panel id="tasks" label="04 / TASKS"><TaskList tasks={model.tasks} interactions={interactions} variant="glass" /></Panel>
      <Panel id="portfolio" label="05 / PORTFOLIO"><PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="canopy" onOpen={() => interactions.openRoute("robinhood")} /></Panel>
      <Panel id="board" label="06 / DRAWING BOARD"><StudioHomeBoard appearance="dark" onOpenBoard={() => interactions.openRoute("board")} /></Panel>
    </div>
    <footer className="jarvis-footer"><span>J.A.R.V.I.S. / WALLTOUCH</span><Pressable onClick={() => interactions.openRoute("settings")}>Settings <ArrowUpRight aria-hidden="true" /></Pressable></footer>
  </section>;
}

export const jarvisTodayComposition: TodayCompositionDefinition = { themeId: "jarvis", compositionId: "jarvis-command-center", maturity: "authored-v2", Component: JarvisTodayComposition };
