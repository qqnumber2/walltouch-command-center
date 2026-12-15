import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardServiceMutationRequest, BoardSnapshot } from "../../../shared/board";
import { boardServiceMutationRequestSchema } from "../../../shared/board";

vi.mock("./BoardCanvas", () => ({
  BoardCanvas: ({ sceneId, onDone }: { sceneId: string; onDone: () => void }) => (
    <section aria-label="Drawing canvas"><span>Drawing {sceneId}</span><button type="button" onClick={onDone}>Done</button></section>
  )
}));

import { BoardView, type BoardPinSources, type BoardViewApi } from "./BoardView";

const timestamp = "2026-09-02T18:00:00.000Z";
const mediaId = "a".repeat(64);
const recipe = {
  id: "recipe-source", title: "Tomato soup", description: "A warming lunch",
  minutes: 35, servings: 2, ingredients: ["4 tomatoes", "1 onion"],
  steps: ["Chop the vegetables.", "Simmer for 25 minutes."], sourceUrl: "", updatedAt: timestamp
};

function recipeBoard(): BoardSnapshot {
  const snapshot = boardSnapshot();
  snapshot.document.items.push({
    ...snapshot.document.items[0]!, id: "recipe-pin", pageId: "page-ideas", kind: "recipe",
    reference: { kind: "recipe", id: recipe.id }
  });
  snapshot.resolvedItems!.push({ itemId: "recipe-pin", kind: "recipe", status: "available", title: recipe.title, detail: "35 min" });
  return snapshot;
}

function boardSnapshot(): BoardSnapshot {
  const base = { pageId: "page-family", rect: { x: 40, y: 60, width: 480, height: 300 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp };
  return {
    document: {
      version: 1,
      pages: [
        { id: "page-family", title: "Family", createdAt: timestamp, updatedAt: timestamp },
        { id: "page-ideas", title: "Ideas", createdAt: timestamp, updatedAt: timestamp }
      ],
      items: [
        { ...base, id: "note-one", kind: "note", title: "Weekend", body: "Pick up soil" },
        { ...base, id: "task-one", kind: "task", reference: { kind: "task", id: "task-source" }, rect: { ...base.rect, x: 560 }, zIndex: 2 },
        { ...base, id: "reminder-one", kind: "reminder", reference: { kind: "reminder", id: "reminder-source" }, rect: { ...base.rect, y: 420 }, zIndex: 3 }
      ]
    },
    dirty: false,
    recovery: "none",
    resolvedItems: [
      { itemId: "task-one", kind: "task", status: "available", title: "Pay power bill", detail: "Due Friday", completed: false },
      { itemId: "reminder-one", kind: "reminder", status: "available", title: "Water herbs", detail: "Tonight", completed: false }
    ]
  };
}

const sources: BoardPinSources = {
  tasks: [{ id: "task-source", title: "Pay power bill", detail: "Due Friday" }],
  reminders: [{ id: "reminder-source", title: "Water herbs", detail: "Tonight" }],
  recipes: [{ id: "recipe-source", title: "Tomato soup", detail: "35 min" }],
  photos: [{ id: "photo-source", title: "Garden photo", detail: "Local photo" }],
  hueScenes: [{ id: "hue-source", title: "Dinner glow", detail: "Kitchen" }],
  spotifyShortcuts: [{ id: "spotify-source", title: "Evening jazz", detail: "Playlist" }]
};

function createApi(initial = boardSnapshot()): BoardViewApi & { mutateBoard: ReturnType<typeof vi.fn>; retryBoard: ReturnType<typeof vi.fn> } {
  let current = structuredClone(initial);
  const mutateBoard = vi.fn(async (request: BoardServiceMutationRequest) => {
    const document = structuredClone(current.document);
    if (request.kind === "page.create") document.pages.push(request.page);
    if (request.kind === "page.rename") document.pages = document.pages.map((page) => page.id === request.pageId ? { ...page, title: request.title, updatedAt: request.updatedAt } : page);
    if (request.kind === "page.delete") {
      document.pages = document.pages.filter((page) => page.id !== request.pageId);
      document.items = document.items.filter((item) => item.pageId !== request.pageId);
    }
    if (request.kind === "item.create") document.items.push(request.item);
    if (request.kind === "photo.pin") document.items.push({ ...request.item, mediaId });
    if (request.kind === "item.update") document.items = document.items.map((item) => item.id === request.item.id ? request.item : item);
    if (request.kind === "item.delete") document.items = document.items.filter((item) => item.id !== request.itemId);
    if (request.kind === "item.complete") current.resolvedItems = current.resolvedItems?.map((summary) => summary.itemId === request.itemId ? { ...summary, completed: request.completed } : summary);
    current = { ...current, document, dirty: false, recovery: "none" };
    return { status: "committed" as const, snapshot: structuredClone(current) };
  });
  const retryBoard = vi.fn(async () => ({ status: "flushed" as const, snapshot: structuredClone(current) }));
  return {
    mutateBoard,
    retryBoard,
    exportBoardBundle: vi.fn(async () => ({ status: "canceled" as const })),
    getBoardScene: vi.fn(async () => ({ status: "rejected" as const, reason: "not-found" as const, sceneId: "scene-one" })),
    saveBoardScene: vi.fn(async () => ({ status: "saved" as const, snapshot: structuredClone(current) })),
    flushBoard: vi.fn(async () => ({ status: "flushed" as const, snapshot: structuredClone(current) })),
    exportBoardImage: vi.fn(async () => ({ status: "canceled" as const }))
  };
}

async function openAdd(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  void user;
  await activate("Add to Board");
}

async function activate(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }), { detail: 0 });
    await Promise.resolve();
  });
}

async function blur(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.blur(element);
    await Promise.resolve();
  });
}

