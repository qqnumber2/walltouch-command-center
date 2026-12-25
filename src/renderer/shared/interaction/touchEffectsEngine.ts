import type { WallTouchSettings } from "../../../shared/contracts";
import { paintPenTrail, penTrailLifetimeMs } from "./penTrails";

export type TouchEffectsMode = NonNullable<WallTouchSettings["touchEffects"]>;
export interface TouchEffectPoint { readonly x: number; readonly y: number; readonly at: number; }
export interface TrailPoint extends TouchEffectPoint { readonly distance: number; }
export interface TouchEffectFrame { readonly points: readonly TrailPoint[]; readonly pulses: readonly TouchEffectPoint[]; }
export const touchEffectLifetimeMs = 300;

/** Ephemeral bounded geometry only: no timers, input ownership, IPC or storage. */
export class TouchEffectsEngine {
  private points: TrailPoint[] = [];
  private pulses: TouchEffectPoint[] = [];
  private readonly lifetime: number;

  constructor(mode: TouchEffectsMode = "off") {
    this.lifetime = mode === "ink" || mode === "silver" ? penTrailLifetimeMs : touchEffectLifetimeMs;
  }

  addPoint(x: number, y: number, at: number): void {
    const previous = this.points.at(-1);
    const step = previous ? Math.hypot(x - previous.x, y - previous.y) : 0;
    if (![x, y, at].every(Number.isFinite) || at < 0 || previous && (at < previous.at || step < 2)) return;
    this.points.push({ x, y, at, distance: previous && step <= 180 ? previous.distance + step : 0 });
    if (this.points.length > 64) this.points.shift();
  }

  addPulse(x: number, y: number, at: number): void {
    if (![x, y, at].every(Number.isFinite) || at < 0) return;
    this.pulses.push({ x, y, at });
    if (this.pulses.length > 4) this.pulses.shift();
  }

  sample(now: number): TouchEffectFrame {
    this.points = this.points.filter(point => now >= point.at && now - point.at < this.lifetime);
    this.pulses = this.pulses.filter(point => now >= point.at && now - point.at < this.lifetime);
    return { points: this.points, pulses: this.pulses };
  }

  clear(): void { this.points = []; this.pulses = []; }
}

export function paintTouchEffects(context: CanvasRenderingContext2D, frame: TouchEffectFrame, now: number, mode: TouchEffectsMode): void {
  if (mode === "off") return;
  context.lineCap = "round";
  context.lineJoin = "round";
  if (mode === "ink" || mode === "silver") return paintPenTrail(context, frame, now, mode);
  if (mode === "lightning") {
    for (let index = 1; index < frame.points.length; index++) {
      const a = frame.points[index - 1], b = frame.points[index];
      const life = Math.max(0, 1 - (now - b.at) / touchEffectLifetimeMs);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length || length > 180) continue;
      // Stable geometric forks, not random per-frame flicker or flashes.
      const seed = Math.floor(b.x * .17 + b.y * .11);
      const side = seed % 2 ? 1 : -1;
      const nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
      const bend = Math.min(7, length * .22) * side;
      const middle = { x: (a.x + b.x) / 2 + nx * bend, y: (a.y + b.y) / 2 + ny * bend };
      for (const [color, width, opacity] of [["#19c5ef", 7, .2], ["#51e0ff", 3.5, .85], ["#f3fdff", 1.4, 1]] as const) {
        context.globalAlpha = life * opacity;
        context.strokeStyle = color;
        context.lineWidth = Math.max(.5, width * life);
        context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(middle.x, middle.y); context.lineTo(b.x, b.y); context.stroke();
      }
      if (seed % 4 === 0) {
        context.globalAlpha = life * .7; context.strokeStyle = "#bcf6ff"; context.lineWidth = Math.max(.5, life * 1.2);
        context.beginPath(); context.moveTo(middle.x, middle.y);
        context.lineTo(middle.x + nx * 9 * side, middle.y + ny * 9 * side);
        context.lineTo(middle.x + nx * 17 * side - (b.x - a.x) * .3, middle.y + ny * 17 * side - (b.y - a.y) * .3);
        context.stroke();
      }
    }
  }
  for (const pulse of frame.pulses) {
    const age = Math.min(1, (now - pulse.at) / touchEffectLifetimeMs);
    context.globalAlpha = (1 - age) * .65;
    context.strokeStyle = mode === "lightning" ? "#b5f3ff" : "#80dcee";
    context.lineWidth = 2 * (1 - age) + .5;
    context.beginPath(); context.arc(pulse.x, pulse.y, 9 + age * 17, 0, Math.PI * 2); context.stroke();
  }
  context.globalAlpha = 1;
}
