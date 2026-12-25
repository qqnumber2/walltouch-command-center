import { useRef, useState } from "react";
import type { RendererSettingsPatch, WallTouchSettings } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { SegmentedSelection } from "../../shared/interaction/SegmentedSelection";
import { TouchEffectsLayer, useTouchEffectsAccessibilityPause } from "../../shared/interaction/TouchEffectsLayer";
import type { TouchEffectsMode } from "../../shared/interaction/touchEffectsEngine";

export interface TouchEffectsSettingsProps {
  readonly settings: WallTouchSettings;
  readonly onUpdate: (patch: RendererSettingsPatch) => Promise<void>;
  readonly suspended?: boolean;
  readonly safeMode?: boolean;
}

export function TouchEffectsSettings({ settings, onUpdate, suspended = false, safeMode = false }: TouchEffectsSettingsProps) {
  const saved = settings.touchEffects ?? "off";
  const [observed, setObserved] = useState(saved);
  const [draft, setDraft] = useState<TouchEffectsMode>(saved);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<TouchEffectsMode | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const accessibilityPaused = useTouchEffectsAccessibilityPause();
  const paused = safeMode || suspended || accessibilityPaused;
  if (observed !== saved) { setObserved(saved); setDraft(saved); setFailed(null); }
  const persist = (touchEffects: TouchEffectsMode): void => {
    if (pending || safeMode) return;
    setDraft(touchEffects); setPending(true); setFailed(null);
    void onUpdate({ touchEffects }).then(() => setPending(false), () => { setPending(false); setFailed(touchEffects); });
  };
  return <section id="settings-touch-effects" tabIndex={-1} className="touch-effects-settings" data-touch-effects-settings aria-labelledby="touch-effects-title">
    <h2 id="touch-effects-title">Touch effects</h2>
    <p>Visual feedback follows your finger or pen, even with a Still background. Sound is separate.</p>
    <SegmentedSelection<TouchEffectsMode> value={draft} options={[
      { value: "off", label: "Off" },
      { value: "subtle", label: "Subtle" },
      { value: "lightning", label: "Lightning" },
      { value: "ink", label: "Quill Ink" },
      { value: "silver", label: "Silver Dust" }
    ]} label="Touch effects" onChange={persist} disabled={pending || safeMode} />
    {failed && <><p role="alert">The touch effects setting could not be saved.</p><Pressable onClick={() => persist(failed)}>Retry touch effects</Pressable></>}
    {paused && <p>Preview paused: accessibility, recovery or display sleep protection is active.</p>}
    <div ref={previewRef} className="touch-effects-preview" data-touch-effects-preview data-wt-contact-owner="touch-effects-preview" role="region" aria-label="Touch effects preview">
      {/* This exclusion marker keeps the Home pager out of the dedicated pad;
          the decoration itself never registers an input owner or captures input. */}
      <span>{draft === "off" ? "Choose an effect to try it here." : "Tap or draw here with a finger, pen, or pressed mouse."}</span>
      <TouchEffectsLayer targetRef={previewRef} mode={draft} scope="preview" disabled={paused} />
    </div>
  </section>;
}
