import type { CSSProperties } from "react";
import type { OrbMetric } from "./registry";
import QuotaRing from "../shared/QuotaRing";
import AnimatedValue from "../shared/AnimatedValue";
import { bandFor } from "../shared/quotaPalette";
import { useRefreshPulse } from "../shared/useRefreshPulse";
import { stockTone } from "../modules/stocks/presentation";
import "./dockedMetric.css";

function statusInfo(metric: OrbMetric | null, zh: boolean) {
  const data = metric?.dataStatus;
  const state = data?.refreshing ? "refreshing" : data?.error ? "error" : data?.isCached ? "cached"
    : data?.lastUpdated != null && Number.isFinite(data.lastUpdated) ? "updated" : "waiting";
  const labels = zh ? {refreshing:"更新中",error:"刷新失败",cached:"缓存",updated:"已更新",waiting:"等待数据"}
    : {refreshing:"Refreshing",error:"Refresh failed",cached:"Cached",updated:"Updated",waiting:"Waiting"};
  const stamp = data?.lastUpdated;
  const at = stamp != null && Number.isFinite(stamp) ? new Intl.DateTimeFormat(zh ? "zh-CN" : "en-GB", {
    timeZone:"Asia/Shanghai",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false,
  }).format(stamp) : null;
  const updated = at ? (zh ? "上次更新：" : "Last update: ") + at + (zh ? " 北京时间" : " UTC+8") : (zh ? "暂无成功更新时间" : "No successful update yet");
  const market = data?.marketState ? (zh ? "，市场状态：" : ", market: ") + data.marketState : "";
  return {state,short:labels[state],description:labels[state] + (data?.error ? "：" + data.error : "") + "，" + updated + market};
}
/** Content only: the enclosing orb owns hover, click, keyboard and drag. */
export default function DockedMetric({ metric, moduleId }: { metric: OrbMetric | null; moduleId: string }) {
  const pulse = useRefreshPulse(moduleId as "codex" | "stocks");
  const zh = !metric?.label || /[\u3400-\u9fff]/.test(metric.label);
  const info = statusInfo(metric, zh);
  const statusSuffix = metric?.dataStatus ? "，" + info.description : "";
  if (moduleId === "stocks") {
    const stock = metric?.rows?.[0];
    if (!stock) {
      const label = (zh ? "暂无自选行情，悬停展开" : "No watchlist quotes, hover to expand") + statusSuffix;
      return <span className="dock-mini-empty" role="img" aria-label={label} title={label}>
        <span>{zh ? "暂无" : "No"}</span><span>{zh ? "行情" : "stocks"}</span>
      </span>;
    }
    const tone = stockTone(stock.changePct ?? null);
    const direction = stock.changePct === undefined ? (stock.tier === "up" || stock.tier === "down" ? stock.tier : "flat") : tone.direction;
    const change = stock.change || "—";
    const label = stock.name + "，" + stock.value + "，" + change + statusSuffix;
    return <span key={stock.key ?? stock.name} className={`dock-mini-stock ${pulse ? "is-refresh-pulse" : ""}`} role="img" aria-label={label} title={label}
      style={stock.changePct === undefined ? undefined : tone.style as CSSProperties} data-change-intensity={tone.intensity}>
      <span className="dock-mini-stock-name">{stock.name}</span>
      <span className={"dock-mini-stock-values dock-mini-" + direction}>
        <strong><AnimatedValue text={stock.value}/></strong><span className="dock-mini-change-pill"><AnimatedValue text={change}/></span>
      </span>
    </span>;
  }

  const rawPercent = metric?.ring?.percent;
  const percent = rawPercent == null || !Number.isFinite(rawPercent) ? null : Math.max(0, Math.min(100, rawPercent));
  const value = percent == null ? "—" : String(Math.round(percent));
  const weeklyMetric = metric?.rows?.[0];
  const weekly = weeklyMetric?.value ?? "—";
  const weeklyPercent = /^\d+(?:\.\d+)?%$/.test(weekly.trim()) ? Number.parseFloat(weekly) : null;
  const weeklyBand = weeklyPercent == null || weeklyPercent > 100 ? "unknown" : bandFor(weeklyPercent).id;
  const reset = metric?.ring?.label || (zh ? "等待数据" : "Waiting");
  const weeklyReset = metric?.reset ? "，" + metric.reset.label + " " + metric.reset.at + " " + metric.reset.timezone : "";
  const label = (zh ? "5 小时剩余 " : "5-hour remaining ") + value + (percent == null ? "" : "%")
    + (zh ? "，一周剩余 " : ", weekly remaining ") + weekly + "，" + reset + weeklyReset;
  return <span className="dock-mini-quota" aria-label={label + statusSuffix} title={label + statusSuffix}>
    <QuotaRing percent={percent} size={52} strokeWidth={3.64} variant="orb" pulse={pulse}>
      <span className="dock-mini-week" data-band={weeklyBand}><span className="dock-mini-week-copy">{zh ? "周" : "W "}<AnimatedValue text={weekly}/></span></span>
    </QuotaRing>
  </span>;
}
