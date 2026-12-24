/** Explicit timezone avoids ambiguous expiry dates on non-China desktops. */
export function formatReset(iso: string | null | undefined, language: "zh" | "en", includeTimezone = true): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "—";
  return new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : "en-GB", {
    timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(iso)) + (includeTimezone ? (language === "zh" ? " 北京时间" : " UTC+8") : "");
}
