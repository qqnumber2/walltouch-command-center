import type { CSSProperties, JSX, ReactNode } from "react";
import type { ModuleId, VisualThemeId } from "../../../shared/contracts";
import { routeSurfaceForTheme } from "./routeSurfaceDefinitions";
import "./route-surfaces.css";
import "../settings/connections.css";

export interface ThemeRouteSurfaceProps {
  theme: VisualThemeId;
  route: ModuleId;
  label: string;
  children: ReactNode;
}

export function ThemeRouteSurface({ theme, route, label, children }: ThemeRouteSurfaceProps): JSX.Element {
  const definition = routeSurfaceForTheme(theme);
  const scrollOwner = route !== "board";
  const style = {
    "--wt-route-surface-alpha": definition.surfaceAlpha,
    "--wt-route-reading-alpha": definition.readingAlpha,
    "--wt-route-blur": `${definition.blurPx}px`,
    "--wt-route-display-family": definition.displayFamily,
    "--wt-route-body-family": definition.bodyFamily,
    ...(scrollOwner ? {
      blockSize: "100%",
      minBlockSize: 0,
      overflowX: "hidden",
      overflowY: "auto",
      overscrollBehaviorY: "contain",
      ...(route !== "settings" ? { paddingBottom: "calc(var(--wt-portrait-control-band) + 40px)" } : {}),
      touchAction: "pan-y"
    } : {}),
    ...(route === "board" ? {
      blockSize: "100%",
      minBlockSize: 0,
      overflow: "hidden"
    } : {})
  } as CSSProperties;
  return <section className="theme-route-surface" role="region" aria-label={label} data-route-surface={route} data-route-material={definition.identity} data-route-corner={definition.cornerFamily} data-route-edge={definition.edge} data-route-dock={definition.dock} data-route-selection={definition.selection} data-route-scroll-owner={scrollOwner ? "true" : undefined} tabIndex={scrollOwner ? 0 : undefined} style={style}>{children}</section>;
}
