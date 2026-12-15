import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { hsvToXy, wheelColorCss, wheelColorName, wheelPointToHsv, xyToHsv, type LightXyColor, type WheelColor } from "./lightColor";
import "./light-color-wheel.css";

export interface LightColorWheelProps {
  color: LightXyColor;
  disabled?: boolean;
  onChange: (color: LightXyColor) => void;
}

const sameColor = (a: LightXyColor, b: LightXyColor) => Object.is(a.x, b.x) && Object.is(a.y, b.y);

/** Local draft editor. The owner decides when to apply the resulting xy color. */
export function LightColorWheel({ color, disabled = false, onChange }: LightColorWheelProps) {
  const id = useId();
  const [draft, setDraft] = useState(() => ({ source: color, selection: xyToHsv(color), emitted: color }));
  if (!sameColor(draft.source, color)) {
    setDraft({ source: color, emitted: color, selection: sameColor(draft.emitted, color) ? draft.selection : xyToHsv(color) });
  }
  const { selection } = draft;
  const wheel = useRef<HTMLDivElement>(null);
  const activePointer = useRef<number | null>(null);
  useEffect(() => {
    if (!disabled) return;
    const pointerId = activePointer.current;
    activePointer.current = null;
    if (pointerId !== null && wheel.current?.hasPointerCapture(pointerId)) wheel.current.releasePointerCapture(pointerId);
  }, [disabled]);

  function select(next: WheelColor) {
    if (disabled) return;
    const bounded = { h: ((next.h % 360) + 360) % 360, s: Math.min(1, Math.max(0, next.s)) };
    const xy = hsvToXy(bounded);
    setDraft(current => ({ ...current, selection: bounded, emitted: xy }));
    onChange(xy);
  }

  function selectPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) / 2;
    if (radius <= 0) return;
    select(wheelPointToHsv(event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2, radius, selection.h));
  }

  function finishPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const delta = event.shiftKey ? 10 : 2;
    if (event.key === "ArrowLeft") select({ ...selection, h: selection.h - delta });
    else if (event.key === "ArrowRight") select({ ...selection, h: selection.h + delta });
    else if (event.key === "ArrowUp") select({ ...selection, s: selection.s + delta / 100 });
    else if (event.key === "ArrowDown") select({ ...selection, s: selection.s - delta / 100 });
    else if (event.key === "Home") select({ ...selection, s: 0 });
    else if (event.key === "End") select({ ...selection, s: 1 });
    else return;
    event.preventDefault();
  }

  const angle = selection.h * Math.PI / 180;
  const preview = wheelColorCss(selection);
  const name = wheelColorName(selection);
  const intensity = Math.round(selection.s * 100);
  return <div className="light-color-editor" data-disabled={disabled || undefined}>
    <div ref={wheel} className="light-color-wheel" role="group" aria-label="Color wheel" aria-disabled={disabled}
      aria-describedby={`${id}-instructions ${id}-selection ${id}-keyboard`} tabIndex={disabled ? -1 : 0} onKeyDown={keyboard}
      onPointerDown={event => {
        if (disabled || activePointer.current !== null || !event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        activePointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        selectPointer(event);
      }}
      onPointerMove={event => { if (!disabled && event.pointerId === activePointer.current) selectPointer(event); }}
      onPointerUp={finishPointer} onPointerCancel={finishPointer}
      onLostPointerCapture={event => { if (event.pointerId === activePointer.current) activePointer.current = null; }}>
      <span className="light-color-wheel__marker" aria-hidden="true" style={{ left: `${50 + Math.sin(angle) * selection.s * 50}%`, top: `${50 - Math.cos(angle) * selection.s * 50}%`, background: preview }} />
    </div>
    <div className="light-color-editor__preview" id={`${id}-selection`}>
      <span className="light-color-editor__swatch" style={{ background: preview }} aria-hidden="true" />
      <span>{name} <span className="light-color-editor__intensity">· {intensity}% intensity</span></span>
    </div>
    <div className="light-color-editor__adjustments">
      <label htmlFor={`${id}-hue`}>Color hue</label>
      <input id={`${id}-hue`} type="range" min="0" max="359" step="1" value={Math.round(selection.h) % 360} aria-valuetext={wheelColorName({ ...selection, s: 1 })}
        disabled={disabled} onChange={event => select({ ...selection, h: Number(event.target.value) })} />
      <label htmlFor={`${id}-intensity`}>Color intensity</label>
      <input id={`${id}-intensity`} type="range" min="0" max="100" step="1" value={intensity} aria-valuetext={`${intensity}%`}
        disabled={disabled} onChange={event => select({ ...selection, s: Number(event.target.value) / 100 })} />
    </div>
    <p id={`${id}-instructions`} className="light-color-editor__hint">Drag to choose a color. Move toward the center for white.</p>
    <span id={`${id}-keyboard`} className="light-color-editor__sr-only">Use left and right arrows for hue, up and down for intensity.</span>
  </div>;
}
