import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  informationDocumentV1Schema,
  storedInformationEnvelopeV1Schema,
  type InformationDocumentV1,
  type LocalInformationState,
  type StoredInformationEnvelopeV1
} from "../shared/information";
import { InformationStore } from "./informationStore";
import { AtomicJsonStore } from "./storage";

type LocalTask = LocalInformationState["tasks"][number];

function task(id: string, position: number): LocalTask {
  return {
    id,
    source: "local",
    taskListId: "local-inbox",
    title: `Task ${id}`,
    notes: "",
    dueDate: null,
    completed: false,
    important: false,
    position,
    createdAt: "2026-09-02T12:00:00.000Z",
    updatedAt: "2026-09-02T12:00:00.000Z"
  };
}

function documentWithTasks(...tasks: LocalTask[]): InformationDocumentV1 {
  return informationDocumentV1Schema.parse({
    version: 1,
    local: { ...defaultLocalInformationState, tasks },
    google: emptyGoogleInformationCache
  });
}

function defaults(): InformationDocumentV1 {
  return documentWithTasks();
}

function fileStore(path: string): InformationStore {
  const storage = new AtomicJsonStore<StoredInformationEnvelopeV1>(
    path,
    storedInformationEnvelopeV1Schema,
    defaults()
  );
  return new InformationStore({ storage });
}

describe("InformationStore recovery", () => {
  let directory = "";
  let path = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-information-store-"));
    path = join(directory, "information.json");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("starts writable with the default selected local inbox", async () => {
    const loaded = await fileStore(path).load();

    expect(loaded.document.local.taskLists).toEqual([
      expect.objectContaining({ id: "local-inbox", source: "local", selected: true })
    ]);
    expect(loaded).toMatchObject({ readOnly: false, recovery: "none" });
  });

  it("recovers a valid V1 backup after primary corruption", async () => {
    const prior = documentWithTasks(task("prior", 0));
    const latest = documentWithTasks(task("latest", 0));
    const storage = new AtomicJsonStore<StoredInformationEnvelopeV1>(path, storedInformationEnvelopeV1Schema, defaults());
    await storage.write(prior);
    await storage.write(latest);
    await writeFile(path, "{broken-primary", "utf8");

    const loaded = await new InformationStore({ storage }).load();

    expect(loaded).toMatchObject({ readOnly: false, recovery: "backup" });
    expect(loaded.document.local.tasks.map(({ id }) => id)).toEqual(["prior"]);
  });

  it("keeps an inspected future primary read-only instead of replacing it from a V1 backup", async () => {
    const future = { version: 2, local: defaultLocalInformationState, google: emptyGoogleInformationCache };
    await writeFile(path, JSON.stringify(future), "utf8");
    await writeFile(`${path}.bak`, JSON.stringify(documentWithTasks(task("backup", 0))), "utf8");

    const loaded = await fileStore(path).load();

    expect(loaded).toMatchObject({ readOnly: true, recovery: "newer-version" });
    expect(loaded.document.local.tasks).toEqual([]);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(future);
  });

  it("enters read-only safe-empty recovery when local state is malformed", async () => {
    await writeFile(path, JSON.stringify({
      version: 1,
      local: { ...defaultLocalInformationState, taskLists: [] },
      google: emptyGoogleInformationCache
    }), "utf8");

    const loaded = await fileStore(path).load();

    expect(loaded).toMatchObject({ readOnly: true, recovery: "safe-empty" });
    expect(loaded.document.local).toEqual(defaultLocalInformationState);
  });

  it("rebuilds only a malformed Google cache while preserving valid local records", async () => {
    const local = { ...defaultLocalInformationState, tasks: [task("survives", 0)] };
    await writeFile(path, JSON.stringify({ version: 1, local, google: { malformed: true } }), "utf8");

    const loaded = await fileStore(path).load();

    expect(loaded).toMatchObject({ readOnly: false, recovery: "provider-cache-rebuilt" });
    expect(loaded.document.local.tasks.map(({ id }) => id)).toEqual(["survives"]);
    expect(loaded.document.google).toEqual(emptyGoogleInformationCache);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      version: 1,
      local,
      google: emptyGoogleInformationCache
    });
  });

  it("returns deeply frozen snapshots that cannot mutate store authority", async () => {
    const store = fileStore(path);
    const loaded = await store.load();

    expect(Object.isFrozen(loaded)).toBe(true);
    expect(Object.isFrozen(loaded.document)).toBe(true);
    expect(Object.isFrozen(loaded.document.local)).toBe(true);
    expect(Object.isFrozen(loaded.document.local.tasks)).toBe(true);
    expect(store.snapshot()).not.toBe(loaded);
    expect(store.snapshot()).toEqual(loaded);
  });
});

describe("InformationStore transactions", () => {
  let directory = "";
  let path = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "walltouch-information-transactions-"));
    path = join(directory, "information.json");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("serializes concurrent read-modify-write transactions in admission order", async () => {
    const store = fileStore(path);
    await store.load();
    const taskA = task("task-a", 0);
    const taskB = task("task-b", 1);

    await Promise.all([
      store.transact((document) => ({
        ...document,
        local: { ...document.local, tasks: [...document.local.tasks, taskA] }
      })),
      store.transact((document) => ({
        ...document,
        local: { ...document.local, tasks: [...document.local.tasks, taskB] }
      }))
    ]);

    expect(store.snapshot().document.local.tasks.map(({ id }) => id)).toEqual([taskA.id, taskB.id]);
    expect(informationDocumentV1Schema.parse(JSON.parse(await readFile(path, "utf8"))).local.tasks.map(({ id }) => id))
      .toEqual([taskA.id, taskB.id]);
  });

  it("rejects a malformed candidate without writing or changing the published snapshot", async () => {
    const store = fileStore(path);
    const before = await store.load();

    await expect(store.transact((document) => ({
      ...document,
      local: { ...document.local, taskLists: [] }
    }))).rejects.toThrow();

    expect(store.snapshot()).toEqual(before);
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each(["safe-empty", "newer-version"] as const)("rejects transactions while %s recovery is read-only", async (recovery) => {
    const primary = recovery === "newer-version"
      ? { version: 2, local: defaultLocalInformationState, google: emptyGoogleInformationCache }
      : { version: 1, local: { ...defaultLocalInformationState, taskLists: [] }, google: emptyGoogleInformationCache };
    await writeFile(path, JSON.stringify(primary), "utf8");
    const store = fileStore(path);
    await store.load();

    await expect(store.transact((document) => document)).rejects.toThrow(/read-only/i);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(primary);
  });
});
