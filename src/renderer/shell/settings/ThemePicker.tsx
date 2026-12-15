import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ColorScheme } from "../../../shared/contracts";
import { themeCatalog, type ThemeCollection, type VisualThemeId } from "../../../shared/themeContracts";
import { SegmentedSelection } from "../../shared/interaction/SegmentedSelection";
import { Pressable } from "../../shared/interaction/Pressable";
import { ThemePreview, type ReadyThemePreviewPackage } from "./ThemePreview";

export interface AppearanceDraft {
  readonly visualTheme: VisualThemeId;
  readonly colorScheme: ColorScheme;
  readonly motionLevel: "still" | "ambient" | "cinematic";
}

export type CandidateState =
  | { readonly status: "idle" | "loading" | "failed" | "persisting"; readonly theme: VisualThemeId; readonly generation: number; readonly failure?: "current" | "decode" | "persist"; readonly failureDetail?: string }
  | { readonly status: "ready"; readonly theme: VisualThemeId; readonly generation: number };

const collections: readonly { readonly id: ThemeCollection; readonly label: string }[] = [
  { id: "anchor", label: "Anchor" },
  { id: "cinematic", label: "Cinematic" },
  { id: "illustrated", label: "Illustrated" }
];

export function ThemePicker({ persisted, candidateState, previewPackage = null, onRequestCandidate, onApply, onCancel, onRetry, installedThemes = themeCatalog.map((theme) => theme.id), suspended = false }: {
  readonly persisted: AppearanceDraft;
  readonly candidateState: CandidateState;
  readonly previewPackage?: ReadyThemePreviewPackage | null;
  readonly onRequestCandidate: (theme: VisualThemeId) => void;
  readonly onApply: (draft: AppearanceDraft) => void;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
  readonly installedThemes?: readonly VisualThemeId[];
  readonly suspended?: boolean;
}) {
  const [draft, setDraft] = useState<AppearanceDraft>(persisted);
  const latestPersisted = useRef(persisted);
  const themeButtons = useRef(new Map<VisualThemeId, HTMLButtonElement>());
  const focusAfterReset = useRef<VisualThemeId | null>(null);
  const [expanded, setExpanded] = useState<Record<ThemeCollection, boolean>>({ anchor: true, cinematic: true, illustrated: true });
  useEffect(() => { latestPersisted.current = persisted; }, [persisted]);
  useLayoutEffect(() => {
    const theme = focusAfterReset.current;
    if (!theme) return;
    focusAfterReset.current = null;
    themeButtons.current.get(theme)?.focus();
  }, [draft.visualTheme]);

  const currentPackageBlocked = candidateState.theme === persisted.visualTheme
    && candidateState.status === "loading";
  const select = (visualTheme: VisualThemeId): void => {
    if (!installedThemes.includes(visualTheme)) return;
    if (candidateState.status === "persisting" || currentPackageBlocked) return;
    setDraft((current) => ({ ...current, visualTheme }));
    onRequestCandidate(visualTheme);
  };
  const cancel = (): void => {
    if (candidateState.status === "persisting" || currentPackageBlocked) return;
    const reset = latestPersisted.current;
    focusAfterReset.current = reset.visualTheme;
    setDraft(reset);
    onCancel();
  };
  const exactCandidateReady = candidateState.status === "ready" && candidateState.theme === draft.visualTheme;
  const exactPreviewReady = exactCandidateReady && previewPackage?.theme === draft.visualTheme && previewPackage.generation === candidateState.generation;
  const busy = candidateState.status === "loading" || candidateState.status === "persisting";
  const status = candidateState.status === "loading"
    ? `Loading ${themeCatalog.find((theme) => theme.id === candidateState.theme)?.label ?? "theme"} preview`
    : candidateState.status === "ready"
      ? "Theme preview ready"
      : candidateState.status === "persisting"
        ? "Applying theme"
        : candidateState.status === "failed"
          ? candidateState.failure === "persist" ? "Theme could not be saved" : candidateState.failure === "current" ? "Current theme package could not be loaded" : "Theme preview could not be loaded"
          : "Choose a theme";

  return (
    <section className="theme-picker" aria-label="Theme selection" aria-busy={busy}>
      <div className="theme-picker-preview"><ThemePreview {...draft} candidate={exactPreviewReady ? previewPackage : null} suspended={suspended} /></div>
      <p className="theme-picker-status" role="status" aria-live="polite" aria-atomic="true">{status}{candidateState.status === "failed" && candidateState.failureDetail ? `. ${candidateState.failureDetail}` : ""}</p>
      <div className="theme-collections">
        {collections.map((collection) => {
          const panelId = `theme-collection-${collection.id}`;
          const entries = themeCatalog.filter((theme) => theme.collection === collection.id);
          const selectedInCollection = entries.some((theme) => theme.id === draft.visualTheme);
          const visibleEntries = expanded[collection.id] ? entries : selectedInCollection ? entries.filter((theme) => theme.id === draft.visualTheme) : [];
          return (
            <section className="theme-collection" key={collection.id}>
              <Pressable
                type="button"
                className="theme-collection-toggle"
                aria-expanded={expanded[collection.id]}
                aria-controls={panelId}
                onClick={() => setExpanded((current) => ({ ...current, [collection.id]: !current[collection.id] }))}
              >{collection.label}</Pressable>
              <div id={panelId} className="theme-card-grid" data-collapsed={!expanded[collection.id]}>
                {visibleEntries.map((theme) => (
                  <Pressable
                    key={theme.id}
                    ref={(element) => { if (element) themeButtons.current.set(theme.id, element); else themeButtons.current.delete(theme.id); }}
                    className="theme-card-button"
                    type="button"
                    aria-label={theme.label}
                    aria-pressed={draft.visualTheme === theme.id}
                    disabled={!installedThemes.includes(theme.id) || candidateState.status === "persisting" || currentPackageBlocked}
                    onClick={() => select(theme.id)}
                  ><span>{theme.label}</span>{!installedThemes.includes(theme.id) && <small className="theme-unavailable-status">Artwork arrives in a later production gate.</small>}</Pressable>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <SegmentedSelection<ColorScheme>
        value={draft.colorScheme}
        label="Color scheme"
        options={[{ value: "auto", label: "Auto" }, { value: "day", label: "Day" }, { value: "night", label: "Night" }]}
        onChange={(colorScheme) => setDraft((current) => ({ ...current, colorScheme }))}
        disabled={candidateState.status === "persisting"}
      />
      <SegmentedSelection<AppearanceDraft["motionLevel"]>
        value={draft.motionLevel}
        label="Motion level"
        options={[{ value: "still", label: "Still" }, { value: "ambient", label: "Ambient" }, { value: "cinematic", label: "Cinematic" }]}
        onChange={(motionLevel) => setDraft((current) => ({ ...current, motionLevel }))}
        disabled={candidateState.status === "persisting"}
      />
      <div className="theme-picker-actions">
        <Pressable type="button" disabled={!exactPreviewReady} onClick={() => onApply(draft)}>Apply theme</Pressable>
        <Pressable type="button" disabled={candidateState.status === "persisting" || currentPackageBlocked} onClick={cancel}>Cancel</Pressable>
        {candidateState.status === "failed" && <Pressable type="button" onClick={onRetry}>Retry</Pressable>}
      </div>
    </section>
  );
}
