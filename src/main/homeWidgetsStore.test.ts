import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { HomeWidgetsStore } from "./homeWidgetsStore";
import { defaultHomeWidgets } from "../shared/homeWidgets";

it("persists widget changes across reopen and rejects stale revisions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wt-widgets-"));
  try {
    const store = new HomeWidgetsStore(join(dir, "widgets.json"));
    const initial = await store.get();
    const changed = { ...initial, customized: true, tasksMode: "reminders" as const, calendarMode: "month" as const, widgets: initial.widgets.map(item => item.id === "news" ? { ...item, visible: false, width: 3 as const } : item) };
    const saved = await store.save(changed);
    expect(saved.revision).toBe(1);
    expect(saved.tasksMode).toBe("reminders");
    expect(saved.calendarMode).toBe("month");
    expect(await new HomeWidgetsStore(join(dir, "widgets.json")).get()).toEqual(saved);
    await expect(store.save(changed)).rejects.toThrow("changed");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
it("does not replace an unreadable or future-version layout with defaults", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wt-widgets-"));
  const path = join(dir, "widgets.json");
  try {
    await writeFile(path, '{"version":99}');
    const store = new HomeWidgetsStore(path);
    await expect(store.get()).rejects.toThrow("unavailable");
    await expect(store.save(defaultHomeWidgets)).rejects.toThrow("unavailable");
    expect(await readFile(path, "utf8")).toBe('{"version":99}');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
