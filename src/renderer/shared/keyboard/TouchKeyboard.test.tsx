import { useState, type InputHTMLAttributes } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TouchKeyboard } from "./TouchKeyboard";

afterEach(cleanup);

function setup() {
  const saved = vi.fn();
  function Form() {
    const [title, setTitle] = useState(""), [notes, setNotes] = useState("");
    const [minutes, setMinutes] = useState(""), [email, setEmail] = useState("");
    const [visible, setVisible] = useState(true);
    return <><TouchKeyboard />{visible && <form onSubmit={event => { event.preventDefault(); saved({ title, notes, minutes, email }); }}>
      <label>List title<input value={title} maxLength={12} onChange={event => setTitle(event.target.value)} /></label>
      <label>List notes<textarea value={notes} onChange={event => setNotes(event.target.value)} /></label>
      <label>Minutes<input type="number" value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
      <label>Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
      <input aria-label="Locked" readOnly value="Do not edit" />
      <input aria-label="Disabled" disabled />
      <input aria-label="Password" type="password" defaultValue="test-only" />
      <input aria-label="Volume" type="range" />
      <input aria-label="Spotify" data-touch-keyboard="local" />
      <button>Save list</button>
    </form>}<button onClick={() => setVisible(false)}>Navigate home</button></>;
  }
  render(<Form />);
  return { saved, title: screen.getByRole("textbox", { name: "List title" }) as HTMLInputElement };
}

const key = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const tap = (element: Element) => { fireEvent.pointerDown(element, { pointerId: 1, clientX: 10, clientY: 10 }); fireEvent.pointerUp(element, { pointerId: 1, clientX: 10, clientY: 10 }); fireEvent.click(element); };

function typedField(props: Pick<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode">) {
  const submitted = vi.fn();
  function Form() {
    const [value, setValue] = useState("");
    return <><TouchKeyboard /><form onSubmit={event => { event.preventDefault(); submitted(value); }}>
      <input aria-label="Entry" {...props} value={value} onChange={event => setValue(event.target.value)} />
    </form></>;
  }
  render(<Form />);
  return { field: screen.getByLabelText("Entry") as HTMLInputElement, submitted };
}

