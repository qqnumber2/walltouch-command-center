import { assertTrustedSender, type TrustedRendererIdResolver } from "./security/ipcTrust";
import { registerRobinhoodIpc, robinhoodChannels, type RobinhoodIpcOperations } from "./robinhoodIpc";

const trustedIds: TrustedRendererIdResolver = () => ({ shellId: 11, dockId: 22 });
const snapshot = { state: "needs-action" as const, accountLabel: null, updatedAt: null, reason: "authorization-required" as const };

describe("semantic Robinhood IPC", () => {
  it("exposes exactly four shell-only read-only connection operations", () => {
    expect(robinhoodChannels).toEqual([
      "robinhood:get",
      "robinhood:connect",
      "robinhood:refresh",
      "robinhood:disconnect"
    ]);
  });

  it("trusts before parsing, requires empty envelopes, and rejects secrets", async () => {
    const harness = createHarness();
    const operations: RobinhoodIpcOperations = {
      getRobinhoodConnection: vi.fn(async () => snapshot),
      connectRobinhood: vi.fn(async () => snapshot),
      refreshRobinhood: vi.fn(async () => snapshot),
      disconnectRobinhood: vi.fn(async () => snapshot)
    };
    registerRobinhoodIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    for (const channel of robinhoodChannels) {
      await expect(harness.dispatch(channel, 22, { token: "secret" })).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(channel, 11)).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(channel, 11, { tool: "get_portfolio" })).rejects.toThrow();
      await expect(harness.dispatch(channel, 11, {})).resolves.toEqual(snapshot);
    }

    operations.getRobinhoodConnection = vi.fn(async () => ({ ...snapshot, accessToken: "secret" }) as never);
    await expect(harness.dispatch("robinhood:get", 11, {})).rejects.toThrow();
  });
});

type Handler = (event: { sender: { id: number } }, ...args: unknown[]) => unknown;
function createHarness() {
  const handlers = new Map<string, Handler>();
  const ipcMain = {
    handle: vi.fn((channel: string, handler: Handler) => handlers.set(channel, handler)),
    removeHandler: vi.fn((channel: string) => handlers.delete(channel))
  } as unknown as Parameters<typeof registerRobinhoodIpc>[0]["ipcMain"];
  return {
    ipcMain,
    dispatch: async (channel: (typeof robinhoodChannels)[number], senderId: number, ...args: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`Missing handler: ${channel}`);
      return await handler({ sender: { id: senderId } }, ...args);
    }
  };
}
