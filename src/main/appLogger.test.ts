import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  APP_LOG_FILE_COUNT,
  APP_LOG_TOTAL_BYTES,
  AppLogger,
  appLogCodeSchema
} from "./appLogger";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "walltouch-logs-"));
  roots.push(root);
  return root;
}

describe("AppLogger", () => {
  it("writes only structured closed-code records", async () => {
    const root = await makeRoot();
    const logger = new AppLogger({ directory: root, now: () => new Date("2026-08-30T12:00:00.000Z") });

    await logger.write("APP_STARTED");

    const record = JSON.parse((await readFile(join(root, "walltouch.log"), "utf8")).trim()) as Record<string, unknown>;
    expect(record).toEqual({ version: 1, timestamp: "2026-08-30T12:00:00.000Z", level: "info", code: "APP_STARTED" });
    expect(appLogCodeSchema.safeParse("https://provider.example/?token=secret").success).toBe(false);
    await expect(logger.write("raw secret" as never)).rejects.toThrow();
  });

  it("rotates within five files and a 5 MB total production cap", async () => {
    expect(APP_LOG_FILE_COUNT).toBe(5);
    expect(APP_LOG_TOTAL_BYTES).toBe(5 * 1024 * 1024);
    const root = await makeRoot();
    const logger = new AppLogger({
      directory: root,
      maxFiles: 5,
      maxTotalBytes: 2_000,
      now: () => new Date("2026-08-30T12:00:00.000Z")
    });

    for (let index = 0; index < 100; index += 1) await logger.write("SHELL_RENDERER_CRASHED");

    const names = (await readdir(root)).filter((name) => name.startsWith("walltouch") && name.endsWith(".log"));
    const sizes = await Promise.all(names.map(async (name) => (await stat(join(root, name))).size));
    expect(names.sort()).toEqual(["walltouch.1.log", "walltouch.2.log", "walltouch.3.log", "walltouch.4.log", "walltouch.log"]);
    expect(sizes.every((size) => size <= 400)).toBe(true);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(2_000);
  });
});
