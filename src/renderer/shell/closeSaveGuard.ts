import type { ShellCloseApi } from "../../shared/shellCloseContracts";

export function installCloseSaveGuard(api: ShellCloseApi, save: () => Promise<boolean>, body: HTMLElement, notice: (message: string) => void, cancelSave?: () => void): () => void {
  let pending: string | undefined;
  const previousInert = body.inert;
  const restore = () => { body.inert = previousInert; };
  const failed = () => notice("WallTouch is still open because your Board changes could not be saved. Retry saving before closing.");
  const offRequest = api.onCloseRequested(({ requestId }) => {
    if (pending) return;
    pending = requestId;
    // Synchronous barrier: no new input may overtake the drafts being flushed.
    body.inert = true;
    void (async () => {
      let saved = false;
      try { saved = await save(); } catch { /* Retain drafts and let the owner retry. */ }
      if (pending !== requestId) return;
      if (!saved) {
        pending = undefined;
        restore();
        failed();
      }
      api.respondToCloseRequest({ requestId, saved });
    })();
  });
  const offCancel = api.onCloseCancelled(({ requestId, reason }) => {
    if (pending !== requestId) return;
    pending = undefined;
    cancelSave?.();
    restore();
    if (reason === "timeout") notice("Closing was cancelled because saving took too long. Your Board remains open; check your changes and retry.");
    else failed();
  });
  return () => {
    if (pending) cancelSave?.();
    pending = undefined;
    restore();
    offRequest();
    offCancel();
  };
}
