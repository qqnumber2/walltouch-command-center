import { createHash } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import {
  boardCachedMediaIdSchema,
  boardDocumentV1Schema,
  boardFlushResultSchema,
  boardMutationResultSchema,
  boardResolvedItemSummarySchema,
  boardSceneDocumentV1Schema,
  boardSceneLoadResultSchema,
  boardSceneSaveResultSchema,
  boardServiceMutationRequestSchema,
  boardSnapshotSchema,
  createEmptyBoardSceneDocument,
  type BoardCachedMediaId,
  type BoardDocumentV1,
  type BoardFlushResult,
  type BoardItem,
  type BoardMutationRequest,
  type BoardMutationResult,
  type BoardResolvedItemSummary,
  type BoardSceneLoadRequest,
  type BoardSceneLoadResult,
  type BoardSceneSaveRequest,
  type BoardSceneSaveResult,
  type BoardServiceMutationRequest,
  type BoardSnapshot
} from "../shared/board";
import type { InformationMutationRequest, InformationMutationResult } from "../shared/information";

const MAX_BOARD_MEDIA_BYTES = 50 * 1024 * 1024;
const unavailableDetail = "This pinned item is no longer available.";

type MaybePromise<T> = T | Promise<T>;

export interface BoardReferenceValue {
  readonly title: string;
  readonly detail: string;
  readonly completed?: boolean;
  readonly source?: "local" | "google";
}

export interface BoardPhotoValue {
  readonly title: string;
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export interface BoardReferenceResolvers {
  task(id: string): MaybePromise<BoardReferenceValue | null>;
  reminder(id: string): MaybePromise<BoardReferenceValue | null>;
  recipe(id: string): MaybePromise<BoardReferenceValue | null>;
  hueScene(id: string): MaybePromise<BoardReferenceValue | null>;
  spotifyShortcut(id: string): MaybePromise<BoardReferenceValue | null>;
  photo?(id: string): MaybePromise<BoardPhotoValue | null>;
  completeTask(request: InformationMutationRequest): Promise<InformationMutationResult>;
  completeReminder?(request: InformationMutationRequest): Promise<InformationMutationResult>;
}

export interface BoardMediaRepository {
  store(bytes: Uint8Array, contentType: string): Promise<BoardCachedMediaId>;
  read(id: BoardCachedMediaId): Promise<{ bytes: Uint8Array; contentType: string }>;
}

interface BoardStorePort {
  initialize(): Promise<BoardSnapshot>;
  snapshot(): BoardSnapshot;
  mutate(request: BoardMutationRequest | unknown): Promise<BoardMutationResult>;
  loadScene(request: BoardSceneLoadRequest | unknown): Promise<BoardSceneLoadResult>;
  saveScene(request: BoardSceneSaveRequest | unknown): Promise<BoardSceneSaveResult>;
  flush(): Promise<BoardFlushResult>;
  retry(): Promise<BoardFlushResult>;
}

export interface BoardServiceOptions {
  readonly store: BoardStorePort;
  readonly references: BoardReferenceResolvers;
  readonly media?: BoardMediaRepository;
}

const boardBundleMediaSchema = z.strictObject({
  id: boardCachedMediaIdSchema,
  contentType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"]),
  base64: z.string().max(Math.ceil(MAX_BOARD_MEDIA_BYTES * 4 / 3) + 4)
});

export const boardBundleDocumentSchema = z.strictObject({
  format: z.literal("walltouch-board"),
  version: z.literal(1),
  exportedAt: z.string().max(35).datetime({ offset: true }),
  document: boardDocumentV1Schema,
  scenes: z.array(boardSceneDocumentV1Schema).max(512),
  media: z.array(boardBundleMediaSchema).max(1_024)
});
export type BoardBundleDocument = z.infer<typeof boardBundleDocumentSchema>;

export class BoardBackupContentError extends Error {
  constructor() {
    super("A Board drawing or photo could not be read for backup.");
    this.name = "BoardBackupContentError";
  }
}

export class BoardService {
  private latest: BoardSnapshot;
  private readonly listeners = new Set<(snapshot: BoardSnapshot) => void>();
  private readonly registeredMedia = new Set<BoardCachedMediaId>();
  private operationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly options: BoardServiceOptions) {
    this.latest = boardSnapshotSchema.parse(options.store.snapshot());
    this.registerDocumentMedia(this.latest.document);
  }

