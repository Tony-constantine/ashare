export const REFRESH_SUCCESS_EVENT = "ashare:refresh-success";
export const REFRESH_LOG_KEY = "ashare-codex:refresh-log:v1";
export const MAX_REFRESH_LOGS = 200;

export type RefreshModule = "codex" | "stocks";
export type RefreshTrigger = "startup" | "manual" | "hover" | "visible" | "timer" | "watchlist";
export type RefreshResult = "success" | "error" | "cached" | "skipped";

export interface RefreshLogEntry {
  id: string;
  at: string;
  module: RefreshModule;
  trigger: RefreshTrigger;
  result: RefreshResult;
  durationMs: number;
  message: string;
  details?: Record<string, string | number | boolean | null>;
}

// Record diagnostics, never auth payloads, response bodies or account details.
export function describeRefreshError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Refresh failed (no error message)";
  return message
    .replace(/Bearer\s+[^\s,;"'}]+/gi, "Bearer [redacted]")
    .replace(/\bsk-[a-z0-9_-]+/gi, "[redacted]")
    .replace(/((?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|authorization|password|secret|token)["']?\s*[:=]\s*)["']?[^\s,;}"']+/gi, "$1[redacted]")
    .replace(/https?:\/\/[^\s<>"']+/gi, "[url]")
    .replace(/[a-z]:[\\/]Users[\\/][^\\/\s]+/gi, "%USERPROFILE%")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
    .slice(0, 600);
}

function readStored(): RefreshLogEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(REFRESH_LOG_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is RefreshLogEntry => entry && typeof entry === "object"
      && (entry.module === "codex" || entry.module === "stocks") && typeof entry.id === "string"
      && typeof entry.at === "string" && typeof entry.message === "string"
      && ["success", "error", "cached", "skipped"].includes(entry.result))
      .slice(-MAX_REFRESH_LOGS).map(entry => ({
        id: entry.id.slice(0, 100), at: Number.isFinite(Date.parse(entry.at)) ? entry.at : new Date().toISOString(),
        module: entry.module, trigger: ["startup", "manual", "hover", "visible", "timer", "watchlist"].includes(entry.trigger) ? entry.trigger : "timer",
        result: entry.result, durationMs: Number.isFinite(entry.durationMs) ? Math.max(0, entry.durationMs) : 0,
        message: describeRefreshError(entry.message), details: sanitizeDetails(entry.details),
      }));
  } catch { return []; }
}

function sanitizeDetails(details: RefreshLogEntry["details"]): RefreshLogEntry["details"] {
  if (!details || typeof details !== "object") return undefined;
  const allowed = ["cached", "dataAt", "source", "count", "phase", "reason", "failures", "lastSuccessfulAt"];
  return Object.fromEntries(Object.entries(details).filter(([key, value]) => allowed.includes(key)
    && (value === null || ["string", "number", "boolean"].includes(typeof value)))
    .map(([key, value]) => [key, typeof value === "string" ? describeRefreshError(value) : value]));
}

let entries = readStored();
let sequence = 0;
const listeners = new Set<() => void>();

function persistAndNotify() {
  try { localStorage.setItem(REFRESH_LOG_KEY, JSON.stringify(entries)); } catch { /* Keep the in-memory log when storage is unavailable. */ }
  listeners.forEach(listener => listener());
}

export function appendRefreshLog(input: Omit<RefreshLogEntry, "id" | "at">): void {
  const entry: RefreshLogEntry = { ...input, id: `${Date.now()}-${++sequence}`, at: new Date().toISOString(),
    durationMs: Math.max(0, Math.round(input.durationMs)), message: describeRefreshError(input.message), details: sanitizeDetails(input.details) };
  // Attention marks can arrive every second. Collapse identical gated attempts.
  const last = entries[entries.length - 1];
  if (entry.result === "skipped" && last?.module === entry.module && last.trigger === entry.trigger
    && last.result === "skipped" && last.message === entry.message && Date.now() - Date.parse(last.at) < 30_000) return;
  entries = [...entries, entry].slice(-MAX_REFRESH_LOGS);
  persistAndNotify();
}

export function getRefreshLogs(module?: RefreshModule): RefreshLogEntry[] {
  return module ? entries.filter(entry => entry.module === module) : entries.slice();
}

export function subscribeRefreshLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearRefreshLogs(module?: RefreshModule): void {
  entries = module ? entries.filter(entry => entry.module !== module) : [];
  persistAndNotify();
}

export function emitRefreshSuccess(module: RefreshModule): void {
  window.dispatchEvent(new CustomEvent(REFRESH_SUCCESS_EVENT, { detail: { module } }));
}
