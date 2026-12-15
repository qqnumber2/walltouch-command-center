import { useRef, useState, type CSSProperties, type JSX } from "react";
import { CalendarDays, ChartNoAxesColumnIncreasing, ChevronRight, Leaf, Moon, Music2, Palette, Pause, Play, Plus, Power, SkipBack, SkipForward, Sofa, Sun, Volume2 } from "lucide-react";
import type { HueCommand } from "../../../../../shared/hue";
import type { SpotifyCommand } from "../../../../../shared/spotify";
import { Pressable } from "../../../../shared/interaction/Pressable";
import { TaskList } from "../../modules/TodayModules";
import { WeatherArtwork } from "../../modules/WeatherArtwork";
import { useSpotifyProgress } from "../../../useSpotifyProgress";
import type { TodayCompositionDefinition, TodayCompositionProps } from "../TodayComposition";
import type { TodayViewModel } from "../../TodayViewModel";
import type { TodayInteractions } from "../../TodayInteractions";
import { ConceptClock } from "./ConceptClock";
import { StudioHomeBoard } from "./StudioHomeBoard";
import { useConceptRuntime } from "./ConceptRuntimeContext";
import { ReferenceDial } from "./ReferenceDial";
import { HomeHueChoices } from "./HomeHueChoices";
import "./concept-themes.css";
import { CinematicThemeBackground } from "../../../design/CinematicThemeBackground";

type Theme = "solstice" | "orbital" | "studio";
const rangeCommitKeys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"];
const sceneUrls = {
  solstice: new URL("../../../../assets/themes/solstice/scene-master.webp", import.meta.url).href,
  orbital: new URL("../../../../assets/themes/orbital/scene-master.webp", import.meta.url).href,
  studio: new URL("../../../../assets/themes/studio/scene-master.webp", import.meta.url).href
};
const weatherUrls = {
  "partly cloudy": new URL("../../../../assets/concept-accents/partly-cloudy.png", import.meta.url).href,
  cloudy: new URL("../../../../assets/concept-accents/cloudy.png", import.meta.url).href
};
const orbitalAccentUrl = new URL("../../../../assets/concept-accents/orbital-sun-moon.png", import.meta.url).href;
export function ConceptWeatherIcon({ label, isDay = true }: { label: string; isDay?: boolean | null }): JSX.Element {
  const key = label.toLowerCase();
  const src = key === "cloudy" ? weatherUrls.cloudy : key === "partly cloudy" && isDay !== false ? weatherUrls["partly cloudy"] : null;
  return src ? <img className="concept-weather-image" src={src} alt="" draggable={false} /> : <WeatherArtwork label={label} isDay={isDay} />;
}

