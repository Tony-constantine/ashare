import { useEffect, useState } from "react";
import { resetCountdown } from "./resetCountdown";
import { Gauge } from "../../shared/Icons";
import {EXPANDED_SIZE} from "../../app/dimensions";
import type { AppModule, OrbMetric } from "../../app/registry";
import { useGlobal } from "../../app/GlobalContext";
import CodexPanel from "./CodexPanel";
import { CodexProvider, useCodex } from "./CodexContext";
import { formatReset } from "./formatReset";
import { availableWindows } from "./utils";

function useCodexOrbMetric(): OrbMetric | null {
  const { language } = useGlobal();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const { snapshot, refreshFailed, refreshing } = useCodex();
  const successfulAt = snapshot?.lastSuccessfulFetchAt ? Date.parse(snapshot.lastSuccessfulFetchAt) : NaN;
  const windows = snapshot?.authenticated ? availableWindows(snapshot) : [];
  const five = windows.find(item => item.kind === "fiveHour");
  const weekly = windows.find(item => item.kind === "weekly");
  const zh = language === "zh";
  const percent = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)}%`;
  return {
    value: "", tier: "blue", label: zh ? "Codex 额度，悬停展开" : "Codex quota, hover to expand",
    dataStatus: {
      refreshing,
      error: refreshFailed ? (zh ? "额度刷新失败，显示上次有效数据" : "Quota refresh failed; showing previous data") : null,
      isCached: snapshot?.isCached ?? false,
      lastUpdated: Number.isFinite(successfulAt) ? successfulAt : null,
    },
    heading: `Codex${snapshot?.isCached || refreshFailed ? (zh ? " · 缓存" : " · cached") : ""}`,
    ring: { percent: five?.window.remainingPercent ?? null, health: five?.window.health ?? "unknown", label: resetCountdown(five?.window.resetsAt, now, language) },
    rows: [
      { name: zh ? "一周剩余" : "Weekly left", value: percent(weekly?.window.remainingPercent), health: weekly?.window.health ?? "unknown" },
    ],
    reset: {
      label: zh ? "周重置" : "Resets",
      at: formatReset(weekly?.window.resetsAt, language, false),
      timezone: zh ? "北京时间" : "UTC+8",
    },
  };
}

export const codexModule: AppModule = {
  id: "codex",
  displayName: (language) => (language === "zh" ? "Codex 额度" : "Codex Quota"),
  icon: Gauge,
  cardSize: EXPANDED_SIZE,
  Provider: CodexProvider,
  Panel: CodexPanel,
  useOrbMetric: useCodexOrbMetric,
};
