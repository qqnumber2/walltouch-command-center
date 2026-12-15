import { useId, useRef, type CSSProperties, type JSX, type PointerEvent } from "react";
import { Lightbulb } from "lucide-react";

interface ReferenceDialProps {
  variant: "voltage" | "playhouse";
  label: string;
  min: number;
  value: number;
  disabled: boolean;
  onChange(value: number): void;
  onCommit(value: number): void;
  onCancel(): void;
}

/** A real range input supplies keyboard/AT semantics; touch follows the dial's 270° arc. */
export function ReferenceDial({ variant, label, min, value, disabled, onChange, onCommit, onCancel }: ReferenceDialProps): JSX.Element {
  const gradient = useId();
  const drag = useRef<{ id: number; value: number } | null>(null);
  const progress = Math.max(0, Math.min(1, (value - min) / (100 - min)));
  const pointValue = (event: PointerEvent<HTMLInputElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    const angle = (Math.atan2(event.clientY - rect.top - rect.height / 2, event.clientX - rect.left - rect.width / 2) * 180 / Math.PI - 135 + 360) % 360;
    const ratio = angle > 270 ? (angle > 315 ? 0 : 1) : angle / 270;
    return Math.round(min + ratio * (100 - min));
  };
  return <span className={`reference-dial reference-dial-${variant}`} style={{ "--dial-angle": `${-135 + progress * 270}deg` } as CSSProperties}>
    {variant === "voltage" ? <><svg className="reference-dial-face" viewBox="0 0 200 200" aria-hidden="true">
      <defs><linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0"><stop stopColor="#2771f1" /><stop offset=".6" stopColor="#58e9ff" /><stop offset="1" stopColor="#b2ffc6" /></linearGradient></defs>
      <circle cx="100" cy="100" r="78" fill="#030e1877" stroke="#acefff22" strokeWidth=".6" />
      <circle cx="100" cy="100" r="90" fill="none" stroke="#a2d7df22" strokeWidth="12" pathLength="100" strokeDasharray="75 25" transform="rotate(135 100 100)" />
      <circle cx="100" cy="100" r="90" fill="none" stroke={`url(#${gradient})`} strokeWidth="12" pathLength="100" strokeDasharray={`${progress * 75} 100`} transform="rotate(135 100 100)" />
      <circle cx={100 + 90 * Math.cos((135 + progress * 270) * Math.PI / 180)} cy={100 + 90 * Math.sin((135 + progress * 270) * Math.PI / 180)} r="9" fill="#baf7dca0" stroke="#e4ffff" strokeWidth="2" />
    </svg><span className="reference-dial-center"><Lightbulb /><output>{value}%</output></span></> : <span className="reference-dial-face" aria-hidden="true"><i className="reference-dial-pointer" /></span>}
    <input type="range" aria-label={label} min={min} max="100" value={value} disabled={disabled}
      onChange={event => onChange(Number(event.currentTarget.value))}
      onPointerDown={event => {
        if (disabled || event.button !== 0) return;
        event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        const next = pointValue(event); drag.current = { id: event.pointerId, value: next }; onChange(next);
      }}
      onPointerMove={event => { if (drag.current?.id !== event.pointerId) return; const next = pointValue(event); drag.current.value = next; onChange(next); }}
      onPointerUp={event => {
        if (drag.current?.id !== event.pointerId) return;
        const next = drag.current.value; drag.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (!disabled) onCommit(next);
      }}
      onPointerCancel={() => { drag.current = null; onCancel(); }}
      onLostPointerCapture={() => { if (drag.current) { drag.current = null; onCancel(); } }}
      onKeyUp={event => { if (!disabled && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) onCommit(Number(event.currentTarget.value)); }} />
  </span>;
}
