import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DockApi } from "../shared/contracts";

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(async () => ({ status: "launched" as const })),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}));

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    invoke: electron.invoke,
    send: electron.send,
    on: electron.on,
    removeListener: electron.removeListener
  }
}));

describe("dock preload", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exposes the same payload-free semantic ChatGPT desktop launch as the shell", async () => {
    await import("./dock");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as DockApi;

    await expect(api.launchChatGptDesktop()).resolves.toEqual({ status: "launched" });
    expect(electron.invoke).toHaveBeenCalledExactlyOnceWith("applications:launch-chatgpt");
    expect(electron.invoke.mock.calls[0]).toHaveLength(1);
  });
});
