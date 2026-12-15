import type { JSX } from "react";

export interface GoogleSelectionOption {
  readonly id: string;
  readonly title: string;
}

export interface GoogleSelectionsProps {
  readonly calendars: readonly GoogleSelectionOption[] | null;
  readonly taskLists: readonly GoogleSelectionOption[] | null;
  readonly selectedCalendarIds: readonly string[];
  readonly selectedTaskListIds: readonly string[];
  readonly disabled?: boolean;
  readonly onCalendarSelectionChange: (ids: readonly string[]) => void | Promise<void>;
  readonly onTaskListSelectionChange: (ids: readonly string[]) => void | Promise<void>;
}

interface SelectionGroupProps {
  readonly label: string;
  readonly emptyLabel: string;
  readonly options: readonly GoogleSelectionOption[];
  readonly selectedIds: readonly string[];
  readonly limit: number;
  readonly disabled: boolean;
  readonly onChange: (ids: readonly string[]) => void | Promise<void>;
}

function SelectionGroup({ label, emptyLabel, options, selectedIds, limit, disabled, onChange }: SelectionGroupProps): JSX.Element {
  const selected = new Set(selectedIds);
  const atLimit = selectedIds.length >= limit;
  const toggle = (id: string): void => {
    const next = selected.has(id)
      ? selectedIds.filter((selectedId) => selectedId !== id)
      : [...selectedIds, id];
    if (next.length > limit) return;
    void onChange(next);
  };

  return (
    <fieldset className="google-selection-group">
      <legend>{label}</legend>
      <div className="google-selection-summary">
        <span>{selectedIds.length} selected</span>
        <small>Choose up to {limit} to keep synchronized.</small>
      </div>
      {options.length === 0
        ? <p className="google-selection-empty">{emptyLabel}</p>
        : <div className="google-selection-options">
          {options.map((option) => {
            const checked = selected.has(option.id);
            return (
              <label key={option.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || (!checked && atLimit)}
                  onChange={() => toggle(option.id)}
                />
                <span>{option.title}</span>
              </label>
            );
          })}
        </div>}
    </fieldset>
  );
}

export function GoogleSelections({ calendars, taskLists, selectedCalendarIds, selectedTaskListIds, disabled = false, onCalendarSelectionChange, onTaskListSelectionChange }: GoogleSelectionsProps): JSX.Element | null {
  if (calendars === null && taskLists === null) return null;
  return (
    <div className="google-selections">
      {calendars !== null && <SelectionGroup
        label="Google calendars"
        emptyLabel="No Google calendars are available yet. Refresh Calendar and try again."
        options={calendars}
        selectedIds={selectedCalendarIds}
        limit={12}
        disabled={disabled}
        onChange={onCalendarSelectionChange}
      />}
      {taskLists !== null && <SelectionGroup
        label="Google task lists"
        emptyLabel="No Google task lists are available yet. Refresh Tasks and try again."
        options={taskLists}
        selectedIds={selectedTaskListIds}
        limit={20}
        disabled={disabled}
        onChange={onTaskListSelectionChange}
      />}
    </div>
  );
}
