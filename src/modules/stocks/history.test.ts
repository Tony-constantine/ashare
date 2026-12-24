import { describe, expect, it } from "vitest";
import { appendQuotes } from "./history";
import type { StockQuote } from "./types";
const quote = (timestamp: string, price = 12): StockQuote => ({ market: "sz", stockCode: "000001", stockName: "平安银行", timestamp, price, prevClose: 12, open: 12, high: 12, low: 12, changeAmount: 0, changePct: 0, volume: 0, turnover: 0, isSuspended: false });
describe("quote samples", () => {
  it("does not turn repeated or stale quotes into a trend", () => {
    const first = appendQuotes({}, [quote("2026-11-03 10:00:00")]);
    const next = appendQuotes(first, [quote("2026-11-03 10:00:00"), quote("2026-11-03 09:59:00")]);
    expect(next.sz000001).toHaveLength(1);
    expect(first.sz000001).toHaveLength(1);
  });
  it("resets on a new trading date and retains price changes", () => {
    const first = appendQuotes({}, [quote("2026-11-03 15:00:00")]);
    const next = appendQuotes(first, [quote("2026-11-04 09:30:00", 13)]);
    expect(next.sz000001).toEqual([{ timestamp: "2026-11-04 09:30:00", price: 13 }]);
  });
  it("caps retained samples and excludes invalid prices", () => {
    const samples = Array.from({length: 70}, (_, i) => ({timestamp: `2026-11-03 10:${String(i).padStart(2, "0")}:00`, price: 12}));
    const next = appendQuotes({sz000001: samples}, [quote("2026-11-03 12:00:00", 13)]);
    expect(next.sz000001).toHaveLength(60);
    expect(appendQuotes({}, [quote("2026-11-03 12:00:00", NaN), quote("2026-11-03 12:01:00", 0)])).toEqual({});
  });
});
