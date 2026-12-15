export const DOCK_HEIGHT_PHYSICAL_PX = 112;
export const DOCK_MINIMUM_CSS_PX = 80;
export const DOCK_SEPARATION_PHYSICAL_PX = 12;

export interface DockLayout {
  dockHeightCss: number;
  separationCss: number;
  safeAreaCss: number;
}

export function dockLayoutForScale(rawScale: number): DockLayout {
  const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  const dockHeightCss = Math.max(DOCK_MINIMUM_CSS_PX, Math.round(DOCK_HEIGHT_PHYSICAL_PX / scale));
  const separationCss = Math.ceil(DOCK_SEPARATION_PHYSICAL_PX / scale);
  return { dockHeightCss, separationCss, safeAreaCss: dockHeightCss + separationCss };
}

export function dockLayoutCssVariables(scale: number): Record<`--walltouch-${string}`, string> {
  const layout = dockLayoutForScale(scale);
  return {
    "--walltouch-dock-height": `${layout.dockHeightCss}px`,
    "--walltouch-dock-separation": `${layout.separationCss}px`,
    "--walltouch-dock-safe-area": `${layout.safeAreaCss}px`
  };
}
