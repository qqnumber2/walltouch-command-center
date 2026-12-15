// @vitest-environment node
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { isConceptTheme, visualThemeIdSchema } from "./themeContracts";
import { defaultHomeWidgets, defaultWidgetsForTheme, homeWidgetsSchema } from "./homeWidgets";
import { HomeWidgetsStore } from "../main/homeWidgetsStore";
import manifest from "../renderer/assets/themes/manifest.json";

const purposes = ["voltage", "stillwater", "playhouse"] as const;
it.each(purposes)("accepts %s settings and independent layout data", theme => {
  expect(visualThemeIdSchema.safeParse(theme).success).toBe(true);
  expect(isConceptTheme(theme)).toBe(true);
  expect(homeWidgetsSchema.safeParse({ ...defaultHomeWidgets, themeLayouts: { [theme]: { customized: true, widgets: defaultHomeWidgets.widgets } } }).success).toBe(true);
});
it.each([
  ["voltage", ["clock", "weather", "house", "calendar", "tasks", "spotify"]],
  ["stillwater", ["clock", "weather", "calendar", "tasks", "house", "spotify"]],
  ["playhouse", ["clock", "weather", "calendar", "tasks", "spotify"]]
] as const)("starts %s customization with its purpose-built widgets", (theme, expected) => {
  expect(defaultWidgetsForTheme(theme).filter(widget => widget.visible).map(widget => widget.id)).toEqual(expected);
});
it("reopens each purpose arrangement without changing legacy or sibling layouts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wt-purpose-layouts-"));
  try {
    const path = join(dir, "home.json");
    const store = new HomeWidgetsStore(path);
    let value = await store.get();
    const legacy = structuredClone(value.widgets);
    for (const [index, theme] of purposes.entries()) {
      value = await store.save({ ...value, themeLayouts: { ...value.themeLayouts, [theme]: { customized: true, widgets: value.widgets.map(widget => widget.id === "clock" ? { ...widget, height: index + 2 } : widget) } } });
      expect((await new HomeWidgetsStore(path).get()).themeLayouts).toEqual(value.themeLayouts);
    }
    expect(value.widgets).toEqual(legacy);
    expect(purposes.map(theme => value.themeLayouts?.[theme]?.widgets.find(widget => widget.id === "clock")?.height)).toEqual([2, 3, 4]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
it.each(purposes)("decodes the registered %s scene and verifies its identity", async theme => {
  const asset = manifest.assets.find(asset => asset.id === `${theme}-scene-master`);
  expect(asset).toBeDefined();
  const bytes = await readFile(new URL(`../renderer/assets/themes/${asset!.relativePath}`, import.meta.url));
  const decoded = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  expect(decoded.info.width).toBe(948);
  expect(decoded.info.height).toBe(1659);
  expect(bytes.length).toBe(asset!.compressedBytes);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset!.sha256);
});