  initialize(): Promise<BoardSnapshot> {
    return this.serializeOperation(async () => this.project(await this.options.store.initialize(), false));
  }

  snapshot(): BoardSnapshot {
    return structuredClone(this.latest);
  }

  refresh(): Promise<BoardSnapshot> {
    return this.serializeOperation(() => this.project(this.options.store.snapshot(), true));
  }

  mutate(rawRequest: BoardServiceMutationRequest | unknown): Promise<BoardMutationResult> {
    return this.serializeOperation(() => this.mutateSerialized(rawRequest));
  }

  private async mutateSerialized(rawRequest: BoardServiceMutationRequest | unknown): Promise<BoardMutationResult> {
    const parsed = boardServiceMutationRequestSchema.safeParse(rawRequest);
    if (!parsed.success) return this.rejectedMutation("invalid-request");
    if (parsed.data.kind === "photo.pin") return this.pinPhoto(parsed.data);

    if (parsed.data.kind === "item.complete") {
      const request = parsed.data;
      const item = this.options.store.snapshot().document.items.find((candidate) => candidate.id === request.itemId);
      if (!item || (item.kind !== "task" && item.kind !== "reminder")) return this.rejectedMutation("not-found");
      const source = item.kind === "task"
        ? await this.options.references.task(item.reference.id)
        : await this.options.references.reminder(item.reference.id);
      if (!source?.source || (item.kind === "reminder" && (!request.completed || source.source !== "local" || !this.options.references.completeReminder))) {
        return this.rejectedMutation("not-found");
      }
      const boardResult = await this.options.store.mutate(request);
      if (boardResult.status === "rejected") return this.projectMutationResult(boardResult);
      const completed = item.kind === "task"
        ? await this.options.references.completeTask({
            kind: "task.complete",
            source: source.source,
            taskId: item.reference.id,
            completed: request.completed
          })
        : await this.options.references.completeReminder!({
            kind: "reminder.complete",
            source: "local",
            reminderId: item.reference.id
          });
      if (completed.status !== "committed") return this.rejectedMutation(completed.reason === "not-found" ? "not-found" : "write-failed");
      return this.projectMutationResult(boardResult);
    }

    const result = await this.options.store.mutate(parsed.data);
    return this.projectMutationResult(result);
  }

  async loadScene(request: BoardSceneLoadRequest): Promise<BoardSceneLoadResult> {
    const result = boardSceneLoadResultSchema.parse(await this.options.store.loadScene(request));
    if (result.status === "loaded") for (const id of result.scene.imageFileIds) this.registeredMedia.add(id);
    if (result.status === "rejected" && result.reason === "not-found") {
      const isRegistered = this.options.store.snapshot().document.items.some(
        (item) => item.kind === "drawing-region" && item.sceneId === result.sceneId
      );
      if (isRegistered) return { status: "loaded", scene: createEmptyBoardSceneDocument(result.sceneId) };
    }
    return result;
  }

  saveScene(request: BoardSceneSaveRequest): Promise<BoardSceneSaveResult> {
    return this.serializeOperation(() => this.saveSceneSerialized(request));
  }

  private async saveSceneSerialized(request: BoardSceneSaveRequest): Promise<BoardSceneSaveResult> {
    const result = boardSceneSaveResultSchema.parse(await this.options.store.saveScene(request));
    if (result.status === "saved") for (const id of request.scene.imageFileIds) this.registeredMedia.add(id);
    return this.projectSceneSaveResult(result);
  }

