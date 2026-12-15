import type { JSX, KeyboardEvent } from "react";
import type { HomeLayoutV1, HomeModuleId } from "../../../shared/homeLayout";
import { Pressable } from "../../shared/interaction/Pressable";
import { availableAddModuleIds, legalMoveDestinations, type GridOrigin, type MoveDirection } from "./layoutEngine";

export type ArrangeFailure = "write-failed" | "stale-version" | null;

export interface ArrangeHomeProps {
  layout: HomeLayoutV1;
  selectedModuleId: HomeModuleId | null;
  announcement: string;
  addingModuleId?: Exclude<HomeModuleId, "today"> | null;
  legalAddDestinations?: readonly GridOrigin[];
  busy?: boolean;
  readOnly?: boolean;
  failure?: ArrangeFailure;
  conflictAvailable?: boolean;
  onMove(direction: MoveDirection): void;
  onSelectMoveDestination(origin: GridOrigin): void;
  onResize(): void;
  onRemove(): void;
  onReset(): void;
  onDone(): void;
  onCancel(): void;
  onRetry(): void;
  onKeepAuthoritative(): void;
  onRestoreConflict(): void;
  onSelectAdd(moduleId: Exclude<HomeModuleId, "today">): void;
  onSelectDestination(origin: GridOrigin): void;
}

