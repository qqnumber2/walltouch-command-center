import { ArrowLeft, Flame, Pause, Play, RotateCcw, Snowflake, Sparkles, Swords, Trophy, Zap, Timer, Infinity as InfinityIcon } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { createGame, difficultyProfile, sliceGame, stepGame, type Point, type GameMode } from "./engine";
import { addSliceEffects, addTrail, blades, createEffects, paintGame, paintTrail, stepEffects, type Blade } from "./painter";
import { listenForImmediatePointerMove } from "../../shared/interaction/immediatePointerMove";
import "./FruitNinja.css";

type Status = "ready" | "running" | "paused" | "finished";
interface Preferences { difficulty: number; blade: Blade; best: number; arcadeBest: number; mode: GameMode }
const storageKey = "walltouch.fruit-ninja.v1";
function loadPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return {
      difficulty: Number.isInteger(value.difficulty) && value.difficulty >= 1 && value.difficulty <= 10 ? value.difficulty : 3,
      blade: blades.some((blade) => blade.id === value.blade) ? value.blade : "neon",
      mode: value.mode === "endless" ? "endless" : "arcade",
      arcadeBest: Number.isSafeInteger(value.arcadeBest) && value.arcadeBest >= 0 ? value.arcadeBest : 0,
      best: Number.isSafeInteger(value.best) && value.best >= 0 ? value.best : 0
    };
  } catch { return { difficulty: 3, blade: "neon", best: 0, arcadeBest: 0, mode: "arcade" }; }
}
interface Contact { point: Point; combo: number; lastHit: number }
const bladeIcons = { neon: Swords, rainbow: Sparkles, fire: Flame, ice: Snowflake };

