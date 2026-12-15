import {
  boardDocumentV1Schema,
  boardFlushResultSchema,
  boardMutationRequestSchema,
  boardMutationResultSchema,
  boardSceneDocumentV1Schema,
  boardSceneLoadRequestSchema,
  boardSceneLoadResultSchema,
  boardSceneSaveRequestSchema,
  boardSceneSaveResultSchema,
  boardSnapshotSchema,
  createDefaultBoardDocument,
  type BoardDocumentV1,
  type BoardFlushResult,
  type BoardMutationRequest,
  type BoardMutationResult,
  type BoardRecovery,
  type BoardSceneDocumentV1,
  type BoardSceneLoadRequest,
  type BoardSceneLoadResult,
  type BoardSceneSaveRequest,
  type BoardSceneSaveResult,
  type BoardSnapshot
} from "../shared/board";
import type { AtomicJsonInspection, AtomicJsonStore } from "./storage";

type BoardManifestStorage = Pick<AtomicJsonStore<BoardDocumentV1>, "inspect" | "readWithSource" | "write">;
type BoardSceneStorage = Pick<AtomicJsonStore<BoardSceneDocumentV1>, "inspect" | "readWithSource" | "write">;

export interface BoardStoreOptions {
  readonly storage: BoardManifestStorage;
  readonly sceneStorage: (sceneId: string) => BoardSceneStorage;
  readonly now?: () => Date;
}

export class BoardStore {
  private readonly storage: BoardManifestStorage;
  private readonly sceneStorage: BoardStoreOptions["sceneStorage"];
  private readonly now: () => Date;
  private queue: Promise<void> = Promise.resolve();
  private initialized = false;
  private document: BoardDocumentV1;
  private manifestDirty = false;
  private readonly pendingScenes = new Map<string, BoardSceneDocumentV1>();
  private recovery: BoardRecovery = "read-only";

  constructor(options: BoardStoreOptions) {
    this.storage = options.storage;
    this.sceneStorage = options.sceneStorage;
    this.now = options.now ?? (() => new Date());
    this.document = createDefaultBoardDocument(this.now());
  }

