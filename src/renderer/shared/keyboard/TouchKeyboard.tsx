import { useEffect, useLayoutEffect, useRef, useState, type JSX } from "react";
import { createPortal, flushSync } from "react-dom";
import "./touch-keyboard.css";

type TextField = HTMLInputElement | HTMLTextAreaElement;
const textTypes = new Set(["text", "search", "email", "password", "tel", "url", "number"]);
const letters = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const symbols = ["1234567890", "!@#$%^&*()", "-_=+[]{}", "'\".,:;?/\\|<>`~"];
const keypadRows: Record<string, readonly string[]> = {
  number: ["123", "456", "789", "0.-"],
  numeric: ["123", "456", "789", "0"],
  decimal: ["123", "456", "789", "0.-"],
  tel: ["123", "456", "789", "+0*#"]
};

function editable(value: EventTarget | null): value is TextField {
  return (value instanceof HTMLTextAreaElement || value instanceof HTMLInputElement && textTypes.has(value.type))
    && value.isConnected && !value.readOnly && !value.matches(":disabled")
    && !value.closest('[inert], [hidden], [aria-hidden="true"], [data-touch-keyboard="local"]');
}

function touchedField(value: EventTarget | null): TextField | null {
  if (editable(value)) return value;
  const label = value instanceof Element ? value.closest("label") : null;
  return editable(label?.control ?? null) ? label!.control as TextField : null;
}

function fieldName(field: TextField): string {
  const labelledBy = field.getAttribute("aria-labelledby")?.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ");
  // Never put field contents (especially passwords) into the keyboard header.
  const labelText = [...(field.labels?.[0]?.childNodes ?? [])].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join(" ");
  return (field.getAttribute("aria-label") || labelledBy || labelText || field.placeholder || "Text entry").trim().slice(0, 100);
}