describe("BoardView", () => {
  it("names the page and content count before deletion and keeps drafts when canceled", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "Unsaved shopping list" } });
    const trigger = screen.getByRole("button", { name: "Delete page" });
    trigger.focus();
    await activate("Delete page");
    const dialog = screen.getByRole("alertdialog", { name: "Delete Family?" });
    expect(dialog).toHaveTextContent(/3 items/);
    expect(dialog).toHaveTextContent(/removed/);
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await activate("Cancel");
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Unsaved shopping list");
    expect(trigger).toHaveFocus();
    expect(api.mutateBoard).not.toHaveBeenCalled();
  });

  it("waits for a committed page deletion before selecting the remaining page and preserves its items", async () => {
    const snapshot = recipeBoard();
    const api = createApi(snapshot);
    let commit!: (result: Awaited<ReturnType<BoardViewApi["mutateBoard"]>>) => void;
    api.mutateBoard.mockImplementationOnce(() => new Promise((resolve) => { commit = resolve; }));
    render(<BoardView snapshot={snapshot} api={api} />);
    await activate("Delete page");
    await activate("Delete Family");
    expect(api.mutateBoard).toHaveBeenCalledExactlyOnceWith({ kind: "page.delete", pageId: "page-family" });
    expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Family");
    expect(screen.getByRole("button", { name: "Delete page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Ideas" })).toBeDisabled();
    const saved = recipeBoard();
    saved.document.pages = [saved.document.pages[1]!];
    saved.document.items = [saved.document.items[3]!];
    await act(async () => { commit({ status: "committed", snapshot: saved }); });
    expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Ideas");
    expect(screen.queryByRole("button", { name: "Family" })).not.toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Tomato soup" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete page" })).toBeDisabled();
  });

  it("retains a page after deletion fails and reconciles an applied deletion on retry", async () => {
    const snapshot = boardSnapshot();
    const api = createApi(snapshot);
    const saved = boardSnapshot();
    saved.document.pages = [saved.document.pages[1]!];
    saved.document.items = [];
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot: saved });
    api.retryBoard.mockResolvedValueOnce({ status: "flushed", snapshot: saved });
    render(<BoardView snapshot={snapshot} api={api} />);
    await activate("Delete page");
    await activate("Delete Family");
    expect(screen.getByRole("alert")).toHaveTextContent(/not saved/);
    expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Family");
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Pick up soil");
    expect(screen.getByRole("button", { name: "Delete page" })).toBeDisabled();
    await activate("Retry save");
    expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Ideas");
    expect(api.mutateBoard).toHaveBeenCalledTimes(1);
  });

  it("blocks page deletion when an unfinished draft cannot cross the save barrier", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), { target: { value: "" } });
    await activate("Delete page");
    await activate("Delete Family");
    expect(screen.getByRole("textbox", { name: "Note title" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Family");
    expect(screen.getByRole("alert")).toHaveTextContent(/Finish the current Board text edit/);
    expect(api.mutateBoard).not.toHaveBeenCalled();
  });

  it.each(["last-page", "read-only", "error"])("disables page deletion for %s", (condition) => {
    const snapshot = boardSnapshot();
    if (condition === "last-page") snapshot.document.pages = [snapshot.document.pages[0]!];
    else snapshot.recovery = condition as "read-only" | "error";
    render(<BoardView snapshot={snapshot} api={createApi(snapshot)} />);
    expect(screen.getByRole("button", { name: "Delete page" })).toBeDisabled();
  });

  it.each(["New note", "New checklist", "New drawing", "Pin", "Draw"])("keeps a full page intact when attempting %s and offers a new page", async (action) => {
    const snapshot = boardSnapshot();
    snapshot.document.items = [{ ...snapshot.document.items[0]!, rect: { x: 0, y: 0, width: 1200, height: 1920 } }];
    const api = createApi(snapshot);
    render(<BoardView snapshot={snapshot} api={api} sources={sources} />);
    if (action === "Draw") await activate("Draw");
    else {
      await activate("Add to Board");
      if (action === "Pin") {
        await activate("Pin existing");
        await activate("Task");
        await activate("Pay power bill");
      } else await activate(action);
    }
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/page is full/i);
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Pick up soil");
    expect(screen.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
    expect(api.mutateBoard).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(alert).getByRole("button", { name: "New page" }), { detail: 0 }); });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Page name" })).toHaveValue("Board 3"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await activate("Family");
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Pick up soil");
  });

  it("explains the page limit without creating a 33rd page or offering one on a full page", async () => {
    const snapshot = boardSnapshot();
    snapshot.document.pages = Array.from({ length: 32 }, (_, index) => ({ ...snapshot.document.pages[0]!, id: index === 0 ? "page-family" : `page-${index}`, title: `Page ${index + 1}` }));
    snapshot.document.items = [{ ...snapshot.document.items[0]!, rect: { x: 0, y: 0, width: 1200, height: 1920 } }];
    const api = createApi(snapshot);
    render(<BoardView snapshot={snapshot} api={api} />);
    await activate("New page");
    expect(screen.getByRole("alert")).toHaveTextContent(/32 pages/i);
    expect(api.mutateBoard).not.toHaveBeenCalled();
    await activate("Add to Board");
    await activate("New note");
    expect(screen.getByRole("alert")).toHaveTextContent(/32 pages/i);
    expect(within(screen.getByRole("alert")).queryByRole("button", { name: "New page" })).not.toBeInTheDocument();
    expect(api.mutateBoard).not.toHaveBeenCalled();
  });

  describe.each(["Ideas", "New page", "Draw", "Open drawing"])("internal transition: %s", (destination) => {
    function transitionBoard(): BoardSnapshot {
      const snapshot = boardSnapshot();
      const { pageId, rect, zIndex, createdAt, updatedAt } = snapshot.document.items[0]!;
      snapshot.document.items.push({
        pageId, rect, zIndex, createdAt, updatedAt, id: "drawing-one", kind: "drawing-region", sceneId: "scene-one"
      });
      return snapshot;
    }

    it.each(["invalid", "composing"])("retains a %s title and body draft until corrected", async (kind) => {
      const snapshot = transitionBoard();
      const api = createApi(snapshot);
      render(<BoardView snapshot={snapshot} api={api} />);
      const title = screen.getByRole("textbox", { name: "Note title" });
      const body = screen.getByRole("textbox", { name: "Note body" });
      fireEvent.focus(title);
      if (kind === "composing") fireEvent.compositionStart(title);
      fireEvent.change(title, { target: { value: kind === "invalid" ? "" : "Unfinished title" } });
      await blur(title);
      fireEvent.focus(body);
      fireEvent.change(body, { target: { value: "Keep this new shopping plan" } });
      await blur(body);

      await activate(destination);

      expect(title).toBeVisible();
      expect(title).toHaveValue(kind === "invalid" ? "" : "Unfinished title");
      expect(body).toHaveValue("Keep this new shopping plan");
      expect(body).not.toHaveAttribute("readonly");
      expect(screen.getByRole("button", { name: "Family" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("alert")).toHaveTextContent(/finish.*text edit/i);
      expect(api.flushBoard).not.toHaveBeenCalled();

      if (kind === "composing") fireEvent.compositionEnd(title);
      fireEvent.change(title, { target: { value: "Shopping plan" } });
      await activate(destination);
      if (destination === "Draw" || destination === "Open drawing") await activate("Done");
      else {
        expect(screen.getByRole("button", { name: destination === "Ideas" ? "Ideas" : "Board 3" })).toHaveAttribute("aria-pressed", "true");
        await activate("Family");
      }
      expect(screen.getByRole("textbox", { name: "Note title" })).toHaveValue("Shopping plan");
      expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Keep this new shopping plan");
    });

    it("keeps the current page and text editable when persistence fails", async () => {
      const snapshot = transitionBoard();
      const api = createApi(snapshot);
      vi.mocked(api.flushBoard).mockRejectedValueOnce(new Error("disk unavailable"));
      render(<BoardView snapshot={snapshot} api={api} />);
      const body = screen.getByRole("textbox", { name: "Note body" });
      fireEvent.change(body, { target: { value: "Preserve this plan" } });

      await activate(destination);

      expect(body).toBeVisible();
      expect(body).toHaveValue("Preserve this plan");
      expect(body).not.toHaveAttribute("readonly");
      expect(screen.getByRole("button", { name: "Family" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("alert")).toHaveTextContent(/not saved/i);
      expect(screen.queryByRole("button", { name: "Board 3" })).not.toBeInTheDocument();
    });

    it("waits for an unblurred draft to persist before replacing its editor", async () => {
      const snapshot = transitionBoard();
      const api = createApi(snapshot);
      const save = api.mutateBoard.getMockImplementation() as BoardViewApi["mutateBoard"];
      let release!: () => void;
      api.mutateBoard.mockImplementationOnce(async (request: BoardServiceMutationRequest) => {
        await new Promise<void>((resolve) => { release = resolve; });
        return save(request);
      });
      render(<BoardView snapshot={snapshot} api={api} />);
      const body = screen.getByRole("textbox", { name: "Note body" });
      fireEvent.change(body, { target: { value: "Save before switching" } });

      await activate(destination);

      expect(body).toBeVisible();
      expect(body).toHaveAttribute("readonly");
      expect(api.flushBoard).not.toHaveBeenCalled();
      await act(async () => { release(); });
      if (destination === "Draw" || destination === "Open drawing") await activate("Done");
      else {
        expect(screen.getByRole("button", { name: destination === "Ideas" ? "Ideas" : "Board 3" })).toHaveAttribute("aria-pressed", "true");
        await activate("Family");
      }
      expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Save before switching");
    });
  });

  it("executes only the first internal transition when more are requested during a deferred save", async () => {
    const api = createApi();
    const save = api.mutateBoard.getMockImplementation() as BoardViewApi["mutateBoard"];
    let release!: () => void;
    api.mutateBoard.mockImplementationOnce(async (request: BoardServiceMutationRequest) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return save(request);
    });
    render(<BoardView snapshot={boardSnapshot()} api={api} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "Save this once" } });

    await activate("New page");
    await activate("New page");
    await activate("Ideas");
    expect(screen.getByRole("button", { name: "Family" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Board 3" })).not.toBeInTheDocument();

    await act(async () => { release(); });

    expect(screen.getByRole("button", { name: "Board 3" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Ideas" })).toHaveAttribute("aria-pressed", "false");
    expect(within(screen.getByRole("navigation", { name: "Board pages" })).getAllByRole("button")).toHaveLength(4);
    expect(api.mutateBoard.mock.calls.filter(([request]) => request.kind === "page.create")).toHaveLength(1);
    await activate("Family");
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Save this once");
  });

  it("saves an unblurred draft and waits for its in-flight mutation before allowing leave", async () => {
    const api = createApi();
    const save = api.mutateBoard.getMockImplementation() as BoardViewApi["mutateBoard"];
    let release!: () => void;
    api.mutateBoard.mockImplementationOnce(async (request: BoardServiceMutationRequest) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return save(request);
    });
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.focus(body);
    fireEvent.change(body, { target: { value: "Buy compost today" } });
    let completed = false;
    let leaving!: Promise<boolean>;
    await act(async () => { leaving = leave().then((result) => { completed = true; return result; }); });
    expect(completed).toBe(false);
    expect(api.flushBoard).not.toHaveBeenCalled();
    expect(body).toHaveAttribute("readonly");
    await userEvent.setup().type(body, " should wait");
    expect(body).toHaveValue("Buy compost today");
    await act(async () => { release(); expect(await leaving).toBe(true); });
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.update", item: expect.objectContaining({ body: "Buy compost today" }) }));
    expect(api.flushBoard).toHaveBeenCalledOnce();
  });

  it("cancels a hung leave without losing drafts or letting its late completion unlock a new leave", async () => {
    const api = createApi();
    let finishFirst!: (result: Awaited<ReturnType<BoardViewApi["flushBoard"]>>) => void;
    let finishSecond!: (result: Awaited<ReturnType<BoardViewApi["flushBoard"]>>) => void;
    vi.mocked(api.flushBoard)
      .mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { finishSecond = resolve; }));
    let leave!: () => Promise<boolean>;
    let cancel!: () => void;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler, cancellation) => { leave = handler; cancel = cancellation!; return () => {}; }} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.change(body, { target: { value: "Keep this visible draft" } });
    let first!: Promise<boolean>;
    await act(async () => { first = leave(); });
    await waitFor(() => expect(api.flushBoard).toHaveBeenCalledOnce());
    expect(body).toHaveAttribute("readonly");
    act(() => cancel());
    expect(body).not.toHaveAttribute("readonly");
    expect(body).toHaveValue("Keep this visible draft");
    expect(document.querySelector(".board-view")).not.toHaveAttribute("inert");
    fireEvent.change(body, { target: { value: "Corrected after timeout" } });
    let second!: Promise<boolean>;
    await act(async () => { second = leave(); });
    await waitFor(() => expect(api.flushBoard).toHaveBeenCalledTimes(2));
    await act(async () => { finishFirst({ status: "flushed", snapshot: boardSnapshot() }); expect(await first).toBe(false); });
    expect(body).toHaveAttribute("readonly");
    expect(document.querySelector(".board-view")).toHaveAttribute("inert");
    expect(leave()).toBe(second);
    await act(async () => { finishSecond({ status: "flushed", snapshot: boardSnapshot() }); expect(await second).toBe(true); });
    expect(body).toHaveValue("Corrected after timeout");
  });

  it("joins an already-running save and drains the next draft in order for concurrent leave requests", async () => {
    const api = createApi();
    const save = api.mutateBoard.getMockImplementation() as BoardViewApi["mutateBoard"];
    let release!: () => void;
    api.mutateBoard.mockImplementationOnce(async (request: BoardServiceMutationRequest) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return save(request);
    });
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.focus(body);
    fireEvent.change(body, { target: { value: "First saved draft" } });
    await blur(body);
    fireEvent.focus(body);
    fireEvent.change(body, { target: { value: "Latest pending draft" } });
    let first!: Promise<boolean>;
    let second!: Promise<boolean>;
    await act(async () => { first = leave(); second = leave(); });
    expect(first).toBe(second);
    expect(api.mutateBoard).toHaveBeenCalledTimes(1);
    expect(api.flushBoard).not.toHaveBeenCalled();
    await act(async () => { release(); expect(await first).toBe(true); });
    expect(api.mutateBoard).toHaveBeenNthCalledWith(2, expect.objectContaining({ item: expect.objectContaining({ body: "Latest pending draft" }) }));
    expect(api.flushBoard).toHaveBeenCalledOnce();
  });

  it.each([
    { status: "rejected", reason: "write-failed", snapshot: boardSnapshot() },
    { status: "flushed", snapshot: { ...boardSnapshot(), dirty: true } },
    { status: "flushed", snapshot: { ...boardSnapshot(), recovery: "read-only" } }
  ])("does not allow leave for an unsuccessful final flush ($status)", async (result) => {
    const api = createApi();
    vi.mocked(api.flushBoard).mockResolvedValueOnce(result as Awaited<ReturnType<BoardViewApi["flushBoard"]>>);
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    await act(async () => { expect(await leave()).toBe(false); });
    expect(screen.getByRole("alert")).toBeVisible();
    await act(async () => { expect(await leave()).toBe(true); });
  });

  it.each(["invalid", "composing"])("keeps a %s draft visible when leaving is requested", async (kind) => {
    const api = createApi();
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    const title = screen.getByRole("textbox", { name: "Note title" });
    fireEvent.focus(title);
    if (kind === "composing") fireEvent.compositionStart(title);
    fireEvent.change(title, { target: { value: kind === "invalid" ? "" : "Unfinished composition" } });
    await act(async () => { expect(await leave()).toBe(false); });
    expect(title).toHaveValue(kind === "invalid" ? "" : "Unfinished composition");
    expect(screen.getByRole("alert")).toBeVisible();
    expect(api.flushBoard).not.toHaveBeenCalled();
  });

  it("returns a blocked save without hanging and permits leave after retry saves the retained draft", async () => {
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "read-only", snapshot: { ...boardSnapshot(), recovery: "read-only" } });
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "Keep my work" } });
    await act(async () => { expect(await leave()).toBe(false); });
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Keep my work");
    await activate("Retry save");
    await act(async () => { expect(await leave()).toBe(true); });
    expect(api.mutateBoard).toHaveBeenCalledTimes(2);
  });

  it("retains a rejected text edit and allows a corrected edit to save before leaving", async () => {
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "invalid-request", snapshot: boardSnapshot() });
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.change(body, { target: { value: "Rejected but visible" } });
    await act(async () => { expect(await leave()).toBe(false); });
    expect(body).toHaveValue("Rejected but visible");
    expect(api.flushBoard).not.toHaveBeenCalled();
    fireEvent.change(body, { target: { value: "Corrected text" } });
    await act(async () => { expect(await leave()).toBe(true); });
    expect(api.mutateBoard).toHaveBeenNthCalledWith(2, expect.objectContaining({ item: expect.objectContaining({ body: "Corrected text" }) }));
  });

  it.each([false, true])("preserves an overlong page name until corrected (blur before leave: %s)", async (blurFirst) => {
    const api = createApi();
    const save = api.mutateBoard.getMockImplementation() as BoardViewApi["mutateBoard"];
    api.mutateBoard.mockImplementation((request: BoardServiceMutationRequest) => boardServiceMutationRequestSchema.safeParse(request).success
      ? save(request)
      : Promise.resolve({ status: "rejected", reason: "invalid-request", snapshot: boardSnapshot() }));
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    const name = screen.getByRole("textbox", { name: "Page name" });
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: "A".repeat(161) } });
    if (blurFirst) await blur(name);
    await act(async () => { expect(await leave()).toBe(false); });
    expect(name).toHaveValue("A".repeat(161));
    expect(api.flushBoard).not.toHaveBeenCalled();
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: "Garden plans" } });
    await blur(name);
    await act(async () => { expect(await leave()).toBe(true); });
    expect(api.mutateBoard).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "page.rename", title: "Garden plans" }));
  });

  it("keeps the board visible when the final flush fails", async () => {
    const api = createApi();
    vi.mocked(api.flushBoard).mockRejectedValueOnce(new Error("disk unavailable"));
    let leave!: () => Promise<boolean>;
    render(<BoardView snapshot={boardSnapshot()} api={api} registerBeforeLeave={(handler) => { leave = handler; return () => {}; }} />);
    await act(async () => { expect(await leave()).toBe(false); });
    expect(screen.getByRole("textbox", { name: "Note body" })).not.toHaveAttribute("readonly");
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("reads a pinned recipe inside the Board and returns to its page with focus restored", async () => {
    const snapshot = recipeBoard();
    const api = createApi(snapshot);
    render(<BoardView snapshot={snapshot} api={api} sources={sources} recipes={[recipe]} />);
    await activate("Ideas");
    const trigger = screen.getByRole("button", { name: "Read Tomato soup" });
    trigger.focus();
    await activate("Read Tomato soup");
    const reader = screen.getByRole("dialog", { name: "Tomato soup" });
    expect(within(reader).getByText("4 tomatoes")).toBeInTheDocument();
    expect(within(reader).getByText("Simmer for 25 minutes.")).toBeInTheDocument();
    expect(within(reader).getByRole("button", { name: "Close recipe" })).toHaveFocus();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    await activate("Close recipe");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Ideas workspace")).toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(api.mutateBoard).not.toHaveBeenCalled();
  });

  it("does not retain stale recipe instructions when the library becomes unavailable", async () => {
    const snapshot = recipeBoard();
    const api = createApi(snapshot);
    const view = render(<BoardView snapshot={snapshot} api={api} sources={sources} recipes={[recipe]} />);
    await activate("Ideas");
    screen.getByRole("button", { name: "Read Tomato soup" }).focus();
    await activate("Read Tomato soup");
    screen.getByLabelText("Recipe instructions").focus();
    view.rerender(<BoardView snapshot={snapshot} api={api} sources={sources} recipes={[]} />);
    expect(screen.queryByText("Simmer for 25 minutes.")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Recipe unavailable");
    expect(screen.getByRole("button", { name: "Close recipe" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Read Tomato soup" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Board" })).toHaveFocus();
  });
  // Failed gesture assertions must not leave the shared input broker mid-contact.
  afterEach(() => fireEvent.blur(window));
  it("keeps its mutation queue live after StrictMode replays effect setup and cleanup", async () => {
    const api = createApi();
    render(<StrictMode><BoardView snapshot={boardSnapshot()} api={api} sources={sources} /></StrictMode>);

    await activate("Draw");

    await waitFor(() => expect(api.mutateBoard).toHaveBeenCalledOnce());
    expect(await screen.findByRole("region", { name: "Drawing canvas" })).toBeVisible();
  });

  it("uses Select for structured manipulation, Pan for scrolling without capture, and Draw to enter a canvas", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await activate("Pan");
    expect(screen.getByRole("button", { name: "Move Weekend" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Resize Weekend" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveAttribute("readonly");
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 8, pointerType: "touch", clientX: 40, clientY: 60 });
    fireEvent.pointerMove(window, { pointerId: 8, pointerType: "touch", clientX: 140, clientY: 160 });
    fireEvent.pointerUp(window, { pointerId: 8, pointerType: "touch", clientX: 140, clientY: 160 });
    expect(api.mutateBoard).not.toHaveBeenCalled();
    expect(screen.getByTestId("board-workspace")).toHaveStyle({ touchAction: "pan-x pan-y" });

    await activate("Select");
    expect(screen.getByRole("button", { name: "Move Weekend" })).toBeEnabled();
    expect(screen.getByRole("textbox", { name: "Note body" })).not.toHaveAttribute("readonly");

    await activate("Draw");
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({
      kind: "item.create",
      item: expect.objectContaining({ kind: "drawing-region", sceneId: expect.stringMatching(/^scene-/) })
    }));
    expect(await screen.findByRole("region", { name: "Drawing canvas" })).toBeVisible();
  });

  it("creates, renames, and switches named pages from the horizontal rail", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    expect(screen.getByRole("button", { name: "Family" })).toHaveAttribute("aria-pressed", "true");
    await activate("New page");
    expect(screen.getByRole("button", { name: "Board 3" })).toHaveAttribute("aria-pressed", "true");
    const pageName = screen.getByRole("textbox", { name: "Page name" });
    await user.clear(pageName);
    await user.type(pageName, "Projects");
    await blur(pageName);
    expect(await screen.findByRole("button", { name: "Projects" })).toHaveAttribute("aria-pressed", "true");
    await activate("Family");
    expect(screen.getByRole("button", { name: "Family" })).toHaveAttribute("aria-pressed", "true");
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "page.create" }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "page.rename", title: "Projects" }));
  });

  it("creates notes and checklists, then keeps their editors inline", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await openAdd(user);
    await activate("New note");
    const noteTitle = screen.getAllByRole("textbox", { name: /^Note title$/ }).find((input) => (input as HTMLInputElement).value === "New note")!;
    expect(noteTitle).toHaveValue("New note");
    await user.clear(noteTitle);
    await user.type(noteTitle, "Packing list");
    await blur(noteTitle);
    await openAdd(user);
    await activate("New checklist");

    expect(screen.getByRole("textbox", { name: "Checklist title" })).toHaveValue("New checklist");
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "note" }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.update", item: expect.objectContaining({ kind: "note", title: "Packing list" }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "checklist" }) }));
  });

  it("pins every supported existing source by stable reference, with photo copied through photo.pin", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const selections = [
      ["Task", "Pay power bill"],
      ["Reminder", "Water herbs"],
      ["Recipe", "Tomato soup"],
      ["Photo", "Garden photo"],
      ["Hue scene", "Dinner glow"],
      ["Spotify", "Evening jazz"]
    ] as const;

    for (const [kind, source] of selections) {
      await openAdd(user);
      await activate("Pin existing");
      await activate(kind);
      await activate(source);
    }

    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "task", reference: { kind: "task", id: "task-source" } }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "reminder", reference: { kind: "reminder", id: "reminder-source" } }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "recipe", reference: { kind: "recipe", id: "recipe-source" } }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "photo.pin", photoId: "photo-source", item: expect.objectContaining({ kind: "photo" }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "hue-scene", reference: { kind: "hue-scene", id: "hue-source" } }) }));
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({ kind: "item.create", item: expect.objectContaining({ kind: "spotify-shortcut", reference: { kind: "spotify-shortcut", id: "spotify-source" } }) }));
  });

  it("creates a drawing region and gives the full workspace to BoardCanvas until Done", async () => {
    const user = userEvent.setup();
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await openAdd(user);
    await activate("New drawing");
    await activate("Open drawing");
    expect(screen.getByRole("region", { name: "Drawing canvas" })).toHaveTextContent("Drawing scene-");
    expect(screen.queryByRole("button", { name: "Add to Board" })).not.toBeInTheDocument();
    await activate("Done");
    expect(screen.getByRole("button", { name: "Add to Board" })).toBeVisible();
  });

  it("keeps a read-only Draw creation pending and opens its canvas only after retry commits it", async () => {
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "read-only", snapshot: { ...boardSnapshot(), recovery: "read-only" } });
    api.retryBoard.mockResolvedValueOnce({ status: "flushed", snapshot: boardSnapshot() });
    render(<BoardView snapshot={{ ...boardSnapshot(), recovery: "read-only" }} api={api} sources={sources} />);

    await activate("Draw");
    expect(await screen.findByRole("alert")).toHaveTextContent("read-only");
    expect(screen.queryByRole("region", { name: "Drawing canvas" })).not.toBeInTheDocument();
    await activate("Retry save");

    expect(await screen.findByRole("region", { name: "Drawing canvas" })).toHaveTextContent("Drawing scene-");
    expect(api.mutateBoard).toHaveBeenCalledTimes(2);
    expect(api.mutateBoard.mock.calls[1]?.[0]).toEqual(api.mutateBoard.mock.calls[0]?.[0]);
  });

  it("settles and removes a non-retriable Draw rejection so a later request can proceed", async () => {
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "invalid-request", snapshot: boardSnapshot() });
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await activate("Draw");
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be applied");
    expect(screen.queryByRole("region", { name: "Drawing canvas" })).not.toBeInTheDocument();

    await activate("Draw");
    expect(await screen.findByRole("region", { name: "Drawing canvas" })).toBeVisible();
    expect(api.mutateBoard).toHaveBeenCalledTimes(2);
  });

  it("previews pointer movement but commits geometry and z-order only at interaction end", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const handle = screen.getByRole("button", { name: "Move Weekend" });

    fireEvent.pointerDown(handle, { pointerId: 4, pointerType: "touch", isPrimary: true, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 4, pointerType: "touch", clientX: 220, clientY: 260 });
    expect(api.mutateBoard).not.toHaveBeenCalled();
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "160px", top: "220px" });
    await act(async () => {
      fireEvent.pointerUp(window, { pointerId: 4, pointerType: "touch", clientX: 220, clientY: 260 });
      await Promise.resolve();
    });

    expect(api.mutateBoard).toHaveBeenCalledTimes(1);
    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({
      kind: "item.update",
      item: expect.objectContaining({ id: "note-one", rect: expect.objectContaining({ x: 160, y: 220 }), zIndex: 4 })
    }));
  });

  it("moves the focused card with its keyboard alternative even before pointer selection", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await act(async () => {
      fireEvent.keyDown(screen.getByRole("article", { name: "Weekend" }), { key: "ArrowRight" });
      await Promise.resolve();
    });

    expect(api.mutateBoard).toHaveBeenCalledWith(expect.objectContaining({
      kind: "item.update",
      item: expect.objectContaining({ id: "note-one", rect: expect.objectContaining({ x: 64, y: 60 }), zIndex: 4 })
    }));
  });

  it.each(["Move", "Resize"] as const)("retains the final %s geometry after a failed save and replays it on retry", async (operation) => {
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot: boardSnapshot() });
    const view = render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: `${operation} Weekend` }), { pointerId: 21, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 21, pointerType: "touch", clientX: 180, clientY: 200 });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 21, pointerType: "touch", clientX: 180, clientY: 200 }); });
    expect(await screen.findByRole("alert")).toHaveTextContent("not saved");
    const geometry = operation === "Move" ? { left: "120px", top: "160px" } : { width: "560px", height: "400px" };
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle(geometry);
    view.rerender(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle(geometry);
    await activate("Retry save");
    await waitFor(() => expect(api.mutateBoard).toHaveBeenCalledTimes(2));
    expect(api.mutateBoard.mock.calls[1]?.[0]).toEqual(api.mutateBoard.mock.calls[0]?.[0]);
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle(geometry);
  });

  it.each(["drop", "cancel"] as const)("preserves text published during a drag on %s", async (end) => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.focus(body);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 28, pointerType: "mouse", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 28, pointerType: "mouse", clientX: 180, clientY: 200 });
    fireEvent.change(body, { target: { value: "New text while dragging" } });
    await blur(body);
    expect(body).toHaveValue("New text while dragging");
    await act(async () => {
      if (end === "drop") fireEvent.pointerUp(window, { pointerId: 28, pointerType: "mouse", clientX: 180, clientY: 200 });
      else fireEvent.pointerCancel(window, { pointerId: 28, pointerType: "mouse" });
    });
    expect(body).toHaveValue("New text while dragging");
    const saved = await api.retryBoard();
    expect(saved.snapshot.document.items[0]).toMatchObject({
      body: "New text while dragging",
      rect: { x: end === "drop" ? 120 : 40, y: end === "drop" ? 160 : 60 }
    });
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: end === "drop" ? "120px" : "40px", top: end === "drop" ? "160px" : "60px" });
  });

  it("uses the final pointer-up coordinates even when there was no matching last move event", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 22, pointerType: "pen", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 22, pointerType: "pen", clientX: 180, clientY: 200 });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 22, pointerType: "pen", clientX: 210, clientY: 250 }); });
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "150px", top: "210px" });
    expect(api.mutateBoard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ item: expect.objectContaining({ rect: expect.objectContaining({ x: 150, y: 210 }) }) }));
  });

  it("does not let a second pointer take over the active card movement", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 23, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Pay power bill" }), { pointerId: 24, pointerType: "touch", clientX: 600, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 24, pointerType: "touch", clientX: 650, clientY: 150 });
    fireEvent.pointerUp(window, { pointerId: 24, pointerType: "touch", clientX: 650, clientY: 150 });
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 23, pointerType: "touch", clientX: 200, clientY: 200 }); });
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "140px", top: "160px" });
    expect(screen.getByRole("article", { name: "Pay power bill" })).toHaveStyle({ left: "560px", top: "60px" });
    expect(api.mutateBoard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ item: expect.objectContaining({ id: "note-one" }) }));
  });

  it("abandons an unfinished move when the window loses focus", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 25, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 25, pointerType: "touch", clientX: 180, clientY: 200 });
    fireEvent.blur(window);
    await act(async () => { fireEvent.pointerUp(window, { pointerId: 25, pointerType: "touch", clientX: 200, clientY: 200 }); });
    expect(api.mutateBoard).not.toHaveBeenCalled();
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "40px", top: "60px" });
  });

  it("keeps an active drag preview through an incoming snapshot, then restores on cancel", () => {
    const api = createApi();
    const view = render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 26, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 26, pointerType: "touch", clientX: 180, clientY: 200 });
    view.rerender(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "120px", top: "160px" });
    fireEvent.pointerCancel(window, { pointerId: 26, pointerType: "touch" });
    expect(screen.getByRole("article", { name: "Weekend" })).toHaveStyle({ left: "40px", top: "60px" });
    expect(api.mutateBoard).not.toHaveBeenCalled();
  });

  it("removes active gesture listeners when the Board is unmounted", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    try {
      const view = render(<BoardView snapshot={boardSnapshot()} api={createApi()} sources={sources} />);
      fireEvent.pointerDown(screen.getByRole("button", { name: "Move Weekend" }), { pointerId: 27, pointerType: "touch", clientX: 100, clientY: 100 });
      const handlers = add.mock.calls.filter(([type]) => ["pointermove", "pointerup", "pointercancel"].includes(type));
      expect(handlers.length).toBeGreaterThanOrEqual(3);
      view.unmount();
      for (const [type, listener] of handlers) expect(remove.mock.calls.some(([removedType, removedListener]) => removedType === type && removedListener === listener)).toBe(true);
    } finally { add.mockRestore(); remove.mockRestore(); }
  });

  it("provides visible nudge/resize controls and confirms deletion", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    fireEvent.click(screen.getByRole("article", { name: "Weekend" }), { detail: 0 });

    expect(screen.getByRole("region", { name: "Item actions" })).toBeVisible();
    await activate("Move right");
    await activate("Make wider");
    await activate("Delete item");
    expect(screen.getByRole("alertdialog", { name: "Delete Weekend?" })).toBeVisible();
    await activate("Keep item");
    expect(screen.getByRole("article", { name: "Weekend" })).toBeVisible();
    await activate("Delete item");
    await activate("Delete Weekend");

    expect(screen.queryByRole("article", { name: "Weekend" })).not.toBeInTheDocument();
    expect(api.mutateBoard).toHaveBeenCalledWith({ kind: "item.delete", itemId: "note-one" });
  });

  it("completes linked tasks and reminders through the Board semantic mutation", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await activate("Complete Pay power bill");
    await activate("Complete Water herbs");

    expect(api.mutateBoard).toHaveBeenCalledWith({ kind: "item.complete", itemId: "task-one", completed: true });
    expect(api.mutateBoard).toHaveBeenCalledWith({ kind: "item.complete", itemId: "reminder-one", completed: true });
  });

  it("retains an optimistic inline edit after save failure and offers recovery actions", async () => {
    const user = userEvent.setup();
    const api = createApi();
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot: boardSnapshot() });
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const body = screen.getByRole("textbox", { name: "Note body" });

    await user.clear(body);
    await user.type(body, "Visible unsaved plan");
    await blur(body);
    expect(await screen.findByRole("alert")).toHaveTextContent("not saved");
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Visible unsaved plan");
    await activate("Retry save");
    expect(api.retryBoard).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Export backup" })).not.toHaveLength(0);
  });

  it("exports a valid focused draft before its autosave timer or blur", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    fireEvent.focus(body);
    fireEvent.change(body, { target: { value: "Include this freshly typed plan" } });
    await activate("Export backup");
    expect(api.exportBoardBundle).toHaveBeenCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ body: "Include this freshly typed plan" })])
    }));
  });

  it.each(["invalid", "composing"])("keeps a %s text draft visible instead of claiming a complete backup", async (kind) => {
    const api = createApi();
    vi.mocked(api.exportBoardBundle).mockResolvedValue({ status: "saved", format: "bundle", filename: "Board.walltouch-board.json" });
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const body = screen.getByRole("textbox", { name: "Note body" });
    const text = kind === "invalid" ? "x".repeat(5001) : "Unfinished composition";
    if (kind === "composing") fireEvent.compositionStart(body);
    fireEvent.change(body, { target: { value: text } });
    await activate("Export backup");
    expect(api.exportBoardBundle).not.toHaveBeenCalled();
    expect(body).toHaveValue(text);
    expect(screen.getByText(/before exporting.*visible work remains/i)).toBeVisible();
    if (kind === "composing") fireEvent.compositionEnd(body);
    fireEvent.change(body, { target: { value: "Corrected plan" } });
    await activate("Export backup");
    expect(api.exportBoardBundle).toHaveBeenCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ body: "Corrected plan" })])
    }));
    expect(screen.queryByText(/before exporting.*visible work remains/i)).not.toBeInTheDocument();
  });

  it("explains unreadable backup content without claiming it was saved", async () => {
    const api = createApi();
    vi.mocked(api.exportBoardBundle).mockResolvedValue({ status: "rejected", reason: "content-unavailable" } as Awaited<ReturnType<BoardViewApi["exportBoardBundle"]>>);
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    await activate("Export backup");
    expect(screen.getByText(/drawing or photo could not be read/i)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Pick up soil");
  });

  it("keeps pending edits through stale snapshots, exports them, and replays the exact mutation after read-only recovery", async () => {
    let settleFirst!: (value: Awaited<ReturnType<BoardViewApi["mutateBoard"]>>) => void;
    const pending = new Promise<Awaited<ReturnType<BoardViewApi["mutateBoard"]>>>((resolve) => { settleFirst = resolve; });
    const api = createApi();
    const readOnlySnapshot = { ...boardSnapshot(), recovery: "read-only" as const };
    api.mutateBoard.mockImplementationOnce(() => pending);
    api.retryBoard.mockResolvedValueOnce({ status: "flushed", snapshot: boardSnapshot() });
    const view = render(<BoardView snapshot={readOnlySnapshot} api={api} sources={sources} />);
    const body = screen.getByRole("textbox", { name: "Note body" });

    fireEvent.change(body, { target: { value: "Visible pending plan" } });
    await blur(body);
    view.rerender(<BoardView snapshot={{ ...readOnlySnapshot, dirty: true }} api={api} sources={sources} />);
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Visible pending plan");

    await act(async () => {
      settleFirst({ status: "rejected", reason: "read-only", snapshot: { ...boardSnapshot(), recovery: "read-only" } });
      await Promise.resolve();
    });
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Visible pending plan");
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Export backup" })[0]!, { detail: 0 });
      await Promise.resolve();
    });
    expect(api.exportBoardBundle).toHaveBeenCalledWith(expect.objectContaining({
      items: expect.arrayContaining([expect.objectContaining({ id: "note-one", body: "Visible pending plan" })])
    }));

    await activate("Retry save");
    await waitFor(() => expect(api.mutateBoard).toHaveBeenCalledTimes(2));
    expect(api.mutateBoard.mock.calls[1]?.[0]).toEqual(api.mutateBoard.mock.calls[0]?.[0]);
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("Visible pending plan");
  });

  it.each([
    ["task", "Complete Pay power bill", "task-one"],
    ["reminder", "Complete Water herbs", "reminder-one"]
  ] as const)("reconciles a possibly-applied %s completion from live summaries without replaying its semantic command", async (_kind, button, itemId) => {
    const api = createApi();
    const completedSnapshot = boardSnapshot();
    completedSnapshot.resolvedItems = completedSnapshot.resolvedItems?.map((summary) => summary.itemId === itemId ? { ...summary, completed: true } : summary);
    api.mutateBoard.mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot: completedSnapshot });
    api.retryBoard.mockResolvedValueOnce({ status: "flushed", snapshot: completedSnapshot });
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);

    await activate(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("not saved");
    await activate("Retry save");

    await waitFor(() => expect(api.retryBoard).toHaveBeenCalledOnce());
    expect(api.mutateBoard).toHaveBeenCalledExactlyOnceWith({ kind: "item.complete", itemId, completed: true });
  });

  it("runs Hue and Spotify pins inside WallTouch and reflects availability and pending state", async () => {
    const actionSnapshot = boardSnapshot();
    const base = actionSnapshot.document.items[0]!;
    actionSnapshot.document.items.push(
      { ...base, id: "hue-one", kind: "hue-scene", reference: { kind: "hue-scene", id: "scene-dinner" }, zIndex: 5 },
      { ...base, id: "spotify-one", kind: "spotify-shortcut", reference: { kind: "spotify-shortcut", id: "playlist-jazz" }, zIndex: 6 }
    );
    actionSnapshot.resolvedItems?.push(
      { itemId: "hue-one", kind: "hue-scene", status: "available", title: "Dinner glow", detail: "Kitchen" },
      { itemId: "spotify-one", kind: "spotify-shortcut", status: "available", title: "Evening jazz", detail: "Playlist" }
    );
    let finishHue!: () => void;
    const activateHue = vi.fn(() => new Promise<void>((resolve) => { finishHue = resolve; }));
    const playSpotify = vi.fn(async () => undefined);
    const actionSources: BoardPinSources = {
      ...sources,
      hueScenes: [{ id: "scene-dinner", title: "Dinner glow", detail: "Kitchen" }],
      spotifyShortcuts: [{ id: "playlist-jazz", title: "Evening jazz", detail: "Playlist" }]
    };
    render(<BoardView
      snapshot={actionSnapshot}
      api={createApi(actionSnapshot)}
      sources={actionSources}
      sourceActions={{ hue: { available: true, activate: activateHue }, spotify: { available: true, play: playSpotify } }}
    />);

    await activate("Activate Dinner glow");
    expect(activateHue).toHaveBeenCalledWith("scene-dinner");
    expect(screen.getByRole("button", { name: "Activate Dinner glow" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Play Evening jazz" })).toBeDisabled();
    await act(async () => { finishHue(); await Promise.resolve(); });
    await activate("Play Evening jazz");
    expect(playSpotify).toHaveBeenCalledWith("playlist-jazz");
  });

  it("gives add and delete dialogs initial focus, Escape close, inert background, focus containment, and restore", async () => {
    const api = createApi();
    render(<BoardView snapshot={boardSnapshot()} api={api} sources={sources} />);
    const add = screen.getByRole("button", { name: "Add to Board" });

    add.focus();
    await activate("Add to Board");
    const dialog = screen.getByRole("dialog", { name: "Add to Board" });
    expect(screen.getByRole("button", { name: "Close add menu" })).toHaveFocus();
    expect(dialog.parentElement?.querySelector(".board-workspace-scroll")).toHaveAttribute("inert");
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Pin existing" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(add).toHaveFocus();

    fireEvent.click(screen.getByRole("article", { name: "Weekend" }), { detail: 0 });
    const deleteButton = screen.getByRole("button", { name: "Delete item" });
    deleteButton.focus();
    await activate("Delete item");
    expect(screen.getByRole("button", { name: "Keep item" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deleteButton).toHaveFocus();
  });

  it("keeps 72px controls and finger scrolling outside the active drawing canvas", () => {
    render(<BoardView snapshot={boardSnapshot()} api={createApi()} sources={sources} />);

    expect(screen.getByRole("button", { name: "Add to Board" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    expect(screen.getByTestId("board-workspace")).toHaveStyle({ touchAction: "pan-x pan-y" });
    for (const name of ["Select", "Draw", "Pan"]) expect(screen.getByRole("button", { name })).toHaveStyle({ minHeight: "72px" });
  });
});
