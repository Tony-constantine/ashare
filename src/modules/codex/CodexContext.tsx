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
import { isPageVisible, onAttention } from "../../app/activity";
import { fetchCodexSnapshot } from "./codexProvider";
import type { CodexUsageSnapshot } from "./types";
import { canAutoRefresh, unlockTonight } from "./refreshPolicy";
import { inferConsumption, normalizeSnapshot } from "./utils";
import { appendRefreshLog, describeRefreshError, emitRefreshSuccess, type RefreshTrigger } from "../../shared/refreshLogStore";

const CACHE_KEY = "ashare-codex:codex-snapshot:v1";

/**
 * Baseline cadence. Quota moves slowly and every refresh spawns a `codex
 * app-server` subprocess, so five minutes is a better default than one.
 */
const REFRESH_MS = 300_000;
/** A hover refresh is skipped when an attempt landed this recently. */
const MIN_HOVER_AGE_MS = 60_000;
/**
 * Retry delays after a failed refresh, indexed by consecutive failures and
 * capped at the last entry. Without this a machine with no Codex CLI would
 * spawn a failing subprocess forever at a fixed rate.
 */
const FAILURE_BACKOFF_MS = [60_000, 120_000, 300_000, 600_000];

interface CodexContextValue {
  snapshot: CodexUsageSnapshot | null;
  refreshing: boolean;
  refreshFailed: boolean;
  refreshError: string | null;
  refresh: () => Promise<void>;
}

const CodexContext = createContext<CodexContextValue | null>(null);

function readCached(): CodexUsageSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? normalizeSnapshot({ ...JSON.parse(raw), isCached: true }) : null;
  } catch {
    return null;
  }
}

export function CodexProvider({ children }: { children?: ReactNode }) {
  const [snapshot, setSnapshot] = useState<CodexUsageSnapshot | null>(() => readCached());
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const previous = useRef<CodexUsageSnapshot | null>(null);
  const refreshingRef = useRef(false);
  const failuresRef = useRef(0);
  const lastAttemptRef = useRef(0);

  // Resolves to whether the attempt succeeded, which is what drives the backoff.
  const runRefresh = useCallback(async (trigger: RefreshTrigger = "timer"): Promise<boolean> => {
    if (refreshingRef.current) {
      appendRefreshLog({module: "codex", trigger, result: "skipped", durationMs: 0, message: "A refresh is already running"});
      return false;
    }
    refreshingRef.current = true;
    setRefreshing(true);
    lastAttemptRef.current = Date.now();
    const startedAt = performance.now();
    try {
      const next = normalizeSnapshot(await fetchCodexSnapshot());
      const inferred = inferConsumption(previous.current, next);
      next.consumptionState = inferred === "unknown" ? next.consumptionState : inferred;
      previous.current = next;
      setSnapshot(next);
      const stale = next.isCached || !next.authenticated;
      const warning = next.warnings.map(describeRefreshError).filter(Boolean).join(" · ").slice(0, 300);
      const reason = next.isCached ? "Codex returned cached quota; live refresh did not complete" + (warning ? ": " + warning : "")
        : !next.authenticated ? "Codex is not authenticated; sign in and refresh again" : null;
      setRefreshFailed(stale);
      setRefreshError(reason);
      failuresRef.current = stale ? failuresRef.current + 1 : 0;
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(next));
      } catch {
        /* Storage is optional. */
      }
      appendRefreshLog({module: "codex", trigger, result: next.isCached ? "cached" : stale ? "error" : "success",
        durationMs: performance.now() - startedAt, message: reason ?? "Live Codex quota received",
        details: {cached: next.isCached, source: next.providerId, dataAt: next.fetchedAt, lastSuccessfulAt: next.lastSuccessfulFetchAt}});
      if (!stale) emitRefreshSuccess("codex");
      return !stale;
    } catch (error) {
      previous.current = null;
      failuresRef.current += 1;
      setRefreshFailed(true);
      const message = describeRefreshError(error);
      setRefreshError(message);
      appendRefreshLog({module: "codex", trigger, result: "error", durationMs: performance.now() - startedAt,
        message, details: {cached: true, failures: failuresRef.current}});
      setSnapshot((current) =>
        current ? { ...current, isCached: true, consumptionState: "unknown" } : current,
      );
      return false;
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    unlockTonight();
    await runRefresh("manual");
  }, [runRefresh]);

  const nextDelay = useCallback(() => {
    const failures = failuresRef.current;
    if (failures <= 0) return REFRESH_MS;
    const index = Math.min(failures, FAILURE_BACKOFF_MS.length) - 1;
    return FAILURE_BACKOFF_MS[index];
  }, []);

  // Local clock checks do not spawn the CLI. Recheck at midnight/08:00 and
  // after manual night unlock without waiting for the old backoff timer.
  useEffect(() => {
    const automatic = () => {
      if (!isPageVisible() || !canAutoRefresh()) return;
      if (Date.now() - lastAttemptRef.current < nextDelay()) return;
      void runRefresh(lastAttemptRef.current === 0 ? "startup" : "timer");
    };
    automatic();
    const timer = window.setInterval(automatic, 30_000);
    return () => window.clearInterval(timer);
  }, [runRefresh, nextDelay]);

  // On-demand refresh when the user hovers the orb or returns to the window.
  const refreshIfStale = useCallback((trigger: RefreshTrigger = "hover") => {
    if (!isPageVisible()) return;
    // A deliberate hover is user intent even during quiet hours. It does not
    // unlock the automatic scheduler for the remainder of the night.
    if (trigger !== "hover" && !canAutoRefresh()) return;
    if (Date.now() - lastAttemptRef.current < MIN_HOVER_AGE_MS) {
      appendRefreshLog({module: "codex", trigger, result: "skipped", durationMs: 0, message: "Latest refresh attempt was less than 60 seconds ago"});
      return;
    }
    void runRefresh(trigger);
  }, [runRefresh]);

  useEffect(() => {
    const unsubscribe = onAttention(refreshIfStale);
    const onVisibilityChange = () => {
      if (isPageVisible()) refreshIfStale("visible");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshIfStale]);

  const value = useMemo(
    () => ({ snapshot, refreshing, refreshFailed, refreshError, refresh }),
    [snapshot, refreshing, refreshFailed, refreshError, refresh],
  );

  return <CodexContext.Provider value={value}>{children}</CodexContext.Provider>;
}

export function useCodex(): CodexContextValue {
  const context = useContext(CodexContext);
  if (!context) throw new Error("useCodex must be used within CodexProvider");
  return context;
}
