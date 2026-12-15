export type FruitKind = "apple" | "orange" | "watermelon" | "lemon" | "kiwi";
export const fruitKinds: readonly FruitKind[] = ["apple", "orange", "watermelon", "lemon", "kiwi"];
export interface Point { x: number; y: number }
export interface Fruit extends Point {
  id: number;
  kind: FruitKind;
  vx: number;
  vy: number;
  radius: number;
  rotation: number;
  spin: number;
}
export type GameMode = "arcade" | "endless";
export interface Game {
  mode: GameMode;
  elapsed: number;
  remaining: number;
  finished: boolean;
  streak: number;
  lastSlice: number;
  charge: number;
  frenzyLeft: number;
  frenzyCount: number;
  width: number;
  height: number;
  fruits: Fruit[];
  nextWave: number;
  nextId: number;
  score: number;
  sliced: number;
  missed: number;
  bestCombo: number;
}

export function difficultyProfile(value: number): { averageCount: number; minDelay: number; maxDelay: number } {
  const t = (Math.max(1, Math.min(10, Number.isFinite(value) ? value : 1)) - 1) / 9;
  return { averageCount: 1.7 + t * 4.6, minDelay: 1.25 - t * 0.89, maxDelay: 2.5 - t * 1.7 };
}

export function createGame(width: number, height: number, mode: GameMode = "endless"): Game {
  return { mode, elapsed: 0, remaining: 60, finished: false, streak: 0, lastSlice: -10, charge: 0, frenzyLeft: 0, frenzyCount: 0, width, height, fruits: [], nextWave: 0.35, nextId: 1, score: 0, sliced: 0, missed: 0, bestCombo: 0 };
}

export function spawnWave(game: Game, difficulty: number, random = Math.random): void {
  const profile = difficultyProfile(difficulty);
  const count = Math.max(1, Math.round(profile.averageCount - 1.2 + random() * 2.4));
  game.nextWave = profile.minDelay + random() * (profile.maxDelay - profile.minDelay);
  for (let i = 0; i < count && game.fruits.length < 60; i++) {
    const radius = Math.max(32, Math.min(92, Math.min(game.width, game.height) * 0.064)) * (0.85 + random() * 0.25);
    const x = game.width * (0.12 + random() * 0.76);
    const targetX = game.width * (0.18 + random() * 0.64);
    game.fruits.push({
      id: game.nextId++, kind: fruitKinds[Math.floor(random() * fruitKinds.length)],
      x, y: game.height + radius,
      vx: (targetX - x) * 0.65,
      vy: -game.height * (1.25 + random() * 0.29),
      radius, rotation: random() * Math.PI * 2, spin: (random() - 0.5) * 4
    });
  }
}

export function stepGame(game: Game, delta: number, difficulty: number, random = Math.random): void {
  if (game.finished) return;
  const activeTime = Number.isFinite(delta) ? Math.max(0, delta) : 0;
  game.elapsed += activeTime;
  if (game.mode === "arcade") {
    game.remaining = Math.max(0, 60 - game.elapsed);
    if (game.remaining < 0.000001) { game.remaining = 0; game.finished = true; return; }
  }
  game.frenzyLeft = Math.max(0, game.frenzyLeft - activeTime);
  if (game.elapsed - game.lastSlice > 2) game.streak = 0;
  if (game.elapsed - game.lastSlice > 3) game.charge = Math.max(0, game.charge - activeTime * 3);
  const dt = Math.min(0.05, activeTime);
  const gravity = game.height * 1.5;
  game.nextWave -= dt * (game.frenzyLeft > 0 ? 1.5 : 1);
  if (game.nextWave <= 0) spawnWave(game, difficulty, random);
  game.fruits = game.fruits.filter((fruit) => {
    fruit.x += fruit.vx * dt;
    fruit.y += fruit.vy * dt + gravity * dt * dt / 2;
    fruit.vy += gravity * dt;
    fruit.rotation += fruit.spin * dt;
    if (fruit.vy > 0 && fruit.y - fruit.radius > game.height) {
      game.missed++;
      game.charge = Math.max(0, game.charge - 5);
      return false;
    }
    return true;
  });
}

export function segmentHitsCircle(start: Point, end: Point, circle: Point & { radius: number }): boolean {
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((circle.x - start.x) * dx + (circle.y - start.y) * dy) / lengthSquared));
  return (start.x + t * dx - circle.x) ** 2 + (start.y + t * dy - circle.y) ** 2 <= circle.radius ** 2;
}

export function sliceGame(game: Game, start: Point, end: Point, previousCombo: number): { hits: Fruit[]; combo: number } {
  const hits: Fruit[] = [];
  if (game.finished) return { hits, combo: 0 };
  let combo = previousCombo;
  game.fruits = game.fruits.filter((fruit) => {
    if (!segmentHitsCircle(start, end, fruit)) return true;
    hits.push(fruit);
    combo++;
    game.sliced++;
    game.streak = game.elapsed - game.lastSlice <= 2 ? game.streak + 1 : 1;
    game.lastSlice = game.elapsed;
    game.score += (10 + (combo >= 3 ? 15 : 0)) * (game.frenzyLeft > 0 ? 3 : game.streak >= 10 ? 2 : 1);
    if (game.frenzyLeft <= 0) {
      game.charge += 5;
      if (game.charge >= 100) { game.frenzyLeft = 6; game.charge = 0; game.frenzyCount++; }
    }
    game.bestCombo = Math.max(game.bestCombo, combo);
    return false;
  });
  return { hits, combo };
}
