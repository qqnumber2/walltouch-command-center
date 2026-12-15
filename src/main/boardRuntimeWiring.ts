import type { ReminderView, TaskView, TasksDetailRequest, TasksDetailSnapshot } from "../shared/information";
import type { ModuleId } from "../shared/navigation";

const BOARD_REFERENCE_PAGE_SIZE = 100;
const MAX_BOARD_REFERENCE_PAGES = 1_000;

interface BoardInformationSource {
  tasksSnapshot(request: TasksDetailRequest): TasksDetailSnapshot;
}

export function findBoardTaskById(source: BoardInformationSource, id: string): TaskView | null {
  return findPagedInformationItem(source, "tasks", id, (snapshot) => snapshot.tasks);
}

export function findBoardReminderById(source: BoardInformationSource, id: string): ReminderView | null {
  return findPagedInformationItem(source, "reminders", id, (snapshot) => snapshot.reminders);
}

function findPagedInformationItem<T extends { readonly id: string }>(
  source: BoardInformationSource,
  mode: "tasks" | "reminders",
  id: string,
  select: (snapshot: TasksDetailSnapshot) => readonly T[]
): T | null {
  let offset = 0;
  for (let pageNumber = 0; pageNumber < MAX_BOARD_REFERENCE_PAGES; pageNumber += 1) {
    const snapshot = source.tasksSnapshot({ mode, offset, limit: BOARD_REFERENCE_PAGE_SIZE });
    const items = select(snapshot);
    const found = items.find((item) => item.id === id);
    if (found) return found;
    if (items.length === 0 || offset + items.length >= snapshot.total) return null;
    offset += items.length;
  }
  return null;
}

type BoardMediaReader = (id: string) => Promise<{ readonly bytes: Uint8Array; readonly contentType: string } | null>;

export async function handleBoardMediaProtocolRequest(requestUrl: string, readMedia: BoardMediaReader): Promise<Response | null> {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  if (url.hostname !== "board") return null;
  if (
    url.protocol !== "walltouch-media:" || url.username || url.password || url.port || url.search || url.hash ||
    !/^\/[a-f0-9]{64}$/.test(url.pathname)
  ) return new Response("Not found", { status: 404 });
  const payload = await readMedia(url.pathname.slice(1));
  if (!payload) return new Response("Not found", { status: 404 });
  return new Response(Uint8Array.from(payload.bytes), {
    headers: { "Content-Type": payload.contentType, "Cache-Control": "private, max-age=300" }
  });
}

interface BoardRuntimeService {
  initialize(): Promise<unknown>;
  flush(): Promise<unknown>;
  refresh(): Promise<unknown>;
}

export interface BoardRuntimeWiringOptions {
  readonly board: BoardRuntimeService;
  readonly diagnostic?: (code: "BOARD_REFERENCE_REFRESH_FAILED") => void;
  readonly flushTimeoutMs?: number;
}

export class BoardRuntimeWiring {
  private readonly flushTimeoutMs: number;
  private initialized = false;
  private disposers: Array<() => void> = [];
  private shutdownPromise: Promise<void> | null = null;

  constructor(private readonly options: BoardRuntimeWiringOptions) {
    this.flushTimeoutMs = options.flushTimeoutMs ?? 2_000;
  }

  async initialize(registerListeners: () => readonly (() => void)[]): Promise<void> {
    if (this.initialized) return;
    await this.options.board.initialize();
    this.disposers = [...registerListeners()];
    this.initialized = true;
  }

  async routeChanged(previous: ModuleId, next: ModuleId): Promise<void> {
    if (previous === "board" && next !== "board") await this.flushBestEffort();
  }

  suspend(): Promise<void> {
    return this.flushBestEffort();
  }

  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    for (const dispose of this.disposers.splice(0)) {
      try { dispose(); } catch { /* One listener cannot prevent shutdown. */ }
    }
    this.shutdownPromise = this.flushBestEffort();
    return this.shutdownPromise;
  }

  async refreshFromSource(): Promise<void> {
    try {
      await this.options.board.refresh();
    } catch {
      this.options.diagnostic?.("BOARD_REFERENCE_REFRESH_FAILED");
    }
  }

  private async flushBestEffort(): Promise<void> {
    await new Promise<void>((resolveFlush) => {
      let settled = false;
      const settle = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        resolveFlush();
      };
      const timeout = setTimeout(settle, this.flushTimeoutMs);
      timeout.unref();
      void this.options.board.flush().then(settle, settle);
    });
  }
}
