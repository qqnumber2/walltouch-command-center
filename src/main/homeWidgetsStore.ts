import { defaultHomeWidgets, homeWidgetsSchema, type HomeWidgets } from "../shared/homeWidgets";
import { AtomicJsonStore } from "./storage";

export class HomeWidgetsStore {
  private readonly storage: AtomicJsonStore<HomeWidgets>;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(path: string) { this.storage = new AtomicJsonStore(path, homeWidgetsSchema, defaultHomeWidgets); }
  get(): Promise<HomeWidgets> { return this.queue.then(() => this.read()); }
  private async read(): Promise<HomeWidgets> {
    const { primary, backup } = await this.storage.inspect();
    if (primary.status === "valid") return primary.value;
    if (primary.status === "missing" && backup.status === "missing") return structuredClone(defaultHomeWidgets);
    if (primary.status !== "io-error" && primary.status !== "schema-invalid" && backup.status === "valid") return backup.value;
    throw new Error("Saved Home layout is unavailable and has not been changed.");
  }
  save(raw: HomeWidgets): Promise<HomeWidgets> {
    const proposed = homeWidgetsSchema.parse(raw);
    const operation = this.queue.then(async () => {
      const current = await this.read();
      if (proposed.revision !== current.revision) throw new Error("Home layout changed. Reload the editor and try again.");
      const next = { ...proposed, revision: current.revision + 1 };
      await this.storage.write(next);
      return next;
    });
    this.queue = operation.catch(() => undefined);
    return operation;
  }
}
