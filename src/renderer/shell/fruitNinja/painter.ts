import { fruitKinds, type Fruit, type FruitKind, type Game, type Point } from "./engine";

export const blades = [
  { id: "neon", name: "Neon Blade", description: "A crisp electric edge", color: "#d7ff43" },
  { id: "rainbow", name: "Rainbow Trail", description: "Leave a little color", color: "#d5a1ff" },
  { id: "fire", name: "Fire Sparks", description: "Turn up the heat", color: "#ffab62" },
  { id: "ice", name: "Ice Shards", description: "Keep your cuts cool", color: "#a5e4ff" }
] as const;
export type Blade = typeof blades[number]["id"];
const colors: Record<FruitKind, [string, string, string]> = {
  apple: ["#ff7762", "#be283e", "#fff0c2"],
  orange: ["#ffc75c", "#ec722c", "#ffad38"],
  watermelon: ["#98ce79", "#29765a", "#ff6977"],
  lemon: ["#fff19a", "#d7b537", "#f9e68b"],
  kiwi: ["#c19c66", "#7a5838", "#afe070"]
};
interface Particle extends Point { vx: number; vy: number; size: number; color: string; life: number; maxLife: number; shard: boolean }
interface Half extends Fruit { side: -1 | 1; life: number }
interface Trail { from: Point; to: Point; life: number; color: string; blade: Blade }
interface Popup extends Point { text: string; life: number }
export interface Effects { particles: Particle[]; halves: Half[]; trails: Trail[]; popups: Popup[] }
export function createEffects(): Effects { return { particles: [], halves: [], trails: [], popups: [] }; }

export function paintTrail(ctx: CanvasRenderingContext2D, trail: Trail, width: number): void {
  ctx.save(); ctx.lineCap = "round";
  ctx.globalAlpha = Math.min(1, trail.life / .16);
  ctx.beginPath(); ctx.moveTo(trail.from.x, trail.from.y); ctx.lineTo(trail.to.x, trail.to.y);
  ctx.strokeStyle = trail.color; ctx.lineWidth = Math.min(24, Math.max(10, width / 70));
  ctx.globalAlpha *= .25; ctx.stroke();
  ctx.globalAlpha = Math.min(1, trail.life / .16); ctx.lineWidth *= .45; ctx.stroke();
  ctx.strokeStyle = "#fffdf0"; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

export function addTrail(effects: Effects, from: Point, to: Point, blade: Blade, reduced: boolean): void {
  const color = blade === "rainbow" ? `hsl(${(performance.now() / 6) % 360} 95% 75%)` : blades.find((item) => item.id === blade)!.color;
  effects.trails.push({ from, to, life: reduced ? 0.09 : 0.22, color, blade });
  effects.trails = effects.trails.slice(-120);
  if (!reduced && (blade === "fire" || blade === "ice")) {
    for (let i = 0; i < 2; i++) effects.particles.push({
      ...to, vx: (Math.random() - 0.5) * 85, vy: (Math.random() - 0.8) * 100,
      size: 2 + Math.random() * 3, color: blade === "fire" ? (i ? "#ff813d" : "#ffe6a2") : "#c2f0ff",
      life: 0.3, maxLife: 0.3, shard: blade === "ice"
    });
    effects.particles = effects.particles.slice(-400);
  }
}

export function addSliceEffects(effects: Effects, hits: Fruit[], combo: number, blade: Blade, reduced: boolean, points = hits.length * 10): void {
  for (const fruit of hits) {
    for (const side of [-1, 1] as const) effects.halves.push({ ...fruit, side, vx: fruit.vx + side * 95, vy: -110, spin: side * 2.5, life: 0.8 });
    const count = reduced ? 4 : 16;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2, speed = 55 + Math.random() * 220;
      const life = 0.35 + Math.random() * 0.4;
      effects.particles.push({ x: fruit.x, y: fruit.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        size: 2 + Math.random() * 6, color: i % 3 === 0 ? blades.find((item) => item.id === blade)!.color : colors[fruit.kind][2],
        life, maxLife: life, shard: blade === "ice" && i % 2 === 0 });
    }
  }
  const last = hits.at(-1);
  if (last) effects.popups.push({ x: last.x, y: last.y - last.radius, text: combo >= 3 ? `+${points}  /  ${combo} FRUIT COMBO` : `+${points}`, life: 0.85 });
  effects.particles = effects.particles.slice(-400);
  effects.halves = effects.halves.slice(-80);
  effects.popups = effects.popups.slice(-10);
}

