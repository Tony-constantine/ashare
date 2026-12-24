import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { attentionRecent, isPageVisible, onAttention } from "../../app/activity";
import { appendRefreshLog, describeRefreshError, emitRefreshSuccess, type RefreshTrigger } from "../../shared/refreshLogStore";
import {
  addWatch,
  fetchMarketPhase,
  fetchQuotes,
  fetchStockTrends,
  fetchSourceReport,
  importWatchFile,
  listWatch,
  removeWatch,
  reorderWatch as persistWatchOrder,
} from "./stocksProvider";
import type {
  IntradayTrend,
  ImportResult,
  MarketPhaseInfo,
  QuoteSourceReport,
  StockQuote,
  WatchStock,
} from "./types";

/** Scheduler tick. Reads the clock only; it is not itself a network request. */
const TICK_MS = 5_000;
/** Quote cadence while the user is looking at the orb or the card. */
const POLL_ACTIVE_MS = 15_000;
/** Quote cadence while the orb sits collapsed in the background. */
const POLL_IDLE_MS = 60_000;
/** A hover refresh is skipped when a fetch landed this recently. */
const MIN_HOVER_AGE_MS = 5_000;
/**
 * Floor for the manual refresh button. `busyRef` alone only stops overlapping
 * requests, not rapid sequential ones, so clicking repeatedly used to fire one
 * upstream request per click.
 */
const MIN_MANUAL_AGE_MS = 3_000;
/**
 * The market phase is derived from the clock inside Rust, so refreshing it costs
 * an IPC round-trip and no network traffic. It only needs to be accurate near a
 * session boundary, which one minute satisfies.
 */
const PHASE_REFRESH_MS = 60_000;

import { appendQuotes, type PriceHistory } from "./history";

interface StocksContextValue {
  history: PriceHistory;
  trends: Record<string,IntradayTrend>;
  watch: WatchStock[];
  quotes: StockQuote[];
  phase: MarketPhaseInfo | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastUpdated: number | null;
  sourceReport: QuoteSourceReport | null;
  addStock: (code: string) => Promise<void>;
  removeStock: (id: number) => Promise<void>;
  reorderStocks: (orderedIds: number[]) => Promise<void>;
  importFile: () => Promise<ImportResult | null>;
  refreshQuotes: () => Promise<void>;
  /** Throttled refresh for the button; a no-op when data is already fresh. */
  manualRefresh: () => Promise<void>;
}

const StocksContext = createContext<StocksContextValue | null>(null);