  initialize(): Promise<BoardSnapshot> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      return this.snapshot();
    });
  }

  snapshot(): BoardSnapshot {
    return boardSnapshotSchema.parse({ document: structuredClone(this.document), dirty: this.isDirty(), recovery: this.recovery });
  }

  mutate(request: BoardMutationRequest | unknown): Promise<BoardMutationResult> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      const parsed = boardMutationRequestSchema.safeParse(request);
      if (!parsed.success) return this.rejectedMutation("invalid-request");
      if (this.isReadOnly()) return this.rejectedMutation("read-only");

      const changed = this.applyMutation(parsed.data);
      if (changed.status === "rejected") return this.rejectedMutation(changed.reason);
      if (!changed.changed) return boardMutationResultSchema.parse({ status: "committed", snapshot: this.snapshot() });

      const prior = boardDocumentV1Schema.parse(this.document);
      this.document = changed.document;
      this.manifestDirty = true;
      return this.persistMutation(prior);
    });
  }

  loadScene(request: BoardSceneLoadRequest | unknown): Promise<BoardSceneLoadResult> {
    return this.serialize(async () => {
      const parsed = boardSceneLoadRequestSchema.safeParse(request);
      if (!parsed.success) return boardSceneLoadResultSchema.parse({ status: "rejected", reason: "not-found", sceneId: "invalid" });
      const pending = this.pendingScenes.get(parsed.data.sceneId);
      if (pending) return boardSceneLoadResultSchema.parse({ status: "loaded", scene: pending });
      const storage = this.sceneStorage(parsed.data.sceneId);
      try {
        const inspection = await storage.inspect();
        if (inspection.primary.status === "missing" && inspection.backup.status === "missing") {
          return boardSceneLoadResultSchema.parse({ status: "rejected", reason: "not-found", sceneId: parsed.data.sceneId });
        }
        if (hasIoFailure(inspection) || (inspection.primary.status !== "valid" && inspection.backup.status !== "valid")) {
          return boardSceneLoadResultSchema.parse({ status: "rejected", reason: "corrupt", sceneId: parsed.data.sceneId });
        }
        const stored = await storage.readWithSource();
        const scene = boardSceneDocumentV1Schema.safeParse(stored.value);
        if (!scene.success || scene.data.sceneId !== parsed.data.sceneId) {
          return boardSceneLoadResultSchema.parse({ status: "rejected", reason: "corrupt", sceneId: parsed.data.sceneId });
        }
        return boardSceneLoadResultSchema.parse({ status: "loaded", scene: scene.data });
      } catch {
        return boardSceneLoadResultSchema.parse({ status: "rejected", reason: "corrupt", sceneId: parsed.data.sceneId });
      }
    });
  }

  saveScene(request: BoardSceneSaveRequest | unknown): Promise<BoardSceneSaveResult> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      const parsed = boardSceneSaveRequestSchema.safeParse(request);
      if (!parsed.success) return this.rejectedSceneSave("invalid-request");
      if (this.isReadOnly()) return this.rejectedSceneSave("read-only");
      if (!this.document.items.some((item) => item.kind === "drawing-region" && item.sceneId === parsed.data.scene.sceneId)) {
        return this.rejectedSceneSave("not-found");
      }
      this.pendingScenes.set(parsed.data.scene.sceneId, parsed.data.scene);
      try {
        await this.sceneStorage(parsed.data.scene.sceneId).write(parsed.data.scene);
        this.pendingScenes.delete(parsed.data.scene.sceneId);
        if (!this.isDirty() && this.recovery === "error") this.recovery = "none";
        return boardSceneSaveResultSchema.parse({ status: "saved", snapshot: this.snapshot() });
      } catch {
        this.recovery = "error";
        return this.rejectedSceneSave("write-failed");
      }
    });
  }

  flush(): Promise<BoardFlushResult> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.isReadOnly()) return this.rejectedFlush("read-only");
      if (!this.isDirty()) return boardFlushResultSchema.parse({ status: "flushed", snapshot: this.snapshot() });
      return this.persistCurrent();
    });
  }

  retry(): Promise<BoardFlushResult> {
    return this.serialize(async () => {
      if (this.isReadOnly()) {
        this.initialized = false;
        await this.ensureInitialized();
      }
      if (this.isReadOnly()) return this.rejectedFlush("read-only");
      if (!this.isDirty()) return boardFlushResultSchema.parse({ status: "flushed", snapshot: this.snapshot() });
      return this.persistCurrent();
    });
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    let inspection: AtomicJsonInspection<BoardDocumentV1>;
    try {
      inspection = await this.storage.inspect();
    } catch {
      this.enterReadOnly();
      return;
    }
    if (hasIoFailure(inspection) || hasNewerVersion(inspection)) {
      this.enterReadOnly();
      return;
    }
    if (inspection.primary.status === "missing" && inspection.backup.status === "missing") {
      this.document = createDefaultBoardDocument(this.now());
      this.manifestDirty = true;
      this.recovery = "error";
      await this.persistCurrent();
      return;
    }
    if (inspection.primary.status !== "valid" && inspection.backup.status !== "valid") {
      this.enterReadOnly();
      return;
    }
    try {
      const stored = await this.storage.readWithSource();
      const document = boardDocumentV1Schema.safeParse(stored.value);
      if (!document.success) {
        this.enterReadOnly();
        return;
      }
      this.document = document.data;
      this.manifestDirty = false;
      this.recovery = stored.source === "backup" ? "backup" : "none";
    } catch {
      this.enterReadOnly();
    }
  }

  private applyMutation(request: BoardMutationRequest): { status: "ok"; document: BoardDocumentV1; changed: boolean } | { status: "rejected"; reason: "invalid-request" | "not-found" } {
    const candidate = boardDocumentV1Schema.parse(structuredClone(this.document));
    switch (request.kind) {
      case "page.create":
        candidate.pages.push(request.page);
        break;
      case "page.rename": {
        const page = candidate.pages.find((entry) => entry.id === request.pageId);
        if (!page) return { status: "rejected", reason: "not-found" };
        page.title = request.title;
        page.updatedAt = request.updatedAt;
        break;
      }
      case "page.delete":
        if (!candidate.pages.some((page) => page.id === request.pageId) || candidate.pages.length === 1) return { status: "rejected", reason: "not-found" };
        candidate.pages = candidate.pages.filter((page) => page.id !== request.pageId);
        candidate.items = candidate.items.filter((item) => item.pageId !== request.pageId);
        break;
      case "item.create":
        candidate.items.push(request.item);
        break;
      case "item.update": {
        const index = candidate.items.findIndex((item) => item.id === request.item.id);
        if (index < 0) return { status: "rejected", reason: "not-found" };
        candidate.items[index] = request.item;
        break;
      }
      case "item.delete": {
        const count = candidate.items.length;
        candidate.items = candidate.items.filter((item) => item.id !== request.itemId);
        if (candidate.items.length === count) return { status: "rejected", reason: "not-found" };
        break;
      }
      case "item.complete":
        if (!candidate.items.some((item) => item.id === request.itemId)) return { status: "rejected", reason: "not-found" };
        return { status: "ok", document: candidate, changed: false };
    }
    const parsed = boardDocumentV1Schema.safeParse(candidate);
    if (!parsed.success) return { status: "rejected", reason: "invalid-request" };
    return { status: "ok", document: parsed.data, changed: true };
  }

  private async persistMutation(prior: BoardDocumentV1): Promise<BoardMutationResult> {
    try {
      await this.storage.write(this.document, { backup: prior });
      this.manifestDirty = false;
      this.recovery = "none";
      return boardMutationResultSchema.parse({ status: "committed", snapshot: this.snapshot() });
    } catch {
      this.recovery = "error";
      return this.rejectedMutation("write-failed");
    }
  }

  private async persistCurrent(): Promise<BoardFlushResult> {
    try {
      await this.storage.write(this.document);
      this.manifestDirty = false;
      for (const [sceneId, scene] of this.pendingScenes) {
        await this.sceneStorage(sceneId).write(scene);
        this.pendingScenes.delete(sceneId);
      }
      this.recovery = "none";
      return boardFlushResultSchema.parse({ status: "flushed", snapshot: this.snapshot() });
    } catch {
      this.recovery = "error";
      return this.rejectedFlush("write-failed");
    }
  }

  private enterReadOnly(): void {
    this.document = createDefaultBoardDocument(this.now());
    this.manifestDirty = false;
    this.pendingScenes.clear();
    this.recovery = "read-only";
  }

  private isReadOnly(): boolean {
    return this.recovery === "read-only";
  }

  private isDirty(): boolean {
    return this.manifestDirty || this.pendingScenes.size > 0;
  }

  private rejectedMutation(reason: "invalid-request" | "not-found" | "read-only" | "write-failed"): BoardMutationResult {
    return boardMutationResultSchema.parse({ status: "rejected", reason, snapshot: this.snapshot() });
  }

  private rejectedSceneSave(reason: "invalid-request" | "not-found" | "read-only" | "write-failed"): BoardSceneSaveResult {
    return boardSceneSaveResultSchema.parse({ status: "rejected", reason, snapshot: this.snapshot() });
  }

  private rejectedFlush(reason: "read-only" | "write-failed"): BoardFlushResult {
    return boardFlushResultSchema.parse({ status: "rejected", reason, snapshot: this.snapshot() });
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}

function hasIoFailure<T>(inspection: AtomicJsonInspection<T>): boolean {
  return inspection.primary.status === "io-error" || inspection.backup.status === "io-error";
}

function hasNewerVersion(inspection: AtomicJsonInspection<BoardDocumentV1>): boolean {
  return [inspection.primary, inspection.backup].some((document) => document.status === "schema-invalid" && document.detectedVersion !== null && document.detectedVersion > 1);
}
