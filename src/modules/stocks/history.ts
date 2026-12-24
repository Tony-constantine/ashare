import type { StockQuote } from "./types";
export type PriceHistory = Record<string, { timestamp: string; price: number }[]>;
export function appendQuotes(previous: PriceHistory, quotes: StockQuote[]): PriceHistory {
  const next = { ...previous };
  for (const quote of quotes) {
    if (!quote.timestamp || !Number.isFinite(quote.price) || quote.price <= 0) continue;
    const key = quote.market + quote.stockCode;
    const samples = previous[key] ?? [];
    const last = samples[samples.length - 1];
    if (last && quote.timestamp <= last.timestamp) continue;
    const today = samples.filter(sample => sample.timestamp.slice(0, 10) === quote.timestamp.slice(0, 10));
    next[key] = [...today, { timestamp: quote.timestamp, price: quote.price }].slice(-60);
  }
  return next;
}