  flush(): Promise<BoardFlushResult> {
    return this.serializeOperation(async () => this.projectFlushResult(await this.options.store.flush()));
  }

  retry(): Promise<BoardFlushResult> {
    return this.serializeOperation(async () => this.projectFlushResult(await this.options.store.retry()));
  }

  subscribe(listener: (snapshot: BoardSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async readMedia(rawId: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const parsed = boardCachedMediaIdSchema.safeParse(rawId);
    if (!parsed.success || !this.registeredMedia.has(parsed.data) || !this.options.media) return null;
    try {
      return await this.options.media.read(parsed.data);
    } catch {
      return null;
    }
  }

  async exportBundle(now = new Date(), rawDocument?: BoardDocumentV1 | unknown): Promise<BoardBundleDocument> {
    const document = boardDocumentV1Schema.parse(rawDocument ?? this.options.store.snapshot().document);
    const scenes = [];
    for (const item of document.items) {
      if (item.kind !== "drawing-region") continue;
      try {
        const loaded = await this.loadScene({ sceneId: item.sceneId });
        if (loaded.status !== "loaded") throw new BoardBackupContentError();
        scenes.push(loaded.scene);
      } catch { throw new BoardBackupContentError(); }
    }
    const ids = new Set<BoardCachedMediaId>();
    for (const item of document.items) if (item.kind === "photo") ids.add(item.mediaId);
    for (const scene of scenes) for (const id of scene.imageFileIds) ids.add(id);
    const media: Array<z.infer<typeof boardBundleMediaSchema>> = [];
    if (ids.size && !this.options.media) throw new BoardBackupContentError();
    if (this.options.media) {
      for (const id of ids) {
        try {
          const payload = await this.options.media.read(id);
          if (!payload.bytes.byteLength) throw new BoardBackupContentError();
          media.push(boardBundleMediaSchema.parse({ id, contentType: payload.contentType, base64: Buffer.from(payload.bytes).toString("base64") }));
        } catch { throw new BoardBackupContentError(); }
      }
    }
    return boardBundleDocumentSchema.parse({ format: "walltouch-board", version: 1, exportedAt: now.toISOString(), document, scenes, media });
  }

  private async pinPhoto(request: Extract<BoardServiceMutationRequest, { kind: "photo.pin" }>): Promise<BoardMutationResult> {
    if (!this.options.references.photo || !this.options.media) return this.rejectedMutation("invalid-request");
    const source = await this.options.references.photo(request.photoId);
    if (!source) return this.rejectedMutation("not-found");
    let mediaId: BoardCachedMediaId;
    try {
      mediaId = await this.options.media.store(source.bytes, source.contentType);
    } catch {
      return this.rejectedMutation("write-failed");
    }
    this.registeredMedia.add(mediaId);
    return this.projectMutationResult(await this.options.store.mutate({
      kind: "item.create",
      item: { ...request.item, mediaId }
    }));
  }

  private serializeOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationQueue.then(operation, operation);
    this.operationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async projectMutationResult(result: BoardMutationResult): Promise<BoardMutationResult> {
    const snapshot = await this.project(result.snapshot, true);
    return boardMutationResultSchema.parse(result.status === "committed"
      ? { status: "committed", snapshot }
      : { status: "rejected", reason: result.reason, snapshot });
  }

  private async projectSceneSaveResult(result: BoardSceneSaveResult): Promise<BoardSceneSaveResult> {
    const snapshot = await this.project(result.snapshot, true);
    return boardSceneSaveResultSchema.parse(result.status === "saved"
      ? { status: "saved", snapshot }
      : { status: "rejected", reason: result.reason, snapshot });
  }

  private async projectFlushResult(result: BoardFlushResult): Promise<BoardFlushResult> {
    const snapshot = await this.project(result.snapshot, true);
    return boardFlushResultSchema.parse(result.status === "flushed"
      ? { status: "flushed", snapshot }
      : { status: "rejected", reason: result.reason, snapshot });
  }

  private async rejectedMutation(reason: "invalid-request" | "not-found" | "read-only" | "write-failed"): Promise<BoardMutationResult> {
    const snapshot = await this.project(this.options.store.snapshot(), false);
    return boardMutationResultSchema.parse({ status: "rejected", reason, snapshot });
  }

  private async project(stored: BoardSnapshot, publish: boolean): Promise<BoardSnapshot> {
    this.registerDocumentMedia(stored.document);
    const resolvedItems: BoardResolvedItemSummary[] = [];
    for (const item of stored.document.items) {
      const summary = await this.resolveItem(item);
      if (summary) resolvedItems.push(summary);
    }
    this.latest = boardSnapshotSchema.parse({ ...stored, resolvedItems });
    if (publish) this.emit();
    return this.snapshot();
  }

  private async resolveItem(item: BoardItem): Promise<BoardResolvedItemSummary | null> {
    if (item.kind === "photo") return boardResolvedItemSummarySchema.parse({
      itemId: item.id,
      kind: "photo",
      status: "available",
      title: "Board photo",
      detail: "Saved to Board",
      assetUrl: `walltouch-media://board/${item.mediaId}`
    });
    const resolver = item.kind === "task" ? this.options.references.task
      : item.kind === "reminder" ? this.options.references.reminder
        : item.kind === "recipe" ? this.options.references.recipe
          : item.kind === "hue-scene" ? this.options.references.hueScene
            : item.kind === "spotify-shortcut" ? this.options.references.spotifyShortcut
              : null;
    if (!resolver || !("reference" in item)) return null;
    const value = await resolver(item.reference.id);
    if (!value) return boardResolvedItemSummarySchema.parse({ itemId: item.id, kind: item.kind, status: "unavailable", title: "Unavailable", detail: unavailableDetail });
    return boardResolvedItemSummarySchema.parse({
      itemId: item.id,
      kind: item.kind,
      status: "available",
      title: value.title,
      detail: value.detail,
      ...((item.kind === "task" || item.kind === "reminder") && value.completed !== undefined ? { completed: value.completed } : {})
    });
  }

  private registerDocumentMedia(document: BoardDocumentV1): void {
    for (const item of document.items) if (item.kind === "photo") this.registeredMedia.add(item.mediaId);
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) {
      try { listener(snapshot); } catch { /* Isolate Board observers. */ }
    }
  }
}

export class BoardMediaLibrary implements BoardMediaRepository {
  constructor(private readonly directory: string) {}