export function TouchKeyboard(): JSX.Element | null {
  const [field, setField] = useState<TextField | null>(null);
  const [shift, setShift] = useState(false);
  const [symbolMode, setSymbolMode] = useState(false);
  const [fieldInputMode, setFieldInputMode] = useState("");
  const [numberDraft, setNumberDraft] = useState("");
  const current = useRef<TextField | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  const numericDraft = useRef<string | null>(null);
  const suppressFocus = useRef(false);

  const close = (): void => {
    const previous = current.current;
    current.current = null;
    numericDraft.current = null;
    setField(null);
    previous?.blur();
  };

  useEffect(() => {
    let gesture: { field: TextField | null; id: number; x: number; y: number; moved: boolean } | null = null;
    const open = (next: TextField): void => {
      if (current.current !== next) {
        // Capture the author's hint before the layout effect suppresses the
        // system keyboard with inputmode=none. Edits must retain this layout.
        setFieldInputMode(next.inputMode);
        numericDraft.current = null;
        setNumberDraft("");
        setShift(false);
        setSymbolMode(false);
      }
      current.current = next;
      setField(next);
    };
    const focus = (event: FocusEvent): void => {
      if (suppressFocus.current || gesture) return;
      if (editable(event.target)) open(event.target);
      else if (event.target instanceof Element && !event.target.closest(".wt-touch-keyboard")) close();
    };
    const down = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest(".wt-touch-keyboard")) return;
      gesture = { field: touchedField(event.target), id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    };
    const move = (event: PointerEvent): void => {
      if (gesture?.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 12) gesture.moved = true;
    };
    const up = (event: PointerEvent): void => {
      if (!gesture || gesture.id !== event.pointerId) return;
      if (touchedField(event.target) !== gesture.field) gesture.moved = true;
      // Wait for the completed click, including its native focus action. Opening
      // on pointerup resizes centered sheets underneath the compatibility click.
    };
    const cancel = (): void => { gesture = null; };
    const click = (event: MouseEvent): void => {
      const canceled = gesture?.moved;
      gesture = null;
      if (canceled) return;
      const next = touchedField(event.target);
      if (next) open(next);
      else if (event.target instanceof Element && !event.target.closest(".wt-touch-keyboard")) close();
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && current.current) { event.stopPropagation(); event.preventDefault(); close(); }
    };
    const changed = new MutationObserver(() => {
      if (current.current && (!editable(current.current) || getComputedStyle(current.current).display === "none" || current.current.closest('dialog:not([open])'))) close();
    });
    changed.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "readonly", "hidden", "inert", "aria-hidden", "open"] });
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    document.addEventListener("click", click);
    document.addEventListener("keydown", escape, true);
    if (editable(document.activeElement)) open(document.activeElement);
    return () => {
      changed.disconnect();
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", escape, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!field || !panel.current) return;
    const root = document.documentElement;
    const keyboard = panel.current;
    const oldInputMode = field.getAttribute("inputmode");
    field.setAttribute("inputmode", "none");
    const palette = getComputedStyle(field);
    for (const name of ["--wt-surfaceText", "--wt-surface", "--wt-surfaceElevated", "--wt-border", "--wt-primary", "--wt-onPrimary", "--wt-focus"]) {
      const value = palette.getPropertyValue(name).trim();
      if (value) keyboard.style.setProperty(name, value);
    }
    // The top layer also keeps keys usable above native dialog/sheet content.
    keyboard.showPopover?.();
    root.setAttribute("data-touch-keyboard-open", "true");
    const ensureVisible = (): void => {
      const rect = field.getBoundingClientRect();
      const top = keyboard.getBoundingClientRect().top;
      if (rect.bottom > top - 24 || rect.top < 16) field.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
    };
    const resize = (): void => {
      root.style.setProperty("--wt-keyboard-height", `${Math.ceil(keyboard.getBoundingClientRect().height)}px`);
      ensureVisible();
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(keyboard);
    const frame = requestAnimationFrame(ensureVisible);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      root.removeAttribute("data-touch-keyboard-open");
      root.style.removeProperty("--wt-keyboard-height");
      if (oldInputMode === null) field.removeAttribute("inputmode");
      else field.setAttribute("inputmode", oldInputMode);
    };
  }, [field]);

  if (!field) return null;
  const numeric = field instanceof HTMLInputElement && field.type === "number";
  const layout = ["numeric", "decimal", "tel", "email", "url"].includes(fieldInputMode)
    ? fieldInputMode : field instanceof HTMLInputElement ? field.type : "text";
  const keypad = ["number", "numeric", "decimal", "tel"].includes(layout);
  const focusAt = (start: number, end = start): void => {
    suppressFocus.current = true;
    field.focus({ preventScroll: true });
    suppressFocus.current = false;
    // Number/email inputs intentionally do not implement setSelectionRange.
    if (field.selectionStart !== null) field.setSelectionRange(start, end);
  };
  const valueAndSelection = (): { value: string; start: number; end: number } => {
    const value = numeric ? numericDraft.current ?? field.value : field.value;
    return { value, start: field.selectionStart ?? value.length, end: field.selectionEnd ?? value.length };
  };
  const edit = (value: string, caret: number): void => {
    if (!editable(field)) { close(); return; }
    if (numeric) {
      if (!/^-?\d*\.?\d*$/.test(value)) return;
      numericDraft.current = value;
      setNumberDraft(value);
      // Keep the editable decimal draft while committing its current numeric
      // value. Backspacing 1.5 to 1. must not leave the form silently at 1.5.
    }
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")!.set!;
    flushSync(() => {
      setter.call(field, numeric && value !== "" ? Number.isFinite(Number(value)) ? String(Number(value)) : "" : value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    if (field.isConnected) focusAt(Math.min(caret, field.value.length));
  };
  const insert = (text: string): void => {
    const { value, start, end } = valueAndSelection();
    const capacity = field.maxLength < 0 ? Infinity : Math.max(0, field.maxLength - value.length + end - start);
    const insertion = text.slice(0, capacity);
    edit(value.slice(0, start) + insertion + value.slice(end), start + insertion.length);
  };
  const backspace = (): void => {
    const { value, start, end } = valueAndSelection();
    const from = start === end ? start - ([...value.slice(0, start)].at(-1)?.length ?? 0) : start;
    edit(value.slice(0, from) + value.slice(end), from);
  };
  const nextField = (): void => {
    const scope = field.closest('form, dialog, [role="dialog"]') ?? document.body;
    const fields = [...scope.querySelectorAll("input, textarea")].filter(editable).filter(candidate => getComputedStyle(candidate).display !== "none" && getComputedStyle(candidate).visibility !== "hidden");
    const next = fields[fields.indexOf(field) + 1];
    if (next) next.focus(); else close();
  };
  const punctuation = layout === "email" ? "@." : layout === "url" ? "./:" : "";
  const letterRows = punctuation ? [...letters.slice(0, -1), `${letters.at(-1)}${punctuation}`] : letters;
  const rows = keypadRows[layout] ?? (symbolMode ? symbols : letterRows);
  // A modal dialog makes outside DOM inert, even if a popover is above it.
  const host = field.closest("dialog[open]") ?? document.body;
  return createPortal(<section ref={panel} popover={typeof HTMLElement.prototype.showPopover === "function" ? "manual" : undefined} className="wt-touch-keyboard" role="region" aria-label="On-screen keyboard" data-numeric={keypad}
    onPointerDown={event => { if ((event.target as Element).closest("button")) event.preventDefault(); }} onMouseDown={event => event.preventDefault()}>
    <header><div><small>WALLTOUCH KEYBOARD</small><h2>{fieldName(field)}</h2></div><button type="button" onClick={close}>Hide keyboard</button></header>
    {numeric && numberDraft && <output aria-label="Entered number">{numberDraft}</output>}
    <div className="wt-keyboard-rows">{rows.map((row, index) => <div className="wt-keyboard-row" key={index}>{[...row].map(character => <button type="button" key={character} aria-label={`Type ${character}`} onClick={() => insert(shift ? character.toUpperCase() : character)}>{shift ? character.toUpperCase() : character}</button>)}</div>)}</div>
    <div className="wt-keyboard-actions">
      {!keypad && <><button type="button" aria-pressed={shift} onClick={() => setShift(value => !value)}>Shift</button><button type="button" onClick={() => setSymbolMode(value => !value)}>{symbolMode ? "Letters" : "Symbols"}</button><button type="button" className="wt-keyboard-space" onClick={() => insert(" ")}>Space</button></>}
      <button type="button" onClick={backspace}>Backspace</button><button type="button" aria-label="Clear text" onClick={() => edit("", 0)}>Clear</button>
      {field instanceof HTMLTextAreaElement && <button type="button" onClick={() => insert("\n")}>New line</button>}
      <button type="button" onClick={nextField}>Next field</button><button type="button" className="wt-keyboard-done" onClick={close}>Done</button>
    </div>
  </section>, host);
}
