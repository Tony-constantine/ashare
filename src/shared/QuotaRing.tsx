import { useId, type ReactNode } from "react";
import { QUOTA_BANDS, TRACK_COLOR } from "./quotaPalette";
import { useCountUp } from "./useCountUp";
import { useQuotaLayers } from "./useQuotaLayers";

interface QuotaRingProps {
  percent: number | null;
  size?: number;
  strokeWidth?: number;
  label?: string;
  children?: ReactNode;
  pulse?: boolean;
  variant?: "orb";
}

export default function QuotaRing({ percent, size = 100, strokeWidth = 7, label, children, pulse = false, variant }: QuotaRingProps) {
  const id = "quota-" + useId().replace(/:/g, "");
  const isOrb = variant === "orb";
  const isMini = size <= 40 || isOrb;
  const { valid, target, band, entered, layers } = useQuotaLayers(percent);
  const shown = useCountUp(entered ? target : 0);
  const radius = isOrb ? size * .42 : size / 2 - strokeWidth;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - (entered ? target : 0) / 100);
  const angle = (entered ? target : 0) * 3.6;
  const tooltip = `${label ? label + " · " : ""}${valid ? Math.round(target) + "%" : "—"}`;
  return <span className={`quota-ring ${isMini ? "quota-ring-mini" : ""} ${pulse ? "is-refresh-pulse" : ""}${isOrb ? " quota-ring-orb" : ""}`}
    data-variant={variant}
    data-band={valid ? band.id : "unknown"} data-critical={valid && target <= 25} data-tooltip={tooltip} title={tooltip}
    style={{ width: size, height: size }} role="progressbar" aria-label={label || "Codex"}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={valid ? target : undefined}
    aria-valuetext={valid ? undefined : "—"}>
    <svg className="quota-ring-svg" viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
      <defs>{QUOTA_BANDS.map((palette) => <linearGradient key={palette.id} id={`${id}-${palette.id}`}
        gradientUnits="userSpaceOnUse" x1={isOrb ? 0 : size / 2} y1={0} x2={isOrb ? size : size / 2} y2={size}>
        {palette.stops.map(([stop, color]) => <stop key={stop} offset={stop} stopColor={color} />)}
      </linearGradient>)}</defs>
      <circle className="ring-glow" cx={size / 2} cy={size / 2} r={radius} fill="none"
        stroke="#d32f2f" strokeWidth={strokeWidth} />
      <circle className="ring-track" cx={size / 2} cy={size / 2} r={radius} fill="none"
        stroke={TRACK_COLOR} strokeWidth={strokeWidth} />
      {layers.bands.map((palette, layer) => <circle className="ring-prog" key={layer}
        cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={strokeWidth}
        stroke={`url(#${id}-${palette.id})`} strokeDasharray={circumference} strokeDashoffset={offset}
        opacity={valid && target > 0 && layers.active === layer ? 1 : 0} />)}
      {valid && target > 0 && <g className="ring-tip-position" data-tip-variant={isMini ? "halo" : undefined}
        style={{ transform: `rotate(${angle}deg)`, transformOrigin: `${size / 2}px ${size / 2}px` }}>
        {isMini && <circle className="ring-tip-halo" cx={size / 2 + radius} cy={size / 2} r={strokeWidth * (isOrb ? .9 : .85)} fill={isOrb ? "white" : "#5aa9ff"} />}
        <circle className={isMini ? "ring-tip ring-tip-core" : "ring-tip"} cx={size / 2 + radius} cy={size / 2} r={strokeWidth * (isOrb ? .46 : .31)} fill="#fff" />
      </g>}
    </svg>
    <span className="quota-ring-center" aria-hidden="true">
      <span className="quota-ring-value">{valid ? Math.round(shown) : "—"}{valid && <small>%</small>}</span>
      {children || (label && <span className="quota-ring-label">{label}</span>)}
    </span>
  </span>;
}
