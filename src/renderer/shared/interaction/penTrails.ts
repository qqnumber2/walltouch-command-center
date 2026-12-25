import type { TouchEffectFrame, TrailPoint } from "./touchEffectsEngine";

export const penTrailLifetimeMs = 480;

type PenMode = "ink" | "silver";
type Context = CanvasRenderingContext2D;

function remaining(at: number, now: number): number {
  return Math.max(0, Math.min(1, 1 - (now - at) / penTrailLifetimeMs));
}

function dot(ctx: Context, x: number, y: number, radius: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fill();
}

// A small pool of blue-black ink with a brass rim that stays visible on dark artwork.
function inkDrop(ctx: Context, x: number, y: number, life: number): void {
  const r = 4.5 + 3 * (1 - life);
  ctx.globalAlpha = life;
  dot(ctx, x, y, r + 1, "#f6d39a");
  dot(ctx, x, y, r, "#132241");
  dot(ctx, x - r * .32, y - r * .35, r * .24, "#b3cbeb");
  dot(ctx, x + 8, y - 6, 1.35, "#294672");
  dot(ctx, x + 11, y - 10, .8, "#294672");
}

// Concave four-point highlights. No per-frame randomness, blur filters or large
// shadows. Even the outermost tip stays inside the overlay's 32px clear margin.
function glint(ctx: Context, x: number, y: number, r: number, alpha: number): void {
  ctx.globalAlpha = alpha * .19;
  dot(ctx, x, y, r, "#bbd6ff");
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + r * .09, y - r * .1, x + r * .75, y);
  ctx.quadraticCurveTo(x + r * .09, y + r * .1, x, y + r);
  ctx.quadraticCurveTo(x - r * .09, y + r * .1, x - r * .75, y);
  ctx.quadraticCurveTo(x - r * .09, y - r * .1, x, y - r);
  ctx.strokeStyle = "#788cae";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fill();
}

function silverTap(ctx: Context, x: number, y: number, life: number): void {
  const spread = 9 + (1 - life * life) * 14;
  glint(ctx, x, y, 4 + life * 9, life);
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 7 - .6;
    const px = x + Math.cos(angle) * spread;
    const py = y + Math.sin(angle) * spread;
    if (i % 3 === 0) glint(ctx, px, py, 3 + 3 * life, life);
    else dot(ctx, px, py, 1.5 * life, "#d8e6ff");
  }
}

// Place glints by distance along the stroke so their positions don't jump as
// older samples expire. Limit work even for fast swipes on a large display.
function silverDust(ctx: Context, points: readonly TrailPoint[], now: number): void {
  let budget = 32;
  for (let i = points.length - 1; i > 0 && budget > 0; i--) {
    const a = points[i - 1], b = points[i];
    const length = b.distance - a.distance;
    if (length <= 0) continue;
    for (let n = Math.floor(b.distance / 18); n * 18 > a.distance && budget > 0; n--, budget--) {
      const t = (n * 18 - a.distance) / length;
      const life = remaining(a.at + (b.at - a.at) * t, now);
      const dx = b.x - a.x, dy = b.y - a.y;
      const offset = (n % 2 ? 1 : -1) * (3 + n * 7 % 9 + 6 * (1 - life));
      const x = a.x + dx * t - dy / length * offset;
      const y = a.y + dy * t + dx / length * offset - 3 * (1 - life);
      const glow = life * (.7 + .3 * Math.sin(n * 2.4 + life * 8));
      if (n % 3 === 1) glint(ctx, x, y, 4 + (6 + n % 4) * glow, Math.sqrt(glow));
      else {
        ctx.globalAlpha = glow;
        dot(ctx, x, y, 1 + life * (n % 3), "#edf5ff");
      }
    }
  }
}

interface EdgePoint { x: number; y: number; }

function traceEdge(ctx: Context, edge: EdgePoint[]): void {
  ctx.lineTo(edge[0].x, edge[0].y);
  for (let i = 1; i < edge.length - 1; i++) {
    const a = edge[i], b = edge[i + 1];
    ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
  }
  const end = edge[edge.length - 1];
  ctx.lineTo(end.x, end.y);
}

// Fill one continuous ribbon. Layering translucent line caps would leave a bead
// of darker ink at every pointer sample, particularly near the fading tail.
function stroke(ctx: Context, points: readonly TrailPoint[], now: number, mode: PenMode): void {
  ctx.fillStyle = mode === "ink" ? "#142748" : "#edf6ff";
  ctx.strokeStyle = mode === "ink" ? "#efc886" : "#7187a8";
  const left: EdgePoint[] = [], right: EdgePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const a = p.distance > 0 && i > 0 ? points[i - 1] : p;
    const b = points[i + 1]?.distance ? points[i + 1] : p;
    if (a === b) continue;
    const life = remaining(p.at, now);
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy) || 1;
    // Project the direction of travel across a slanted nib. Fast strokes narrow.
    const angle = Math.abs(.6 * dx + .8 * dy) / length;
    const speed = length / Math.max(1, b.at - a.at);
    const width = mode === "ink" ? 1.6 + 7.2 * angle / (1 + speed * .32) : 2.4;
    const radius = width * life * .5;
    const nx = -dy / length * radius, ny = dx / length * radius;
    left.push({ x: p.x + nx, y: p.y + ny });
    right.push({ x: p.x - nx, y: p.y - ny });
    if (b !== p) continue;
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    traceEdge(ctx, left);
    ctx.quadraticCurveTo(p.x + dx / length * radius * 2, p.y + dy / length * radius * 2, p.x - nx, p.y - ny);
    traceEdge(ctx, right.reverse());
    ctx.closePath();
    ctx.globalAlpha = life * .78;
    ctx.lineWidth = 1.9 * life;
    ctx.stroke();
    ctx.globalAlpha = life;
    ctx.fill();
    left.length = right.length = 0;
  }
}

export function paintPenTrail(ctx: Context, frame: TouchEffectFrame, now: number, mode: PenMode): void {
  ctx.save();
  stroke(ctx, frame.points, now, mode);
  if (mode === "silver") silverDust(ctx, frame.points, now);
  for (const pulse of frame.pulses) {
    const life = remaining(pulse.at, now);
    if (mode === "ink") inkDrop(ctx, pulse.x, pulse.y, life);
    else silverTap(ctx, pulse.x, pulse.y, life);
  }
  ctx.restore();
}
