import { canonicalHomeLayout, homeLayoutSchema, type HomeLayout } from "../shared/homeLayout";
import type { AtomicJsonInspection, AtomicJsonWriteOptions } from "./storage";
import { HomeLayoutFileLock, HomeLayoutStore } from "./homeLayoutStore";

function cloneLayout(layout: HomeLayout = canonicalHomeLayout): HomeLayout {
  return homeLayoutSchema.parse(layout);
}

function alternateLayout(): HomeLayout {
  const layout = cloneLayout();
  const photos = layout.activeItems.find((item) => item.moduleId === "photos")!;
  const recipes = layout.activeItems.find((item) => item.moduleId === "recipes")!;
  photos.x = 2;
  recipes.x = 0;
  return homeLayoutSchema.parse(layout);
}

class FakeStorage {
  readonly writes: Array<{ value: HomeLayout; options: AtomicJsonWriteOptions<HomeLayout> }> = [];
  failInspection = false;
  failWrites = false;
  beforeWrite: (() => Promise<void>) | undefined;

  constructor(public inspection: AtomicJsonInspection<HomeLayout>) {}

  async inspect(): Promise<AtomicJsonInspection<HomeLayout>> {
    if (this.failInspection) throw new Error("injected inspection failure");
    return structuredClone(this.inspection);
  }

  async write(value: HomeLayout, options: AtomicJsonWriteOptions<HomeLayout> = {}): Promise<void> {
    this.writes.push({ value: cloneLayout(value), options: structuredClone(options) });
    await this.beforeWrite?.();
    if (this.failWrites) throw new Error("injected write failure");
  }
}

function primaryStorage(layout: HomeLayout = canonicalHomeLayout): FakeStorage {
  return new FakeStorage({
    primary: { status: "valid", value: cloneLayout(layout) },
    backup: { status: "missing" }
  });
}

describe("HomeLayoutFileLock", () => {
  it("serializes operations in admission order and continues after rejection", async () => {
    const lock = new HomeLayoutFileLock();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    const first = lock.run(async () => {
      order.push("first-start");
      await firstGate;
      order.push("first-end");
      throw new Error("first failed");
    });
    const second = lock.run(async () => {
      order.push("second");
      return 2;
    });

    await Promise.resolve();
    expect(order).toEqual(["first-start"]);
    releaseFirst();
    await expect(first).rejects.toThrow("first failed");
    await expect(second).resolves.toBe(2);
    expect(order).toEqual(["first-start", "first-end", "second"]);
  });
});

describe("HomeLayoutStore recovery", () => {
  it.each([
    {
      name: "valid primary",
      inspection: {
        primary: { status: "valid" as const, value: alternateLayout() },
        backup: { status: "missing" as const }
      },
      expectedLayout: alternateLayout(),
      recovery: "none"
    },
    {
      name: "valid backup after corrupt primary",
      inspection: {
        primary: { status: "json-invalid" as const },
        backup: { status: "valid" as const, value: alternateLayout() }
      },
      expectedLayout: alternateLayout(),
      recovery: "backup"
    },
    {
      name: "canonical fallback",
      inspection: {
        primary: { status: "missing" as const },
        backup: { status: "schema-invalid" as const, detectedVersion: null }
      },
      expectedLayout: canonicalHomeLayout,
      recovery: "canonical"
    },
    {
      name: "safe home on I/O error",
      inspection: {
        primary: { status: "io-error" as const },
        backup: { status: "valid" as const, value: alternateLayout() }
      },
      expectedLayout: canonicalHomeLayout,
      recovery: "safe-home"
    },
    {
      name: "safe home when backup inspection fails despite a valid primary",
      inspection: {
        primary: { status: "valid" as const, value: alternateLayout() },
        backup: { status: "io-error" as const }
      },
      expectedLayout: canonicalHomeLayout,
      recovery: "safe-home"
    },
    {
      name: "safe home when backup inspection fails beside a newer primary",
      inspection: {
        primary: { status: "schema-invalid" as const, detectedVersion: 2 },
        backup: { status: "io-error" as const }
      },
      expectedLayout: canonicalHomeLayout,
      recovery: "safe-home"
    },
    {
      name: "read-only canonical on newer primary",
      inspection: {
        primary: { status: "schema-invalid" as const, detectedVersion: 2 },
        backup: { status: "valid" as const, value: alternateLayout() }
      },
      expectedLayout: canonicalHomeLayout,
      recovery: "newer-version"
    }
  ])("selects $name without writing", async ({ inspection, expectedLayout, recovery }) => {
    const storage = new FakeStorage(inspection);
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock() });

    expect(await store.initialize()).toEqual({
      layout: expectedLayout,
      layoutVersion: 0,
      undoAvailableUntilMs: null,
      recovery
    });
    expect(storage.writes).toEqual([]);
  });

  it("treats a newer backup as read-only when it is the only potential authority", async () => {
    const storage = new FakeStorage({
      primary: { status: "missing" },
      backup: { status: "schema-invalid", detectedVersion: 3 }
    });
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock() });

    expect((await store.initialize()).recovery).toBe("newer-version");
  });

  it("fails closed into read-only Safe Home if inspection itself rejects", async () => {
    const storage = primaryStorage(alternateLayout());
    storage.failInspection = true;
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock() });

    await expect(store.initialize()).resolves.toMatchObject({
      recovery: "safe-home",
      layout: canonicalHomeLayout,
      layoutVersion: 0,
      undoAvailableUntilMs: null
    });
    await expect(store.commit(alternateLayout(), 0)).resolves.toMatchObject({
      status: "rejected",
      reason: "read-only"
    });
  });
});

