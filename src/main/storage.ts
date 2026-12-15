import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import writeFileAtomic from "write-file-atomic";
import type { ZodType } from "zod";

export type AtomicJsonDocumentInspection<T> =
  | { readonly status: "missing" }
  | { readonly status: "json-invalid" }
  | { readonly status: "schema-invalid"; readonly detectedVersion: number | null }
  | { readonly status: "valid"; readonly value: T }
  | { readonly status: "io-error" };

export interface AtomicJsonInspection<T> {
  readonly primary: AtomicJsonDocumentInspection<T>;
  readonly backup: AtomicJsonDocumentInspection<T>;
}

export interface AtomicJsonWriteOptions<T> {
  readonly backup?: T;
}

export type AtomicJsonReadResult<T> =
  | { readonly source: "primary" | "backup"; readonly value: T }
  | { readonly source: "default"; readonly value: T };

export class AtomicJsonStore<T> {
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly schema: ZodType<T>,
    private readonly defaults: T
  ) {}

  async read(): Promise<T> {
    return (await this.readWithSource()).value;
  }

  async readWithSource(): Promise<AtomicJsonReadResult<T>> {
    const primary = await this.readValidated(this.filePath);
    if (primary) return { source: "primary", value: primary };

    const backup = await this.readValidated(`${this.filePath}.bak`);
    if (backup) {
      try {
        await this.write(backup);
      } catch {
        // A validated backup remains usable even when best-effort primary repair is blocked.
      }
      return { source: "backup", value: backup };
    }

    return { source: "default", value: structuredClone(this.defaults) };
  }

  inspect(): Promise<AtomicJsonInspection<T>> {
    const operation = async (): Promise<AtomicJsonInspection<T>> => ({
      primary: await this.inspectDocument(this.filePath),
      backup: await this.inspectDocument(`${this.filePath}.bak`)
    });
    return this.writeQueue.then(operation, operation);
  }

  async write(value: T, options: AtomicJsonWriteOptions<T> = {}): Promise<void> {
    const validated = this.schema.parse(value);
    const explicitBackup = Object.hasOwn(options, "backup") ? this.schema.parse(options.backup) : null;
    const operation = async (): Promise<void> => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const current = await this.readValidated(this.filePath);
      const backup = explicitBackup ?? current;
      if (backup) {
        await writeFileAtomic(`${this.filePath}.bak`, `${JSON.stringify(backup, null, 2)}\n`, {
          encoding: "utf8",
          fsync: true
        });
        const confirmedBackup = await this.readValidated(`${this.filePath}.bak`);
        if (!confirmedBackup || !isDeepStrictEqual(confirmedBackup, backup)) {
          throw new Error("Atomic backup write verification failed");
        }
      }
      await writeFileAtomic(this.filePath, `${JSON.stringify(validated, null, 2)}\n`, {
        encoding: "utf8",
        fsync: true
      });
      const confirmed = await this.readValidated(this.filePath);
      if (!confirmed || !isDeepStrictEqual(confirmed, validated)) {
        throw new Error("Atomic write verification failed");
      }
    };

    this.writeQueue = this.writeQueue.then(operation, operation);
    return this.writeQueue;
  }

  private async readValidated(path: string): Promise<T | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
      const result = this.schema.safeParse(parsed);
      return result.success ? result.data : null;
    } catch {
      return null;
    }
  }

  private async inspectDocument(path: string): Promise<AtomicJsonDocumentInspection<T>> {
    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch (error) {
      return isMissingFileError(error) ? { status: "missing" } : { status: "io-error" };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: "json-invalid" };
    }

    const result = this.schema.safeParse(parsed);
    if (result.success) return { status: "valid", value: result.data };
    return { status: "schema-invalid", detectedVersion: detectedNumericVersion(parsed) };
  }
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

function detectedNumericVersion(value: unknown): number | null {
  if (typeof value !== "object" || value === null || !("version" in value)) return null;
  const version = (value as { readonly version?: unknown }).version;
  return typeof version === "number" && Number.isFinite(version) ? version : null;
}
