// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appendRefreshLog, clearRefreshLogs, describeRefreshError, getRefreshLogs, MAX_REFRESH_LOGS, REFRESH_LOG_KEY, subscribeRefreshLogs } from "./refreshLogStore";

beforeEach(() => { localStorage.clear(); clearRefreshLogs(); });
afterEach(() => vi.restoreAllMocks());

it("redacts credentials, URLs, profile paths and email addresses before persistence", () => {
  const raw = 'request failed Bearer secret123 access_token="private456" api_key=sk-hidden C:\\Users\\Alice\\.codex alice@example.com https://service.test?token=hidden';
  appendRefreshLog({module: "codex", trigger: "manual", result: "error", durationMs: 123.6, message: raw});
  const stored = localStorage.getItem(REFRESH_LOG_KEY)!;
  for (const secret of ["secret123", "private456", "sk-hidden", "Alice", "alice@example.com", "service.test"]) expect(stored).not.toContain(secret);
  expect(getRefreshLogs()[0].durationMs).toBe(124);
  expect(describeRefreshError({ access_token: "hidden" })).toBe("Refresh failed (no error message)");
});

it("bounds persisted history to the last 200 records and accepts only diagnostic detail fields", () => {
  for (let index = 0; index < MAX_REFRESH_LOGS + 5; index++) appendRefreshLog({module: "stocks", trigger: "timer", result: "success", durationMs: 1, message: String(index),
    details: { count: 4, source: "tencent", access_token: "secret", responseBody: "private" }});
  expect(getRefreshLogs()).toHaveLength(MAX_REFRESH_LOGS);
  expect(getRefreshLogs()[0].message).toBe("5");
  expect(JSON.parse(localStorage.getItem(REFRESH_LOG_KEY)!)).toHaveLength(MAX_REFRESH_LOGS);
  expect(getRefreshLogs()[0].details).toEqual({count: 4, source: "tencent"});
});

it("notifies subscribers, filters modules and clears only the requested module", () => {
  const changed = vi.fn(); const stop = subscribeRefreshLogs(changed);
  appendRefreshLog({module: "codex", trigger: "manual", result: "error", durationMs: 1, message: "offline"});
  appendRefreshLog({module: "stocks", trigger: "hover", result: "cached", durationMs: 1, message: "closed"});
  expect(getRefreshLogs("stocks")).toHaveLength(1);
  clearRefreshLogs("codex");
  expect(getRefreshLogs().map(entry => entry.module)).toEqual(["stocks"]);
  expect(changed).toHaveBeenCalledTimes(3); stop();
});

it("retains diagnostics in memory when storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  expect(() => appendRefreshLog({module: "codex", trigger: "manual", result: "error", durationMs: 1, message: "offline"})).not.toThrow();
  expect(getRefreshLogs("codex")[0].message).toBe("offline");
});

it("collapses repeated skip reasons caused by pointer movement", () => {
  const input = { module: "codex" as const, trigger: "hover" as const, result: "skipped" as const, durationMs: 0, message: "fresh" };
  appendRefreshLog(input); appendRefreshLog(input);
  expect(getRefreshLogs()).toHaveLength(1);
});

it("restores persisted records across reloads and tolerates corrupt storage", async () => {
  appendRefreshLog({module: "codex", trigger: "manual", result: "success", durationMs: 4, message: "fresh"});
  vi.resetModules();
  const reloaded = await import("./refreshLogStore");
  expect(reloaded.getRefreshLogs("codex")[0].message).toBe("fresh");
  localStorage.setItem(REFRESH_LOG_KEY, "malformed");
  vi.resetModules();
  const corrupt = await import("./refreshLogStore");
  expect(corrupt.getRefreshLogs()).toEqual([]);
});