function ConceptComposition({ theme, model, interactions, motion }: TodayCompositionProps & { theme: Theme }): JSX.Element {
  const { now, snapshot, cinematicMotionAllowed, cinematicFixedPhaseMs } = useConceptRuntime();
  return <section className={`today-composition concept-theme concept-${theme}`} data-concept-theme={theme}
    data-testid={`${theme}-home`} data-composition={theme === "solstice" ? "solstice-daybook" : theme === "orbital" ? "orbital-observatory" : "studio-workspace"}
    data-ambient-motion={motion.ambientMotion}>
    {snapshot.settings.motionLevel === "cinematic"
      ? <div className="concept-scene concept-cinematic-scene"><CinematicThemeBackground themeId={theme} animated={cinematicMotionAllowed ?? motion.ambientMotion !== "static"} fixedPhaseMs={cinematicFixedPhaseMs} /></div>
      : <img className="concept-scene" src={sceneUrls[theme]} alt="" draggable={false} />}
    {theme === "orbital" && <div className="concept-orbit-art" aria-hidden="true"><span className="concept-orbit-sun"><img src={orbitalAccentUrl} alt="" draggable={false} /></span><span className="concept-orbit-moon"><img src={orbitalAccentUrl} alt="" draggable={false} /></span></div>}
    <header className="concept-brand"><strong>{theme === "solstice" && <span aria-hidden="true">◒</span>}{theme.toUpperCase()}</strong><small>by WallTouch</small></header>
    {theme !== "studio" && <p className="concept-motto">{theme === "solstice" ? <>A more<br />meaningful<br />home, every day.</> : <>A CALMER HOME<br />A BRIGHTER TOMORROW</>}</p>}
    <div className="concept-clock-slot"><ConceptClock hero={model.hero} theme={theme} now={now} timeZone={snapshot.today.timeZone} /></div>
    {theme === "solstice" && <span className="concept-solar-glyph" aria-hidden="true">{model.hero.weatherIsDay === false ? <Moon /> : <Sun />}</span>}
    <ConceptWeather hero={model.hero} interactions={interactions} />
    <ConceptCalendar theme={theme} model={model} interactions={interactions} />
    {theme === "orbital" && <ConceptLighting interactions={interactions} />}
    <div className="concept-task-slot"><TaskList tasks={model.tasks} interactions={interactions} variant="glass" /></div>
    {theme === "studio" && <div className="concept-board-slot"><StudioHomeBoard onOpenBoard={() => interactions.openRoute("board")} /></div>}
    <ConceptMedia theme={theme} interactions={interactions} />
    {theme !== "studio" && <ConceptPortfolio model={model} interactions={interactions} compact={theme === "solstice"} />}
  </section>;
}

