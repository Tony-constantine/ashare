import { useEffect, useState } from "react";
import QuotaBar from "../../shared/QuotaBar";
import { bandFor } from "../../shared/quotaPalette";
import { useCountUp } from "../../shared/useCountUp";
import { useRefreshPulse } from "../../shared/useRefreshPulse";
import RefreshLog from "../../shared/RefreshLog";
import { RefreshCw } from "../../shared/Icons";
import { useGlobal } from "../../app/GlobalContext";
import { formatReset } from "./formatReset";
import { codexCopy } from "./copy";
import { useCodex } from "./CodexContext";
import type { CodexUsageSnapshot, HealthState } from "./types";
import {
  availableWindows,
  formatCreditBalance,
  quotaLabel,
} from "./utils";

function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${Math.round(value)}`;
}

// HealthState -> copy key. "unknown" has no label and is filtered out before
// lookup, so it is absent here on purpose.
const HEALTH_COPY_KEY = {
  healthy: "healthHealthy",
  warning: "healthWarning",
  critical: "healthCritical",
  exhausted: "healthExhausted",
} as const;

function resetLabel(
  iso: string | null | undefined,
  language: "zh" | "en",
  now: number,
  t: ReturnType<typeof getCopy>,
): string {
  if (!iso) return t.resetUnknown;
  const delta = new Date(iso).getTime() - now;
  if (!Number.isFinite(delta)) return t.resetUnknown;
  if (delta <= 0) return t.resetNow;
  const minutes = Math.ceil(delta / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (language === "zh") {
    const duration = `${days ? `${days} 天 ` : ""}${hours ? `${hours} 小时 ` : ""}${mins} 分钟`;
    return `${duration}${t.resetIn}`;
  }
  const duration = `${days ? `${days}d ` : ""}${hours ? `${hours}h ` : ""}${mins}m`.trim();
  return `resets in ${duration}`;
}

function weeklyDate(iso: string | null | undefined, language: "zh" | "en"): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-US", {
    month: "numeric",
    day: "numeric",
  }).format(date);
}

function getCopy(language: "zh" | "en") {
  return codexCopy[language];
}

export default function CodexPanel() {
  const { language } = useGlobal();
  const { snapshot, refreshing, refreshFailed, refreshError, refresh } = useCodex();
  const t = getCopy(language);
  const [now, setNow] = useState(Date.now());
  const [creditOpen, setCreditOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!creditOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Element && !event.target.closest(".credit-row")) {
        setCreditOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [creditOpen]);

  const windows = snapshot?.authenticated ? availableWindows(snapshot) : [];
  const displayed = windows[0] ?? null;
  const secondary = windows[1] ?? null;
  const remaining = displayed?.window.remainingPercent;
  // Single source of truth: normalizeSnapshot already derived this from the same
  // thresholds as the Rust provider, so the panel must not recompute it.
  const health: HealthState = displayed?.window.health ?? "unknown";
  const activity: CodexUsageSnapshot["consumptionState"] =
    snapshot?.isCached || refreshFailed || !displayed
      ? "unknown"
      : snapshot?.consumptionState ?? "unknown";
  const displayedLabel = displayed ? quotaLabel(displayed, language) : t.unavailable;

  const secondaryRemaining = secondary?.window.remainingPercent;
  const shownRemaining = useCountUp(remaining ?? 0);
  const shownSecondary = useCountUp(secondaryRemaining ?? 0);
  const pulse = useRefreshPulse("codex");
  const band = remaining == null ? "unknown" : bandFor(remaining).id;
  const credits = snapshot?.authenticated ? snapshot.availableResets : null;
  const resetCredits = snapshot?.authenticated ? snapshot.resetCredits : null;
  // A failed attempt never advances this provider timestamp. Keep freshness
  // distinct from quota health and from the local reset countdown clock.
  const successfulAt = snapshot?.lastSuccessfulFetchAt;
  const successfulUpdate = successfulAt && Number.isFinite(Date.parse(successfulAt))
    ? (language === "zh" ? "最近成功更新：" : "Last successful update: ") + formatReset(successfulAt, language)
    : (language === "zh" ? "尚无成功更新" : "No successful update yet");
  const updateStatus = [
    refreshFailed ? (language === "zh" ? "刷新失败，保留上次结果" : "Refresh failed; previous result retained") : null,
    successfulUpdate,
    snapshot?.isCached ? (language === "zh" ? "缓存" : "cached") : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="codex-body" data-band={band}>
      <div className="quota-heading">
        <p className="subtitle">{displayedLabel}</p>
        <span
          className={`activity-label activity-${activity}`}
          title={`${activity} · ${snapshot?.isCached ? "cached" : "live"}`}
        >
          <i />
          {snapshot?.isCached ? t.cached : t[activity]}
        </span>
      </div>

      <section className={`primary-metric ${pulse ? "is-refresh-pulse" : ""}`} data-health={health} data-band={band} aria-label={`${displayedLabel}: ${percent(remaining)}${remaining == null ? "" : "%"}`}>
        <strong aria-hidden="true">{remaining == null ? "—" : percent(shownRemaining)}</strong>
        {remaining !== null && remaining !== undefined && <small>%</small>}
      </section>
      <div className="progress-row" data-health={health} data-band={band}>
        <div
          className="progress-track"
        >
          <QuotaBar percent={remaining ?? null} label={displayedLabel} pulse={pulse}/>
        </div>
        {health !== "unknown" && (
          <span className={`health-label health-${health}`}>
            {t[HEALTH_COPY_KEY[health]]}
          </span>
        )}
      </div>
      <p className="reset-time">
        {refreshFailed
          ? t.refreshFailed
          : snapshot?.authenticated === false
            ? t.signIn
            : !snapshot && refreshing
              ? t.loading
              : displayed
                ? resetLabel(displayed.window.resetsAt, language, now, t)
                : t.quotaUnavailableNotice}
      </p>

      <p className="exact-reset">
        {language === "zh" ? "周额度重置：" : "Weekly reset: "}
        {formatReset(windows.find(item => item.kind === "weekly")?.window.resetsAt, language)}
      </p>
      <div className="balance-row" title={t.creditBalance}>
        <span>{t.creditBalance}</span>
        <RefreshLog module="codex" language={language}/>
        <strong>
          {formatCreditBalance(snapshot?.authenticated ? snapshot.creditBalance : null, language)}
        </strong>
      </div>

      <p className="codex-update-status" title={[updateStatus, refreshError].filter(Boolean).join(" · ")} aria-label={[updateStatus, refreshError].filter(Boolean).join(" · ")}
        style={{fontSize:11,lineHeight:"16px",height:16,minHeight:16,margin:"6px 0 0",flexShrink:0,
          color:refreshFailed?"var(--warn)":"var(--ink-soft)",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>
        {updateStatus}
      </p>

      <footer className="card-footer">
        {secondary ? (
          <div className="weekly-metric">
            <p>{quotaLabel(secondary, language)}</p>
            <div className="weekly-value">
              <strong data-health={secondary.window.health} data-band={secondaryRemaining == null ? "unknown" : bandFor(secondaryRemaining).id} aria-label={`${percent(secondaryRemaining)}%`}>
                <span aria-hidden="true">{secondaryRemaining == null ? "—" : percent(shownSecondary)}</span>
                <small>%</small>
              </strong>
              {secondary.window.resetsAt && (
                <span className="metric-date" title={resetLabel(secondary.window.resetsAt, language, now, t)}>
                  {t.until} {formatReset(secondary.window.resetsAt, language)}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="weekly-metric">
            <p>{t.nextReset}</p>
            <div className="reset-date">
              {displayed?.window.resetsAt && Number.isFinite(Date.parse(displayed.window.resetsAt)) ? (
                <>
                  <strong>{weeklyDate(displayed.window.resetsAt, language)}</strong>
                  <span className="metric-date">
                    {new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-GB", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hourCycle: "h23",
                    }).format(new Date(displayed.window.resetsAt))}
                  </span>
                </>
              ) : (
                <span className="metric-date">{t.resetUnknown}</span>
              )}
            </div>
          </div>
        )}
        <div className="credit-metric">
          <p>{t.resetOpportunity}</p>
          <div className="credit-row">
            <strong>{credits ?? "—"}</strong>
            <button
              aria-expanded={creditOpen}
              aria-controls="credit-details"
              onClick={() => setCreditOpen((open) => !open)}
            >
              {language === "zh" ? "查看" : "View"}
            </button>
            {creditOpen && (
              <aside id="credit-details" className="credit-popover" aria-label={t.resetOpportunity}>
                {credits === 0 ? (
                  t.noCredits
                ) : resetCredits?.length ? (
                  <>
                    <div className="credit-details-heading">
                      {t.creditExpiry}
                      <span>{t.cached}</span>
                    </div>
                    <ol className="credit-expirations">
                      {resetCredits.map((credit, index) => (
                        <li key={`${credit.expiresAt}-${index}`}>
                          <span className="credit-index">{index + 1}</span>
                          <div>
                            {credit.expiresAt ? (
                              <time dateTime={credit.expiresAt}>
                                {new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-GB", {
                                  year: "numeric",
                                  month: "2-digit",
                                  day: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  hourCycle: "h23",
                                }).format(new Date(credit.expiresAt))}
                              </time>
                            ) : (
                              t.creditExpiryUnknown
                            )}
                            {credit.expiresAt && Date.parse(credit.expiresAt) <= now && (
                              <span className="credit-expired">{t.creditExpired}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                    {credits !== null && resetCredits.length < credits && (
                      <p className="credit-details-note">{t.creditPartial}</p>
                    )}
                  </>
                ) : (
                  t.creditUnavailable
                )}
              </aside>
            )}
          </div>
        </div>
        <button
          className={`provider-mark ${refreshing ? "refreshing" : ""}`}
          onClick={() => void refresh()}
          title={language === "zh" ? "刷新额度" : "Refresh usage"}
          disabled={refreshing}
        >
          <RefreshCw />
        </button>
      </footer>
    </div>
  );
}
