// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import RefreshLog from "./RefreshLog";
import { appendRefreshLog, clearRefreshLogs } from "./refreshLogStore";

it("opens the app log, exports JSON, closes on Escape and restores keyboard focus", async () => {
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
  clearRefreshLogs();
  appendRefreshLog({module: "codex", trigger: "manual", result: "error", durationMs: 100, message: "usage request timed out"});
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const createUrl = vi.fn((_blob: Blob) => "blob:refresh-log");
  const oldCreate = URL.createObjectURL, oldRevoke = URL.revokeObjectURL;
  URL.createObjectURL = createUrl; URL.revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    await act(async () => root.render(<RefreshLog module="codex" language="zh" />));
    const trigger = host.querySelector<HTMLButtonElement>('[aria-label="刷新日志"]')!;
    await act(async () => trigger.click());
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain("usage request timed out");
    expect(document.activeElement).toBe(dialog.querySelector("button"));
    const exportButton = Array.from(dialog.querySelectorAll("button")).find(button => button.textContent === "导出 JSON")!;
    await act(async () => exportButton.click());
    expect(createUrl).toHaveBeenCalledOnce(); expect(click).toHaveBeenCalledOnce();
    const exported = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject;
      reader.readAsText(createUrl.mock.calls[0][0]);
    });
    expect(JSON.parse(exported)).toMatchObject({schemaVersion: 1, module: "codex", entries: [{message: "usage request timed out", trigger: "manual", result: "error"}]});
    const entries = dialog.querySelector<HTMLOListElement>("ol")!;
    entries.focus();
    const tab = new KeyboardEvent("keydown", {key: "Tab", bubbles: true, cancelable: true});
    await act(async () => entries.dispatchEvent(tab));
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector("button"));
    await act(async () => dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount()); host.remove(); click.mockRestore();
    URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke;
  }
});
