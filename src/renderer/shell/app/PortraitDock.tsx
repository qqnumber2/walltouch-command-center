import type { JSX } from "react";
import { RotateCw, Settings } from "lucide-react";
import type { ModuleId } from "../../../shared/contracts";
import type { ConceptThemeId } from "../../../shared/themeContracts";
import { DockBar } from "../../shared/DockBar";
import { Pressable } from "../../shared/interaction/Pressable";
import "../design/route-surfaces.css";

export interface PortraitDockProps {
  active: ModuleId;
  conceptTheme?: ConceptThemeId;
  disabled?: boolean;
  onNavigate: (id: ModuleId) => void;
  onRetryMotion?: () => void;
}

export function PortraitDock({ active, conceptTheme, disabled = false, onNavigate, onRetryMotion }: PortraitDockProps): JSX.Element {
  return <div className="portrait-dock-shell" data-portrait-dock data-motion-paused={onRetryMotion ? "true" : undefined}>
    <DockBar active={active} conceptTheme={conceptTheme} actionsEnabled={!disabled} onNavigate={onNavigate} />
    {onRetryMotion && <Pressable className="portrait-dock-settings portrait-dock-retry" aria-label="Retry motion" title="Motion paused on this screen. Retry motion." disabled={disabled} onClick={onRetryMotion}><RotateCw aria-hidden="true" /><span>Retry</span></Pressable>}
    <Pressable className="portrait-dock-settings" aria-label="Settings" disabled={disabled} aria-current={active === "settings" ? "page" : undefined} onClick={() => onNavigate("settings")}><Settings aria-hidden="true" /></Pressable>
  </div>;
}