export function ArrangeHome({
  layout,
  selectedModuleId,
  announcement,
  addingModuleId = null,
  legalAddDestinations = [],
  busy = false,
  readOnly = false,
  failure = null,
  conflictAvailable = false,
  onMove,
  onSelectMoveDestination,
  onResize,
  onRemove,
  onReset,
  onDone,
  onCancel,
  onRetry,
  onKeepAuthoritative,
  onRestoreConflict,
  onSelectAdd,
  onSelectDestination
}: ArrangeHomeProps): JSX.Element {
  const reconciliationRequired = failure === "stale-version" && conflictAvailable;
  const disabled = busy || readOnly || reconciliationRequired || selectedModuleId === null;
  const selectedOptional = selectedModuleId !== null && selectedModuleId !== "today";
  const addable = availableAddModuleIds(layout);
  const moveDestinations = selectedModuleId ? legalMoveDestinations(layout, selectedModuleId) : [];
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (isEditable(event.target)) return;
    const directions: Partial<Record<string, MoveDirection>> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const direction = directions[event.key];
    if (direction && !disabled) {
      event.preventDefault();
      event.stopPropagation();
      onMove(direction);
      return;
    }
    if (event.key.toLowerCase() === "r" && !disabled) {
      event.preventDefault();
      event.stopPropagation();
      onResize();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && !disabled && selectedOptional) {
      event.preventDefault();
      event.stopPropagation();
      onRemove();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <section className="arrange-home-controls" data-testid="arrange-home-controls" aria-label="Arrange Home controls" onKeyDown={onKeyDown}>
      <div className="arrange-move-pad" aria-label="Move selected card">
        <Pressable disabled={disabled} aria-label="Move up" onClick={() => onMove("up")}>Up</Pressable>
        <Pressable disabled={disabled} aria-label="Move left" onClick={() => onMove("left")}>Left</Pressable>
        <Pressable disabled={disabled} aria-label="Move right" onClick={() => onMove("right")}>Right</Pressable>
        <Pressable disabled={disabled} aria-label="Move down" onClick={() => onMove("down")}>Down</Pressable>
      </div>
      {selectedModuleId && moveDestinations.length > 0 && <div className="arrange-destination-tray" aria-label={`Move ${labelFor(selectedModuleId)} to destination`}>
        {moveDestinations.map((origin) => <Pressable key={`${origin.x}:${origin.y}`} disabled={disabled} onClick={() => onSelectMoveDestination(origin)}>Move {labelFor(selectedModuleId)} to row {origin.y + 1}, column {origin.x + 1}</Pressable>)}
      </div>}
      <Pressable disabled={disabled} aria-label={selectedModuleId ? `Resize ${labelFor(selectedModuleId)}` : "Resize selected card"} onClick={onResize}>Resize</Pressable>
      {selectedOptional && <Pressable disabled={disabled} aria-label={`Remove ${labelFor(selectedModuleId)}`} onClick={onRemove}>Remove</Pressable>}
      <Pressable disabled={busy || readOnly || reconciliationRequired} aria-label="Reset Home layout" onClick={onReset}>Reset</Pressable>

      {addable.length > 0 && <section aria-label="Add to Home" className="arrange-add-tray">
        {addable.map((moduleId) => <Pressable key={moduleId} disabled={busy || readOnly || reconciliationRequired} onClick={() => onSelectAdd(moduleId)}>Add {labelFor(moduleId)}</Pressable>)}
        {addingModuleId && legalAddDestinations.length > 0 && <div aria-label={`Place ${labelFor(addingModuleId)}`}>
          {legalAddDestinations.map((origin) => (
            <Pressable key={`${origin.x}:${origin.y}`} disabled={busy || readOnly || reconciliationRequired} onClick={() => onSelectDestination(origin)}>
              Place {labelFor(addingModuleId)} at row {origin.y + 1}, column {origin.x + 1}
            </Pressable>
          ))}
        </div>}
      </section>}

      {failure === "write-failed" && <Pressable disabled={busy || readOnly} aria-label="Retry save" onClick={onRetry}>Retry</Pressable>}
      {reconciliationRequired && <section className="arrange-conflict" aria-label="Resolve Home layout conflict">
        <p>{formatConflictAnnouncement()}</p>
        <Pressable disabled={busy} onClick={onKeepAuthoritative}>Keep current Home</Pressable>
        <Pressable disabled={busy} onClick={onRestoreConflict}>Restore my draft</Pressable>
      </section>}
      <Pressable disabled={busy || readOnly || reconciliationRequired} aria-label="Done arranging" onClick={onDone}>Done</Pressable>
      <Pressable disabled={busy} aria-label="Cancel arranging" onClick={onCancel}>Cancel</Pressable>
      <p className="arrange-live-region" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
    </section>
  );
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

function labelFor(moduleId: HomeModuleId): string {
  return moduleId[0].toUpperCase() + moduleId.slice(1);
}

export function formatSelectedAnnouncement(moduleId: HomeModuleId, origin: GridOrigin): string {
  return `Selected ${labelFor(moduleId)}, row ${origin.y + 1}, column ${origin.x + 1}.`;
}

export function formatMovedAnnouncement(moduleId: HomeModuleId, origin: GridOrigin): string {
  return `${labelFor(moduleId)} moved to row ${origin.y + 1}, column ${origin.x + 1}. Draft not saved.`;
}

export function formatRejectedAnnouncement(reason: string): string {
  return `Move rejected: ${reason}.`;
}

export function formatSavedAnnouncement(moduleId: HomeModuleId, origin: GridOrigin): string {
  return `${labelFor(moduleId)} saved at row ${origin.y + 1}, column ${origin.x + 1}.`;
}

export function formatAddAnnouncement(moduleId: Exclude<HomeModuleId, "today">, destinationCount: number): string {
  return destinationCount > 0 ? `Choose a destination for ${labelFor(moduleId)}.` : `No legal destination is available for ${labelFor(moduleId)}.`;
}

export function formatAddedAnnouncement(moduleId: Exclude<HomeModuleId, "today">, origin: GridOrigin): string {
  return `${labelFor(moduleId)} added at row ${origin.y + 1}, column ${origin.x + 1}. Draft not saved.`;
}

export function formatResizedAnnouncement(moduleId: HomeModuleId, width: number, height: number): string {
  return `${labelFor(moduleId)} resized to ${width} by ${height}. Draft not saved.`;
}

export function formatRemovedAnnouncement(moduleId: Exclude<HomeModuleId, "today">): string {
  return `${labelFor(moduleId)} removed from Home. Draft not saved.`;
}

export function formatResetAnnouncement(): string {
  return "Home layout reset. Draft not saved.";
}

export function formatConflictAnnouncement(): string {
  return "Home changed in another operation. Choose the current Home or restore your draft before saving.";
}

export function formatWriteFailureAnnouncement(): string {
  return "Save failed. The draft is still available.";
}
