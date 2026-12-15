// @vitest-environment node
import { expect, it, vi } from "vitest";
import { registerTvSharingIpc } from "./tvSharingIpc";
it("limits capture commands to the shell and rejects extra or malformed fields", async () => {
  const handlers = new Map<string, (event: { sender: { id: number; mainFrame?: unknown }; senderFrame?: unknown }, ...args: unknown[]) => unknown>();
  const api = { listSources: vi.fn(), getStatus: vi.fn(), start: vi.fn(), stop: vi.fn() };
  registerTvSharingIpc({ handle: (name, handler) => { handlers.set(name, handler); } }, () => 10, api);
  const start = handlers.get("tv:share:start")!;
  expect(() => start({ sender: { id: 20 } }, { sourceId: "window:1:0", fit: "contain" })).toThrow(/Untrusted/);
  expect(() => start({ sender: { id: 10, mainFrame: "main" }, senderFrame: "subframe" }, { sourceId: "window:1:0", fit: "contain" })).toThrow(/Untrusted/);
  expect(() => start({ sender: { id: 10 } }, { sourceId: "window:1:0", fit: "stretch" })).toThrow();
  expect(() => start({ sender: { id: 10 } }, { sourceId: "window:1:0", fit: "cover", url: "https://evil" })).toThrow();
  expect(() => handlers.get("tv:share:stop")!({ sender: { id: 10 } }, {}, {})).toThrow();
  await start({ sender: { id: 10 } }, { sourceId: "window:1:0", fit: "contain" });
  expect(api.start).toHaveBeenCalledExactlyOnceWith({ sourceId: "window:1:0", fit: "contain" });
});
