import { z } from "zod";

const sequenceSchema = z.number().int().safe().nonnegative();
const baseRecord = { version: z.literal(1), sequence: sequenceSchema } as const;
export const displayWatchRecordSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...baseRecord, type: z.literal("ready") }),
  z.strictObject({ ...baseRecord, type: z.literal("state"), source: z.enum(["session", "console"]), value: z.union([z.literal(0), z.literal(1), z.literal(2)]) }),
  z.strictObject({ ...baseRecord, type: z.literal("heartbeat") }),
  z.strictObject({ ...baseRecord, type: z.literal("ack"), command: z.enum(["OFF", "STOP"]) })
]);
export const displayWatchCommandSchema = z.enum(["OFF", "STOP"]);

export type DisplayWatchRecord = z.infer<typeof displayWatchRecordSchema>;
export type DisplayWatchCommand = z.infer<typeof displayWatchCommandSchema>;

const maximumLineBytes = 512;

export function parseDisplayWatchLine(line: string, previousSequence: number): DisplayWatchRecord {
  if (Buffer.byteLength(line, "utf8") > maximumLineBytes) throw new Error("Display watcher line exceeds the bounded protocol size");
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw new Error("Display watcher emitted malformed JSON");
  }
  const record = displayWatchRecordSchema.parse(value);
  if (record.sequence <= previousSequence) throw new Error("Display watcher sequence is stale or repeated");
  return record;
}

export class DisplayWatchProtocol {
  private remainder = "";
  private sequence = -1;

  constructor(private readonly onRecord: (record: DisplayWatchRecord) => void) {}

  push(chunk: string): void {
    this.remainder += chunk;
    if (Buffer.byteLength(this.remainder, "utf8") > maximumLineBytes && !this.remainder.includes("\n")) {
      throw new Error("Display watcher partial line exceeds the bounded protocol size");
    }
    for (;;) {
      const newline = this.remainder.indexOf("\n");
      if (newline < 0) break;
      const rawLine = this.remainder.slice(0, newline);
      this.remainder = this.remainder.slice(newline + 1);
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (!line) throw new Error("Display watcher emitted an empty record");
      const record = parseDisplayWatchLine(line, this.sequence);
      this.sequence = record.sequence;
      this.onRecord(record);
    }
    if (Buffer.byteLength(this.remainder, "utf8") > maximumLineBytes) {
      throw new Error("Display watcher partial line exceeds the bounded protocol size");
    }
  }
}
