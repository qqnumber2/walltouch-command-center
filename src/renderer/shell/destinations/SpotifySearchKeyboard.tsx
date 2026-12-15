import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import { Pressable } from "../../shared/interaction/Pressable";
import "./spotify-search-keyboard.css";

const rows = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm", "'-.&/"];
const maximumLength = 120;

export interface SpotifySearchKeyboardProps {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSearch: () => void;
  readonly onClose: () => void;
  readonly disabled: boolean;
  readonly searchDisabled: boolean;
}

export function SpotifySearchKeyboard({ inputRef, value, onChange, onSearch, onClose, disabled, searchDisabled }: SpotifySearchKeyboardProps): JSX.Element {
  const [shift, setShift] = useState(false);
  const pendingCaret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (caret === null) return;
    pendingCaret.current = null;
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.setSelectionRange(caret, caret);
  }, [inputRef, value]);

  const selection = (): readonly [number, number] => {
    const input = inputRef.current;
    const start = Math.min(value.length, Math.max(0, input?.selectionStart ?? value.length));
    const end = Math.min(value.length, Math.max(start, input?.selectionEnd ?? start));
    return [start, end];
  };

  const focusAt = (start: number, end = start): void => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.setSelectionRange(start, end);
  };

  const edit = (next: string, caret: number): void => {
    if (disabled) return;
    if (next === value) {
      focusAt(caret);
      return;
    }
    // Controlled input updates reset the caret; restore it after React commits.
    pendingCaret.current = caret;
    onChange(next);
  };

  const insert = (text: string): void => {
    if (disabled) return;
    const [start, end] = selection();
    const capacity = Math.max(0, maximumLength - (value.length - (end - start)));
    const insertion = text.slice(0, capacity);
    edit(value.slice(0, start) + insertion + value.slice(end), start + insertion.length);
  };

  const backspace = (): void => {
    if (disabled) return;
    const [start, end] = selection();
    const previousCharacter = [...value.slice(0, start)].at(-1);
    const from = start === end ? start - (previousCharacter?.length ?? 0) : start;
    edit(value.slice(0, from) + value.slice(end), from);
  };

  return <section id="spotify-search-keyboard" className="spotify-search-keyboard" role="region" aria-label="Spotify search keyboard">
    <header><h3>Search keyboard</h3><Pressable type="button" className="spotify-keyboard-close" aria-label="Hide keyboard" onClick={onClose}>Hide keyboard</Pressable></header>
    <div className="spotify-keyboard-rows">
      {rows.map(row => <div className="spotify-keyboard-row" key={row}>
        {[...row].map(character => <Pressable type="button" className="spotify-keyboard-key" key={character} aria-label={`Type ${character}`} disabled={disabled} onClick={() => insert(shift ? character.toUpperCase() : character)}>{shift ? character.toUpperCase() : character}</Pressable>)}
      </div>)}
    </div>
    <div className="spotify-keyboard-actions">
      <Pressable type="button" aria-label="Shift" aria-pressed={shift} disabled={disabled} onClick={() => { const [start, end] = selection(); setShift(current => !current); focusAt(start, end); }}>Shift</Pressable>
      <Pressable type="button" aria-label="Backspace" disabled={disabled} onClick={backspace}>Backspace</Pressable>
      <Pressable type="button" aria-label="Clear search" disabled={disabled} onClick={() => edit("", 0)}>Clear</Pressable>
      <Pressable type="button" className="spotify-keyboard-space" aria-label="Space" disabled={disabled} onClick={() => insert(" ")}>Space</Pressable>
      <Pressable type="button" className="spotify-keyboard-search" aria-label="Search music" disabled={disabled || searchDisabled} onClick={onSearch}>Search music</Pressable>
    </div>
  </section>;
}
