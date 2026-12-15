import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createTouchTrialState, exportTouchTrialEvidence } from "../shared/touchTrialContracts";
import { createQualificationBridge, qualificationPipePath } from "./qualificationBridge";

class FakeSocket extends EventEmitter {
  destroyed = false;
  writes: string[] = [];
  write(value: string) { this.writes.push(value); return true; }
  end(value?: string) { if (value) this.writes.push(value); this.destroyed = true; }
  destroy() { this.destroyed = true; }
}

class FakeServer extends EventEmitter {
  listen = vi.fn((_options: unknown, callback: () => void) => callback());
  close = vi.fn((callback?: (error?: Error) => void) => callback?.());
}

const evidence = exportTouchTrialEvidence(createTouchTrialState("2026-08-31T12:00:00.000Z"));

describe("qualification bridge", () => {
  it("refuses every non-qualification profile", async () => {
    const bridge = createQualificationBridge({ profile: "release", getEvidence: () => evidence });
    await expect(bridge.start()).rejects.toThrow(/qualification profile/i);
  });

  it("uses the closed local pipe and returns aggregate evidence without mutating it", async () => {
    const server = new FakeServer();
    const bridge = createQualificationBridge({
      profile: "qualification",
      getEvidence: () => evidence,
      createServer: (handler) => { server.on("connection", handler); return server as never; }
    });
    await bridge.start();
    expect(server.listen).toHaveBeenCalledWith({ path: qualificationPipePath, readableAll: false, writableAll: false }, expect.any(Function));

    const socket = new FakeSocket();
    server.emit("connection", socket);
    socket.emit("data", Buffer.from('{"schemaVersion":1,"type":"export"}\n'));
    expect(socket.writes.join("")).toContain('"schemaVersion":"walltouch-touch-trials-v1"');
    expect(socket.destroyed).toBe(true);
    expect(evidence.totals.attempts).toBe(0);
  });

  it("fails closed on unknown, oversized, and lifecycle-invalidated requests", async () => {
    const server = new FakeServer();
    const bridge = createQualificationBridge({
      profile: "qualification",
      getEvidence: () => evidence,
      createServer: (handler) => { server.on("connection", handler); return server as never; }
    });
    await bridge.start();
    const unknown = new FakeSocket();
    server.emit("connection", unknown);
    unknown.emit("data", Buffer.from('{"schemaVersion":1,"type":"reset"}\n'));
    expect(unknown.destroyed).toBe(true);

    const oversized = new FakeSocket();
    server.emit("connection", oversized);
    oversized.emit("data", Buffer.alloc(1_025, 65));
    expect(oversized.destroyed).toBe(true);

    const pending = new FakeSocket();
    server.emit("connection", pending);
    await bridge.close();
    expect(pending.destroyed).toBe(true);
    expect(server.close).toHaveBeenCalledOnce();
  });
});
