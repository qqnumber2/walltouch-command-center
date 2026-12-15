import { describe, expect, it } from "vitest";
import { createGame, difficultyProfile, segmentHitsCircle, sliceGame, spawnWave, stepGame, type Fruit } from "./engine";

const fruit = (id = 1): Fruit => ({ id, kind: "apple", x: 200, y: 200, vx: 0, vy: 0, radius: 35, rotation: 0, spin: 0 });

describe("fruit simulation", () => {
  it("raises both batch size and frequency at every difficulty step", () => {
    for (let level = 2; level <= 10; level++) {
      const easier = difficultyProfile(level - 1);
      const harder = difficultyProfile(level);
      expect(harder.averageCount).toBeGreaterThan(easier.averageCount);
      expect(harder.minDelay).toBeLessThan(easier.minDelay);
      expect(harder.maxDelay).toBeLessThan(easier.maxDelay);
    }
    expect(difficultyProfile(-20)).toEqual(difficultyProfile(1));
    expect(difficultyProfile(100)).toEqual(difficultyProfile(10));
  });

  it("varies count, timing, fruit type and trajectory with the random source", () => {
    const low = createGame(800, 650), high = createGame(800, 650);
    spawnWave(low, 5, () => 0);
    spawnWave(high, 5, () => 0.999);
    expect(high.fruits.length).toBeGreaterThan(low.fruits.length);
    expect(high.nextWave).toBeGreaterThan(low.nextWave);
    expect(high.fruits[0].kind).not.toBe(low.fruits[0].kind);
    expect(high.fruits[0].vx).not.toBe(low.fruits[0].vx);
  });

  it("catches fast swipes even when both endpoints miss the fruit", () => {
    expect(segmentHitsCircle({ x: 0, y: 200 }, { x: 400, y: 200 }, fruit())).toBe(true);
    expect(segmentHitsCircle({ x: 0, y: 240 }, { x: 400, y: 240 }, fruit())).toBe(false);
    expect(segmentHitsCircle({ x: 200, y: 200 }, { x: 200, y: 200 }, fruit())).toBe(true);
  });

  it("scores each fruit once and awards a combo within one contact", () => {
    const game = createGame(800, 650);
    game.fruits = [fruit(1), { ...fruit(2), x: 300 }, { ...fruit(3), x: 500 }];
    const first = sliceGame(game, { x: 100, y: 200 }, { x: 350, y: 200 }, 0);
    expect(first.hits).toHaveLength(2);
    expect(game.sliced).toBe(2);
    expect(game.score).toBe(20);
    expect(sliceGame(game, { x: 100, y: 200 }, { x: 350, y: 200 }, first.combo).hits).toHaveLength(0);
    sliceGame(game, { x: 350, y: 200 }, { x: 550, y: 200 }, first.combo);
    expect(game.score).toBe(45);
    expect(game.bestCombo).toBe(3);
    expect(game.fruits).toHaveLength(0);
  });

  it("counts fallen fruit only once and never counts ascending fruit as missed", () => {
    const game = createGame(800, 650);
    game.nextWave = 10;
    game.fruits = [{ ...fruit(1), y: 700, vy: 150 }, { ...fruit(2), y: 680, vy: -700 }];
    stepGame(game, 0.02, 1);
    expect(game.missed).toBe(1);
    expect(game.fruits).toHaveLength(1);
    stepGame(game, 0.02, 1);
    expect(game.missed).toBe(1);
  });

  it("keeps long sessions bounded and resets to a fresh session", () => {
    const game = createGame(800, 650);
    for (let tick = 0; tick < 12000; tick++) stepGame(game, 1 / 60, 10);
    expect(game.fruits.length).toBeLessThanOrEqual(60);
    expect(game.missed).toBeGreaterThan(100);
    expect(createGame(800, 650)).toMatchObject({ score: 0, sliced: 0, missed: 0, bestCombo: 0, fruits: [] });
  });

  it("does not create a catch-up storm after a long frame gap", () => {
    const game = createGame(800, 650);
    stepGame(game, 120, 10);
    expect(game.fruits.length).toBeLessThanOrEqual(8);
    expect(game.missed).toBe(0);
  });
});

describe("arcade progression", () => {
  it("ends a score attack at 60 active seconds and rejects late cuts", () => {
    const game = createGame(800, 650, "arcade");
    game.nextWave = 100;
    for (let i = 0; i < 1200; i++) stepGame(game, 0.05, 3);
    expect(game.finished).toBe(true);
    expect(game.remaining).toBe(0);
    game.fruits = [fruit()];
    expect(sliceGame(game, { x: 0, y: 200 }, { x: 400, y: 200 }, 0).hits).toHaveLength(0);
    expect(game.score).toBe(0);
  });

  it("charges Frenzy through slicing and grants a temporary triple multiplier", () => {
    const game = createGame(800, 650);
    for (let i = 0; i < 20; i++) {
      game.fruits = [fruit(i)];
      sliceGame(game, {x:0,y:200}, {x:400,y:200}, 0);
    }
    expect(game.frenzyLeft).toBe(6);
    expect(game.frenzyCount).toBe(1);
    const before=game.score;
    game.fruits=[fruit(21)];
    sliceGame(game,{x:0,y:200},{x:400,y:200},0);
    expect(game.score-before).toBe(30);
    game.nextWave=100;
    for(let i=0;i<130;i++) stepGame(game,.05,3);
    expect(game.frenzyLeft).toBe(0);
  });

  it("drops the streak after inactivity and keeps endless sessions open", () => {
    const game=createGame(800,650,"endless");
    game.fruits=[fruit()];
    sliceGame(game,{x:0,y:200},{x:400,y:200},0);
    expect(game.streak).toBe(1);
    game.nextWave=100;
    for(let i=0;i<1300;i++) stepGame(game,.05,3);
    expect(game.streak).toBe(0);
    expect(game.finished).toBe(false);
  });

  it("scales touch targets and throws across a tall fullscreen arena", () => {
    const game=createGame(1440,2560);
    spawnWave(game,3,()=>.5);
    expect(game.fruits[0].radius).toBeGreaterThan(60);
    for(let i=0;i<20;i++) stepGame(game,.05,3,()=>.5);
    expect(game.fruits[0].y).toBeLessThan(game.height*.65);
    expect(game.fruits[0].y).toBeGreaterThan(120);
  });
});