export function ConceptWeather({ hero, interactions }: { hero: TodayViewModel["hero"]; interactions: TodayInteractions }): JSX.Element {
  return <section className="today-weather-scene concept-weather" aria-label="Weather">
    <Pressable className="concept-weather-current" aria-label="Open Weather widget" onClick={interactions.openWeather}>
      <ConceptWeatherIcon label={hero.weatherLabel} isDay={hero.weatherIsDay} />
      <span className="concept-temperature">{hero.temperatureLabel ?? "—°"}</span>
      <span className="concept-conditions">{hero.temperatureLabel ? hero.weatherLabel : "Choose location"}</span>
      <span className="concept-location">{hero.location ?? "Open weather to connect"}{hero.weatherUpdatedLabel && <small>{hero.weatherUpdatedLabel}</small>}</span>
    </Pressable>
    <div className="concept-forecast">{hero.forecast.length ? hero.forecast.slice(0, 3).map(day => <Pressable key={day.date} aria-label={`Weather for ${day.dayLabel}`} onClick={interactions.openWeather}>
      <span>{new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.date}T12:00:00Z`))} {Number(day.date.slice(-2))}</span>
      <ConceptWeatherIcon label={day.weatherLabel} isDay />
      <strong>{day.rangeLabel.replaceAll("High ", "").replaceAll("Low ", "").replace(" · ", "  ").replace(" / ", "  ")}</strong>
      {day.precipitationLabel && <small>{day.precipitationLabel}</small>}
    </Pressable>) : <Pressable className="concept-forecast-empty" onClick={interactions.openWeather}>Forecast {hero.temperatureLabel ? "unavailable" : "will appear here"}<ChevronRight /></Pressable>}</div>
  </section>;
}

function dayKey(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(now);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
}

function ConceptCalendar({ theme, model, interactions }: { theme: Theme; model: TodayViewModel; interactions: TodayInteractions }): JSX.Element {
  const { snapshot, now } = useConceptRuntime();
  const zone = snapshot.today.timeZone;
  const today = dayKey(now, zone);
  const entries = snapshot.today.calendar.filter(event => event.allDay ? event.endAt.slice(0, 10) > today : Date.parse(event.endAt) > now.getTime())
    .slice().sort((left, right) => Date.parse(left.startAt) - Date.parse(right.startAt)).slice(0, 3);
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  const week = Array.from({ length: 7 }, (_, index) => new Date(start.getTime() + index * 86400000));
  return <section className="today-agenda-list concept-calendar" aria-label="Calendar">
    {theme === "solstice" && <><header><Pressable aria-label="Open Calendar" onClick={() => interactions.openRoute("calendar")}><h2>{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: zone }).format(now)}</h2></Pressable><Pressable className="concept-add-today" onClick={() => interactions.openCalendar?.({ date: today, create: true })}><Plus />Add to today</Pressable></header>
      <div className="concept-calendar-week">{week.map(date => { const key = date.toISOString().slice(0, 10); return <Pressable key={key} aria-label={`Open calendar for ${key}`} aria-current={key === today ? "date" : undefined} onClick={() => interactions.openCalendar?.({ date: key })}>{new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date)} {date.getUTCDate()}</Pressable>; })}</div></>}
    {theme === "studio" && <Pressable className="concept-next-label" aria-label="Open Calendar" onClick={() => interactions.openRoute("calendar")}><CalendarDays /><strong>Next up</strong></Pressable>}
    <div className="concept-calendar-events">{entries.length ? entries.map(event => {
      const date = new Date(event.allDay ? `${event.startAt.slice(0, 10)}T12:00:00Z` : event.startAt);
      const timeZone = event.allDay ? "UTC" : zone;
      const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(date);
      const dayNumber = new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone }).format(date);
      const time = event.allDay ? "All day" : new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hourCycle: theme === "orbital" ? "h23" : "h12", timeZone }).format(date);
      return <Pressable className="concept-event" key={event.id} aria-label={`Open calendar item ${event.title}`} onClick={() => interactions.selectCalendarItem(event.id)}>
        <span className="concept-event-day"><small>{day}</small><strong>{dayNumber}</strong></span><span className="concept-event-time">{theme === "studio" && <small>{day} </small>}{time}</span>
        <span className="concept-event-copy"><strong>{event.title}</strong>{event.location && <small>{event.location}</small>}</span>
      </Pressable>;
    }) : <Pressable className="concept-calendar-empty" onClick={() => interactions.openRoute("calendar")}>{model.schedule.state.action ? "Connect your calendar" : "Your day is open"}<small>{model.schedule.state.action ? "Bring your events into WallTouch" : "Tap to plan something"}</small></Pressable>}</div>
  </section>;
}

export function ConceptLighting({ interactions, referenceInstrument }: { interactions: TodayInteractions; referenceInstrument?: "voltage" }): JSX.Element {
  const { snapshot, onHueCommand } = useConceptRuntime();
  const { smartHome } = snapshot;
  const [groupId, setGroupId] = useState("");
  const [showMoods, setShowMoods] = useState(false);
  const [brightnessDraft, setBrightnessDraft] = useState<{ groupId: string; value: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const group = smartHome.rooms.find(item => item.id === groupId) ?? smartHome.rooms[0];
  // A snapshot may replace the fallback room without a selector event.
  if (brightnessDraft && brightnessDraft.groupId !== group?.id) setBrightnessDraft(null);
  const brightness = brightnessDraft?.groupId === group?.id ? brightnessDraft?.value ?? null : null;
  const setBrightness = (value: number | null): void => setBrightnessDraft(value === null || !group ? null : { groupId: group.id, value });
  const lights = smartHome.lights.filter(light => group?.lightIds.includes(light.id) && light.reachable);
  const confirmedBrightness = group?.brightnessPercent ?? (lights.length ? Math.round(lights.reduce((sum, light) => sum + (light.on ? light.brightnessPercent : 0), 0) / lights.length) : 0);
  const scenes = smartHome.scenes.filter(scene => !group || scene.roomId === group.id || scene.groupId === group.id).slice(0, 2);
  const connected = snapshot.connections.hue.state === "live";
  const writable = connected && Boolean(onHueCommand);
  const canDim = writable && Boolean(group?.groupedLightId) && group?.reachable !== false && lights.length > 0;
  const run = async (command: HueCommand): Promise<void> => {
    if (!writable || pendingRef.current) return;
    pendingRef.current = true; setPending(true); setError("");
    try { await onHueCommand!(command); }
    catch { setError("Hue did not confirm. Try again."); }
    finally { pendingRef.current = false; setPending(false); setBrightness(null); }
  };
  return <section className="today-house-status-strip concept-lighting" aria-label="Home atmosphere">
    <Pressable className="concept-atmosphere-title" onClick={() => interactions.openRoute("home-control")}>HOME<br />ATMOSPHERE</Pressable>
    <div className="concept-scenes">{scenes.map((scene, index) => <Pressable className="concept-scene-action" key={scene.id} disabled={!writable || pending} aria-label={`Activate ${scene.name}`} onClick={() => void run({ kind: "activate-scene", sceneId: scene.id })}><span>{index === 0 ? <Sofa /> : <Leaf />}</span><small>{scene.name}</small></Pressable>)}
      {scenes.length === 0 && <Pressable className="concept-scene-action" aria-label={connected ? "Create mood lighting" : "Connect Hue"} onClick={() => interactions.openRoute(connected ? "home-control" : "settings")}><span><Sofa /></span><small>{connected ? "Scenes" : "Connect Hue"}</small></Pressable>}
      {!connected && scenes.length > 0 && <Pressable className="concept-connect-hue" onClick={() => interactions.openRoute("settings")}>Connect Hue</Pressable>}
      <Pressable className="concept-scene-action" aria-label="More lighting moods" aria-haspopup="dialog" disabled={pending} onClick={() => setShowMoods(true)}><span><Palette /></span><small>Moods</small></Pressable>
      <Pressable className="concept-scene-action" disabled={!writable || pending || !smartHome.lights.length} aria-label="All lights off" onClick={() => void run({ kind: "all-off" })}><span><Power /></span><small>All off</small></Pressable>
    </div>
    <div className="concept-room-control"><select aria-label="Lighting room" value={group?.id ?? ""} disabled={!smartHome.rooms.length || pending} onChange={event => { setBrightnessDraft(null); setGroupId(event.target.value); }}>{smartHome.rooms.length ? smartHome.rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>) : <option value="">No rooms connected</option>}</select>
      {referenceInstrument === "voltage" ? <label><ReferenceDial key={group?.id} variant="voltage" label="Room brightness" min={1} value={brightness ?? confirmedBrightness} disabled={!canDim || pending} onChange={setBrightness} onCancel={() => setBrightness(null)} onCommit={value => { if (canDim && group) void run({ kind: "set-group", groupId: group.id, brightnessPercent: value }); }} /></label> : <label><Sun /><input type="range" min="1" max="100" aria-label="Room brightness" disabled={!canDim || pending} value={brightness ?? Math.max(1, confirmedBrightness)}
        style={{ "--concept-range-progress": `${((brightness ?? Math.max(1, confirmedBrightness)) - 1) / 99 * 100}%` } as CSSProperties}
        onChange={event => setBrightness(Number(event.target.value))}
        onPointerCancel={() => setBrightness(null)}
        onPointerUp={event => { if (canDim && group) void run({ kind: "set-group", groupId: group.id, brightnessPercent: Number(event.currentTarget.value) }); }}
        onKeyUp={event => { if (canDim && group && rangeCommitKeys.includes(event.key)) void run({ kind: "set-group", groupId: group.id, brightnessPercent: Number(event.currentTarget.value) }); }} /><output>{brightness ?? confirmedBrightness}%</output></label>}
      {(pending || error || !connected) && <small role={error ? "alert" : "status"}>{error || (pending ? "Waiting for Hue…" : "Hue not connected")}</small>}
    </div>
    {showMoods && <HomeHueChoices snapshot={smartHome} groupId={group?.id} available={writable} onCommand={onHueCommand ?? (async () => { throw new Error("Hue unavailable"); })} onClose={() => setShowMoods(false)} />}
  </section>;
}

export function ConceptMedia({ theme, interactions, referenceInstrument, fallbackArtworkUrl }: { theme: Theme; interactions: TodayInteractions; referenceInstrument?: "voltage" | "stillwater" | "playhouse"; fallbackArtworkUrl?: string }): JSX.Element {
  const { snapshot, onSpotifyCommand, suspended } = useConceptRuntime();
  const { media } = snapshot;
  const item = media.currentItem;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingRef = useRef(false);
  const [volumeDraft, setVolumeDraft] = useState<{ deviceId: string | null; value: number } | null>(null);
  const live = snapshot.connections.spotify.state === "live" && media.stale !== true;
  const activeDevice = media.selectedDevice?.active ? media.selectedDevice : media.devices?.find(device => device.active);
  // Discard abandoned drafts so switching back cannot revive an unsent value.
  if (volumeDraft && volumeDraft.deviceId !== activeDevice?.id) setVolumeDraft(null);
  const volume = volumeDraft?.deviceId === activeDevice?.id ? volumeDraft?.value ?? null : null;
  const setVolume = (value: number | null): void => setVolumeDraft(value === null || !activeDevice ? null : { deviceId: activeDevice.id, value });
  const writable = live && Boolean(onSpotifyCommand) && Boolean(activeDevice) && activeDevice?.restricted !== true;
  const restrictions = new Set(media.restrictions ?? []);
  const restricted = (kind: SpotifyCommand["kind"]): boolean => restrictions.has(kind === "next" ? "skip-next" : kind === "previous" ? "skip-previous" : kind === "add-to-queue" ? "queue" : kind) || kind === "volume" && activeDevice?.supportsVolume === false;
  const playKind = media.playbackState === "playing" ? "pause" : "play";
  const progress = useSpotifyProgress({ progressSeconds: media.progressSeconds, durationSeconds: item?.durationSeconds ?? 0, confirmedAt: media.confirmedAt, playing: media.playbackState === "playing", active: live, suspended });
  const run = async (command: SpotifyCommand): Promise<void> => {
    if (!writable || pendingRef.current || restricted(command.kind)) return;
    pendingRef.current = true; setPending(true); setError("");
    try { await onSpotifyCommand!(command); }
    catch { setError("Spotify did not confirm. Try again."); }
    finally { pendingRef.current = false; setPending(false); setVolume(null); }
  };
  const disabled = (kind: SpotifyCommand["kind"]): boolean => !writable || pending || restricted(kind);
  return <section className="concept-media" data-concept-media data-reference-instrument={referenceInstrument} aria-label="Spotify controls">
    <Pressable className="concept-media-open" aria-label={item ? `Open Media for ${item.title}` : "Open Spotify"} onClick={() => interactions.openSpotify ? interactions.openSpotify() : interactions.openRoute("media")}>
      {item?.artworkUrl || fallbackArtworkUrl ? <img src={item?.artworkUrl || fallbackArtworkUrl} alt="" onError={event => { event.currentTarget.style.visibility = "hidden"; }} /> : <span className="concept-album-empty"><Music2 /></span>}
      <span><strong>{item?.title ?? "Choose your music"}</strong><small role={error ? "alert" : pending ? "status" : undefined}>{error || (pending ? "Waiting for Spotify…" : media.stale ? "Last confirmed · Open Media to refresh" : !live ? "Open Media to connect" : item?.subtitle ?? "Search Spotify in WallTouch")}</small></span>
    </Pressable>
    <div className="concept-transport">
      {theme !== "solstice" && <Pressable aria-label="Previous Spotify track" disabled={disabled("previous")} onClick={() => void run({ kind: "previous" })}><SkipBack /></Pressable>}
      <Pressable className="concept-play" aria-label={playKind === "pause" ? "Pause Spotify" : "Play Spotify"} disabled={disabled(playKind)} onClick={() => void run({ kind: playKind })}>{playKind === "pause" ? <Pause /> : <Play />}</Pressable>
      {theme !== "solstice" && <Pressable aria-label="Next Spotify track" disabled={disabled("next")} onClick={() => void run({ kind: "next" })}><SkipForward /></Pressable>}
    </div>
    {referenceInstrument === "playhouse" ? <label className="concept-volume"><ReferenceDial key={activeDevice?.id} variant="playhouse" label="Spotify volume" min={0} value={volume ?? media.volumePercent} disabled={disabled("volume")} onChange={setVolume} onCancel={() => setVolume(null)} onCommit={value => void run({ kind: "volume", volumePercent: value })} /><Volume2 /></label> : (theme === "orbital" || referenceInstrument === "stillwater") && referenceInstrument !== "voltage" && <label className="concept-volume"><Volume2 /><input type="range" min="0" max="100" aria-label="Spotify volume" value={volume ?? media.volumePercent} disabled={disabled("volume")} onChange={event => setVolume(Number(event.target.value))}
      onPointerCancel={() => setVolume(null)}
      onPointerUp={event => void run({ kind: "volume", volumePercent: Number(event.currentTarget.value) })}
      onKeyUp={event => { if (rangeCommitKeys.includes(event.key)) void run({ kind: "volume", volumePercent: Number(event.currentTarget.value) }); }} /></label>}
    {(theme === "studio" || referenceInstrument) && <div className="concept-media-progress"><progress aria-label="Playback progress" value={progress} max={item?.durationSeconds || 1} /><small>{duration(progress)} / {duration(item?.durationSeconds ?? 0)}</small></div>}
  </section>;
}
function duration(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`; }

function ConceptPortfolio({ model, interactions, compact }: { model: TodayViewModel; interactions: TodayInteractions; compact: boolean }): JSX.Element {
  const portfolio = model.signals.portfolio;
  const samples = portfolio?.chart?.samples ?? [];
  const values = samples.map(sample => sample.value);
  const min = Math.min(...values), max = Math.max(...values), spread = max - min || 1;
  const points = values.map((value, index) => `${index / Math.max(1, values.length - 1) * 600},${57 - (value - min) / spread * 50}`).join(" ");
  return <Pressable className="today-portfolio-panel concept-portfolio" aria-label="Open Investments" onClick={() => interactions.openRoute("robinhood")}>
    {!compact && <ChartNoAxesColumnIncreasing />}
    <span><strong>{compact ? "Portfolio · overview" : portfolio?.value ?? "Portfolio"}</strong>{!compact && <small>{portfolio?.chart ? `${portfolio.chart.symbol} · ${portfolio.chart.range}` : model.signals.portfolioState.label}</small>}</span>
    {!compact && (values.length > 1 ? <svg viewBox="0 0 600 64" preserveAspectRatio="none" role="img" aria-label={`${portfolio?.chart?.symbol} price history`}><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg> : <small className="concept-history-empty">{portfolio ? "Open holdings & history" : "Connect your portfolio"}</small>)}
    {!compact && <span className="concept-portfolio-change">{portfolio?.change || <ChevronRight />}</span>}
  </Pressable>;
}

export const solsticeTodayComposition: TodayCompositionDefinition = { themeId: "solstice", compositionId: "solstice-daybook", maturity: "authored-v2", Component: props => <ConceptComposition theme="solstice" {...props} /> };
export const orbitalTodayComposition: TodayCompositionDefinition = { themeId: "orbital", compositionId: "orbital-observatory", maturity: "authored-v2", Component: props => <ConceptComposition theme="orbital" {...props} /> };
export const studioTodayComposition: TodayCompositionDefinition = { themeId: "studio", compositionId: "studio-workspace", maturity: "authored-v2", Component: props => <ConceptComposition theme="studio" {...props} /> };
