import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { AtomicJsonStore } from "./storage";

const schema = z.object({ version: z.literal(1), value: z.number().int() });

describe("AtomicJsonStore", () => {
  let directory = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-store-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("recovers the last validated backup after primary corruption", async () => {
    const path = join(directory, "settings.json");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });
    await store.write({ version: 1, value: 1 });
    await store.write({ version: 1, value: 2 });
    await writeFile(path, "{broken", "utf8");

    expect(await store.read()).toEqual({ version: 1, value: 1 });
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ version: 1, value: 1 });
  }, 15000);

  it("serializes concurrent writes and verifies the final document", async () => {
    const store = new AtomicJsonStore(join(directory, "data.json"), schema, { version: 1, value: 0 });
    await Promise.all(Array.from({ length: 6 }, (_, value) => store.write({ version: 1, value })));
    expect(await store.read()).toEqual({ version: 1, value: 5 });
  }, 15000);

  it("uses safe defaults when primary and backup are invalid", async () => {
    const path = join(directory, "data.json");
    await writeFile(path, "null", "utf8");
    await writeFile(`${path}.bak`, "[]", "utf8");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 7 });
    expect(await store.read()).toEqual({ version: 1, value: 7 });
  });

  it("reports a validated primary document as the cache source", async () => {
    const path = join(directory, "data.json");
    await writeFile(path, JSON.stringify({ version: 1, value: 3 }), "utf8");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });

    expect(await store.readWithSource()).toEqual({
      source: "primary",
      value: { version: 1, value: 3 }
    });
  });

  it("reports and repairs a validated backup document as the cache source", async () => {
    const path = join(directory, "data.json");
    await writeFile(path, "{broken", "utf8");
    await writeFile(`${path}.bak`, JSON.stringify({ version: 1, value: 4 }), "utf8");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });

    expect(await store.readWithSource()).toEqual({
      source: "backup",
      value: { version: 1, value: 4 }
    });
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ version: 1, value: 4 });
  });

  it("returns a validated backup when primary repair cannot be written", async () => {
    const path = join(directory, "blocked-primary");
    await mkdir(path);
    await writeFile(`${path}.bak`, JSON.stringify({ version: 1, value: 5 }), "utf8");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });

    await expect(store.readWithSource()).resolves.toEqual({
      source: "backup",
      value: { version: 1, value: 5 }
    });
  });

  it("reports cloned defaults when neither document validates", async () => {
    const path = join(directory, "data.json");
    await writeFile(path, "null", "utf8");
    await writeFile(`${path}.bak`, "[]", "utf8");
    const defaults = { version: 1 as const, value: 7 };
    const store = new AtomicJsonStore(path, schema, defaults);

    const result = await store.readWithSource();
    expect(result).toEqual({ source: "default", value: defaults });
    result.value.value = 99;
    expect((await store.readWithSource()).value).toEqual(defaults);
  });

  it("inspects primary and backup without changing either document", async () => {
    const path = join(directory, "data.json");
    const primaryBytes = "{broken-primary";
    const backupBytes = JSON.stringify({ version: 1, value: 4 });
    await writeFile(path, primaryBytes, "utf8");
    await writeFile(`${path}.bak`, backupBytes, "utf8");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });

    expect(await store.inspect()).toEqual({
      primary: { status: "json-invalid" },
      backup: { status: "valid", value: { version: 1, value: 4 } }
    });
    expect(await readFile(path, "utf8")).toBe(primaryBytes);
    expect(await readFile(`${path}.bak`, "utf8")).toBe(backupBytes);
  });

  it("distinguishes missing, schema-invalid versions, and I/O errors", async () => {
    const path = join(directory, "data.json");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });
    expect(await store.inspect()).toEqual({
      primary: { status: "missing" },
      backup: { status: "missing" }
    });

    await writeFile(path, JSON.stringify({ version: 2, value: 9 }), "utf8");
    await writeFile(`${path}.bak`, JSON.stringify({ version: "future", value: 9 }), "utf8");
    expect(await store.inspect()).toEqual({
      primary: { status: "schema-invalid", detectedVersion: 2 },
      backup: { status: "schema-invalid", detectedVersion: null }
    });

    await rm(path);
    await rm(`${path}.bak`);
    const blockedPath = join(directory, "blocking-directory");
    await mkdir(blockedPath);
    await mkdir(`${blockedPath}.bak`);
    const blocked = new AtomicJsonStore(blockedPath, schema, { version: 1, value: 0 });
    expect(await blocked.inspect()).toEqual({
      primary: { status: "io-error" },
      backup: { status: "io-error" }
    });
  });

  it("writes an explicitly supplied authoritative backup before the new primary", async () => {
    const path = join(directory, "data.json");
    const store = new AtomicJsonStore(path, schema, { version: 1, value: 0 });

    await store.write({ version: 1, value: 2 }, { backup: { version: 1, value: 1 } });

    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ version: 1, value: 2 });
    expect(JSON.parse(await readFile(`${path}.bak`, "utf8"))).toEqual({ version: 1, value: 1 });
  });
});
