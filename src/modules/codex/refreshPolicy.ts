const NIGHT_UNLOCK_KEY = "ashare-codex:night-unlock:v1";
export function nightDate(now = Date.now()): string | null {
  const china = new Date(now + 8 * 3_600_000);
  return china.getUTCHours() < 8 ? china.toISOString().slice(0, 10) : null;
}
export function canAutoRefresh(now = Date.now()): boolean {
  const night = nightDate(now);
  if (!night) return true;
  try { return localStorage.getItem(NIGHT_UNLOCK_KEY) === night; } catch { return false; }
}
export function unlockTonight(now = Date.now()): void {
  const night = nightDate(now);
  if (night) {
    try { localStorage.setItem(NIGHT_UNLOCK_KEY, night); } catch { /* Manual refresh still works. */ }
  }
}
