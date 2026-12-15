import { DisplayWatchProtocol, displayWatchCommandSchema, parseDisplayWatchLine } from "./displayWatchProtocol";

describe("display watcher protocol", () => {
  it("accepts only strict bounded version-one JSONL records and fixed commands", () => {
    expect(parseDisplayWatchLine('{"version":1,"type":"state","sequence":2,"source":"session","value":0}', 1))
      .toEqual({ version: 1, type: "state", sequence: 2, source: "session", value: 0 });
    expect(() => parseDisplayWatchLine('{"version":1,"type":"state","sequence":2,"source":"session","value":0,"pid":5}', 1)).toThrow();
    expect(() => parseDisplayWatchLine("x".repeat(513), 1)).toThrow("bounded");
    expect(displayWatchCommandSchema.safeParse("OFF").success).toBe(true);
    expect(displayWatchCommandSchema.safeParse("STOP").success).toBe(true);
    expect(displayWatchCommandSchema.safeParse("OFF now").success).toBe(false);
  });

  it("rejects stale sequences, oversized partial lines, and malformed or unknown records", () => {
    const records: unknown[] = [];
    const protocol = new DisplayWatchProtocol((record) => records.push(record));
    protocol.push('{"version":1,"type":"ready","sequence":1}\n');
    protocol.push('{"version":1,"type":"heartbeat","sequence":2}\n');
    expect(records).toHaveLength(2);
    expect(() => protocol.push('{"version":1,"type":"heartbeat","sequence":2}\n')).toThrow("sequence");
    expect(() => protocol.push('{"version":1,"type":"mystery","sequence":3}\n')).toThrow();
    expect(() => new DisplayWatchProtocol(() => undefined).push("x".repeat(513))).toThrow("bounded");
  });
});
