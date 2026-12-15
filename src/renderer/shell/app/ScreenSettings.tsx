import { useEffect, useRef, useState } from "react";
import type { ScreenBrightness } from "../../../shared/screenControls";
import { applySoftwareBrightness } from "./screenControls";

let current: ScreenBrightness = { mode: "software", percent: 100, description: "Software dimming · WallTouch interface only. Native apps and monitor backlight are unchanged." };
let confirmed = current;
let pending: number | null = null;
let running = false;
let requestGeneration = 0;
const listeners = new Set<(value: ScreenBrightness, failed: boolean) => void>();
const publish = (failed = false) => listeners.forEach(listener => listener(current, failed));

// One queue survives closing/reopening Quick Settings, so older requests cannot
// overtake a newer slider gesture from a second mount.
async function drainBrightness(): Promise<void> {
  if (running) return;
  running = true;
  while (pending !== null) {
    const percent = pending;
    pending = null;
    try {
      const value = window.wallTouch?.setScreenBrightness
        ? await window.wallTouch.setScreenBrightness(percent)
        : { ...confirmed, percent };
      confirmed = value;
      applySoftwareBrightness(value.mode === "software" ? value.percent : 100);
      if (pending === null) { current = value; publish(); }
    } catch {
      if (pending === null) { current = confirmed; publish(true); }
    }
  }
  running = false;
}

export function ScreenSettings() {
  const [brightness, setBrightness] = useState(current);
  const [loading, setLoading] = useState(Boolean(window.wallTouch?.getScreenBrightness) && !running);
  const [error, setError] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const listener = (value: ScreenBrightness, failed: boolean) => { setBrightness(value); setError(failed); };
    listeners.add(listener);
    const dispose = () => { alive.current = false; listeners.delete(listener); };
    if (!window.wallTouch?.getScreenBrightness || running) return dispose;
    const generation = requestGeneration;
    void window.wallTouch.getScreenBrightness().then(value => {
      if (generation === requestGeneration && !running) {
        current = confirmed = value;
        applySoftwareBrightness(value.mode === "software" ? value.percent : 100);
        if (alive.current) setBrightness(value);
      }
    }, () => { if (alive.current) setError(true); }).finally(() => { if (alive.current) setLoading(false); });
    return dispose;
  }, []);
  return <section aria-labelledby="quick-screen-heading">
    <h3 id="quick-screen-heading">Screen</h3>
    <label className="screen-brightness-label" htmlFor="screen-brightness">{brightness.mode === "hardware" ? "Screen brightness" : "Software dimming"}<span>{brightness.percent}%</span></label>
    <input id="screen-brightness" type="range" min="10" max="100" step="1" value={brightness.percent} disabled={loading} onChange={event => {
      const percent = Number(event.target.value);
      current = { ...current, percent };
      requestGeneration += 1;
      publish();
      pending = percent;
      void drainBrightness();
    }} />
    <p>{loading ? "Checking display brightness support…" : brightness.description}</p>
    {error && <p role="alert">Brightness could not be updated. Try again.</p>}
  </section>;
}