describe("app-wide touch keyboard", () => {
  it.each([
    { type: "email", text: "a@b.c" },
    { type: "url", text: "a://b.c" }
  ])("offers direct punctuation for $type fields without switching layouts", ({ type, text }) => {
    const { field, submitted } = typedField({ type });
    tap(field);
    for (const character of text) key(`Type ${character}`);
    expect(field).toHaveValue(text);
    key("Done");
    expect(submitted).not.toHaveBeenCalled();
    expect(field).not.toHaveAttribute("inputmode");
  });

  it.each([
    { type: "text", inputMode: "numeric" as const, text: "0012" },
    { type: "text", inputMode: "decimal" as const, text: "001.50" },
    { type: "text", inputMode: "tel" as const, text: "+0012" },
    { type: "tel", inputMode: undefined, text: "+0012" }
  ])("honors $type/$inputMode keypad intent while preserving the exact text", ({ type, inputMode, text }) => {
    const { field, submitted } = typedField({ type, inputMode });
    tap(field);
    expect(field).toHaveAttribute("inputmode", "none");
    expect(screen.queryByRole("button", { name: "Type q" })).not.toBeInTheDocument();
    for (const character of text) key(`Type ${character}`);
    expect(field).toHaveValue(text);
    expect(screen.queryByRole("button", { name: "Type q" })).not.toBeInTheDocument();
    key("Done");
    expect(field.getAttribute("inputmode")).toBe(inputMode ?? null);
    expect(submitted).not.toHaveBeenCalled();
    tap(field);
    expect(screen.queryByRole("button", { name: "Type q" })).not.toBeInTheDocument();
  });

  it("opens by tapping a new list field and updates the actual controlled form without submitting", () => {
    const { title, saved } = setup();
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    tap(title);
    key("Type g"); key("Type r"); key("Space"); key("Type a");
    expect(title).toHaveValue("gr a");
    expect(title).toHaveFocus();
    expect(saved).not.toHaveBeenCalled();
    key("Done");
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    expect(saved).not.toHaveBeenCalled();
    key("Save list");
    expect(saved).toHaveBeenCalledWith({ title: "gr a", notes: "", minutes: "", email: "" });
  });

  it("replaces a selection, retains the caret, and obeys the field length limit", () => {
    const { title } = setup();
    fireEvent.change(title, { target: { value: "abcdefghijk" } });
    tap(title); title.setSelectionRange(1, 3);
    key("Type x"); key("Type y");
    expect(title).toHaveValue("axydefghijk");
    expect(title.selectionStart).toBe(3);
    title.setSelectionRange(11, 11); key("Type z"); key("Type z");
    expect(title).toHaveValue("axydefghijkz");
  });

  it("supports next-field, new lines, and Unicode backspace without saving", () => {
    const { title, saved } = setup(); tap(title); key("Next field");
    const notes = screen.getByRole("textbox", { name: "List notes" });
    expect(notes).toHaveFocus(); key("Type a"); key("New line"); key("Type b");
    expect(notes).toHaveValue("a\nb");
    fireEvent.change(notes, { target: { value: "A🎵" } });
    (notes as HTMLTextAreaElement).setSelectionRange(3, 3); key("Backspace");
    expect(notes).toHaveValue("A"); expect(saved).not.toHaveBeenCalled();
  });

  it("types decimal numbers and email punctuation without selection API exceptions", () => {
    setup(); tap(screen.getByRole("spinbutton", { name: "Minutes" }));
    key("Type 1"); key("Type ."); key("Type 5");
    expect(screen.getByRole("spinbutton", { name: "Minutes" })).toHaveValue(1.5);
    key("Next field"); key("Type a"); key("Symbols"); key("Type @"); key("Letters"); key("Type b");
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("a@b");
  });

  it("hides, reopens on the same field, and cleans up after navigation", async () => {
    const { title } = setup(); tap(title); key("Type a"); key("Hide keyboard");
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    tap(title); expect(screen.getByRole("region", { name: "On-screen keyboard" })).toBeInTheDocument();
    key("Navigate home");
    await act(async () => {});
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveAttribute("data-touch-keyboard-open");
  });

  it("commits decimal deletion before Done or Next instead of reverting to the old number", () => {
    const { saved } = setup();
    const minutes = screen.getByRole("spinbutton", { name: "Minutes" });
    fireEvent.change(minutes, { target: { value: "1.5" } }); tap(minutes);
    key("Backspace"); key("Done"); key("Save list");
    expect(saved).toHaveBeenCalledWith({ title: "", notes: "", minutes: "1", email: "" });
  });

  it("does not intercept readonly, disabled, slider, or locally managed keyboard fields", () => {
    setup();
    for (const label of ["Locked", "Disabled", "Volume", "Spotify"]) {
      tap(screen.getByLabelText(label));
      expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    }
  });

  it("keeps password contents out of the keyboard and accepts punctuation", () => {
    setup(); tap(screen.getByLabelText("Password"));
    expect(screen.getByRole("region", { name: "On-screen keyboard" })).not.toHaveTextContent("test-only");
    key("Clear text"); key("Shift"); key("Type a"); key("Symbols"); key("Type !");
    expect(screen.getByLabelText("Password")).toHaveValue("A!");
  });

  it("ignores canceled pointer gestures instead of opening during a scroll", () => {
    const { title } = setup();
    fireEvent.pointerDown(title, { pointerId: 1, clientX: 10, clientY: 10 });
    act(() => title.focus()); fireEvent.pointerCancel(title, { pointerId: 1 });
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
  });

  it("waits for the completed click so resizing cannot redirect a sheet tap", () => {
    const { title } = setup();
    fireEvent.pointerDown(title, { pointerId: 1 });
    act(() => title.focus());
    fireEvent.pointerUp(title, { pointerId: 1 });
    expect(screen.queryByRole("region", { name: "On-screen keyboard" })).not.toBeInTheDocument();
    fireEvent.click(title);
    key("Type a");
    expect(title).toHaveValue("a");
  });
});
