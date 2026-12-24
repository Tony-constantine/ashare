// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { StocksProvider, useStocks } from "./StocksContext";
import { fetchMarketPhase, fetchQuotes } from "./stocksProvider";
import { isPageVisible, onAttention } from "../../app/activity";
import { clearRefreshLogs, getRefreshLogs, REFRESH_SUCCESS_EVENT } from "../../shared/refreshLogStore";
import type { StockQuote } from "./types";
vi.mock("./stocksProvider", () => ({
 fetchStockTrends:vi.fn().mockResolvedValue([]), fetchQuotes: vi.fn().mockResolvedValue([]), fetchMarketPhase: vi.fn().mockResolvedValue({phase:"Closed",isPolling:false}),
 listWatch: vi.fn().mockResolvedValue([]), fetchSourceReport: vi.fn().mockResolvedValue(null),
 addWatch:vi.fn(), removeWatch:vi.fn(), reorderWatch:vi.fn(), importWatchFile:vi.fn(),
}));
vi.mock("../../app/activity", () => ({attentionRecent:()=>true,isPageVisible:vi.fn(()=>true),onAttention:vi.fn(()=>()=>{})}));
function Controls() {const {manualRefresh, quotes, error}=useStocks();return <><button onClick={()=>void manualRefresh()}>Refresh</button><output>{JSON.stringify({quotes,error})}</output></>;}
beforeEach(() => {
 vi.clearAllMocks(); clearRefreshLogs();
 vi.mocked(isPageVisible).mockReturnValue(true);
 vi.mocked(fetchQuotes).mockResolvedValue([]);
 vi.mocked(fetchMarketPhase).mockResolvedValue({phase:"Closed",isPolling:false});
});
it("permits explicit manual refresh while closed, throttles repeat clicks, and leaves automatic polling paused",async()=>{
 vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>root.render(<StocksProvider><Controls /></StocksProvider>));
  expect(fetchQuotes).toHaveBeenLastCalledWith(false); // cache-only load in Rust
  await act(async()=>{vi.advanceTimersByTime(5_000);});
  await act(async()=>host.querySelector("button")!.click());
  expect(fetchQuotes).toHaveBeenLastCalledWith(true);
  const calls=vi.mocked(fetchQuotes).mock.calls.length;
  await act(async()=>host.querySelector("button")!.click());
  expect(fetchQuotes).toHaveBeenCalledTimes(calls);
  await act(async()=>{vi.advanceTimersByTime(600_000);});
  expect(fetchQuotes).toHaveBeenCalledTimes(calls);
 } finally {await act(async()=>root.unmount());host.remove();vi.useRealTimers();}
});

it("logs market-closed hover skips without sending a quote request", async () => {
 vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const host=document.createElement("div"); document.body.append(host); const root=createRoot(host);
 try {
  await act(async()=>root.render(<StocksProvider><Controls /></StocksProvider>));
  const count=vi.mocked(fetchQuotes).mock.calls.length;
  await act(async()=>{vi.advanceTimersByTime(5000);const calls=vi.mocked(onAttention).mock.calls;calls[calls.length-1][0]();});
  expect(fetchQuotes).toHaveBeenCalledTimes(count);
  const logs=getRefreshLogs("stocks");
  expect(logs[logs.length-1]).toMatchObject({trigger:"hover",result:"skipped",message:"Market closed; automatic quote requests are paused"});
 } finally {await act(async()=>root.unmount());host.remove();vi.useRealTimers();}
});

it("pulses only for fresh quotes, preserves the last numbers on failure and records the diagnostic", async () => {
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-10T02:00:00Z"));
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const quote:StockQuote={stockCode:"600519",market:"sh",stockName:"贵州茅台",price:1655,prevClose:1650,open:1650,high:1656,low:1640,changeAmount:5,changePct:0.3,volume:100,turnover:10000,timestamp:new Date().toISOString(),isSuspended:false};
 vi.mocked(fetchMarketPhase).mockResolvedValue({phase:"Morning",isPolling:true});
 vi.mocked(fetchQuotes).mockResolvedValueOnce([quote]).mockRejectedValueOnce(new Error("Quote provider timeout token=secret"));
 const onSuccess=vi.fn();window.addEventListener(REFRESH_SUCCESS_EVENT,onSuccess);
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>root.render(<StocksProvider><Controls /></StocksProvider>));
  expect(onSuccess).toHaveBeenCalledOnce();
  await act(async()=>vi.advanceTimersByTime(3000));
  await act(async()=>host.querySelector("button")!.click());
  expect(onSuccess).toHaveBeenCalledOnce();
  expect(host.querySelector("output")!.textContent).toContain('"price":1655');
  const failure=getRefreshLogs("stocks").find(entry=>entry.result==="error")!;
  expect(failure).toMatchObject({trigger:"manual",details:{cached:true}});
  expect(failure.message).toContain("timeout");expect(failure.message).not.toContain("secret");
 } finally {window.removeEventListener(REFRESH_SUCCESS_EVENT,onSuccess);await act(async()=>root.unmount());host.remove();vi.useRealTimers();}
});
