export interface InformationRefreshLifecycleScheduler {
  setForeground(active: boolean): void;
  notifyResume(): void;
  stop(): void;
}

export interface InformationRefreshLifecycleOptions {
  readonly scheduler: InformationRefreshLifecycleScheduler;
  readonly reprojectLocalSources: () => Promise<void>;
  readonly onReprojectionError?: (error: unknown) => void;
}

export interface InformationRefreshLifecycle {
  setForeground(active: boolean): void;
  resume(): Promise<void>;
  dispose(): void;
}

/** Orders local Today updates before an age-based provider refresh after system resume. */
export function createInformationRefreshLifecycle(
  options: InformationRefreshLifecycleOptions
): InformationRefreshLifecycle {
  let disposed = false;
  return {
    setForeground(active: boolean): void {
      if (!disposed) options.scheduler.setForeground(active);
    },
    async resume(): Promise<void> {
      if (disposed) return;
      try {
        await options.reprojectLocalSources();
      } catch (error) {
        options.onReprojectionError?.(error);
      }
      if (!disposed) options.scheduler.notifyResume();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      options.scheduler.stop();
    }
  };
}
