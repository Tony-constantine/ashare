export type QuotaBand = "ocean" | "cyan" | "amber" | "red";

export interface QuotaPalette {
  readonly id: QuotaBand;
  readonly min: number;
  readonly color: string;
  readonly stops: readonly (readonly [number, string])[];
}

export const TRACK_COLOR = "#eef1f7";

export const QUOTA_BANDS: readonly QuotaPalette[] = [
  { id: "ocean", min: 75, color: "#2f6fe0", stops: [[0, "#5aa9ff"], [1, "#2f6fe0"]] },
  { id: "cyan", min: 50, color: "#1fb6d6", stops: [[0, "#3fe0e8"], [1, "#1fb6d6"]] },
  { id: "amber", min: 25, color: "#f59e0b", stops: [[0, "#ffd166"], [.55, "#f59e0b"], [1, "#f97316"]] },
  { id: "red", min: 0, color: "#d32f2f", stops: [[0, "#ff8a80"], [1, "#d32f2f"]] },
];

/** Unavailable data is handled by the caller; this function is total for numbers. */
export function clampPercent(percent: number): number {
  return Number.isNaN(percent) ? 0 : Math.max(0, Math.min(100, percent));
}

/** Boundary points belong to the higher band: 75 ocean, 50 cyan, 25 amber. */
export function bandFor(percent: number): QuotaPalette {
  const value = clampPercent(percent);
  return QUOTA_BANDS.find((band) => value >= band.min) ?? QUOTA_BANDS[3];
}
