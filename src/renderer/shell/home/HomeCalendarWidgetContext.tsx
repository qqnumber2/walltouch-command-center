import { createContext, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import type { HomeCalendarMode } from "../../../shared/homeWidgets";
import type { CalendarDetailRequest, CalendarDetailSnapshot, CalendarEventView } from "../../../shared/information";
import { calendarMonthsForDates, calendarVisibleDates, shiftCalendarAnchor, zonedDateKey } from "../information/calendarGrid";

export interface HomeCalendarDataApi {
  getCalendarDetail(request: CalendarDetailRequest): Promise<CalendarDetailSnapshot>;
}

export interface HomeCalendarWidgetState {
  readonly mode: HomeCalendarMode;
  readonly disabled: boolean;
  readonly anchorDate: string;
  readonly dates: readonly string[];
  readonly events: readonly CalendarEventView[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly limited: boolean;
  readonly nowDate: string;
  readonly timeZone: string;
  changeMode(mode: HomeCalendarMode): void;
  browse(amount: -1 | 1): void;
  goToday(): void;
  retry(): void;
}

export const HomeCalendarWidgetContext = createContext<HomeCalendarWidgetState | null>(null);

interface LoadState {
  readonly rangeKey: string;
  readonly events: readonly CalendarEventView[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly limited: boolean;
}

async function loadMonth(api: HomeCalendarDataApi, month: string, refresh: boolean): Promise<{ events: CalendarEventView[]; limited: boolean; error: string | null }> {
  const events: CalendarEventView[] = [];
  let offset = 0;
  let limited = false;
  let error: string | null = null;
  while (offset < 1000) {
    const page = await api.getCalendarDetail({ mode: "month", month, offset, limit: 100, refresh: offset === 0 ? refresh : false });
    events.push(...page.events);
    limited ||= page.rangeLimited === true;
    error ??= page.refreshError ?? null;
    offset += page.events.length;
    if (page.events.length < 100 || offset >= page.total) break;
  }
  if (offset >= 1000) limited = true;
  return { events, limited, error };
}

export function HomeCalendarWidgetProvider({ mode, disabled, changeMode, api, refreshKey, now, timeZone, children }: {
  readonly mode: HomeCalendarMode;
  readonly disabled: boolean;
  readonly changeMode: (mode: HomeCalendarMode) => void;
  readonly api?: Partial<HomeCalendarDataApi>;
  readonly refreshKey: string;
  readonly now: Date;
  readonly timeZone: string;
  readonly children: ReactNode;
}): JSX.Element {
  const nowDate = zonedDateKey(now, timeZone);
  const [anchorDate, setAnchorDate] = useState(nowDate);
  const [followingToday, setFollowingToday] = useState(true);
  const [retryVersion, setRetryVersion] = useState(0);
  const sequence = useRef(0);
  const previousRange = useRef<string | null>(null);
  const previousRetry = useRef(0);

  useEffect(() => {
    if (followingToday) setAnchorDate(nowDate);
  }, [followingToday, nowDate]);

  const dates = useMemo(() => mode === "agenda" ? [] : calendarVisibleDates(mode, anchorDate), [anchorDate, mode]);
  const months = useMemo(() => calendarMonthsForDates(dates), [dates]);
  const rangeKey = mode === "agenda" ? "agenda" : `${mode}:${dates[0]}:${dates[dates.length - 1]}`;
  const [load, setLoad] = useState<LoadState>({ rangeKey: "agenda", events: [], loading: false, error: null, limited: false });

  useEffect(() => {
    const requestId = ++sequence.current;
    if (mode === "agenda") {
      previousRange.current = rangeKey;
      setLoad({ rangeKey, events: [], loading: false, error: null, limited: false });
      return;
    }
    const shouldRefresh = previousRange.current !== rangeKey || previousRetry.current !== retryVersion;
    previousRange.current = rangeKey;
    previousRetry.current = retryVersion;
    setLoad({ rangeKey, events: [], loading: true, error: null, limited: false });
    if (!api?.getCalendarDetail) {
      queueMicrotask(() => {
        if (sequence.current === requestId) setLoad({ rangeKey, events: [], loading: false, error: "Calendar details are unavailable in this view.", limited: false });
      });
      return;
    }
    const dataApi: HomeCalendarDataApi = { getCalendarDetail: request => api.getCalendarDetail!(request) };
    void Promise.all(months.map(month => loadMonth(dataApi, month, shouldRefresh))).then(
      results => {
        if (sequence.current !== requestId) return;
        const unique = new Map<string, CalendarEventView>();
        for (const result of results) for (const event of result.events) unique.set(event.id, event);
        setLoad({
          rangeKey, events: [...unique.values()], loading: false,
          error: results.find(result => result.error)?.error ?? null,
          limited: results.some(result => result.limited)
        });
      },
      () => {
        if (sequence.current === requestId) setLoad({ rangeKey, events: [], loading: false, error: "Could not load calendar details. Try again.", limited: false });
      }
    );
  }, [api?.getCalendarDetail, mode, months, rangeKey, refreshKey, retryVersion]);

  const current = load.rangeKey === rangeKey ? load : { rangeKey, events: [], loading: mode !== "agenda", error: null, limited: false };
  const value: HomeCalendarWidgetState = {
    mode, disabled, anchorDate, dates, events: current.events, loading: current.loading,
    error: current.error, limited: current.limited, nowDate, timeZone, changeMode,
    browse: amount => {
      if (mode === "agenda") return;
      setFollowingToday(false);
      setAnchorDate(date => shiftCalendarAnchor(mode, date, amount));
    },
    goToday: () => { setFollowingToday(true); setAnchorDate(nowDate); },
    retry: () => setRetryVersion(value => value + 1)
  };
  return <HomeCalendarWidgetContext.Provider value={value}>{children}</HomeCalendarWidgetContext.Provider>;
}
