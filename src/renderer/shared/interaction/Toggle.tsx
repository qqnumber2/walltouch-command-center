import { minimumTargetCssPx } from "./definition";
import { usePointerSession } from "./usePointerSession";
import "./interaction.css";

export interface ToggleProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
}

export function Toggle({ checked, onCheckedChange, label }: ToggleProps) {
  const session = usePointerSession({
    kind: "press",
    disabled: false,
    onCommit: () => onCheckedChange(!checked)
  });
  return (
    <label className="wt-toggle-label" data-checked={String(checked)}>
      <span>{label}</span>
      <input
        {...session.bind}
        className="wt-toggle"
        type="checkbox"
        checked={checked}
        readOnly
        aria-label={label}
        style={{ minHeight: minimumTargetCssPx, minWidth: minimumTargetCssPx }}
      />
      <span aria-hidden="true">{checked ? "On" : "Off"}</span>
    </label>
  );
}
