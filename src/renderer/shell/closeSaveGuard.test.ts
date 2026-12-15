import { installCloseSaveGuard } from "./closeSaveGuard";
import type { ShellCloseCancellation, ShellCloseRequest, ShellCloseResult } from "../../shared/shellCloseContracts";

describe("renderer close barrier", () => {
  function fixture(save: () => Promise<boolean>) {
    let request!: (request: ShellCloseRequest) => void;
    let cancel!: (cancellation: ShellCloseCancellation) => void;
    const results: ShellCloseResult[] = [];
    const notices: string[] = [];
    const body = document.createElement("div");
    const dispose = installCloseSaveGuard({
      onCloseRequested: callback => { request = callback; return () => undefined; },
      onCloseCancelled: callback => { cancel = callback; return () => undefined; },
      respondToCloseRequest: result => { results.push(result); }
    }, save, body, notice => notices.push(notice));
    return { request: (id: string) => request({ requestId: id }), cancel: (id: string) => cancel({ requestId: id, reason: "timeout" }), results, notices, body, dispose };
  }

  it("freezes edits before flushing and acknowledges only after save completes", async () => {
    let finish!: (saved: boolean) => void;
    const f = fixture(() => new Promise(resolve => { finish = resolve; }));
    f.request("one");
    expect(f.body.inert).toBe(true);
    expect(f.results).toEqual([]);
    finish(true);
    await Promise.resolve();
    expect(f.results).toEqual([{ requestId: "one", saved: true }]);
    expect(f.body.inert).toBe(true);
    f.dispose();
    expect(Boolean(f.body.inert)).toBe(false);
  });

  it("unfreezes failed saves so retained drafts can be edited and retried", async () => {
    const f = fixture(async () => { throw new Error("disk full"); });
    f.request("one");
    await Promise.resolve();
    expect(f.results).toEqual([{ requestId: "one", saved: false }]);
    expect(Boolean(f.body.inert)).toBe(false);
    expect(f.notices).toHaveLength(1);
    f.dispose();
  });

  it("unfreezes timed out saves and does not acknowledge a late completion", async () => {
    let finish!: (saved: boolean) => void;
    const f = fixture(() => new Promise(resolve => { finish = resolve; }));
    f.request("one");
    f.cancel("one");
    expect(Boolean(f.body.inert)).toBe(false);
    finish(true);
    await Promise.resolve();
    expect(f.results).toEqual([]);
    expect(f.notices).toHaveLength(1);
    f.dispose();
  });
});
