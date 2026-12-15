import { createContext, useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import type { HomeTasksMode } from "../../../shared/homeWidgets";
import type { InformationMutationRequest, InformationMutationResult, TasksDetailRequest, TasksDetailSnapshot } from "../../../shared/information";

export interface HomeTasksDataApi {
  getTasksDetail(request: TasksDetailRequest): Promise<TasksDetailSnapshot>;
  applyInformationMutation?(request: InformationMutationRequest): Promise<InformationMutationResult>;
}
interface HomeTasksWidgetState {
  readonly mode: HomeTasksMode;
  readonly disabled: boolean;
  readonly detail: TasksDetailSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly busy: boolean;
  readonly canMutate: boolean;
  readonly mutationError: string | null;
  mutate(request: InformationMutationRequest): Promise<boolean>;
  changeMode(mode: HomeTasksMode): void;
}
export const HomeTasksWidgetContext = createContext<HomeTasksWidgetState | null>(null);

export function HomeTasksWidgetProvider({ mode, disabled, changeMode, api, refreshKey, children }: {
  readonly mode: HomeTasksMode;
  readonly disabled: boolean;
  readonly changeMode: (mode: HomeTasksMode) => void;
  readonly api?: Partial<HomeTasksDataApi>;
  readonly refreshKey: string;
  readonly children: ReactNode;
}): JSX.Element {
  const [result, setResult] = useState<{ mode: HomeTasksMode; detail: TasksDetailSnapshot | null; error: string | null } | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const readEpoch = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; readEpoch.current += 1; }; }, []);
  useEffect(() => {
    let current = true;
    const epoch = ++readEpoch.current;
    if (!api?.getTasksDetail) {
      queueMicrotask(() => { if (current) setResult({ mode, detail: null, error: "Open this collection in the installed app to load it." }); });
      return () => { current = false; };
    }
    void api.getTasksDetail({ mode, offset: 0, limit: 100 }).then(
      detail => { if (current && readEpoch.current === epoch) setResult({ mode, detail, error: null }); },
      () => { if (current && readEpoch.current === epoch) setResult(previous => ({ mode, detail: previous?.mode === mode ? previous.detail : null, error: "Could not refresh this collection. Showing saved items; open it to retry." })); }
    );
    return () => { current = false; };
  }, [api, mode, refreshKey, revision]);
  const current = result?.mode === mode ? result : null;
  const mutate = async (request: InformationMutationRequest): Promise<boolean> => {
    if (disabled || pending.current || !api?.applyInformationMutation) return false;
    pending.current = true;
    setBusy(true); setMutationError(null);
    try {
      const outcome = await api.applyInformationMutation(request);
      if (outcome.status !== "committed") {
        if (mounted.current) setMutationError(`Not saved (${outcome.reason.replaceAll("-", " ")}). Try again; your draft is kept.`);
        return false;
      }
      if (mounted.current) {
        // Acknowledge completion before refreshing. A failed follow-up read
        // must not make a committed checkmark look unsuccessful.
        readEpoch.current += 1;
        setResult(previous => !previous?.detail ? previous : { ...previous, detail: {
          ...previous.detail,
          tasks: previous.detail.tasks.map(task => request.kind === "task.complete" && task.id === request.taskId ? { ...task, completed: request.completed } : task),
          reminders: previous.detail.reminders.map(item => request.kind === "reminder.complete" && item.id === request.reminderId ? { ...item, completed: true } : item),
          checklistItems: previous.detail.checklistItems.map(item => request.kind === "checklist-item.complete" && item.id === request.checklistItemId ? { ...item, completed: request.completed } : item)
        } });
        setRevision(value => value + 1);
      }
      return true;
    } catch {
      if (mounted.current) setMutationError("The save could not be confirmed. Check this collection before trying again; your draft is kept.");
      return false;
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  return <HomeTasksWidgetContext.Provider value={{ mode, disabled, changeMode, detail: current?.detail ?? null, error: current?.error ?? null, loading: current === null, busy, canMutate: Boolean(api?.applyInformationMutation), mutationError, mutate }}>{children}</HomeTasksWidgetContext.Provider>;
}
