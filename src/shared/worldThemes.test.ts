// @vitest-environment node
import { expect, it } from "vitest";
import { visualThemeIdSchema, themeCatalog } from "./themeContracts";
import { defaultHomeWidgets, defaultWidgetsForTheme, homeWidgetsSchema } from "./homeWidgets";
import { worldThemeIds } from "./themeContracts";

const worlds = ["regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork"];
it.each(worlds)("persists the selected %s theme and its independent arrangement", theme => {
  expect(visualThemeIdSchema.safeParse(theme).success).toBe(true);
  expect(themeCatalog.some(entry => entry.id === theme)).toBe(true);
  const saved = { ...defaultHomeWidgets, themeLayouts: {
    orbital: { customized: true, widgets: defaultHomeWidgets.widgets },
    [theme]: { customized: true, widgets: defaultHomeWidgets.widgets }
  } };
  expect(homeWidgetsSchema.parse(saved)).toEqual(saved);
});
it.each(worldThemeIds)("keeps Spotify visible when customizing %s", theme => {
  const widgets = defaultWidgetsForTheme(theme);
  for (const id of ["clock", "weather", "house", "calendar", "tasks", "portfolio", "spotify"]) expect(widgets.find(widget => widget.id === id)?.visible).toBe(true);
  expect(defaultHomeWidgets.widgets.find(widget => widget.id === "spotify")?.visible).toBe(false);
});
