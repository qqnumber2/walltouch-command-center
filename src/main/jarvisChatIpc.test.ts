// @vitest-environment node
import { registerJarvisChatIpc } from "./jarvisChatIpc";
import { initialJarvisChatState } from "../shared/jarvisChat";
it("trusts the shell before validating and rejects arbitrary URLs", async () => {
  let handler: (...args: unknown[]) => Promise<unknown> = async () => {};
  const run = vi.fn(async () => initialJarvisChatState);
  const trust = vi.fn(() => { throw new Error("Untrusted"); });
  registerJarvisChatIpc({ ipcMain: { handle: (_c, fn) => { handler = fn as never; }, removeHandler: vi.fn() }, trust, requireSetupGesture: vi.fn(), openOllamaInstaller: vi.fn(), service: { run } as never });
  await expect(handler({}, { action: "ask", text: "hi" })).rejects.toThrow("Untrusted"); expect(run).not.toHaveBeenCalled();
  trust.mockImplementation(() => undefined as never);
  await expect(handler({}, { action: "setup", url: "https://bad.test" })).rejects.toThrow();
  await expect(handler({}, { action: "get" }, {})).rejects.toThrow("one payload");
  await expect(handler({}, { action: "get" })).resolves.toEqual(initialJarvisChatState);
});
