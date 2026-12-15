// @vitest-environment node
import { startShellWithOptionalServices, openLocalApplicationWhenReady } from "./optionalServicesStartup";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
it("creates the shell before optional initialization starts and keeps readiness pending", async () => {
  const initialization = deferred(); const events: string[] = [];
  const ready = startShellWithOptionalServices({ createShell: () => { events.push("shell"); }, initialize: () => { events.push("optional"); return initialization.promise; }, onError: () => { events.push("error"); } });
  let complete = false; void ready.then(() => { complete = true; });
  await Promise.resolve(); expect(events).toEqual(["shell", "optional"]); expect(complete).toBe(false);
  initialization.resolve(); await ready; expect(complete).toBe(true);
});
it("reports initialization failure once while preserving rejection for startup smoke and local app readiness", async () => {
  const initialization = deferred(); const errors: unknown[] = [];
  const ready = startShellWithOptionalServices({ createShell: () => undefined, initialize: () => initialization.promise, onError: error => errors.push(error) });
  const error = new Error("local app unavailable"); initialization.reject(error);
  await expect(ready).rejects.toBe(error); expect(errors).toEqual([error]);
});
it("waits for readiness before opening an optional local app", async () => {
  const initialization = deferred(); const events: string[] = [];
  const pending = openLocalApplicationWhenReady({ ready: initialization.promise, isCurrent: () => true, open: async () => { events.push("open"); }, onError: () => { events.push("error"); } });
  expect(events).toEqual([]); initialization.resolve(); await pending; expect(events).toEqual(["open"]);
});
it("does not open a delayed local app after navigation, renderer replacement, or shutdown cancels it", async () => {
  const initialization = deferred(); let current = true; const open = vi.fn();
  const pending = openLocalApplicationWhenReady({ ready: initialization.promise, isCurrent: () => current, open, onError: vi.fn() });
  current = false; initialization.resolve(); await pending; expect(open).not.toHaveBeenCalled();
});
it("publishes a failed local app status without hiding the already created shell", async () => {
  const events: string[] = []; const error = new Error("unavailable");
  const ready = startShellWithOptionalServices({ createShell: () => { events.push("shell"); }, initialize: async () => { throw error; }, onError: () => { events.push("logged"); } });
  await expect(openLocalApplicationWhenReady({ ready, isCurrent: () => true, open: async () => { events.push("open"); }, onError: () => { events.push("error status"); } })).rejects.toBe(error);
  expect(events).toEqual(["shell", "logged", "error status"]);
});
