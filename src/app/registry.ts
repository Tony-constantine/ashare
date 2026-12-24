import type {HealthState} from "../modules/codex/types";
import type { ComponentType, ReactNode, SVGProps } from "react";
import type { Language } from "./settings";

export type OrbTier = "blue" | "up" | "down" | "flat" | "unknown";

/** Provider metadata only; presentation and window attachment are independent. */
export interface OrbDataStatus {
  refreshing?: boolean;
  error?: string | null;
  isCached?: boolean;
  /** Epoch milliseconds of the last successful provider data, never an attempt. */
  lastUpdated?: number | null;
  marketState?: string;
}

export interface OrbMetric {
  value: string;
  suffix?: string;
  tag?: string;
  tier: OrbTier;
  label: string;
  heading?: string;
  dataStatus?: OrbDataStatus;
  reset?: { label: string; at: string; timezone: string };
  ring?: { percent: number | null; label: string; health?: HealthState };
  note?: string;
  rows?: { key?: string; changePct?: number | null; health?: HealthState; name: string; value: string; change?: string; tier?: OrbTier; chart?: import("../shared/sparklineGeometry").SparklineData; amount?: string }[];
}

export interface CardSize {
  width: number;
  height: number;
}

// Every feature (Codex, stocks, future modules) implements this contract.
export interface AppModule {
  id: string;
  displayName: (language: Language) => string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  cardSize: CardSize;
  // Always mounted so the orb can show live metrics even when the panel is closed.
  Provider: ComponentType<{ children?: ReactNode }>;
  Panel: ComponentType;
  useOrbMetric: () => OrbMetric | null;
}

const modules: AppModule[] = [];

export function registerModule(module: AppModule): void {
  if (modules.some((existing) => existing.id === module.id)) return;
  modules.push(module);
}

export function getModules(): AppModule[] {
  return modules;
}

export function getModule(id: string): AppModule | undefined {
  return modules.find((module) => module.id === id);
}
