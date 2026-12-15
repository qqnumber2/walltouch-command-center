import type { CSSProperties, JSX, ReactNode } from "react";
import type { SemanticPalette, SemanticPaletteRole } from "./themeDefinitions";

export interface HeaderContrastSurfaceProps {
  palette: SemanticPalette;
  surfaceRole: SemanticPaletteRole;
  children: ReactNode;
}

export function HeaderContrastSurface({ palette, surfaceRole, children }: HeaderContrastSurfaceProps): JSX.Element {
  const surfaceStyle: CSSProperties = { backgroundColor: palette[surfaceRole], color: palette.surfaceText };
  return <div className="header-contrast-surface" data-contrast-role={surfaceRole} data-static-contrast="true" data-testid="header-contrast-surface" style={{ backgroundColor: palette[surfaceRole] }}>
    <span aria-hidden="true" className="header-contrast-content" data-testid="header-contrast-content" style={surfaceStyle} />
    {children}
  </div>;
}