describe("HomeLayoutStore transactions", () => {
  it("serializes concurrent commits and performs CAS inside the shared lock", async () => {
    const storage = primaryStorage();
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });
    storage.beforeWrite = () => writeGate;
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => 1000 });

    const first = store.commit(alternateLayout(), 0);
    const second = store.commit(cloneLayout(), 0);
    await vi.waitFor(() => expect(storage.writes).toHaveLength(1));
    releaseWrite();

    await expect(first).resolves.toMatchObject({ status: "ok", state: { layoutVersion: 1 } });
    await expect(second).resolves.toMatchObject({
      status: "rejected",
      reason: "stale-version",
      state: { layoutVersion: 1, layout: alternateLayout() }
    });
    expect(storage.writes).toHaveLength(1);
    expect(storage.writes[0].options.backup).toEqual(canonicalHomeLayout);
  });

  it("rejects malformed proposals and previews valid proposals without mutation", async () => {
    const storage = primaryStorage();
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock() });

    await expect(store.preview({ ...canonicalHomeLayout, activeItems: [] })).resolves.toMatchObject({
      status: "rejected",
      reason: "invalid-proposal",
      state: { layoutVersion: 0, layout: canonicalHomeLayout }
    });
    await expect(store.commit({ ...canonicalHomeLayout, activeItems: [] }, 0)).resolves.toMatchObject({
      status: "rejected",
      reason: "invalid-proposal",
      state: { layoutVersion: 0, layout: canonicalHomeLayout }
    });
    await expect(store.preview(alternateLayout())).resolves.toMatchObject({
      status: "ok",
      state: { layoutVersion: 0, layout: alternateLayout() }
    });
    expect((await store.get()).state.layout).toEqual(canonicalHomeLayout);
    expect(storage.writes).toEqual([]);
  });

  it("keeps authoritative state and undo unchanged when a verified write fails", async () => {
    const storage = primaryStorage();
    storage.failWrites = true;
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => 2000 });

    await expect(store.commit(alternateLayout(), 0)).resolves.toMatchObject({
      status: "rejected",
      reason: "write-failed",
      state: { layoutVersion: 0, undoAvailableUntilMs: null, layout: canonicalHomeLayout }
    });
    expect(storage.writes[0].options.backup).toEqual(canonicalHomeLayout);
    expect(await store.get()).toMatchObject({
      status: "ok",
      state: { layoutVersion: 0, undoAvailableUntilMs: null, layout: canonicalHomeLayout }
    });
  });

  it.each([
    {
      recovery: "backup",
      inspection: {
        primary: { status: "json-invalid" as const },
        backup: { status: "valid" as const, value: alternateLayout() }
      },
      proposal: cloneLayout(),
      prior: alternateLayout()
    },
    {
      recovery: "canonical",
      inspection: {
        primary: { status: "missing" as const },
        backup: { status: "missing" as const }
      },
      proposal: alternateLayout(),
      prior: cloneLayout()
    }
  ])("preserves the $recovery authoritative layout as the explicit first-write backup", async ({ inspection, proposal, prior }) => {
    const storage = new FakeStorage(inspection);
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => 1000 });

    await expect(store.commit(proposal, 0)).resolves.toMatchObject({
      status: "ok",
      state: { recovery: "none", layoutVersion: 1, layout: proposal }
    });
    expect(storage.writes).toEqual([{ value: proposal, options: { backup: prior } }]);
  });

  it.each([
    { elapsedMs: 9999, expectedStatus: "ok", expectedReason: undefined },
    { elapsedMs: 10000, expectedStatus: "rejected", expectedReason: "undo-expired" }
  ])("enforces the one-shot undo boundary at $elapsedMs ms", async ({ elapsedMs, expectedStatus, expectedReason }) => {
    let now = 5000;
    const storage = primaryStorage();
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => now });
    const committed = await store.commit(alternateLayout(), 0);
    expect(committed).toMatchObject({
      status: "ok",
      state: { layoutVersion: 1, undoAvailableUntilMs: 15000 }
    });

    now += elapsedMs;
    const undone = await store.undo(1);
    expect(undone.status).toBe(expectedStatus);
    if (expectedReason) expect(undone).toMatchObject({ reason: expectedReason, state: { layoutVersion: 1 } });
    else {
      expect(undone).toMatchObject({
        status: "ok",
        state: { layoutVersion: 2, undoAvailableUntilMs: null, layout: canonicalHomeLayout }
      });
      await expect(store.undo(2)).resolves.toMatchObject({ status: "rejected", reason: "undo-expired" });
      expect(storage.writes[1]).toEqual({
        value: canonicalHomeLayout,
        options: { backup: alternateLayout() }
      });
    }
  });

  it("uses the post-write clock for the lease and clears it through the injected timer", async () => {
    let now = 100;
    let timerCallback: (() => void) | undefined;
    const clearTimer = vi.fn();
    const storage = primaryStorage();
    storage.beforeWrite = async () => { now = 250; };
    const store = new HomeLayoutStore({
      storage,
      lock: new HomeLayoutFileLock(),
      now: () => now,
      setTimer: (callback) => {
        timerCallback = callback;
        return 17;
      },
      clearTimer
    });

    await expect(store.commit(alternateLayout(), 0)).resolves.toMatchObject({
      state: { undoAvailableUntilMs: 10250 }
    });
    now = 10250;
    timerCallback?.();
    await vi.waitFor(async () => expect((await store.get()).state.undoAvailableUntilMs).toBeNull());
    expect(clearTimer).toHaveBeenCalledWith(17);
  });

  it("reschedules an early expiry callback so undo remains usable at 9,999 milliseconds", async () => {
    let now = 1000;
    const callbacks: Array<() => void> = [];
    const storage = primaryStorage();
    const store = new HomeLayoutStore({
      storage,
      lock: new HomeLayoutFileLock(),
      now: () => now,
      setTimer: (callback) => {
        callbacks.push(callback);
        return callbacks.length;
      },
      clearTimer: vi.fn()
    });
    await store.commit(alternateLayout(), 0);

    now = 10_999;
    callbacks[0]();
    await vi.waitFor(() => expect(callbacks).toHaveLength(2));
    await expect(store.undo(1)).resolves.toMatchObject({ status: "ok", state: { layoutVersion: 2 } });
  });

  it("keeps timer adapter failures outside the verified transaction result", async () => {
    const storage = primaryStorage();
    const store = new HomeLayoutStore({
      storage,
      lock: new HomeLayoutFileLock(),
      now: () => 1000,
      setTimer: () => { throw new Error("timer unavailable"); },
      clearTimer: () => { throw new Error("timer cleanup unavailable"); }
    });

    await expect(store.commit(alternateLayout(), 0)).resolves.toMatchObject({
      status: "ok",
      state: { layoutVersion: 1, undoAvailableUntilMs: 11000 }
    });
    await expect(store.undo(1)).resolves.toMatchObject({
      status: "ok",
      state: { layoutVersion: 2, undoAvailableUntilMs: null }
    });
  });

  it("preserves the live undo lease when the undo write fails", async () => {
    let now = 1000;
    const storage = primaryStorage();
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => now });
    await store.commit(alternateLayout(), 0);
    storage.failWrites = true;
    now = 2000;

    await expect(store.undo(1)).resolves.toMatchObject({
      status: "rejected",
      reason: "write-failed",
      state: { layoutVersion: 1, layout: alternateLayout(), undoAvailableUntilMs: 11000 }
    });
    storage.failWrites = false;
    await expect(store.undo(1)).resolves.toMatchObject({
      status: "ok",
      state: { layoutVersion: 2, layout: canonicalHomeLayout, undoAvailableUntilMs: null }
    });
  });

  it.each(["safe-home", "newer-version"] as const)("keeps %s recovery read-only while allowing preview", async (recovery) => {
    const inspection: AtomicJsonInspection<HomeLayout> = recovery === "safe-home"
      ? { primary: { status: "io-error" }, backup: { status: "missing" } }
      : { primary: { status: "schema-invalid", detectedVersion: 2 }, backup: { status: "missing" } };
    const storage = new FakeStorage(inspection);
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock() });

    await expect(store.preview(alternateLayout())).resolves.toMatchObject({ status: "ok" });
    await expect(store.commit(alternateLayout(), 0)).resolves.toMatchObject({ status: "rejected", reason: "read-only" });
    await expect(store.undo(0)).resolves.toMatchObject({ status: "rejected", reason: "read-only" });
    await expect(store.reset()).resolves.toMatchObject({ status: "rejected", reason: "read-only" });
    expect(storage.writes).toEqual([]);
  });

  it("previews reset without writing, changing authority, or consuming an undo lease", async () => {
    let now = 1000;
    const storage = primaryStorage();
    const store = new HomeLayoutStore({ storage, lock: new HomeLayoutFileLock(), now: () => now });
    await store.commit(alternateLayout(), 0);
    now = 2000;

    await expect(store.reset()).resolves.toMatchObject({
      status: "ok",
      state: { layout: canonicalHomeLayout, layoutVersion: 1, undoAvailableUntilMs: 11000 }
    });
    await expect(store.get()).resolves.toMatchObject({
      status: "ok",
      state: { layout: alternateLayout(), layoutVersion: 1, undoAvailableUntilMs: 11000 }
    });
    expect(storage.writes).toHaveLength(1);
  });
});
