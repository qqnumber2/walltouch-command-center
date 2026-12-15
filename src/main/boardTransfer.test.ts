import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardTransfer, MAX_BOARD_IMAGE_BYTES } from "./boardTransfer";
import { BoardBackupContentError } from "./boardService";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function tempPath(filename: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-board-transfer-"));
  temporaryDirectories.push(directory);
  return join(directory, filename);
}

describe("BoardTransfer", () => {
  it("reports unavailable backup content without opening a save dialog or writing a file", async () => {
    const dialog = { showSaveDialog: vi.fn(async () => ({ canceled: true })) };
    const transfer = new BoardTransfer({ dialog, board: { exportBundle: async () => { throw new BoardBackupContentError(); } } });
    await expect(transfer.exportBundle()).resolves.toEqual({ status: "rejected", reason: "content-unavailable" });
    expect(dialog.showSaveDialog).not.toHaveBeenCalled();
  });

  it("writes the main-process bundle to the save-dialog-selected .walltouch-board.json path", async () => {
    const filePath = await tempPath("Family.walltouch-board.json");
    const bundle = { format: "walltouch-board" as const, version: 1 as const, exportedAt: "2026-09-02T12:00:00.000Z", document: { version: 1 as const, pages: [{ id: "page-1", title: "Board", createdAt: "2026-09-02T12:00:00.000Z", updatedAt: "2026-09-02T12:00:00.000Z" }], items: [] }, scenes: [], media: [] };
    const exportBundle = vi.fn(async () => bundle);
    const transfer = new BoardTransfer({
      dialog: { showSaveDialog: vi.fn(async () => ({ canceled: false, filePath })) },
      board: { exportBundle },
      now: () => new Date("2026-09-02T12:00:00.000Z")
    });

    await expect(transfer.exportBundle(bundle.document)).resolves.toEqual({ status: "saved", format: "bundle", filename: "Family.walltouch-board.json" });
    expect(exportBundle).toHaveBeenCalledWith(new Date("2026-09-02T12:00:00.000Z"), bundle.document);
    expect(JSON.parse(await readFile(filePath, "utf8"))).toEqual(bundle);
  });

  it("writes validated PNG and SVG bytes only to a main-process save-dialog path", async () => {
    const pngPath = await tempPath("Drawing.png");
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    const dialog = { showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: pngPath })) };
    const transfer = new BoardTransfer({ dialog, board: { exportBundle: vi.fn() } });

    await expect(transfer.exportImage({ format: "png", bytes: png })).resolves.toEqual({ status: "saved", format: "png", filename: "Drawing.png" });
    expect(new Uint8Array(await readFile(pngPath))).toEqual(png);
    expect(dialog.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ filters: [{ name: "PNG images", extensions: ["png"] }] }));

    const svgPath = await tempPath("Drawing.svg");
    dialog.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: svgPath });
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');
    await expect(transfer.exportImage({ format: "svg", bytes: svg })).resolves.toMatchObject({ status: "saved", format: "svg" });
    expect(await readFile(svgPath, "utf8")).toContain("<svg");
  });

  it("rejects renderer paths, unsafe dialog extensions, malformed images, and bytes above 20 MiB", async () => {
    const transfer = new BoardTransfer({
      dialog: { showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: "relative/escape.png" })) },
      board: { exportBundle: vi.fn() }
    });

    await expect(transfer.exportImage({ format: "png", bytes: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), path: "C:/renderer-chosen.png" } as never)).rejects.toThrow();
    await expect(transfer.exportImage({ format: "png", bytes: Uint8Array.from([1, 2, 3]) })).rejects.toThrow();
    await expect(transfer.exportImage({ format: "png", bytes: new Uint8Array(MAX_BOARD_IMAGE_BYTES + 1) })).rejects.toThrow();
    await expect(transfer.exportImage({ format: "svg", bytes: new TextEncoder().encode('<svg><script>alert(1)</script></svg>') })).rejects.toThrow();
  });
});
