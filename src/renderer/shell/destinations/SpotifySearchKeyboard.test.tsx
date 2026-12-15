import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef, useState } from "react";
import { SpotifySearchKeyboard } from "./SpotifySearchKeyboard";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";

afterEach(() => teardownPhysicalContactCoordinator());

function renderKeyboard(initialValue = "", options: { disabled?: boolean; searchDisabled?: boolean } = {}) {
  const inputRef = createRef<HTMLInputElement>();
  const onSearch = vi.fn();
  const onClose = vi.fn();
  function ControlledKeyboard() {
    const [value, setValue] = useState(initialValue);
    return <><input ref={inputRef} aria-label="Search Spotify" value={value} onChange={event => setValue(event.target.value)} />
      <SpotifySearchKeyboard inputRef={inputRef} value={value} onChange={setValue} onSearch={onSearch} onClose={onClose} disabled={options.disabled ?? false} searchDisabled={options.searchDisabled ?? false} />
    </>;
  }
  render(<ControlledKeyboard />);
  const input = screen.getByRole("textbox", { name: "Search Spotify" }) as HTMLInputElement;
  act(() => input.focus());
  return { input, onSearch, onClose, keyboard: screen.getByRole("region", { name: "Spotify search keyboard" }) };
}

describe("SpotifySearchKeyboard", () => {
  it("inserts at the caret and restores input focus without scrolling", () => {
    const { input, onSearch } = renderKeyboard("abcd");
    input.setSelectionRange(2, 2);
    const focus = vi.spyOn(input, "focus");
    const key = screen.getByRole("button", { name: "Type x" });
    act(() => key.focus());
    fireEvent.click(key);
    expect(input).toHaveValue("abxcd");
    expect(input.selectionStart).toBe(3);
    expect(input.selectionEnd).toBe(3);
    expect(input).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("replaces the selected text instead of appending", () => {
    const { input } = renderKeyboard("Miles Davis");
    input.setSelectionRange(0, 5);
    fireEvent.click(screen.getByRole("button", { name: "Type j" }));
    expect(input).toHaveValue("j Davis");
    expect(input.selectionStart).toBe(1);
  });

  it("backspaces a selection and then the complete preceding Unicode character", () => {
    const { input } = renderKeyboard("A🎵BC");
    input.setSelectionRange(3, 5);
    fireEvent.click(screen.getByRole("button", { name: "Backspace" }));
    expect(input).toHaveValue("A🎵");
    expect(input.selectionStart).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: "Backspace" }));
    expect(input).toHaveValue("A");
    expect(input.selectionStart).toBe(1);
    input.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "Backspace" }));
    expect(input).toHaveValue("A");
    expect(input).toHaveFocus();
  });

  it("limits the query to 120 characters while allowing selection replacement", () => {
    const { input } = renderKeyboard("a".repeat(120));
    input.setSelectionRange(120, 120);
    fireEvent.click(screen.getByRole("button", { name: "Type b" }));
    expect(input.value).toBe("a".repeat(120));
    expect(input.selectionStart).toBe(120);
    input.setSelectionRange(118, 120);
    fireEvent.click(screen.getByRole("button", { name: "Type b" }));
    expect(input.value).toBe("a".repeat(118) + "b");
    fireEvent.click(screen.getByRole("button", { name: "Type c" }));
    expect(input.value).toBe("a".repeat(118) + "bc");
  });

  it("toggles Shift while keeping the caret and character actions accessible", () => {
    const { input } = renderKeyboard("ab");
    input.setSelectionRange(1, 1);
    const shift = screen.getByRole("button", { name: "Shift" });
    fireEvent.click(shift);
    expect(shift).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Type x" })).toHaveTextContent("X");
    fireEvent.click(screen.getByRole("button", { name: "Type x" }));
    expect(input).toHaveValue("aXb");
    fireEvent.click(shift);
    expect(shift).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Type y" }));
    expect(input).toHaveValue("aXyb");
  });

  it("offers numbers, punctuation and space without automatically searching", () => {
    const { input, onSearch, keyboard } = renderKeyboard();
    for (const character of ["1", "2", "'", "-", ".", "&", "/"]) fireEvent.click(within(keyboard).getByRole("button", { name: `Type ${character}` }));
    fireEvent.click(screen.getByRole("button", { name: "Space" }));
    expect(input).toHaveValue("12'-.&/ ");
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search music" }));
    expect(onSearch).toHaveBeenCalledOnce();
  });

  it("clears the query without searching and closes only through Hide keyboard", () => {
    const { input, onSearch, onClose } = renderKeyboard("Evening music");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
    expect(input.selectionStart).toBe(0);
    expect(input).toHaveFocus();
    expect(onSearch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hide keyboard" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("disables editing and search while retaining the close action", () => {
    const { input, onSearch, onClose, keyboard } = renderKeyboard("Retained query", { disabled: true });
    for (const label of ["Type a", "Shift", "Backspace", "Clear search", "Space", "Search music"]) {
      const key = within(keyboard).getByRole("button", { name: label });
      expect(key).toBeDisabled();
      fireEvent.click(key);
    }
    expect(input).toHaveValue("Retained query");
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hide keyboard" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps typing available when only search is disabled", () => {
    const { input, onSearch } = renderKeyboard("", { searchDisabled: true });
    fireEvent.click(screen.getByRole("button", { name: "Type a" }));
    expect(input).toHaveValue("a");
    expect(screen.getByRole("button", { name: "Search music" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Search music" }));
    expect(onSearch).not.toHaveBeenCalled();
  });
});
