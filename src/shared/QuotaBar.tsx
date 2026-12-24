import { useId } from "react";
import { QUOTA_BANDS, TRACK_COLOR } from "./quotaPalette";
import { useQuotaLayers } from "./useQuotaLayers";

/** The detail panel keeps its existing seven-pixel track and layout. */
export default function QuotaBar({ percent, label, pulse = false }: { percent: number | null; label?: string; pulse?: boolean }) {
  const id = "quota-bar-" + useId().replace(/:/g, "");
  const { valid, target, band, entered, layers } = useQuotaLayers(percent);
  return <svg className={`quota-bar-svg ${pulse ? "is-refresh-pulse" : ""}`} data-band={valid ? band.id : "unknown"}
    role="progressbar" aria-label={label || "Codex"} aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={valid ? target : undefined} aria-valuetext={valid ? undefined : "—"}
    viewBox="0 0 100 7" preserveAspectRatio="none">
    <defs>{QUOTA_BANDS.map((palette) => <linearGradient key={palette.id} id={`${id}-${palette.id}`}>
      {palette.stops.map(([stop, color]) => <stop key={stop} offset={stop} stopColor={color} />)}
    </linearGradient>)}</defs>
    <rect width="100" height="7" rx="3.5" fill={TRACK_COLOR} />
    {layers.bands.map((palette, layer) => <rect className="quota-bar-progress" key={layer}
      width="100" height="7" rx="3.5" fill={`url(#${id}-${palette.id})`}
      style={{ transform: `scaleX(${entered ? target / 100 : 0})` }} opacity={valid && layers.active === layer ? 1 : 0} />)}
  </svg>;
}
