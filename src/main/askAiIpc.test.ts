// @vitest-environment node
import { registerAskAiIpc } from "./askAiIpc";

it("rejects an untrusted sender before touching chat or key operations", async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const configureKey = vi.fn();
  registerAskAiIpc({
    ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler as never); }, removeHandler: vi.fn() },
    trust: () => { throw new Error("Untrusted sender"); },
    service: { configureKey } as never, openSetup: vi.fn()
  });
  await expect(handlers.get("ask-ai:key")!({ sender: { id: 7 } }, { key: "sk-test-key" })).rejects.toThrow("Untrusted sender");
  expect(configureKey).not.toHaveBeenCalled();
});
it("rejects surplus arguments and hidden context fields, and removes every handler on dispose", async () => {
  const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  const send = vi.fn();
  const removeHandler = vi.fn();
  const dispose = registerAskAiIpc({
    ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler as never); }, removeHandler },
    trust: vi.fn(), service: { send } as never, openSetup: vi.fn()
  });
  await expect(handlers.get("ask-ai:send")!({}, { conversationId: null, text: "Hello", calendar: [] })).rejects.toThrow();
  await expect(handlers.get("ask-ai:send")!({}, { conversationId: null, text: "Hello" }, {})).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  dispose();
  expect(removeHandler.mock.calls.map(([name]) => name)).toEqual(["ask-ai:get", "ask-ai:send", "ask-ai:key", "ask-ai:setup"]);
});
