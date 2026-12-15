export function startShellWithOptionalServices(options: {
  createShell(): void;
  initialize(): Promise<void>;
  onError(error: unknown): void;
}): Promise<void> {
  options.createShell();
  const ready = Promise.resolve().then(options.initialize);
  // Keep the rejection visible to explicit readiness consumers without an
  // unhandled rejection when nobody opens an optional app.
  void ready.catch(options.onError);
  return ready;
}

export async function openLocalApplicationWhenReady(options: {
  ready: Promise<void>;
  isCurrent(): boolean;
  open(): Promise<void>;
  onError(): void;
}): Promise<void> {
  try {
    await options.ready;
    if (options.isCurrent()) await options.open();
  } catch (error) {
    if (!options.isCurrent()) return;
    options.onError();
    throw error;
  }
}
