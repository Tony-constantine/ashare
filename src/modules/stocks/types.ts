export interface StockQuote {
  stockCode: string;
  market: string;
  stockName: string;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  changeAmount: number;
  changePct: number;
  volume: number;
  turnover: number;
  timestamp: string;
  isSuspended: boolean;
}

export interface WatchStock {
  id: number;
  stockCode: string;
  market: string;
  stockName: string;
  groupName: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface MarketPhaseInfo {
  phase: string;
  isPolling: boolean;
}

export interface ImportResult {
  added: number;
  skipped: number;
  invalid: number;
  rows: WatchStock[];
}

/** Per-endpoint request accounting and circuit-breaker state. */
export interface QuoteSourceStats {
  source: string;
  displayName: string;
  requests: number;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  /** Cycles skipped because this source was still in backoff. */
  blockedSkips: number;
  blockedSecondsRemaining: number;
  lastError: string | null;
}

export interface QuoteSourceReport {
  /** Endpoint that served the most recent successful batch, if any. */
  lastUsed: string | null;
  lastUsedName: string | null;
  totalRequests: number;
  /** Cycles where every source was in backoff, so nothing was requested. */
  openCircuitSkips: number;
  sources: QuoteSourceStats[];
}

export interface IntradayTrend {
  symbol:string;
  date:string;
  prevClose:number;
  points:import("../../shared/sparklineGeometry").PricePoint[];
}
