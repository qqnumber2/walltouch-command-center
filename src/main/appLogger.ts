import { appendFile, lstat, mkdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";

export const APP_LOG_FILE_COUNT = 5;
export const APP_LOG_TOTAL_BYTES = 5 * 1024 * 1024;

export const appLogCodeSchema = z.enum([
  "APP_STARTED",
  "SHELL_RENDERER_CRASHED",
  "SAFE_RECOVERY_CLEARED"
]);
export type AppLogCode = z.infer<typeof appLogCodeSchema>;

const levelForCode: Record<AppLogCode, "info" | "error"> = {
  APP_STARTED: "info",
  SHELL_RENDERER_CRASHED: "error",
  SAFE_RECOVERY_CLEARED: "info"
};

const appLogRecordSchema = z.strictObject({
  version: z.literal(1),
  timestamp: z.string().max(35).datetime({ offset: true }),
  level: z.enum(["info", "error"]),
  code: appLogCodeSchema
});

interface AppLoggerOptions {
  directory: string;
  maxFiles?: number;
  maxTotalBytes?: number;
  now?: () => Date;
}

export class AppLogger {
  private readonly directory: string;
  private readonly maxFiles: number;
  private readonly maxFileBytes: number;
  private readonly now: () => Date;
  private queue: Promise<void> = Promise.resolve();

  constructor({
    directory,
    maxFiles = APP_LOG_FILE_COUNT,
    maxTotalBytes = APP_LOG_TOTAL_BYTES,
    now = () => new Date()
  }: AppLoggerOptions) {
    if (!Number.isSafeInteger(maxFiles) || maxFiles < 2 || maxFiles > 10) throw new Error("APP_LOG_CONFIG_INVALID");
    if (!Number.isSafeInteger(maxTotalBytes) || maxTotalBytes < maxFiles * 128) throw new Error("APP_LOG_CONFIG_INVALID");
    this.directory = resolve(directory);
    this.maxFiles = maxFiles;
    this.maxFileBytes = Math.floor(maxTotalBytes / maxFiles);
    this.now = now;
  }

  write(rawCode: AppLogCode): Promise<void> {
    const parsedCode = appLogCodeSchema.safeParse(rawCode);
    if (!parsedCode.success) return Promise.reject(new Error("APP_LOG_CODE_INVALID"));
    const code = parsedCode.data;
    const line = `${JSON.stringify(appLogRecordSchema.parse({
      version: 1,
      timestamp: this.now().toISOString(),
      level: levelForCode[code],
      code
    }))}\n`;
    if (Buffer.byteLength(line, "utf8") > this.maxFileBytes) return Promise.reject(new Error("APP_LOG_RECORD_TOO_LARGE"));

    const operation = async (): Promise<void> => {
      await mkdir(this.directory, { recursive: true });
      await this.removeUnsafeOrOversizedFiles();
      const activePath = this.pathFor(0);
      const activeSize = await fileSize(activePath);
      if (activeSize + Buffer.byteLength(line, "utf8") > this.maxFileBytes) await this.rotate();
      await appendFile(activePath, line, { encoding: "utf8", flag: "a" });
    };

    this.queue = this.queue.then(operation, operation);
    return this.queue;
  }

  private pathFor(index: number): string {
    return join(this.directory, index === 0 ? "walltouch.log" : `walltouch.${index}.log`);
  }

  private async rotate(): Promise<void> {
    await rm(this.pathFor(this.maxFiles - 1), { force: true });
    for (let index = this.maxFiles - 2; index >= 0; index -= 1) {
      try {
        await rename(this.pathFor(index), this.pathFor(index + 1));
      } catch (error) {
        if (!isMissingFile(error)) throw error;
      }
    }
  }

  private async removeUnsafeOrOversizedFiles(): Promise<void> {
    for (let index = 0; index < this.maxFiles; index += 1) {
      const path = this.pathFor(index);
      try {
        const facts = await lstat(path);
        if (!facts.isFile() || facts.isSymbolicLink() || facts.size > this.maxFileBytes) await rm(path, { force: true });
      } catch (error) {
        if (!isMissingFile(error)) throw error;
      }
    }
  }
}

async function fileSize(path: string): Promise<number> {
  try {
    return (await lstat(path)).size;
  } catch (error) {
    if (isMissingFile(error)) return 0;
    throw error;
  }
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
