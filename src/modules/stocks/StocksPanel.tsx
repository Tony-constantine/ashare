import {dailyChange,signed,stockChart,stockTone} from "./presentation";
import Sparkline from "../../shared/Sparkline";
import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, Trash, Upload } from "../../shared/Icons";
import { useGlobal } from "../../app/GlobalContext";
import { useStocks } from "./StocksContext";
import { useStockReorder } from "./useStockReorder";
import type { StockQuote } from "./types";
import { useCountUp } from "../../shared/useCountUp";
import { useRefreshPulse } from "../../shared/useRefreshPulse";
import RefreshLog from "../../shared/RefreshLog";
import "./stockMotion.css";

/** Import/add feedback disappears on its own; errors stay until resolved. */
const NOTICE_DISMISS_MS = 6_000;

/** Keep the actual quote available to assistive technology while digits animate. */
function StockNumbers({ quote, language }: { quote?: StockQuote; language: "zh" | "en" }) {
  const change = dailyChange(quote);
  const price = quote && Number.isFinite(quote.price) ? quote.price : null;
  const shownPrice = useCountUp(price ?? 0);
  const shownAmount = useCountUp(change?.amount ?? 0);
  const shownPercent = useCountUp(change?.pct ?? 0);
  const actualPrice = price === null ? "—" : price.toFixed(2);
  const actualAmount = change ? signed(change.amount) : "—";
  const actualPercent = change ? `${signed(change.pct)}%` : "—";
  return <>
    <span className="col-price" title={actualPrice}>
      <span aria-hidden="true">{price === null ? "—" : shownPrice.toFixed(2)}</span>
      <span className="stock-number-a11y">{actualPrice}</span>
    </span>
    <span className="col-change" title={language === "zh" ? "相对昨收的涨跌额（元）" : "Change from previous close (CNY)"}>
      <span aria-hidden="true">{change ? signed(shownAmount) : "—"}</span>
      <span className="stock-number-a11y">{actualAmount}</span>
    </span>
    <span className="col-pct" title={actualPercent}>
      <span className="stock-pct-pill" aria-hidden="true">{change ? `${signed(shownPercent)}%` : "—"}</span>
      <span className="stock-number-a11y">{actualPercent}</span>
    </span>
  </>;
}

