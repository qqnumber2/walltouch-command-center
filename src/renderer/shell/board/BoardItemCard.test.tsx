import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardItem, BoardResolvedItemSummary } from "../../../shared/board";
import { boardItemSchema } from "../../../shared/board";
import { BoardItemCard } from "./BoardItemCard";

const timestamp = "2026-09-02T18:00:00.000Z";
const base = {
  id: "item-one",
  pageId: "page-one",
  rect: { x: 40, y: 60, width: 480, height: 300 },
  zIndex: 2,
  createdAt: timestamp,
  updatedAt: timestamp
};

function renderCard(item: BoardItem, summary?: BoardResolvedItemSummary) {
  const callbacks = {
    onSelect: vi.fn(),
    onUpdate: vi.fn(),
    onComplete: vi.fn(),
    onOpenDrawing: vi.fn(),
    onMovePointerDown: vi.fn(),
    onResizePointerDown: vi.fn(),
    onNudge: vi.fn()
  };
  render(<BoardItemCard item={item} summary={summary} selected {...callbacks} />);
  return callbacks;
}

describe("BoardItemCard", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ["note", "Note title", "   ", /title.*required/i],
    ["note", "Note title", "x".repeat(161), /title.*160/i],
    ["note", "Note body", "x".repeat(5001), /body.*5,000/i],
    ["checklist", "Checklist title", "", /title.*required/i],
    ["checklist", "Checklist title", "x".repeat(161), /title.*160/i],
    ["checklist", "Checklist item 1", "", /checklist items.*required/i],
    ["checklist", "Checklist item 1", "x".repeat(161), /checklist items.*160/i]
  ] as const)("explains invalid %s %s and resumes autosave after correction", async (kind, name, invalid, reason) => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard(kind === "note"
      ? { ...base, kind, title: "Plan", body: "Original" }
      : { ...base, kind, title: "Plan", entries: [{ id: "entry-one", text: "Oats", completed: false }] });
    const field = screen.getByRole("textbox", { name });
    fireEvent.change(field, { target: { value: invalid } });
    expect(field).toHaveValue(invalid);
    expect(field).toHaveAttribute("aria-invalid", "true");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/not saved/i);
    expect(status).toHaveTextContent(reason);
    expect(field).toHaveAttribute("aria-describedby", status.id);
    expect(field).not.toHaveAttribute("readonly");
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "Corrected" } });
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field).not.toHaveAttribute("aria-describedby");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(field).toHaveValue("Corrected");
  });

  it("waits until IME composition ends before declaring a draft invalid", async () => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "note", title: "Plan", body: "Original" });
    const title = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.compositionStart(title);
    fireEvent.change(title, { target: { value: "" } });
    expect(title).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.compositionEnd(title);
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent(/title.*required/i);
  });

  it("keeps a checklist toggle while another entry is unfinished and saves after correction", async () => {
    const { onUpdate } = renderCard({ ...base, kind: "checklist", title: "Market", entries: [
      { id: "entry-one", text: "Oats", completed: false },
      { id: "entry-two", text: "Milk", completed: false }
    ] });
    fireEvent.change(screen.getByRole("textbox", { name: "Checklist item 1" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Milk" }));
    expect(screen.getByRole("checkbox", { name: "Milk" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Checklist item 1" })).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    const field = screen.getByRole("textbox", { name: "Checklist item 1" });
    fireEvent.change(field, { target: { value: "Rolled oats" } });
    fireEvent.blur(field);
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [
      { id: "entry-one", text: "Rolled oats", completed: false },
      { id: "entry-two", text: "Milk", completed: true }
    ] }));
  });

  it.each(["Add checklist item", "Remove Oats"])("commits %s in one press after editing even when saving makes the parent busy", (action) => {
    const saves = vi.fn();
    function SavingCard() {
      const [item, setItem] = useState<BoardItem>({ ...base, kind: "checklist", title: "Market", entries: [
        { id: "entry-one", text: "Oats", completed: false },
        { id: "entry-two", text: "Milk", completed: true }
      ] });
      const [busy, setBusy] = useState(false);
      return <BoardItemCard item={item} selected interactive={!busy} onUpdate={(next) => { saves(next); setItem(next); setBusy(true); }}
        onSelect={() => undefined} onComplete={() => undefined} onOpenDrawing={() => undefined}
        onMovePointerDown={() => undefined} onResizePointerDown={() => undefined} onNudge={() => undefined} />;
    }
    render(<SavingCard />);
    const field = screen.getByRole("textbox", { name: action === "Add checklist item" ? "Checklist item 1" : "Checklist item 2" });
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "Rolled oats" } });
    const button = screen.getByRole("button", { name: action });
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({}) });
    fireEvent.pointerDown(button, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    act(() => button.focus());
    expect(button).toBeEnabled();
    expect(saves).not.toHaveBeenCalled();
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50 });
    fireEvent.click(button, { detail: 1, pointerId: 1, clientX: 50, clientY: 50 });
    expect(screen.getAllByRole("checkbox")).toHaveLength(action === "Add checklist item" ? 3 : 1);
    expect(screen.getByRole("textbox", { name: "Checklist item 1" })).toHaveValue("Rolled oats");
    expect(saves).toHaveBeenCalledTimes(1);
    expect(saves).toHaveBeenLastCalledWith(expect.objectContaining({ entries: expect.arrayContaining([
      { id: action === "Add checklist item" ? "entry-one" : "entry-two", text: "Rolled oats", completed: action !== "Add checklist item" }
    ]) }));
  });

  it("removes only the chosen checklist entry and autosaves the remaining draft", async () => {
    const { onUpdate } = renderCard({ ...base, kind: "checklist", title: "Market", entries: [
      { id: "entry-one", text: "Oats", completed: false },
      { id: "entry-two", text: "Milk", completed: true }
    ] });
    fireEvent.change(screen.getByRole("textbox", { name: "Checklist item 2" }), { target: { value: "Oat milk" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove Oats" }), { detail: 0 });
    expect(screen.queryByRole("checkbox", { name: "Oats" })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Oat milk" })).toBeChecked();
    expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [{ id: "entry-two", text: "Oat milk", completed: true }] }));
  });

  it.each(["title", "entry"])("removes locally while another %s is unfinished, then saves after correction", async (unfinished) => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "checklist", title: "Market", entries: [
      { id: "entry-one", text: "Oats", completed: false },
      { id: "entry-two", text: "Milk", completed: true }
    ] });
    const field = screen.getByRole("textbox", { name: unfinished === "title" ? "Checklist title" : "Checklist item 2" });
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Remove Oats" }), { detail: 0 });
    expect(screen.queryByRole("checkbox", { name: "Oats" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(field).toHaveValue("   ");
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: unfinished === "title" ? "Shopping" : "Oat milk" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      title: unfinished === "title" ? "Shopping" : "Market",
      entries: [{ id: "entry-two", text: unfinished === "title" ? "Milk" : "Oat milk", completed: true }]
    }));
  });

  it("autosaves the latest note draft after a typing pause without losing focus", async () => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "note", title: "Weekend", body: "Old text" });
    const body = screen.getByRole("textbox", { name: "Note body" });
    act(() => body.focus());
    fireEvent.change(body, { target: { value: "New" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(body, { target: { value: "New text" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: "New text" }));
    expect(body).toHaveFocus();
    fireEvent.blur(body);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("autosaves checklist text while its field is focused", async () => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "checklist", title: "Market", entries: [{ id: "entry-one", text: "Oats", completed: false }] });
    const field = screen.getByRole("textbox", { name: "Checklist item 1" });
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "Rolled oats" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ entries: [{ id: "entry-one", text: "Rolled oats", completed: false }] }));
    expect(field).toHaveFocus();
  });

  it("waits for composition to finish before autosaving", async () => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "note", title: "Weekend", body: "Old text" });
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.compositionStart(body);
    fireEvent.change(body, { target: { value: "Composing text" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.compositionEnd(body);
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: "Composing text" }));
  });

  it("does not repeatedly save a focused draft when storage normalizes whitespace", async () => {
    vi.useFakeTimers();
    const item: BoardItem = { ...base, kind: "note", title: "Weekend", body: "Old text" };
    const callbacks = { onSelect: vi.fn(), onUpdate: vi.fn(), onComplete: vi.fn(), onOpenDrawing: vi.fn(), onMovePointerDown: vi.fn(), onResizePointerDown: vi.fn(), onNudge: vi.fn() };
    const view = render(<BoardItemCard item={item} selected {...callbacks} />);
    const title = screen.getByRole("textbox", { name: "Note title" });
    act(() => title.focus());
    fireEvent.change(title, { target: { value: "Garden " } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    const persisted = boardItemSchema.parse(callbacks.onUpdate.mock.calls[0]![0]);
    view.rerender(<BoardItemCard item={persisted} selected {...callbacks} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect(callbacks.onUpdate).toHaveBeenCalledTimes(1);
    expect(title).toHaveValue("Garden ");
  });

  it("cancels a pending autosave when the card is removed", async () => {
    vi.useFakeTimers();
    const item: BoardItem = { ...base, kind: "note", title: "Weekend", body: "Old text" };
    const callbacks = { onSelect: vi.fn(), onUpdate: vi.fn(), onComplete: vi.fn(), onOpenDrawing: vi.fn(), onMovePointerDown: vi.fn(), onResizePointerDown: vi.fn(), onNudge: vi.fn() };
    const view = render(<BoardItemCard item={item} selected {...callbacks} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "Pending text" } });
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(callbacks.onUpdate).not.toHaveBeenCalled();
  });

  it("keeps a temporarily empty title local until a usable title is entered", async () => {
    vi.useFakeTimers();
    const { onUpdate } = renderCard({ ...base, kind: "note", title: "Weekend", body: "Old text" });
    const title = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.change(title, { target: { value: "" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.change(title, { target: { value: "Garden" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: "Garden" }));
  });

  it("updates geometry while a text field remains focused without losing its draft", () => {
    const item: BoardItem = { ...base, kind: "note", title: "Weekend", body: "Pick up soil" };
    const callbacks = { onSelect: vi.fn(), onUpdate: vi.fn(), onComplete: vi.fn(), onOpenDrawing: vi.fn(), onMovePointerDown: vi.fn(), onResizePointerDown: vi.fn(), onNudge: vi.fn() };
    const view = render(<BoardItemCard item={item} selected {...callbacks} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.focus(body);
    fireEvent.change(body, { target: { value: "Keep this unfinished draft" } });
    view.rerender(<BoardItemCard item={{ ...item, rect: { ...item.rect, x: 160, y: 220 }, zIndex: 5 }} selected {...callbacks} />);
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "160px", top: "220px", zIndex: "5" });
    expect(body).toHaveValue("Keep this unfinished draft");
    fireEvent.blur(body);
    expect(callbacks.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ body: "Keep this unfinished draft", rect: expect.objectContaining({ x: 160, y: 220 }), zIndex: 5 }));
  });
  it("commits note title and body edits inline without replacing the card", async () => {
    const user = userEvent.setup();
    const item: BoardItem = { ...base, kind: "note", title: "Weekend", body: "Pick up soil" };
    const { onUpdate } = renderCard(item);

    const title = screen.getByRole("textbox", { name: "Note title" });
    await user.clear(title);
    await user.type(title, "Garden plan");
    fireEvent.blur(title);
    const body = screen.getByRole("textbox", { name: "Note body" });
    await user.clear(body);
    await user.type(body, "Pick up soil and basil");
    fireEvent.blur(body);

    expect(onUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: "note", title: "Garden plan", body: "Pick up soil" }));
    expect(onUpdate).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: "note", title: "Garden plan", body: "Pick up soil and basil" }));
    expect(screen.getByRole("article", { name: "Garden plan" })).toBeVisible();
  });

  it("edits, completes, and adds Board checklist entries inline", async () => {
    const user = userEvent.setup();
    const item: BoardItem = {
      ...base,
      kind: "checklist",
      title: "Market",
      entries: [{ id: "entry-one", text: "Oats", completed: false }]
    };
    const { onUpdate } = renderCard(item);

    await user.click(screen.getByRole("checkbox", { name: "Oats" }));
    const text = screen.getByRole("textbox", { name: "Checklist item 1" });
    await user.clear(text);
    await user.type(text, "Rolled oats");
    fireEvent.blur(text);
    fireEvent.click(screen.getByRole("button", { name: "Add checklist item" }), { detail: 0 });

    expect(onUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({ entries: [expect.objectContaining({ id: "entry-one", completed: true })] }));
    expect(onUpdate).toHaveBeenNthCalledWith(2, expect.objectContaining({ entries: [expect.objectContaining({ id: "entry-one", text: "Rolled oats", completed: true })] }));
    expect(onUpdate).toHaveBeenNthCalledWith(3, expect.objectContaining({ entries: expect.arrayContaining([expect.objectContaining({ text: "New item", completed: false })]) }));
  });

  it.each([
    ["task", "task"],
    ["reminder", "reminder"],
    ["recipe", "recipe"],
    ["hue-scene", "hue-scene"],
    ["spotify-shortcut", "spotify-shortcut"]
  ] as const)("renders the live resolved summary for a %s stable reference", (kind, referenceKind) => {
    const item = { ...base, kind, reference: { kind: referenceKind, id: `${kind}-source` } } as BoardItem;
    renderCard(item, { itemId: base.id, kind, status: "available", title: `${kind} live title`, detail: "Live source detail", completed: false });

    expect(screen.getByText(`${kind} live title`)).toBeVisible();
    expect(screen.getByText("Live source detail")).toBeVisible();
  });

  it("renders a Board-owned photo summary without exposing a source path", () => {
    const mediaId = "a".repeat(64);
    const item: BoardItem = { ...base, kind: "photo", mediaId };
    renderCard(item, { itemId: base.id, kind: "photo", status: "available", title: "Garden", detail: "Saved to Board", assetUrl: `walltouch-media://board/${mediaId}` });

    expect(screen.getByRole("img", { name: "Garden" })).toHaveAttribute("src", `walltouch-media://board/${mediaId}`);
    expect(document.body.textContent).not.toContain(mediaId);
  });

  it.each(["task", "reminder"] as const)("requests semantic completion for a linked %s", async (kind) => {
    const user = userEvent.setup();
    const item = { ...base, kind, reference: { kind, id: `${kind}-source` } } as BoardItem;
    const { onComplete } = renderCard(item, { itemId: base.id, kind, status: "available", title: `Finish ${kind}`, detail: "Today", completed: false });

    await user.click(screen.getByRole("button", { name: `Complete Finish ${kind}` }));

    expect(onComplete).toHaveBeenCalledWith(item, true);
  });

  it("opens a drawing region explicitly and exposes keyboard move alternatives", async () => {
    const user = userEvent.setup();
    const item: BoardItem = { ...base, kind: "drawing-region", sceneId: "scene-one" };
    const { onOpenDrawing, onNudge } = renderCard(item);

    await user.click(screen.getByRole("button", { name: "Open drawing" }));
    fireEvent.keyDown(screen.getByRole("article", { name: "Drawing region" }), { key: "ArrowRight" });
    fireEvent.keyDown(screen.getByRole("article", { name: "Drawing region" }), { key: "ArrowDown", altKey: true });

    expect(onOpenDrawing).toHaveBeenCalledWith("scene-one");
    expect(onNudge).toHaveBeenNthCalledWith(1, item, { x: 24, y: 0 }, "move");
    expect(onNudge).toHaveBeenNthCalledWith(2, item, { x: 0, y: 24 }, "resize");
    expect(screen.getByRole("button", { name: "Move Drawing region" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
  });
});