export function stepEffects(effects: Effects, dt: number, height: number): void {
  effects.trails = effects.trails.filter((trail) => (trail.life -= dt) > 0);
  effects.particles = effects.particles.filter((p) => {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt;
    return p.life > 0;
  });
  effects.halves = effects.halves.filter((half) => {
    half.life -= dt; half.x += half.vx * dt; half.y += half.vy * dt;
    half.vy += height * 1.5 * dt; half.rotation += half.spin * dt;
    return half.life > 0;
  });
  effects.popups = effects.popups.filter((p) => { p.y -= 40 * dt; return (p.life -= dt) > 0; });
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, fill: string): void {
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
}

export function drawFruit(ctx: CanvasRenderingContext2D, fruit: Fruit, side?: -1 | 1): void {
  const r = fruit.radius, palette = colors[fruit.kind];
  ctx.save(); ctx.translate(fruit.x, fruit.y); ctx.rotate(fruit.rotation);
  if (fruit.kind === "lemon") ctx.scale(1.14, 0.87);
  if (fruit.kind === "apple") ctx.scale(1.03, 0.95);
  if (side) {
    ctx.beginPath(); ctx.rect(side < 0 ? -r * 1.3 : 0, -r * 1.4, r * 1.3, r * 2.8); ctx.clip();
  }
  const gradient = ctx.createRadialGradient(-r * 0.35, -r * 0.4, 1, r * 0.1, r * 0.2, r * 1.25);
  gradient.addColorStop(0, palette[0]); gradient.addColorStop(1, palette[1]);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = gradient; ctx.fill();
  ctx.strokeStyle = "#ffffff35"; ctx.lineWidth = 1.5; ctx.stroke();
  if (fruit.kind === "watermelon" && !side) {
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r - 2, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = "#245b4280"; ctx.lineWidth = r * 0.13;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(i * r * 0.39, -r); ctx.bezierCurveTo(i * r * 0.58 - 8, -r * 0.2, i * r * 0.58 + 8, r * 0.3, i * r * 0.39, r); ctx.stroke();
    }
    ctx.restore();
  }
  if (side || fruit.kind === "kiwi") {
    circle(ctx, 0, 0, r * 0.85, fruit.kind === "watermelon" ? "#e4efb6" : "#ffeabb");
    circle(ctx, 0, 0, r * 0.74, palette[2]);
    if (fruit.kind === "orange" || fruit.kind === "lemon") {
      ctx.strokeStyle = "#fff3cead"; ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72); ctx.stroke();
      }
      circle(ctx, 0, 0, r * 0.12, "#fff3ce");
    } else if (fruit.kind !== "apple") {
      if (fruit.kind === "kiwi") circle(ctx, 0, 0, r * 0.25, "#f3f5c0");
      for (let i = 0; i < 11; i++) {
        const a = i * Math.PI * 2 / 11;
        ctx.save(); ctx.translate(Math.cos(a) * r * 0.49, Math.sin(a) * r * 0.49); ctx.rotate(a);
        ctx.fillStyle = "#34422b"; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.065, r * 0.034, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    } else {
      circle(ctx, -r * 0.16, 0, r * 0.075, "#6e492c"); circle(ctx, r * 0.16, 0, r * 0.075, "#6e492c");
    }
  } else {
    ctx.save(); ctx.rotate(-0.45); ctx.fillStyle = "#ffffff36";
    ctx.beginPath(); ctx.ellipse(-r * 0.21, -r * 0.5, r * 0.32, r * 0.13, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    if (fruit.kind === "orange" || fruit.kind === "lemon") {
      for (let i = 0; i < 18; i++) {
        const a = i * 2.4, d = r * Math.sqrt(i / 22);
        circle(ctx, Math.cos(a) * d, Math.sin(a) * d, 1, "#89521338");
      }
    }
  }
  if (!side && fruit.kind !== "kiwi" && fruit.kind !== "watermelon") {
    ctx.strokeStyle = "#7c5335"; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(0, -r + 4); ctx.quadraticCurveTo(-4, -r - 9, 3, -r - 13); ctx.stroke();
    ctx.fillStyle = "#8dd16d"; ctx.beginPath(); ctx.moveTo(1, -r - 6);
    ctx.quadraticCurveTo(r * 0.35, -r * 1.45, r * 0.62, -r * 1.13);
    ctx.quadraticCurveTo(r * 0.32, -r * 0.8, 1, -r - 6); ctx.fill();
  }
  ctx.restore();
}

