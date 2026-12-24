import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { clearRefreshLogs, getRefreshLogs, subscribeRefreshLogs, type RefreshModule, type RefreshResult, type RefreshTrigger } from "./refreshLogStore";
import "./refreshLog.css";

export default function RefreshLog({ module, language }: { module: RefreshModule; language: "zh" | "en" }) {
  const zh = language === "zh";
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState(() => getRefreshLogs(module));
  const [exportError, setExportError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const id = useId();
  const title = zh ? "刷新日志" : "Refresh log";
  useEffect(() => {
    setEntries(getRefreshLogs(module));
    return subscribeRefreshLogs(() => setEntries(getRefreshLogs(module)));
  }, [module]);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => { trigger.current?.focus(); };
  }, [open]);

  const download = () => {
    try {
      const blob = new Blob([JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), module, entries: getRefreshLogs(module) }, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const chinaDate = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date());
      link.download = `${module}-刷新日志-${chinaDate}.json`;
      document.body.append(link);
      link.click(); link.remove();
      const revoke = URL.revokeObjectURL.bind(URL);
      window.setTimeout(() => revoke(url), 1000);
      setExportError("");
    } catch { setExportError(zh ? "导出失败，请重试" : "Export failed; try again"); }
  };
  const keydown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); setOpen(false); }
    if (event.key !== "Tab") return;
    const buttons = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]') ?? []);
    if (buttons.length === 0) return;
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  const resultLabels: Record<RefreshResult, string> = zh
    ? { success: "成功", error: "失败", cached: "缓存", skipped: "跳过" }
    : { success: "Success", error: "Failed", cached: "Cached", skipped: "Skipped" };
  const triggerLabels: Record<RefreshTrigger, string> = zh
    ? { startup: "启动", manual: "手动", hover: "悬停/交互", visible: "返回窗口", timer: "定时", watchlist: "自选变更" }
    : { startup: "Startup", manual: "Manual", hover: "Hover / interaction", visible: "Visible", timer: "Timer", watchlist: "Watchlist" };

  return <span className="refresh-log" data-no-window-drag>
    <button ref={trigger} className="refresh-log-trigger" type="button" title={title} aria-label={title}
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>≡</button>
    {open && <section ref={panel} id={id} className="refresh-log-panel" role="dialog" aria-modal="true" aria-label={title} onKeyDown={keydown}>
      <header><strong>{title}</strong><span>{entries.length}/200</span><button type="button" onClick={() => setOpen(false)} aria-label={zh ? "关闭日志" : "Close log"}>×</button></header>
      <div className="refresh-log-actions"><button type="button" onClick={download}>{zh ? "导出 JSON" : "Export JSON"}</button>
        <button type="button" onClick={() => clearRefreshLogs(module)}>{zh ? "清空" : "Clear"}</button></div>
      <p className="refresh-log-note">{zh ? "仅本机保存最近 200 条，错误信息已脱敏。" : "Last 200 entries saved locally; sensitive details redacted."}</p>
      {exportError && <p role="alert">{exportError}</p>}
      <ol className="refresh-log-entries" tabIndex={0} aria-label={zh ? "刷新记录" : "Refresh entries"}>
        {entries.slice().reverse().map(entry => <li key={entry.id} data-result={entry.result}>
          <div><time dateTime={entry.at}>{new Date(entry.at).toLocaleString(zh ? "zh-CN" : "en-GB", { timeZone: "Asia/Shanghai", hour12: false })}</time><b>{resultLabels[entry.result]}</b></div>
          <small>{triggerLabels[entry.trigger] ?? entry.trigger} · {entry.durationMs}ms</small><p>{entry.message}</p>
          {entry.details && <dl>{Object.entries(entry.details).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value ?? "—")}</dd></div>)}</dl>}
        </li>)}
        {!entries.length && <li>{zh ? "暂无刷新记录。" : "No refresh entries yet."}</li>}
      </ol>
    </section>}
  </span>;
}