export default function StocksPanel() {
  const { language } = useGlobal();
  const pulsing = useRefreshPulse("stocks");
  const {
    history,
    trends={},
    watch,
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
    manualRefresh,
  } = useStocks();
  const [codeInput, setCodeInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { dragId, beginReorder } = useStockReorder(watch, reorderStocks);

  const quoteMap = useMemo(() => {
    const map = new Map<string, StockQuote>();
    for (const quote of quotes) {
      map.set(`${quote.market}${quote.stockCode}`, quote);
    }
    return map;
  }, [quotes]);

  // The exchange's own stamp, not the local fetch time. During a lunch break or
  // a slow source this is what actually reveals how old the numbers are.
  const dataTime = useMemo(() => {
    let latest = "";
    for (const quote of quotes) {
      if (quote.timestamp && quote.timestamp > latest) latest = quote.timestamp;
    }
    if (!latest) return null;
    // Normalized upstream to "YYYY-MM-DD HH:MM:SS".
    return latest.length >= 19 ? (phase?.isPolling ? latest.slice(11, 19) : latest.slice(5, 16)) : latest;
  }, [quotes, phase?.isPolling]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Request accounting, surfaced on hover so the numbers are available without
  // spending any of the card's 320px on them.
  const sourceTooltip = useMemo(() => {
    if (!sourceReport) return undefined;
    const lines = sourceReport.sources.map((source) => {
      const parts = [
        `${source.displayName}：请求 ${source.requests} · 成功 ${source.successes} · 失败 ${source.failures}`,
      ];
      if (source.consecutiveFailures > 0) {
        parts.push(`连续失败 ${source.consecutiveFailures} 次`);
      }
      if (source.blockedSecondsRemaining > 0) {
        parts.push(`退避中，剩余 ${source.blockedSecondsRemaining} 秒`);
      }
      if (source.blockedSkips > 0) {
        parts.push(`已跳过 ${source.blockedSkips} 轮`);
      }
      if (source.lastError) {
        parts.push(`最近错误：${source.lastError}`);
      }
      return parts.join(" · ");
    });
    lines.push(
      language === "zh"
        ? `报价合计 ${sourceReport.totalRequests} 次请求 · 全源退避 ${sourceReport.openCircuitSkips} 轮`
        : `Quote total ${sourceReport.totalRequests} requests · all-source backoff ${sourceReport.openCircuitSkips}`,
    );
    lines.push(language==="zh"?"分时独立更新：每股最多每60秒一次；休市仅手动联网":"Minute history: per-symbol 60s cache; manual only when closed");
    return lines.join("\n");
  }, [sourceReport, language]);

  const handleAdd = async () => {
    if (!codeInput.trim()) return;
    setSubmitting(true);
    try {
      await addStock(codeInput);
      setCodeInput("");
      setNotice(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleImport = async () => {
    try {
      const result = await importFile();
      if (result) {
        setNotice(
          language === "zh"
            ? `导入 ${result.added} 只 · 跳过 ${result.skipped} 只 · 无效 ${result.invalid} 只`
            : `Added ${result.added} · skipped ${result.skipped} · invalid ${result.invalid}`,
        );
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

  const phaseText = phase
    ? phase.isPolling
      ? language === "zh" ? "交易中" : "Open"
      : language === "zh" ? "休市·上次行情" : "Closed · last quotes"
    : "";
  const fetchTime = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString(
        language === "zh" ? "zh-CN" : "en-US",
        { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" },
      )
    : null;

  return (
    <div className={`stocks-body ${pulsing ? "is-refresh-pulse" : ""}`}>
      <div className="stock-toolbar" data-no-window-drag>
        <input
          className="stock-input"
          value={codeInput}
          placeholder={language === "zh" ? "输入6位代码" : "6-digit code"}
          onChange={(event) => setCodeInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void handleAdd();
          }}
          inputMode="numeric"
        />
        <button
          className="stock-icon-btn"
          onClick={() => void handleAdd()}
          disabled={submitting}
          title={language === "zh" ? "添加" : "Add"}
        >
          <Plus />
        </button>
        <button
          className="stock-icon-btn"
          onClick={() => void handleImport()}
          title={language === "zh" ? "导入文件" : "Import file"}
        >
          <Upload />
        </button>
      </div>

      <div className="stock-list-header">
        <span className="col-name">{language === "zh" ? "名称/代码" : "Name/Code"}</span>
        <span className="col-price">{language === "zh" ? "现价" : "Price"}</span>
        <span className="col-change">{language === "zh" ? "涨跌额" : "Chg"}</span>
        <span className="col-pct">{language === "zh" ? "涨跌幅" : "Chg%"}</span>
      </div>

      <div className="trend-caption">{language==="zh"?"当日分时 09:30–15:00 · 虚线为昨收":"Intraday 09:30–15:00 · dashed: previous close"}</div>
      <div className={dragId === null ? "stock-list" : "stock-list is-reordering"} data-no-window-drag>
        {loading && watch.length === 0 ? (
          <div className="stock-empty">
            {language === "zh" ? "加载中…" : "Loading…"}
          </div>
        ) : watch.length === 0 ? (
          <div className="stock-empty">
            {language === "zh" ? "暂无自选股，请添加或导入" : "No watchlist yet"}
          </div>
        ) : (
          watch.map((item, index) => {
            const quote = quoteMap.get(`${item.market}${item.stockCode}`);
            const change=dailyChange(quote);
            const tone=stockTone(change?.pct??null);
            const chart=stockChart(quote,trends[item.market+item.stockCode],history[item.market+item.stockCode]);
            const classes = [
              "stock-row",
              `is-${change?.tier??"flat"}`,
              dragId === item.id ? "is-dragging" : "",
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <div
                key={item.market+item.stockCode}
                className={classes}
                data-change-intensity={tone.intensity}
                style={{ ...tone.style, animationDelay: `${Math.min(index, 8) * 55}ms` }}
                title={language === "zh" ? "拖动排序" : "Drag to reorder"}
                onPointerDown={event => beginReorder(event, index)}
              >
                <div className="col-name">
                  <strong>{quote?.stockName || item.stockName}</strong>
                  <span className="row-trend" title={chart.sourceLabel}>
                    <Sparkline {...chart} label={quote?.stockName||item.stockName} />
                  </span>
                  <small>
                    {item.market}
                    {item.stockCode}
                  </small>
                </div>
                <StockNumbers quote={quote} language={language} />
                <button
                  className="row-remove"
                  onClick={() => void removeStock(item.id)}
                  title={language === "zh" ? "删除" : "Remove"}
                >
                  <Trash />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="stock-footer">
        <span className={`phase-dot ${phase?.isPolling ? "live" : "closed"}`} />
        <span className="footer-phase">{phaseText}</span>
        {sourceReport?.lastUsedName && (
          <span
            className="footer-source"
            title={sourceTooltip}
            aria-label={
              language === "zh"
                ? `数据源：${sourceReport.lastUsedName}`
                : `Source: ${sourceReport.lastUsedName}`
            }
          >
            {sourceReport.lastUsedName}
          </span>
        )}
        <span
          className="footer-time"
          title={
            fetchTime
              ? language === "zh"
                ? `行情时间 ${dataTime ?? fetchTime}`
                : `Quote time ${dataTime ?? fetchTime}`
              : undefined
          }
        >
          {dataTime ?? fetchTime ?? "—"}
        </span>
        <RefreshLog module="stocks" language={language} />
        <button
          data-no-window-drag
          className={`stock-refresh ${refreshing ? "refreshing" : ""}`}
          onClick={() => void manualRefresh()}
          disabled={refreshing}
          title={
            language === "zh"
              ? !phase?.isPolling
                ? "休市期间仅此按钮会联网刷新（3秒内重复点击忽略）"
                : refreshing
                ? "刷新中…"
                : "刷新（3 秒内重复点击会被忽略）"
              : !phase?.isPolling
                ? "Fetch latest quotes manually (automatic polling paused)"
                : refreshing
                ? "Refreshing…"
                : "Refresh (repeat clicks within 3s are ignored)"
          }
        >
          <RefreshCw />
        </button>
      </div>

      {/* Separate slots: a background polling error must not swallow the result
          of an import the user just performed. */}
      {!phase?.isPolling && !loading && quotes.length === 0 && <div className="stock-message stock-notice">{language === "zh" ? "暂无已保存行情，可点击刷新获取" : "No saved quotes; use Refresh to fetch"}</div>}
      {notice && <div className="stock-message stock-notice">{notice}</div>}
      {error && <div className="stock-message stock-error">{error}</div>}
    </div>
  );
}
