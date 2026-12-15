import { useId } from "react";
import { minimumTargetCssPx } from "./definition";
import { usePointerSession } from "./usePointerSession";
import "./interaction.css";

export interface SegmentedOption<T> {
  value: T;
  label: string;
}

export interface SegmentedSelectionProps<T> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}

export function SegmentedSelection<T>({ value, options, onChange, label, disabled = false }: SegmentedSelectionProps<T>) {
  const name = useId();
  return (
    <fieldset className="wt-segmented" aria-label={label} role="radiogroup">
      <legend>{label}</legend>
      {options.map((option, index) => (
        <Option
          key={index}
          name={name}
          option={option}
          checked={Object.is(option.value, value)}
          onChange={onChange}
          disabled={disabled}
        />
      ))}
    </fieldset>
  );
}

function Option<T>({ name, option, checked, onChange, disabled }: {
  name: string;
  option: SegmentedOption<T>;
  checked: boolean;
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  const session = usePointerSession({
    kind: "press",
    disabled,
    onCommit: () => onChange(option.value)
  });
  return (
    <label className="wt-segmented-label" data-selected={String(checked)}>
      <input
        {...session.bind}
        className="wt-segmented-option"
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        readOnly
        aria-label={option.label}
        style={{ minHeight: minimumTargetCssPx, minWidth: minimumTargetCssPx }}
      />
      <span>{option.label}</span>
    </label>
  );
}
