// Playwright's injected truthiness poller must not receive a Promise predicate.
// Evaluate each IPC-backed condition in Node, awaiting it before polling again.
export async function waitForAppState(page, predicate, argument, {
  timeout = 15000, polling = 100, label = 'app state'
} = {}) {
  const deadline = performance.now() + timeout;
  const timeoutError = () => new Error(`Timed out waiting for ${label} after ${timeout}ms`);
  while (true) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) throw timeoutError();
    let timer;
    let success;
    try {
      success = await Promise.race([
        Promise.resolve().then(() => page.evaluate(predicate, argument)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(timeoutError()), remaining); })
      ]);
    } finally {
      clearTimeout(timer);
    }
    if (performance.now() >= deadline) throw timeoutError();
    if (success) return success;
    await new Promise(resolve => setTimeout(resolve, Math.min(polling, deadline - performance.now())));
  }
}