export function FruitNinja({ onExit, suspended = false }: { onExit(): void; suspended?: boolean }): JSX.Element {
  const [preferences, setPreferences] = useState(loadPreferences);
  const [status, setStatus] = useState<Status>("ready");
  const [stats, setStats] = useState({ score: 0, sliced: 0, missed: 0, bestCombo: 0, streak: 0, charge: 0, frenzyLeft: 0, frenzyCount: 0, remaining: 60 });
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef(createGame(800, 600));
  const effectsRef = useRef(createEffects());
  const contacts = useRef(new Map<number, Contact>());
  const optionsRef = useRef(preferences);
  const statusRef = useRef<Status>(status);
  const reducedMotion = useRef(false);
  const contextRef = useRef<CanvasRenderingContext2D | null>(null);

  const publishStats = useCallback(() => {
    const { score, sliced, missed, bestCombo, streak, charge, frenzyLeft, frenzyCount, remaining, mode } = gameRef.current;
    setStats({ score, sliced, missed, bestCombo, streak, charge, frenzyLeft, frenzyCount, remaining });
    setPreferences((current) => {
      const key = mode === "arcade" ? "arcadeBest" : "best";
      return score > current[key] ? { ...current, [key]: score } : current;
    });
  }, []);

  const changeStatus = useCallback((next: Status) => {
    statusRef.current = next;
    contacts.current.clear();
    effectsRef.current.trails = [];
    setStatus(next);
  }, []);
  const pause = useCallback(() => {
    if (statusRef.current === "running") { publishStats(); changeStatus("paused"); }
  }, [changeStatus, publishStats]);

  useEffect(() => {
    optionsRef.current = preferences;
    try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Storage is optional for play. */ }
  }, [preferences]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const update = (): void => { reducedMotion.current = media?.matches ?? false; };
    update(); media?.addEventListener("change", update);
    const onHidden = (): void => { if (document.hidden) pause(); };
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", onHidden);
    const offCancellation = window.wallTouch?.onInteractionCancellation(pause);
    return () => {
      media?.removeEventListener("change", update);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", onHidden);
      offCancellation?.();
    };
  }, [pause]);

  useEffect(() => { if (suspended) pause(); }, [suspended, pause]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { desynchronized: true });
    contextRef.current = ctx;
    if (!ctx) { setCanvasUnavailable(true); return; }
    const resize = (): void => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const game = gameRef.current;
      const sx = rect.width / game.width, sy = rect.height / game.height;
      for (const fruit of game.fruits) { fruit.x *= sx; fruit.y *= sy; fruit.vx *= sx; fruit.vy *= sy; }
      game.width = rect.width; game.height = rect.height;
      effectsRef.current = createEffects(); contacts.current.clear();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintGame(ctx, game, effectsRef.current, statusRef.current === "ready");
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(canvas);
    window.addEventListener("resize", resize);
    return () => { observer?.disconnect(); window.removeEventListener("resize", resize); contextRef.current = null; };
  }, []);

  useEffect(() => {
    const ctx = contextRef.current;
    if (!ctx) return;
    paintGame(ctx, gameRef.current, effectsRef.current, status === "ready");
    if (status !== "running" || suspended) return;
    const activeContacts = contacts.current;
    let frame = 0, previous = 0, lastPublished = 0;
    const animate = (now: number): void => {
      if (statusRef.current !== "running") return;
      const dt = previous ? Math.max(0, (now - previous) / 1000) : 0;
      previous = now;
      stepGame(gameRef.current, dt, optionsRef.current.difficulty);
      stepEffects(effectsRef.current, Math.min(dt, .05), gameRef.current.height);
      if (gameRef.current.finished) { publishStats(); changeStatus("finished"); return; }
      paintGame(ctx, gameRef.current, effectsRef.current, false);
      if (now - lastPublished > 100) { publishStats(); lastPublished = now; }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(frame); activeContacts.clear(); };
  }, [status, suspended, publishStats, changeStatus]);

  const start = (): void => {
    const { width, height } = gameRef.current;
    gameRef.current = createGame(width, height, preferences.mode);
    effectsRef.current = createEffects();
    publishStats(); changeStatus("running");
    canvasRef.current?.focus({ preventScroll: true });
  };
  const resume = (): void => { changeStatus("running"); canvasRef.current?.focus({ preventScroll: true }); };
  const pointFor = (event: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * gameRef.current.width / rect.width, y: (event.clientY - rect.top) * gameRef.current.height / rect.height };
  };
  const pointerDown = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (statusRef.current !== "running" || suspended || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    contacts.current.set(event.pointerId, { point: pointFor(event), combo: 0, lastHit: -10 });
    const point = pointFor(event);
    addTrail(effectsRef.current, point, { x: point.x + .1, y: point.y }, optionsRef.current.blade, reducedMotion.current);
    if (contextRef.current) paintTrail(contextRef.current, effectsRef.current.trails.at(-1)!, gameRef.current.width);
  };
  const immediateMove = useEffectEvent((event: PointerEvent): void => {
    const contact = contacts.current.get(event.pointerId);
    if (!contact || statusRef.current !== "running" || suspended) return;
    if (event.cancelable) event.preventDefault();
    const samples = event.getCoalescedEvents?.() ?? [];
    let hit = false;
    for (const sample of samples.length ? samples : [event]) {
      const point = pointFor(sample);
      const before = gameRef.current.score;
      const result = sliceGame(gameRef.current, contact.point, point, gameRef.current.elapsed - contact.lastHit < .45 ? contact.combo : 0);
      addTrail(effectsRef.current, contact.point, point, optionsRef.current.blade, reducedMotion.current);
      // Paint the leading edge immediately. Full simulation/effects stay on RAF.
      if (contextRef.current) paintTrail(contextRef.current, effectsRef.current.trails.at(-1)!, gameRef.current.width);
      if (result.hits.length) {
        addSliceEffects(effectsRef.current, result.hits, result.combo, optionsRef.current.blade, reducedMotion.current, gameRef.current.score - before);
        contact.lastHit = gameRef.current.elapsed;
        hit = true;
      }
      contact.point = point; contact.combo = result.combo;
    }
    if (hit) publishStats();
  });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) return listenForImmediatePointerMove(canvas, event => immediateMove(event));
  }, []);
  const pointerEnd = (event: ReactPointerEvent<HTMLCanvasElement>): void => {
    contacts.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const difficultyName = preferences.difficulty <= 3 ? "Chill" : preferences.difficulty <= 6 ? "Sharp" : preferences.difficulty <= 8 ? "Wild" : "Chaos";
  const best = preferences.mode === "arcade" ? preferences.arcadeBest : preferences.best;
  const rank = stats.score >= 2500 ? "Slice legend" : stats.score >= 1000 ? "Blade master" : stats.score >= 400 ? "Sharp shooter" : "Rookie";
  const nextRank = stats.score < 400 ? 400 : stats.score < 1000 ? 1000 : stats.score < 2500 ? 2500 : null;
  const playing = status === "running";
  const multiplier = stats.frenzyLeft > 0 ? 3 : stats.streak >= 10 ? 2 : 1;
  const exit = (): void => { publishStats(); onExit(); };

  return <section className="fruit-ninja" aria-label="Fruit Ninja game" data-status={status} data-frenzy={stats.frenzyLeft > 0} data-touch-effects-exclude
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); if (playing) pause(); else if (status === "paused" && !suspended) resume(); }
    }}>
    <div className="fn-atmosphere" aria-hidden="true"><div className="fn-orbit fn-orbit-one" /><div className="fn-orbit fn-orbit-two" /><div className="fn-grid" /></div>
    <div className="fn-arena" data-status={status}>
      <canvas ref={canvasRef} aria-label="Fruit slicing arena. Hold and drag your mouse, or swipe with your fingers, to slice fruit. Press Escape to pause." tabIndex={playing ? 0 : -1}
        onPointerDown={pointerDown} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd}
        onContextMenu={(event) => event.preventDefault()} />
    </div>
    <header className="fn-hud">
      <button className="fn-back fn-glass-button" onClick={exit} aria-label="Back to apps"><ArrowLeft size={22} /><span>Apps</span></button>
      <div className="fn-brand" aria-hidden="true"><Swords /><span>FRUIT<span>NINJA</span></span></div>
      <div className="fn-score" aria-label="Score"><span>SCORE</span><strong>{stats.score.toLocaleString()}</strong><small>{rank}</small></div>
      <div className="fn-clock" data-urgent={preferences.mode === "arcade" && stats.remaining <= 10} aria-label={preferences.mode === "arcade" ? "Time remaining" : "Endless mode"}>
        {preferences.mode === "arcade" ? <><Timer size={20} /><strong>{Math.ceil(stats.remaining)}<small>s</small></strong></> : <InfinityIcon size={32} />}
      </div>
      {playing ? <button className="fn-glass-button fn-pause" aria-label="Pause" onClick={pause}><Pause size={24} /></button> : <div className="fn-hud-best"><Trophy size={17} /><span>BEST<strong>{best.toLocaleString()}</strong></span></div>}
    </header>
    {playing && <>
      <div className="fn-streak" data-visible={stats.streak >= 3}><strong>{stats.streak}<span> STREAK</span></strong><small>{multiplier > 1 ? `${multiplier}× POINTS` : "KEEP IT FLOWING"}</small></div>
      <div className="fn-bottom-hud">
        <div className="fn-session-stats"><span aria-label="Fruit sliced"><b>{stats.sliced}</b> SLICED</span><span aria-label="Fruit missed"><b>{stats.missed}</b> MISSED</span></div>
        <div className="fn-energy"><div><span><Zap size={16} />{stats.frenzyLeft > 0 ? `FRENZY · 3× POINTS · ${Math.ceil(stats.frenzyLeft)}s` : "CHARGE YOUR FRENZY"}</span><small>{stats.frenzyLeft > 0 ? "SLICE EVERYTHING" : nextRank ? `${nextRank.toLocaleString()} TO NEXT RANK` : "LEGEND STATUS"}</small></div><progress aria-label="Frenzy meter" max={100} value={stats.frenzyLeft > 0 ? stats.frenzyLeft / 6 * 100 : stats.charge} /></div>
        <p>SWIPE TO SLICE <span> / </span> LIFT FOR A NEW COMBO</p>
      </div>
    </>}
    <div className="fn-announcement" role="status" aria-live="polite">{playing && stats.frenzyLeft > 0 ? "Frenzy activated. Triple points!" : ""}</div>
    {status !== "running" && <div className="fn-overlay">
      <div className="fn-menu" aria-label={status === "paused" ? "Paused game" : status === "finished" ? "Round results" : "Game setup"}>
        <div className="fn-menu-kicker"><span /> VOLTAGE ARCADE <span className="fn-edition">01 / FRUIT NINJA</span></div>
        {status === "ready" ? <><h1>FRUIT<br /><em>NINJA</em><span>SLICE INTO THE NIGHT.</span></h1><p className="fn-menu-intro">Big cuts. Bright sparks. One more round.</p></>
          : status === "paused" ? <><div className="fn-menu-symbol"><Pause /></div><h1 className="fn-state-title">NICE<br /><em>BREATHER.</em></h1><p className="fn-menu-intro">Your round is paused. Come back swinging.</p></>
          : <><div className="fn-menu-symbol"><Trophy /></div><h1 className="fn-state-title">ROUND<br /><em>COMPLETE.</em></h1><div className="fn-result-score">{stats.score.toLocaleString()}<span>{rank}</span></div><div className="fn-results"><span aria-label="Fruit sliced"><b>{stats.sliced}</b>FRUIT SLICED</span><span aria-label="Best combo"><b>{stats.bestCombo}×</b>BEST COMBO</span><span><b>{stats.frenzyCount}</b>FRENZIES</span></div></>}
        {status !== "paused" && <div className="fn-modes" aria-label="Game mode">
          <button aria-pressed={preferences.mode === "arcade"} onClick={() => setPreferences(p => ({...p, mode:"arcade"}))}><Timer size={21} /><span>Score attack<small>60 seconds. Make them count.</small></span></button>
          <button aria-pressed={preferences.mode === "endless"} onClick={() => setPreferences(p => ({...p, mode:"endless"}))}><InfinityIcon size={23} /><span>Endless<small>Find your flow. No time limit.</small></span></button>
        </div>}
        <div className="fn-difficulty"><div><label htmlFor="fruit-difficulty">DIFFICULTY</label><strong>{difficultyName}<span>{preferences.difficulty} / 10</span></strong></div>
          <input id="fruit-difficulty" aria-label="Difficulty" type="range" min="1" max="10" step="1" value={preferences.difficulty} aria-valuetext={`${preferences.difficulty} of 10, ${difficultyName}`}
            onChange={(event) => { const difficulty=Number(event.target.value); gameRef.current.nextWave=Math.min(gameRef.current.nextWave,difficultyProfile(difficulty).maxDelay); setPreferences(p=>({...p,difficulty})); }} />
          <p>Higher difficulty throws more fruit, more often.</p>
        </div>
        <div className="fn-blades"><span className="fn-control-label">CHOOSE YOUR TRAIL</span><div className="fn-blade-options">{blades.map(blade => {
          const Icon=bladeIcons[blade.id];
          return <button key={blade.id} className={`fn-blade fn-blade-${blade.id}`} aria-label={blade.name} aria-pressed={preferences.blade===blade.id} onClick={()=>setPreferences(p=>({...p,blade:blade.id}))}><Icon size={23} /><span>{blade.name}</span><span className="fn-radio" /></button>;
        })}</div></div>
        <button className="fn-primary" disabled={suspended || canvasUnavailable} onClick={status === "paused" ? resume : start}><Play size={22} fill="currentColor" />{status === "paused" ? "Resume slicing" : status === "finished" ? "Play again" : "Start slicing"}<span aria-hidden="true">↗</span></button>
        {status === "paused" && <div className="fn-pause-actions"><button onClick={start} disabled={suspended || canvasUnavailable}><RotateCcw size={18} />Restart</button><button onClick={()=>{ publishStats(); changeStatus("finished"); }}>Finish round</button></div>}
        <p className="fn-howto">Swipe fruit to score. Cut 3 in one swipe for a combo.<br />Keep slicing to charge 6 seconds of triple-point Frenzy.</p>
        {canvasUnavailable && <p className="fn-canvas-error" role="alert">The game canvas is unavailable. Close and reopen the game to try again.</p>}
      </div>
    </div>}
  </section>;
}