export function paintGame(ctx: CanvasRenderingContext2D, game: Game, effects: Effects, ready: boolean): void {
  const { width, height } = game;
  ctx.clearRect(0, 0, width, height);
  // Static neon constellations stay crisp without animating a heavy backdrop.
  for (let i = 0; i < 45; i++) {
    const x = ((i * 137.508) % 997) / 997 * width;
    const y = ((i * 271.29) % 991) / 991 * height;
    circle(ctx, x, y, i % 4 === 0 ? 1.8 : .8, i % 3 === 0 ? "#d7ff4350" : "#75daff35");
  }
  ctx.strokeStyle = "#61eeff25"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(width * .07, height * .87);
  ctx.bezierCurveTo(width * .25, height * .95, width * .76, height * .95, width * .93, height * .87); ctx.stroke();
  ctx.strokeStyle = "#d7ff4335";
  ctx.beginPath(); ctx.moveTo(width * .18, height * .93); ctx.lineTo(width * .82, height * .93); ctx.stroke();
  if (ready) {
    const placements = [[0.12, 0.24], [0.86, 0.19], [0.86, 0.73], [0.13, 0.78], [0.63, 0.91]];
    fruitKinds.forEach((kind, i) => drawFruit(ctx, { id: i, kind, x: width * placements[i][0], y: height * placements[i][1], radius: Math.min(135, width * 0.11), rotation: i * 0.65 - 0.3, vx: 0, vy: 0, spin: 0 }));
  }
  for (const p of effects.particles) {
    ctx.globalAlpha = Math.min(1, p.life / p.maxLife);
    if (p.shard) {
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.moveTo(p.x, p.y - p.size * 2); ctx.lineTo(p.x + p.size, p.y); ctx.lineTo(p.x, p.y + p.size); ctx.lineTo(p.x - p.size, p.y); ctx.closePath(); ctx.fill();
    } else circle(ctx, p.x, p.y, p.size, p.color);
  }
  ctx.globalAlpha = 1;
  for (const half of effects.halves) { ctx.globalAlpha = Math.min(1, half.life * 3); drawFruit(ctx, half, half.side); }
  ctx.globalAlpha = 1;
  for (const fruit of game.fruits) {
    ctx.strokeStyle = game.frenzyLeft > 0 ? "#d7ff4355" : "#61eeff20";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(fruit.x, fruit.y, fruit.radius + 7, 0, Math.PI * 2); ctx.stroke();
    drawFruit(ctx, fruit);
  }
  ctx.lineCap = "round";
  for (const trail of effects.trails) {
    paintTrail(ctx, trail, width);
  }
  ctx.textAlign = "center"; ctx.font = `900 ${Math.max(20, Math.min(38, width / 32))}px 'Segoe UI', sans-serif`;
  for (const popup of effects.popups) {
    ctx.globalAlpha = Math.min(1, popup.life * 3); ctx.lineWidth = 4; ctx.strokeStyle = "#080f1e";
    ctx.strokeText(popup.text, popup.x, popup.y); ctx.fillStyle = "#d7ff43"; ctx.fillText(popup.text, popup.x, popup.y);
  }
  ctx.globalAlpha = 1;
}
