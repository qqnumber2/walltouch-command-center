import { ArrowLeft, ArrowRightLeft, Disc3, FolderPlus, Music2, Pause, Play, RotateCcw, SlidersHorizontal, Square, Waves, X } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type JSX } from "react";
import type { SpotifyMediaViewProps } from "../destinations/SpotifyMediaView";
import { DjAudioEngine, type DeckId, type DeckSnapshot, type EqBand } from "./audioEngine";
import { SpotifyDjPanel } from "./SpotifyDjPanel";
import { pauseSpotifyBeforeLocal } from "./playbackSafety";
import "./DJStudio.css";

interface CrateItem { id: string; file: File }
interface Transition { from: number; to: number; started: number | null; duration: number }
const time = (seconds: number): string => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, "0")}`;
const decks: DeckId[] = ["A", "B"];
function initialMode(): boolean {
  try { return localStorage.getItem("walltouch.dj.advanced") === "true"; } catch { return false; }
}

/** Keep shell action callbacks as direct props at the routing boundary. */
export function MusicDJStudio({ onExit, runtime, ...mediaProps }: Omit<SpotifyMediaViewProps, "runtime"> & { runtime?: SpotifyMediaViewProps["runtime"]; onExit(): void }): JSX.Element {
  return <DJStudio onExit={onExit} spotifyProps={runtime ? { ...mediaProps, runtime } : undefined} />;
}

export function DJStudio({ onExit, spotifyProps }: { onExit(): void; spotifyProps?: SpotifyMediaViewProps }): JSX.Element {
  const engine = useRef<DjAudioEngine | null>(null);
  const [mix, setMix] = useState(() => new DjAudioEngine().getSnapshot());
  const [advanced, setAdvanced] = useState(initialMode);
  const [source, setSource] = useState<"local" | "spotify">("local");
  const [crate, setCrate] = useState<CrateItem[]>([]);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState<Partial<Record<DeckId, boolean>>>({});
  const [transitionSeconds, setTransitionSeconds] = useState(8);
  const [fading, setFading] = useState(false);
  const transition = useRef<Transition | null>(null);
  const fadeGeneration = useRef(0);
  const generation = useRef(0);
  const pendingStarts = useRef(new Map<DeckId, symbol>());
  const resumingDecks = useRef(new Set<DeckId>());
  const pauseRequest = useRef<Promise<void> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);

  useEffect(() => {
    const audio = new DjAudioEngine();
    const pending = pendingStarts.current;
    const resuming = resumingDecks.current;
    engine.current = audio;
    const timer = window.setInterval(() => setMix(audio.getSnapshot()), 50);
    return () => {
      transition.current = null;
      pending.clear();
      resuming.clear();
      clearInterval(timer);
      audio.dispose();
      engine.current = null;
    };
  }, []);

  const cancelStarts = (): void => {
    generation.current++;
    for (const id of pendingStarts.current.keys()) engine.current?.pause(id);
    pendingStarts.current.clear();
    resumingDecks.current.clear();
    setStarting({});
  };
  const refresh = (): void => { if (engine.current) setMix(engine.current.getSnapshot()); };
  const cancelFade = (): void => { fadeGeneration.current++; transition.current = null; setFading(false); };
  const pauseLocal = (): void => {
    cancelStarts();
    cancelFade();
    for (const id of decks) engine.current?.pause(id);
    refresh();
  };
  const stopAll = (): void => {
    cancelStarts();
    cancelFade();
    engine.current?.stopAll();
    refresh();
    setNotice("Both decks stopped.");
  };

  const checkSpotify = useEffectEvent(() => {
    const current = engine.current?.getSnapshot();
    if (spotifyProps?.runtime.media.playbackState === "playing" && (current?.A.playing || current?.B.playing || resumingDecks.current.size > 0)) {
      pauseLocal();
      setNotice("Local decks paused because Spotify started playing.");
    }
  });
  useEffect(() => { checkSpotify(); }, [spotifyProps?.runtime]);

  useEffect(() => {
    if (!fading) return;
    let frame = 0;
    const step = (now: number): void => {
      const fade = transition.current;
      if (!fade || !engine.current) return;
      fade.started ??= now;
      const fraction = Math.min(1, (now - fade.started) / fade.duration);
      engine.current.setCrossfader(fade.from + (fade.to - fade.from) * fraction);
      if (fraction < 1) frame = requestAnimationFrame(step);
      else {
        transition.current = null;
        setFading(false);
        setNotice(`Transition complete. Deck ${fade.to === 0 ? "A" : "B"} is live.`);
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [fading]);

  const operate = (action: (audio: DjAudioEngine) => void): void => {
    if (!engine.current) return;
    try { action(engine.current); setError(""); refresh(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "That control could not be applied."); }
  };
  const startDeck = async (id: DeckId): Promise<boolean> => {
    const audio = engine.current;
    if (!audio || pendingStarts.current.has(id)) return false;
    const token = Symbol(id);
    const revision = generation.current;
    pendingStarts.current.set(id, token);
    setStarting(current => ({ ...current, [id]: true }));
    setError("");
    try {
      if (spotifyProps) {
        if (!pauseRequest.current) pauseRequest.current = pauseSpotifyBeforeLocal(spotifyProps.runtime, spotifyProps.onCommand).finally(() => { pauseRequest.current = null; });
        await pauseRequest.current;
      }
      if (revision !== generation.current || engine.current !== audio) return false;
      resumingDecks.current.add(id);
      await audio.play(id);
      if (revision !== generation.current || engine.current !== audio) return false;
      refresh();
      return true;
    } catch (failure) {
      if (revision === generation.current) setError(failure instanceof Error ? failure.message : "Playback could not start. Try again.");
      return false;
    } finally {
      if (pendingStarts.current.get(id) === token) {
        pendingStarts.current.delete(id);
        resumingDecks.current.delete(id);
        setStarting(current => ({ ...current, [id]: false }));
      }
    }
  };
  const loadDeck = async (id: DeckId, file?: File): Promise<void> => {
    const audio = engine.current;
    if (!audio) return;
    cancelStarts();
    cancelFade();
    setError("");
    try {
      const loading = file ? audio.loadFile(id, file) : audio.loadPractice(id);
      refresh();
      await loading;
      if (engine.current === audio) { refresh(); setNotice(`Deck ${id} loaded. Press play when you are ready.`); }
    } catch (failure) {
      if (engine.current === audio) { refresh(); setError(failure instanceof Error ? failure.message : "This audio file could not be opened."); }
    }
  };
  const importFiles = (files: FileList | null): void => {
    if (!files) return;
    const incoming = [...files];
    const rejected = incoming.filter(file => file.size > 80 * 1024 * 1024 || file.size === 0);
    const valid = incoming.filter(file => file.size > 0 && file.size <= 80 * 1024 * 1024);
    const unique = valid.filter(file => !crate.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified));
    const room = Math.max(0, 40 - crate.length);
    setCrate(current => [...current, ...unique.slice(0, room).map(file => ({ id: String(++sequence.current), file }))]);
    setNotice(`${Math.min(room, unique.length)} files added to your session crate. Choose A or B to load a deck.`);
    setError(rejected.length || unique.length > room ? "Some files were skipped. Use non-empty files up to 80 MB, with 40 files per session." : "");
  };
  const fadeTo = async (id: DeckId): Promise<void> => {
    const revision = generation.current;
    cancelFade();
    const fadeRevision = fadeGeneration.current;
    if (!await startDeck(id) || revision !== generation.current || fadeRevision !== fadeGeneration.current || !engine.current) return;
    const from = engine.current.getSnapshot().crossfader;
    transition.current = { from, to: id === "A" ? 0 : 1, started: null, duration: transitionSeconds * 1000 };
    setFading(true);
    setNotice(`Crossfading to Deck ${id} over ${transitionSeconds} seconds.`);
  };
  const changeSource = (next: "local" | "spotify"): void => {
    if (next === source) return;
    pauseLocal();
    setSource(next);
    setNotice(next === "spotify" ? "Local decks are paused. Spotify plays on your selected device." : "Spotify will pause before a local deck starts.");
    setError("");
  };
  const changeMode = (next: boolean): void => {
    setAdvanced(next);
    try { localStorage.setItem("walltouch.dj.advanced", String(next)); } catch { /* Preferences are optional. */ }
  };
  const matches = crate.filter(item => item.file.name.toLowerCase().includes(query.toLowerCase()));

  return <section className="dj-studio" aria-label="DJ Studio" data-dj-source={source} data-dj-mode={advanced ? "advanced" : "beginner"} data-touch-effects-exclude>
    <header className="dj-header">
      <button className="dj-back" aria-label="Back" onClick={() => { stopAll(); onExit(); }}><ArrowLeft aria-hidden="true" /><span>Back</span></button>
      <div className="dj-brand"><span className="dj-eyebrow">WALLTOUCH / AFTER HOURS</span><h1>DJ Studio<span>.</span></h1></div>
      <div className="dj-mode" aria-label="DJ experience"><button aria-pressed={!advanced} onClick={() => changeMode(false)}>Beginner</button><button aria-pressed={advanced} onClick={() => changeMode(true)}><SlidersHorizontal aria-hidden="true" />Advanced</button></div>
    </header>
    <div className="dj-source-row">
      <nav className="dj-source-switch" aria-label="Music source"><button aria-pressed={source === "local"} onClick={() => changeSource("local")}><Disc3 aria-hidden="true" />Local decks</button><button aria-pressed={source === "spotify"} onClick={() => changeSource("spotify")}><Music2 aria-hidden="true" />Spotify set</button></nav>
      <span className="dj-session-label"><i />{source === "local" ? "YOUR SOUND. YOUR MIX." : "PLAN THE NEXT TRACK."}</span>
    </div>
    <div className="dj-notices" aria-live="polite">{error ? <p role="alert">{error}</p> : <p>{notice || "Load your music or try a practice track. Nothing plays until you press play."}</p>}</div>
    {source === "local" ? <>
      {!advanced && <ol className="dj-guide"><li><b>01</b><span><strong>Load a track</strong>Choose a file or try practice.</span></li><li><b>02</b><span><strong>Start the next deck</strong>Keep its side of the fader quiet.</span></li><li><b>03</b><span><strong>Make the transition</strong>Slide across or tap Fade to.</span></li></ol>}
      <div className="dj-decks">
        {decks.map(id => <Deck key={id} id={id} deck={mix[id]} other={mix[id === "A" ? "B" : "A"]} advanced={advanced} starting={Boolean(starting[id])}
          onLoad={() => void loadDeck(id)} onPlay={() => { if (mix[id].playing) { cancelFade(); operate(audio => audio.pause(id)); } else void startDeck(id); }}
          operate={action => operate(action)} onRestart={() => { cancelFade(); operate(audio => audio.seek(id, 0)); }} />)}
      </div>
      <section className="dj-mixer" aria-labelledby="dj-mixer-title">
        <div className="dj-mixer-heading"><div><span className="dj-eyebrow">BLEND THE ROOM</span><h2 id="dj-mixer-title">The mix</h2></div><button className="dj-stop" onClick={stopAll}><Square aria-hidden="true" />Stop both</button></div>
        <div className="dj-mixer-body"><div className="dj-crossfader">
          <div className="dj-fader-labels"><span>A <small>{Math.round(Math.cos(mix.crossfader * Math.PI / 2) * 100)}%</small></span><span className="dj-neutral">CROSSFADER</span><span><small>{Math.round(Math.sin(mix.crossfader * Math.PI / 2) * 100)}%</small> B</span></div>
          <input aria-label="Crossfader" type="range" min="0" max="1" step="0.001" value={mix.crossfader} onChange={event => { cancelFade(); operate(audio => audio.setCrossfader(Number(event.target.value))); }} />
          <div className="dj-transition"><button disabled={!mix.A.title || mix.A.loading || starting.A} onClick={() => void fadeTo("A")}><ArrowRightLeft aria-hidden="true" />Fade to A</button><label>Transition<select aria-label="Transition duration" value={transitionSeconds} onChange={event => setTransitionSeconds(Number(event.target.value))}>{[4, 8, 16].map(seconds => <option key={seconds} value={seconds}>{seconds} seconds</option>)}</select></label><button disabled={!mix.B.title || mix.B.loading || starting.B} onClick={() => void fadeTo("B")}>Fade to B<ArrowRightLeft aria-hidden="true" /></button></div>
          {fading && <button className="dj-cancel-fade" onClick={cancelFade}>Hold this blend</button>}
        </div><div className="dj-master"><Range label="Master volume" value={mix.master} min={0} max={1} step={0.01} display={`${Math.round(mix.master * 100)}%`} onChange={value => operate(audio => audio.setMaster(value))} /><Meter value={mix.level} label="Master output" /><small>{mix.level > 0.94 ? "High output — lower your deck levels." : "Live output · leave room for the blend"}</small></div></div>
      </section>
      <section className="dj-crate" aria-labelledby="dj-crate-title">
        <header><div><span className="dj-eyebrow">YOUR SESSION</span><h2 id="dj-crate-title">Record crate <small>{crate.length}</small></h2></div><button className="dj-import" onClick={() => fileInput.current?.click()}><FolderPlus aria-hidden="true" />Add music files</button><input ref={fileInput} className="dj-hidden-file" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.aiff,.aif" multiple aria-label="Import audio files" onChange={event => { importFiles(event.target.files); event.target.value = ""; }} /></header>
        <p className="dj-helper">MP3, WAV, M4A, OGG and FLAC supported by your device. Up to 80 MB and 15 minutes per track. Files stay on this computer.</p>
        {crate.length > 0 && <input className="dj-crate-search" type="search" aria-label="Search session crate" placeholder="Find a track in this session…" value={query} onChange={event => setQuery(event.target.value)} />}
        {crate.length === 0 ? <div className="dj-crate-empty"><Waves aria-hidden="true" /><span>Your next set starts here.<small>Add files, or use the practice buttons on either deck.</small></span></div> : <ul className="dj-track-list">{matches.map(item => <li key={item.id}><Music2 aria-hidden="true" /><span title={item.file.name}>{item.file.name}<small>{(item.file.size / 1024 / 1024).toFixed(1)} MB · local audio</small></span><button aria-label={`Load ${item.file.name} on Deck A`} onClick={() => void loadDeck("A", item.file)}>A</button><button aria-label={`Load ${item.file.name} on Deck B`} onClick={() => void loadDeck("B", item.file)}>B</button><button aria-label={`Remove ${item.file.name} from crate`} onClick={() => setCrate(current => current.filter(track => track.id !== item.id))}><X aria-hidden="true" /></button></li>)}</ul>}
        {crate.length > 0 && matches.length === 0 && <p>No tracks match your search.</p>}
      </section>
      <footer className="dj-footnote">Local decks stop when you leave DJ Studio. Your files and loaded tracks are kept for this session only.{advanced && " Tempo changes pitch. Match tempo matches speed; align the beats by ear."}</footer>
    </> : !spotifyProps && <section className="dj-spotify-unavailable"><Music2 /><h2>Spotify in WallTouch</h2><p>Open the installed WallTouch app and connect Spotify in Settings. This browser preview can play your local files and practice tracks.</p><button onClick={() => changeSource("local")}>Try the local decks</button></section>}
    {spotifyProps && <div hidden={source !== "spotify"}><SpotifyDjPanel advanced={advanced} mediaProps={{ ...spotifyProps, isActive: source === "spotify", suspended: source !== "spotify", onCommand: async command => { pauseLocal(); return spotifyProps.onCommand(command); }, onOpenDj: undefined }} /></div>}
  </section>;
}

function Meter({ value, label }: { value: number; label: string }): JSX.Element {
  return <div className="dj-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Math.min(1, Math.max(0, value))}><span style={{ width: `${Math.min(100, Math.max(0, value) * 100)}%` }} /></div>;
}
function Range({ label, value, min, max, step, display, onChange }: { label: string; value: number; min: number; max: number; step: number; display: string; onChange(value: number): void }): JSX.Element {
  return <label className="dj-range"><span>{label}<output>{display}</output></span><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} /></label>;
}
function Deck({ id, deck, other, advanced, starting, onLoad, onPlay, onRestart, operate }: {
  id: DeckId; deck: DeckSnapshot; other: DeckSnapshot; advanced: boolean; starting: boolean;
  onLoad(): void; onPlay(): void; onRestart(): void; operate(action: (audio: DjAudioEngine) => void): void;
}): JSX.Element {
  const taps = useRef<number[]>([]);
  const [cueAction, setCueAction] = useState<"jump" | "set" | "clear">("jump");
  const [bpmDraft, setBpmDraft] = useState("");
  const bars = useMemo(() => deck.peaks.map((peak, index) => <rect key={index} x={index * 600 / deck.peaks.length} y={50 - Math.max(1, peak * 44)} width={Math.max(1, 600 / deck.peaks.length - 1.5)} height={Math.max(2, peak * 88)} rx="1" />), [deck.peaks]);
  const tap = (): void => {
    const now = performance.now();
    const last = taps.current.at(-1);
    taps.current = last !== undefined && now - last < 2000 ? [...taps.current.slice(-7), now] : [now];
    if (taps.current.length > 1) {
      const bpm = Math.round(60000 * (taps.current.length - 1) / (now - taps.current[0]));
      if (bpm >= 40 && bpm <= 240) { operate(audio => audio.setBpm(id, bpm)); setBpmDraft(""); }
    }
  };
  const percent = deck.duration ? deck.position / deck.duration * 100 : 0;
  const canMatch = Boolean(deck.bpm && other.bpm && other.bpm * other.rate / deck.bpm >= 0.84 && other.bpm * other.rate / deck.bpm <= 1.16);
  return <section className="dj-deck" data-deck={id} data-playing={deck.playing} aria-label={`Deck ${id}`}>
    <header className="dj-deck-header"><span className="dj-deck-letter">{id}</span><div><span className="dj-eyebrow">{deck.loading ? "READING AUDIO…" : deck.playing ? "ON THE DECK / PLAYING" : deck.title ? "CUED & READY" : "WAITING FOR YOUR TRACK"}</span><h2>{deck.title || `Deck ${id}`}</h2></div><Disc3 className="dj-disc" aria-hidden="true" /></header>
    <div className="dj-waveform" style={{ "--dj-progress": `${percent}%` } as React.CSSProperties}>
      <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="50" x2="600" y2="50" stroke="currentColor" opacity=".15" />{bars}</svg>
      <div className="dj-wave-progress" /><div className="dj-playhead" />
      {!deck.title && <span>LOAD A TRACK TO SEE ITS WAVEFORM</span>}
      <input aria-label={`Seek Deck ${id}`} type="range" min="0" max={deck.duration || 1} step="0.05" disabled={!deck.title || deck.loading} value={deck.position} onChange={event => operate(audio => audio.seek(id, Number(event.target.value)))} />
    </div>
    <div className="dj-time"><span>{time(deck.position)}</span><span>{deck.bpm ? `${(deck.bpm * deck.rate).toFixed(1)} BPM` : "BPM NOT SET"}</span><span>−{time(deck.duration - deck.position)}</span></div>
    <div className="dj-transport"><button className="dj-play" aria-label={`${deck.playing ? "Pause" : "Play"} Deck ${id}`} disabled={!deck.title || deck.loading || starting} onClick={onPlay}>{deck.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}<span>{starting ? "Starting…" : deck.playing ? "Pause" : "Play"}</span></button><button aria-label={`Restart Deck ${id}`} disabled={!deck.title || deck.loading} onClick={onRestart}><RotateCcw aria-hidden="true" /><span>To start</span></button><button disabled={deck.loading} onClick={onLoad} aria-label={`Load practice Deck ${id}`}><Disc3 aria-hidden="true" /><span>Try practice</span></button></div>
    <Range label={`Deck ${id} volume`} value={deck.volume} min={0} max={1} step={0.01} display={`${Math.round(deck.volume * 100)}%`} onChange={value => operate(audio => audio.setVolume(id, value))} /><Meter value={deck.level} label={`Deck ${id} level`} />
    {!advanced && (deck.rate !== 1 || deck.filter !== 0 || Object.values(deck.eq).some(value => value !== 0)) && <p className="dj-helper">Advanced settings are active. Open Advanced to adjust them.</p>}
    {advanced && <div className="dj-advanced">
      <div className="dj-section-title"><h3>Tempo</h3><span>Pitch follows speed</span></div>
      <Range label={`Deck ${id} tempo`} value={deck.rate} min={0.84} max={1.16} step={0.001} display={`${deck.rate >= 1 ? "+" : ""}${((deck.rate - 1) * 100).toFixed(1)}%`} onChange={value => operate(audio => audio.setRate(id, value))} />
      <div className="dj-bpm-tools"><label>Track BPM<input aria-label={`Deck ${id} track BPM`} type="number" min="40" max="240" step="1" placeholder={deck.bpm ? String(deck.bpm) : "40–240"} value={bpmDraft} onChange={event => setBpmDraft(event.target.value)} /></label><button disabled={!bpmDraft || Number(bpmDraft) < 40 || Number(bpmDraft) > 240} onClick={() => { operate(audio => audio.setBpm(id, Number(bpmDraft))); setBpmDraft(""); }}>Set BPM</button><button onClick={tap} aria-label={`Tap BPM Deck ${id}`}>Tap BPM</button></div>
      <div className="dj-button-pair"><button disabled={!canMatch || !deck.title} title={canMatch ? "Match the other deck's speed" : "Set both track BPM values within the tempo range"} onClick={() => operate(audio => audio.setRate(id, other.bpm! * other.rate / deck.bpm!))}>Match tempo</button><button onClick={() => operate(audio => audio.setRate(id, 1))}>Reset tempo</button></div>
      <div className="dj-section-title"><h3>Hot cues</h3><select aria-label={`Deck ${id} cue action`} value={cueAction} onChange={event => setCueAction(event.target.value as typeof cueAction)}><option value="jump">Jump / set empty</option><option value="set">Set at playhead</option><option value="clear">Clear cue</option></select></div>
      <div className="dj-cue-pads">{deck.cues.map((cue, index) => <button key={index} className={cue !== null ? "has-cue" : ""} disabled={!deck.title || deck.loading} aria-label={`Deck ${id} cue ${index + 1}`} onClick={() => operate(audio => { if (cueAction === "clear") audio.clearCue(id, index); else if (cueAction === "set" || cue === null) audio.setCue(id, index); else audio.jumpCue(id, index); })}><strong>{index + 1}</strong><small>{cue === null ? "SET CUE" : time(cue)}</small></button>)}</div>
      <div className="dj-section-title"><h3>Beat loop</h3><span>{deck.loop ? `${deck.loop.beats} beats repeating` : "From the playhead"}</span></div>
      <div className="dj-loops">{[1, 2, 4, 8].map(beats => <button key={beats} disabled={!deck.bpm || !deck.title || deck.loading} aria-label={`Deck ${id} loop ${beats} beats`} aria-pressed={deck.loop?.beats === beats} onClick={() => operate(audio => audio.setLoop(id, deck.loop?.beats === beats ? null : beats))}>{beats}</button>)}<button disabled={!deck.loop} onClick={() => operate(audio => audio.setLoop(id, null))}>Off</button></div>
      {!deck.bpm && <small className="dj-helper">Set or tap the track BPM to enable beat loops.</small>}
      <div className="dj-section-title"><h3>Tone shaping</h3><button onClick={() => operate(audio => { for (const band of ["low", "mid", "high"] as EqBand[]) audio.setEq(id, band, 0); audio.setFilter(id, 0); })}>Reset tone</button></div>
      <div className="dj-eq">{(["low", "mid", "high"] as EqBand[]).map((band, index) => <Range key={band} label={`Deck ${id} ${["bass", "mid", "treble"][index]}`} value={deck.eq[band]} min={-12} max={12} step={0.5} display={`${deck.eq[band] > 0 ? "+" : ""}${deck.eq[band]} dB`} onChange={value => operate(audio => audio.setEq(id, band, value))} />)}</div>
      <Range label={`Deck ${id} filter`} value={deck.filter} min={-1} max={1} step={0.01} display={deck.filter === 0 ? "Open" : deck.filter < 0 ? "Low pass" : "High pass"} onChange={value => operate(audio => audio.setFilter(id, value))} />
    </div>}
  </section>;
}
