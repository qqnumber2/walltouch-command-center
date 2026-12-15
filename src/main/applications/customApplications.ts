import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, win32 } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { customWebsiteApplicationRequestSchema } from "../../shared/applications";
import type { ApplicationCatalogSnapshot } from "../../shared/contracts";

const localApplicationPathSchema = z.string().max(2048).refine(path =>
  /^[a-z]:\\/i.test(path) && Array.from(path).every(char => char.charCodeAt(0) >= 32) && [".exe", ".lnk"].includes(win32.extname(path).toLowerCase()),
"Choose a local Windows executable or shortcut.");
const storedApplicationSchema = z.discriminatedUnion("kind", [
  z.strictObject({ id: z.string().regex(/^custom-[a-f0-9-]{36}$/), name: customWebsiteApplicationRequestSchema.shape.name, kind: z.literal("externalUrl"), target: customWebsiteApplicationRequestSchema.shape.url }),
  z.strictObject({ id: z.string().regex(/^custom-[a-f0-9-]{36}$/), name: customWebsiteApplicationRequestSchema.shape.name, kind: z.literal("desktopApplication"), target: localApplicationPathSchema })
]);
const documentSchema = z.strictObject({ version: z.literal(1), applications: z.array(storedApplicationSchema).max(40).refine(items => new Set(items.map(item => item.id)).size === items.length) });
type StoredApplication = z.infer<typeof storedApplicationSchema>;

/** Private, main-owned targets. No launch operations exist on the persistence path. */
export class CustomApplications {
  private applications: StoredApplication[] = [];
  private queue: Promise<void> = Promise.resolve();
  private readOnly = false;
  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    try {
      this.applications = documentSchema.parse(JSON.parse(await readFile(this.filePath, "utf8"))).applications;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      this.readOnly = true;
      throw new Error("CUSTOM_APPLICATIONS_LOAD_FAILED", { cause: error });
    }
  }

  catalog(): ApplicationCatalogSnapshot["applications"] {
    return this.applications.map(({ id, name, kind }) => ({ id, name, kind, route: null, availability: "available", pinned: false, canLaunch: true, custom: true }));
  }

  resolve(id: string): { kind: "externalUrl" | "desktopApplication"; target: string } {
    const item = this.applications.find(item => item.id === id);
    if (!item) throw new Error("CUSTOM_APPLICATION_NOT_REGISTERED");
    return { kind: item.kind, target: item.target };
  }

  async addWebsite(input: unknown): Promise<StoredApplication> {
    const { name, url } = customWebsiteApplicationRequestSchema.parse(input);
    return this.add({ id: `custom-${randomUUID()}`, name, kind: "externalUrl", target: new URL(url).href });
  }

  async addDesktop(selectedPath: string): Promise<StoredApplication> {
    const target = localApplicationPathSchema.parse(selectedPath);
    const name = customWebsiteApplicationRequestSchema.shape.name.parse(win32.basename(target, win32.extname(target)));
    return this.add({ id: `custom-${randomUUID()}`, name, kind: "desktopApplication", target });
  }

  async remove(id: string): Promise<void> {
    return this.mutate(() => {
      this.resolve(id);
      return this.applications.filter(item => item.id !== id);
    });
  }

  private async add(item: StoredApplication): Promise<StoredApplication> {
    await this.mutate(() => [...this.applications, item]);
    return item;
  }

  private mutate(next: () => StoredApplication[]): Promise<void> {
    const operation = async (): Promise<void> => {
      if (this.readOnly) throw new Error("CUSTOM_APPLICATIONS_READ_ONLY");
      const document = documentSchema.parse({ version: 1, applications: next() });
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFileAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`, { encoding: "utf8", fsync: true, mode: 0o600 });
      this.applications = document.applications;
    };
    this.queue = this.queue.then(operation, operation);
    return this.queue;
  }
}

export async function launchCustomApplication(store: CustomApplications, id: string, ports: {
  assertAuthorized(): Promise<void>;
  openWebsite(url: string): Promise<void>;
  openDesktop(path: string): Promise<void>;
}): Promise<void> {
  const item = store.resolve(id);
  await ports.assertAuthorized();
  if (item.kind === "externalUrl") await ports.openWebsite(item.target);
  else await ports.openDesktop(item.target);
}
