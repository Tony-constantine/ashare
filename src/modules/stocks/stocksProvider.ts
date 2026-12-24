import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  ImportResult,
  MarketPhaseInfo,
  QuoteSourceReport,
  StockQuote,
  WatchStock,
} from "./types";

const isNative = "__TAURI_INTERNALS__" in window;

// ---- Browser-only mock so the UI can be developed in a plain browser. ----
interface MockBase {
  id: number;
  stockCode: string;
  market: string;
  stockName: string;
  prevClose: number;
}

const mockBase: MockBase[] = [
  { id: 1, stockCode: "600519", market: "sh", stockName: "贵州茅台", prevClose: 1655.0 },
  { id: 2, stockCode: "000001", market: "sz", stockName: "平安银行", prevClose: 12.34 },
  { id: 3, stockCode: "300750", market: "sz", stockName: "宁德时代", prevClose: 248.6 },
  { id: 4, stockCode: "601318", market: "sh", stockName: "中国平安", prevClose: 56.78 },
];

function mockWatch(): WatchStock[] {
  return mockBase.map((item, index) => ({
    id: item.id,
    stockCode: item.stockCode,
    market: item.market,
    stockName: item.stockName,
    groupName: "默认",
    sortOrder: index,
    createdAt: "",
    updatedAt: "",
  }));
}

function mockQuotes(): StockQuote[] {
  return mockBase.map((item) => {
    // Deterministic-ish drift in the +/-2% range.
    const drift = (Math.sin(Date.now() / 9000 + item.id) + Math.random() * 0.4) * 0.02;
    const price = Number((item.prevClose * (1 + drift)).toFixed(2));
    const changeAmount = Number((price - item.prevClose).toFixed(2));
    const changePct = Number(((changeAmount / item.prevClose) * 100).toFixed(2));
    return {
      stockCode: item.stockCode,
      market: item.market,
      stockName: item.stockName,
      price,
      prevClose: item.prevClose,
      open: item.prevClose,
      high: Math.max(price, item.prevClose),
      low: Math.min(price, item.prevClose),
      changeAmount,
      changePct,
      volume: 12345,
      turnover: 205000,
      timestamp: new Date().toISOString(),
      isSuspended: false,
    };
  });
}

export async function listWatch(): Promise<WatchStock[]> {
  if (!isNative) return mockWatch();
  return invoke<WatchStock[]>("list_watch_stocks");
}

export async function fetchQuotes(manual = false): Promise<StockQuote[]> {
  if (!isNative) return mockQuotes();
  return invoke<StockQuote[]>("get_stock_quotes", { manual });
}

export async function fetchMarketPhase(): Promise<MarketPhaseInfo> {
  if (!isNative) return { phase: "Morning", isPolling: true };
  return invoke<MarketPhaseInfo>("get_market_phase");
}

function mockSourceReport(): QuoteSourceReport {
  return {
    lastUsed: "tencent",
    lastUsedName: "腾讯",
    totalRequests: 3,
    openCircuitSkips: 0,
    sources: [
      {
        source: "tencent",
        displayName: "腾讯",
        requests: 3,
        successes: 3,
        failures: 0,
        consecutiveFailures: 0,
        blockedSkips: 0,
        blockedSecondsRemaining: 0,
        lastError: null,
      },
      {
        source: "sina",
        displayName: "新浪",
        requests: 0,
        successes: 0,
        failures: 0,
        consecutiveFailures: 0,
        blockedSkips: 0,
        blockedSecondsRemaining: 0,
        lastError: null,
      },
    ],
  };
}

/**
 * Request counters and circuit-breaker state. Local IPC only — reading it never
 * touches the network, so the panel can pull it after every quote refresh.
 */
export async function fetchSourceReport(): Promise<QuoteSourceReport> {
  if (!isNative) return mockSourceReport();
  return invoke<QuoteSourceReport>("get_quote_source_report");
}

export async function addWatch(code: string): Promise<WatchStock> {
  if (!isNative) {
    const digits = code.replace(/\D/g, "").slice(-6);
    return {
      id: mockBase.length + 1,
      stockCode: digits,
      market: digits.startsWith("6") ? "sh" : "sz",
      stockName: digits,
      groupName: "默认",
      sortOrder: mockBase.length,
      createdAt: "",
      updatedAt: "",
    };
  }
  return invoke<WatchStock>("add_watch_stock", { code });
}

export async function removeWatch(id: number): Promise<number> {
  if (!isNative) return 1;
  return invoke<number>("remove_watch_stock", { id });
}

/** Persists a new watchlist order. `orderedIds` is the full list, top to bottom. */
export async function reorderWatch(orderedIds: number[]): Promise<void> {
  if (!isNative) return;
  await invoke<void>("reorder_watch_stocks", { orderedIds });
}

export async function importWatchFile(): Promise<ImportResult | null> {
  if (!isNative) {
    return { added: 2, skipped: 1, invalid: 0, rows: mockWatch().slice(0, 2) };
  }
  const selected = await open({
    multiple: false,
    filters: [{ name: "文本/CSV", extensions: ["txt", "csv"] }],
  });
  if (typeof selected !== "string") return null;
  return invoke<ImportResult>("import_watch_stocks", { path: selected });
}

export async function fetchStockTrends(manual=false):Promise<import("./types").IntradayTrend[]>{
  if(!isNative)return [];
  return invoke("get_stock_trends",{manual});
}