  async store(bytes: Uint8Array, declaredContentType: string): Promise<BoardCachedMediaId> {
    const data = Uint8Array.from(bytes);
    const contentType = detectImageContentType(data);
    if (contentType !== declaredContentType || data.byteLength < 1 || data.byteLength > MAX_BOARD_MEDIA_BYTES) throw new Error("Invalid Board media");
    const id = boardCachedMediaIdSchema.parse(createHash("sha256").update(data).digest("hex"));
    await mkdir(this.directory, { recursive: true });
    await writeFileAtomic(join(this.directory, id), Buffer.from(data), { fsync: true });
    return id;
  }

  async read(id: BoardCachedMediaId): Promise<{ bytes: Uint8Array; contentType: string }> {
    const safeId = boardCachedMediaIdSchema.parse(id);
    const facts = await stat(join(this.directory, safeId));
    if (!facts.isFile() || facts.size < 1 || facts.size > MAX_BOARD_MEDIA_BYTES) throw new Error("Invalid Board media");
    const bytes = Uint8Array.from(await readFile(join(this.directory, safeId)));
    if (createHash("sha256").update(bytes).digest("hex") !== safeId) throw new Error("Invalid Board media");
    return { bytes, contentType: detectImageContentType(bytes) };
  }
}

function detectImageContentType(bytes: Uint8Array): string {
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP") return "image/webp";
  if (bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(new TextDecoder().decode(bytes.slice(0, 6)))) return "image/gif";
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
  throw new Error("Unsupported Board media type");
}
