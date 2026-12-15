import { semanticPaletteRoles, type SemanticPalette } from "./themeDefinitions";

export function applyTheme(root: HTMLElement, palette: SemanticPalette): void {
  for (const role of semanticPaletteRoles) root.style.setProperty(`--wt-${role}`, palette[role]);
}
