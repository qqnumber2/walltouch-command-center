import { basename, isAbsolute } from "node:path";
import writeFileAtomic from "write-file-atomic";
import {
  boardExportImageRequestSchema,
  boardExportResultSchema,
  MAX_BOARD_IMAGE_BYTES,
  type BoardDocumentV1,
  type BoardExportImageRequest,
  type BoardExportResult
} from "../shared/board";
import { BoardBackupContentError, boardBundleDocumentSchema, type BoardBundleDocument } from "./boardService";

export { MAX_BOARD_IMAGE_BYTES } from "../shared/board";

type BoardTransferFilter = { readonly name: string; readonly extensions: readonly string[] };

export interface BoardTransferDialog {
  showSaveDialog(options: {
    readonly title: string;
    readonly defaultPath: string;
    readonly filters: readonly BoardTransferFilter[];
  }): Promise<{ canceled: boolean; filePath?: string }>;
}

export interface BoardTransferDependencies {
  readonly dialog: BoardTransferDialog;
  readonly board: { exportBundle(now: Date, document?: BoardDocumentV1): Promise<BoardBundleDocument | unknown> };
  readonly now?: () => Date;
}

export class BoardTransfer {
  private readonly now: () => Date;

  constructor(private readonly dependencies: BoardTransferDependencies) {
    this.now = dependencies.now ?? (() => new Date());
  }

  async exportBundle(document?: BoardDocumentV1): Promise<BoardExportResult> {
    const now = this.now();
    let bundle: BoardBundleDocument;
    try { bundle = boardBundleDocumentSchema.parse(await this.dependencies.board.exportBundle(now, document)); }
    catch (error) {
      if (error instanceof BoardBackupContentError) return { status: "rejected", reason: "content-unavailable" };
      throw error;
    }
    const result = await this.dependencies.dialog.showSaveDialog({
      title: "Export WallTouch Board",
      defaultPath: `WallTouch-Board-${now.toISOString().slice(0, 10)}.walltouch-board.json`,
      filters: [{ name: "WallTouch Board bundles", extensions: ["walltouch-board.json"] }]
    });
    if (result.canceled || !result.filePath) return boardExportResultSchema.parse({ status: "canceled" });
    const filename = assertDialogPath(result.filePath, ".walltouch-board.json");
    await writeFileAtomic(result.filePath, `${JSON.stringify(bundle, null, 2)}\n`, { encoding: "utf8", fsync: true });
    return boardExportResultSchema.parse({ status: "saved", format: "bundle", filename });
  }

  async exportImage(rawRequest: BoardExportImageRequest | unknown): Promise<BoardExportResult> {
    const request = boardExportImageRequestSchema.parse(rawRequest);
    validateImageBytes(request);
    const now = this.now();
    const result = await this.dependencies.dialog.showSaveDialog({
      title: `Export Board drawing as ${request.format.toUpperCase()}`,
      defaultPath: `WallTouch-Board-${now.toISOString().slice(0, 10)}.${request.format}`,
      filters: [{ name: request.format === "png" ? "PNG images" : "SVG images", extensions: [request.format] }]
    });
    if (result.canceled || !result.filePath) return boardExportResultSchema.parse({ status: "canceled" });
    const filename = assertDialogPath(result.filePath, `.${request.format}`);
    await writeFileAtomic(result.filePath, Buffer.from(request.bytes), { fsync: true });
    return boardExportResultSchema.parse({ status: "saved", format: request.format, filename });
  }
}

function assertDialogPath(path: string, requiredSuffix: string): string {
  if (!isAbsolute(path)) throw new Error("Board export path must come from an absolute main-process dialog selection");
  const filename = basename(path);
  if (
    filename.length < 1 || filename.length > 255 || !filename.toLowerCase().endsWith(requiredSuffix) ||
    [...filename].some((character) => character.charCodeAt(0) <= 31) ||
    /[<>:"/\\|?*]/.test(filename) || /[ .]$/.test(filename) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(filename)
  ) throw new Error("Board export filename is not safe");
  return filename;
}

function validateImageBytes(request: BoardExportImageRequest): void {
  if (request.bytes.byteLength < 1 || request.bytes.byteLength > MAX_BOARD_IMAGE_BYTES) throw new Error("Board image exceeds the 20 MiB limit");
  if (request.format === "png") {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!signature.every((value, index) => request.bytes[index] === value)) throw new Error("Board PNG bytes are invalid");
    return;
  }
  let svg: string;
  try {
    svg = new TextDecoder("utf-8", { fatal: true }).decode(request.bytes);
  } catch {
    throw new Error("Board SVG bytes are invalid UTF-8");
  }
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) throw new Error("Board SVG bytes are invalid");
  if (/<(?:script|foreignObject|iframe|object|embed)\b|\bon\w+\s*=|\b(?:href|src)\s*=\s*["']\s*(?:https?:|file:|data:|javascript:)/i.test(svg)) {
    throw new Error("Board SVG contains active or external content");
  }
}
