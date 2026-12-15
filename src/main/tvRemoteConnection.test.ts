// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { SamsungRemote } from "./tvRemote";

const state = vi.hoisted(() => ({ sockets: [] as Array<EventEmitter & { readyState: number; send: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn> }> }));
vi.mock("ws", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  return { default: class extends Emitter {
    static OPEN = 1;
    readyState = 1;
    send = vi.fn((_data: string, callback: () => void) => callback());
    terminate = vi.fn(() => { this.readyState = 3; this.emit("close"); });
    constructor() { super(); state.sockets.push(this); }
  } };
});
const encryption = { isEncryptionAvailable: () => false, encryptString: vi.fn(), decryptString: vi.fn() };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); state.sockets.length = 0; });
const create = (): SamsungRemote => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    device: { wifiMac: "44:5C:E9:E0:08:6E", modelName: "QN85Q90TAFXZA" }
  }) }));
  return new SamsungRemote("unused-test-token", encryption);
};
it("waits for TV approval, deduplicates pairing, and sends only after approval", async () => {
  const remote = create();
  await expect(remote.sendKey("KEY_VOLUP")).rejects.toThrow(/Connect remote/);
  const first = remote.connect();
  expect(remote.connect()).toBe(first);
  await vi.waitFor(() => expect(state.sockets).toHaveLength(1));
  const socket = state.sockets[0];
  expect(socket.send).not.toHaveBeenCalled();
  socket.emit("message", Buffer.from('{"event":"ms.channel.connect"}'));
  await expect(first).resolves.toMatchObject({ connected: true });
  await remote.sendKey("KEY_VOLUP");
  expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({ method: "ms.remote.control", params: { Cmd: "Click", DataOfCmd: "KEY_VOLUP", Option: "false", TypeOfRemote: "SendRemoteKey" } });
  socket.emit("close");
  await expect(remote.sendKey("KEY_VOLUP")).rejects.toThrow(/disconnected/);
  remote.dispose();
});
it("reports denied pairing and allows a fresh attempt", async () => {
  const remote = create();
  const pending = remote.connect();
  const rejected = expect(pending).rejects.toThrow(/permission denied/);
  await vi.waitFor(() => expect(state.sockets).toHaveLength(1));
  state.sockets[0].emit("message", Buffer.from('{"event":"ms.channel.unauthorized"}'));
  await rejected;
  const next = remote.connect();
  await vi.waitFor(() => expect(state.sockets).toHaveLength(2));
  state.sockets[1].emit("message", Buffer.from('{"event":"ms.channel.connect"}'));
  await expect(next).resolves.toMatchObject({ connected: true });
  remote.dispose();
});
