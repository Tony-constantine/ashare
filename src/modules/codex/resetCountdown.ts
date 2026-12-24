/** Hours:minutes until the actual 5-hour quota reset, not until our next poll. */
export function resetCountdown(iso: string | null | undefined, now: number, language: "zh" | "en"): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return language === "zh" ? "重置时间未知" : "Reset unknown";
  const delta = Date.parse(iso) - now;
  if (delta <= 0) return language === "zh" ? "等待重置" : "Reset pending";
  const minutes = Math.ceil(delta / 60_000);
  const time = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
  return language === "zh" ? `${time} 后重置` : `Reset in ${time}`;
}