export function StocksProvider({ children }: { children?: ReactNode }) {
  const [trends,setTrends]=useState<Record<string,IntradayTrend>>({});
  const trendBusy=useRef(false);
  const [history, setHistory] = useState<PriceHistory>({});
  const [watch, setWatch] = useState<WatchStock[]>([]);
  const [quotes, setQuotes] = useState<StockQuote[]>([]);
  const [phase, setPhase] = useState<MarketPhaseInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [sourceReport, setSourceReport] = useState<QuoteSourceReport | null>(null);
  const phaseRef = useRef<MarketPhaseInfo | null>(null);
  const busyRef = useRef(false);
  const lastFetchRef = useRef(0);

  // Counters live in Rust; reading them is a local IPC call with no network
  // traffic, so it is safe to pull after every attempt, success or failure.
  const syncSourceReport = useCallback(async () => {
    try {
      setSourceReport(await fetchSourceReport());
    } catch (error) {
      // Observability must never break the quote path.
      appendRefreshLog({module: "stocks", trigger: "timer", result: "error", durationMs: 0,
        message: "Quote source diagnostics unavailable: " + describeRefreshError(error)});
    }
  }, []);

  const refreshTrends=useCallback(async(manual:boolean)=>{
    if(trendBusy.current)return;trendBusy.current=true;
    try {
      const data=await fetchStockTrends(manual);
      const next=Object.fromEntries(data.map(trend=>[trend.symbol,trend]));
      setTrends(current=>JSON.stringify(current)===JSON.stringify(next)?current:next);
    } catch (error) {
      appendRefreshLog({module: "stocks", trigger: manual ? "manual" : "timer", result: "error", durationMs: 0,
        message: "Intraday trend unavailable: " + describeRefreshError(error), details: {source: "intraday"}});
    }
    finally {trendBusy.current=false;}
  },[]);

  const refreshQuotes = useCallback(async (manual = false, trigger: RefreshTrigger = "timer") => {
    if (busyRef.current) {
      appendRefreshLog({module: "stocks", trigger, result: "skipped", durationMs: 0, message: "A quote refresh is already running"});
      return;
    }
    busyRef.current = true;
    setRefreshing(true);
    const startedAt = performance.now();
    try {
      const next = await fetchQuotes(manual);
      lastFetchRef.current = Date.now();
      setQuotes(next);
      void refreshTrends(manual);
      setHistory(previous => appendQuotes(previous, next));
      const latest = next.reduce((stamp, quote) => quote.timestamp > stamp ? quote.timestamp : stamp, "");
      const dataTime = latest ? Date.parse(latest.includes("T") ? latest : latest.replace(" ", "T") + "+08:00") : NaN;
      setLastUpdated(Number.isFinite(dataTime) ? dataTime : null);
      setError(null);
      // A resolved IPC can be a cache-only read, particularly outside trading
      // hours. Only a current trading timestamp receives the success pulse.
      const fresh = next.length > 0 && Number.isFinite(dataTime) && Date.now() - dataTime <= 120_000
        && dataTime <= Date.now() + 60_000 && (manual || !!phaseRef.current?.isPolling);
      appendRefreshLog({module: "stocks", trigger, result: fresh ? "success" : "cached", durationMs: performance.now() - startedAt,
        message: fresh ? "Current stock quotes received" : "Latest available quotes retained; no fresh trading update",
        details: {cached: !fresh, count: next.length, dataAt: latest || null, phase: phaseRef.current?.phase ?? "unknown"}});
      if (fresh) emitRefreshSuccess("stocks");
    } catch (err) {
      // Stamp the attempt even on failure, otherwise a dead endpoint turns the
      // scheduler into a tight retry loop.
      lastFetchRef.current = Date.now();
      const message = describeRefreshError(err);
      setError(message);
      appendRefreshLog({module: "stocks", trigger, result: "error", durationMs: performance.now() - startedAt, message,
        details: {cached: true, phase: phaseRef.current?.phase ?? "unknown"}});
    } finally {
      busyRef.current = false;
      setRefreshing(false);
      void syncSourceReport();
    }
  }, [syncSourceReport,refreshTrends]);

  const manualRefresh = useCallback(async () => {
    if (busyRef.current || Date.now() - lastFetchRef.current < MIN_MANUAL_AGE_MS) {
      appendRefreshLog({module: "stocks", trigger: "manual", result: "skipped", durationMs: 0,
        message: busyRef.current ? "A quote refresh is already running" : "Latest quote attempt was less than 3 seconds ago"});
      return;
    }
    await refreshQuotes(true, "manual");
  }, [refreshQuotes]);

  const reloadWatch = useCallback(async () => {
    setWatch(await listWatch());
  }, []);

  const refreshPhase = useCallback(async () => {
    try {
      const next = await fetchMarketPhase();
      phaseRef.current = next;
      // Compare before committing: a fresh object every minute would re-render
      // the whole card even though nothing about the session changed.
      setPhase((current) =>
        current &&
        current.phase === next.phase &&
        current.isPolling === next.isPolling
          ? current
          : next,
      );
    } catch (error) {
      // A failed phase read must not stop quote polling; keep the last value.
      appendRefreshLog({module: "stocks", trigger: "timer", result: "error", durationMs: 0,
        message: "Market phase unavailable: " + describeRefreshError(error)});
    }
  }, []);

  // Initial load. Timers live in their own effects so they are cleaned up.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await refreshPhase();
        if (cancelled) return;
        await reloadWatch();
        if (cancelled) return;
        await refreshQuotes(false, "startup");
      } catch (err) {
        if (!cancelled) {
          const message = describeRefreshError(err);
          setError(message);
          appendRefreshLog({module: "stocks", trigger: "startup", result: "error", durationMs: 0, message});
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshPhase, reloadWatch, refreshQuotes]);

  // Quote scheduler: three gates before any request goes out.
  useEffect(() => {
    const timer = window.setInterval(() => {
      // 1. Market closed -> no quotes are moving, so do not ask for any.
      if (!phaseRef.current?.isPolling) return;
      // 2. Hidden to the tray -> nobody can read the orb.
      if (!isPageVisible()) return;
      // 3. Not due yet -> the cadence depends on whether the user is looking.
      const due = attentionRecent() ? POLL_ACTIVE_MS : POLL_IDLE_MS;
      if (Date.now() - lastFetchRef.current < due) return;
      void refreshQuotes();
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [refreshQuotes]);

  // Session clock. Cheap and local, but still paused while hidden.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!isPageVisible()) return;
      void refreshPhase();
    }, PHASE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refreshPhase]);

  // On-demand refresh: hovering the orb pulls a current quote instead of waiting
  // for the next background tick, which is what makes the slow idle cadence
  // acceptable in the first place.
  const refreshIfStale = useCallback((trigger: RefreshTrigger = "hover") => {
    if (!isPageVisible()) return;
    if (!phaseRef.current?.isPolling) {
      appendRefreshLog({module: "stocks", trigger, result: "skipped", durationMs: 0, message: "Market closed; automatic quote requests are paused"});
      return;
    }
    if (Date.now() - lastFetchRef.current < MIN_HOVER_AGE_MS) {
      appendRefreshLog({module: "stocks", trigger, result: "skipped", durationMs: 0, message: "Latest quote attempt was less than 5 seconds ago"});
      return;
    }
    void refreshQuotes(false, trigger);
  }, [refreshQuotes]);

  useEffect(() => {
    const unsubscribe = onAttention(refreshIfStale);
    const onVisibilityChange = () => {
      if (!isPageVisible()) return;
      // Returning from the tray: catch up once, then hand back to the scheduler.
      void refreshPhase();
      lastFetchRef.current = 0;
      refreshIfStale("visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshIfStale, refreshPhase]);

  const addStock = useCallback(
    async (code: string) => {
      await addWatch(code);
      await reloadWatch();
      await refreshQuotes(false, "watchlist");
    },
    [reloadWatch, refreshQuotes],
  );

  const removeStock = useCallback(
    async (id: number) => {
      await removeWatch(id);
      const removed = watch.find(item => item.id === id);
      if (removed) setHistory(previous => {
        const next = { ...previous };
        delete next[removed.market + removed.stockCode];
        return next;
      });
      await reloadWatch();
    },
    [reloadWatch, watch],
  );

  const reorderStocks = useCallback(
    async (orderedIds: number[]) => {
      // Optimistic: the drag has to feel instant, so reorder in memory first and
      // persist behind it. A failed write reloads from SQLite so the list cannot
      // end up showing an order the database never accepted.
      setWatch((current) => {
        const byId = new Map(current.map((item) => [item.id, item]));
        const ordered = orderedIds.flatMap((id) => {
          const item = byId.get(id);
          return item ? [item] : [];
        });
        const untouched = current.filter((item) => !orderedIds.includes(item.id));
        return [...ordered, ...untouched];
      });
      try {
        await persistWatchOrder(orderedIds);
      } catch (err) {
        await reloadWatch();
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [reloadWatch, watch],
  );

  const importFile = useCallback(async () => {
    const result = await importWatchFile();
    if (result) {
      await reloadWatch();
      await refreshQuotes(false, "watchlist");
    }
    return result;
  }, [reloadWatch, refreshQuotes]);

  const value = useMemo(
    () => ({
      watch,
      history,
      trends,
      quotes,
      phase,
      loading,
      refreshing,
      error,
      lastUpdated,
      sourceReport,
      addStock,
      removeStock,
      reorderStocks,
      importFile,
      refreshQuotes,
      manualRefresh,
    }),
    [
      watch,
      history,
      trends,
      quotes,
      phase,
      loading,
      refreshing,
      error,
      lastUpdated,
      sourceReport,
      addStock,
      removeStock,
      reorderStocks,
      importFile,
      refreshQuotes,
      manualRefresh,
    ],
  );

  return (
    <StocksContext.Provider value={value}>{children}</StocksContext.Provider>
  );
}

export function useStocks(): StocksContextValue {
  const context = useContext(StocksContext);
  if (!context) throw new Error("useStocks must be used within StocksProvider");
  return context;
}
