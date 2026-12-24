// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CodexProvider, useCodex } from "./CodexContext";
import type { CodexUsageSnapshot } from "./types";
import { fetchCodexSnapshot } from "./codexProvider";
import { onAttention } from "../../app/activity";
vi.mock("./codexProvider", () => ({fetchCodexSnapshot: vi.fn().mockRejectedValue(new Error("offline"))}));
vi.mock("../../app/activity", () => ({isPageVisible: () => true, onAttention: vi.fn(() => () => {})}));
let root: Root;
let host: HTMLDivElement;
function Controls() { const {refresh, refreshFailed, refreshError} = useCodex(); return <><button onClick={() => void refresh()}>Refresh</button><output data-failed={refreshFailed}>{refreshError}</output></>; }
async function mount() {await act(async () => root.render(<CodexProvider><Controls /></CodexProvider>));}
async function tick(ms: number) {await act(async () => {vi.advanceTimersByTime(ms);});}
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); localStorage.clear();
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
  host=document.createElement("div");document.body.append(host); root=createRoot(host);
});
afterEach(async () => {await act(async () => root.unmount());host.remove();vi.useRealTimers();});
it("keeps automatic requests paused at night while an intentional hover can refresh without unlocking the scheduler", async () => {
  vi.setSystemTime(new Date("2026-11-03T17:00:00Z")); // 01:00 Beijing
  await mount(); await tick(300_000);
  expect(fetchCodexSnapshot).not.toHaveBeenCalled();
  await act(async () => {vi.mocked(onAttention).mock.calls[vi.mocked(onAttention).mock.calls.length - 1][0]();});
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
  await tick(300_000);
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
  await act(async () => host.querySelector("button")!.click());
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(2);
  await tick(60_000);
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(2);
});
it("automatically resumes at 08:00 without requiring a click", async () => {
  vi.setSystemTime(new Date("2026-11-03T23:59:30Z")); // 07:59:30 Beijing
  await mount(); expect(fetchCodexSnapshot).not.toHaveBeenCalled();
  await tick(30_000); expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
});
it("expires the previous night's unlock at the next midnight", async () => {
  vi.setSystemTime(new Date("2026-11-03T17:00:00Z"));
  await mount(); await act(async () => host.querySelector("button")!.click());
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date("2026-11-04T16:00:00Z"));
  await tick(300_000);
  expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
});

it("preserves the actual failure reason for the panel instead of discarding it", async () => {
  vi.setSystemTime(new Date("2026-11-10T06:00:00Z"));
  vi.mocked(fetchCodexSnapshot).mockRejectedValueOnce(new Error("Codex app-server usage request timed out"));
  await mount();
  expect(host.querySelector("output")!.dataset.failed).toBe("true");
  expect(host.querySelector("output")!.textContent).toContain("timed out");
});

it("reports cached responses as stale and never emits a fresh-success pulse", async () => {
  vi.setSystemTime(new Date("2026-11-10T06:00:00Z"));
  const quota = {remainingPercent: 40, usedPercent: 60, resetsAt: null, resetDurationSeconds: 18000, health: "warning" as const};
  const snapshot: CodexUsageSnapshot = {schemaVersion: 1, providerId: "codex", plan: "Plus", fiveHour: quota, weekly: quota,
    availableResets: null, consumptionState: "unknown", authenticated: true, fetchedAt: "2026-11-09T04:00:00Z",
    lastSuccessfulFetchAt: "2026-11-09T04:00:00Z", isCached: true, sourceDescription: "Codex", warnings: ["Cached quota; upstream unavailable"]};
  vi.mocked(fetchCodexSnapshot).mockResolvedValueOnce(snapshot);
  const onSuccess = vi.fn();
  window.addEventListener("ashare:refresh-success", onSuccess);
  try {
    await mount();
    expect(host.querySelector("output")!.dataset.failed).toBe("true");
    expect(onSuccess).not.toHaveBeenCalled();
  } finally { window.removeEventListener("ashare:refresh-success", onSuccess); }
});
it("pauses an already running daytime scheduler at midnight", async () => {
  vi.setSystemTime(new Date("2026-11-03T15:59:30Z"));
  await mount();expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
  await tick(300_000);expect(fetchCodexSnapshot).toHaveBeenCalledTimes(1);
});
