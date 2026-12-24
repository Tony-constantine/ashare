import { describe, expect, it } from "vitest";
import type { CodexUsageSnapshot, QuotaWindow } from "./types";
import {
  availableWindows,
  formatCreditBalance,
  healthForRemaining,
  inferConsumption,
  normalizeCreditBalance,
  normalizeResetCredits,
  normalizeSnapshot,
  quotaLabel,
  type DisplayedQuotaWindow,
} from "./utils";

// Named after the domain object, not the global: shadowing `window` here
// would be a trap for the next reader.
function quotaWindow(overrides: Partial<QuotaWindow> = {}): QuotaWindow {
  return {
    remainingPercent: null,
    usedPercent: null,
    resetsAt: null,
    resetDurationSeconds: null,
    health: "unknown",
    ...overrides,
  };
}

function snapshot(overrides: Partial<CodexUsageSnapshot> = {}): CodexUsageSnapshot {
  return {
    schemaVersion: 1,
    providerId: "codex-app-server",
    plan: "Plus",
    fiveHour: quotaWindow(),
    weekly: quotaWindow(),
    windows: [],
    creditBalance: null,
    availableResets: null,
    resetCredits: null,
    consumptionState: "unknown",
    authenticated: true,
    fetchedAt: "2026-11-03T07:00:00Z",
    lastSuccessfulFetchAt: "2026-11-03T07:00:00Z",
    isCached: false,
    sourceDescription: "test",
    warnings: [],
    ...overrides,
  };
}

describe("healthForRemaining", () => {
  it("grades against the same thresholds as the Rust provider", () => {
    expect(healthForRemaining(null)).toBe("unknown");
    expect(healthForRemaining(Number.NaN)).toBe("unknown");
    expect(healthForRemaining(-1)).toBe("exhausted");
    expect(healthForRemaining(0)).toBe("exhausted");
    expect(healthForRemaining(9.99)).toBe("critical");
    expect(healthForRemaining(10)).toBe("warning");
    expect(healthForRemaining(49.99)).toBe("warning");
    expect(healthForRemaining(50)).toBe("healthy");
    expect(healthForRemaining(100)).toBe("healthy");
  });

  it("accepts custom thresholds", () => {
    expect(healthForRemaining(30, 40, 20)).toBe("warning");
    expect(healthForRemaining(15, 40, 20)).toBe("critical");
  });
});

describe("normalizeSnapshot", () => {
  it("clamps out-of-range percentages and derives the missing side", () => {
    const normalized = normalizeSnapshot(
      snapshot({
        fiveHour: quotaWindow({ usedPercent: 125, remainingPercent: null }),
      }),
    );
    expect(normalized.fiveHour.usedPercent).toBe(100);
    expect(normalized.fiveHour.remainingPercent).toBe(0);
    expect(normalized.fiveHour.health).toBe("exhausted");
  });

  it("drops a non-positive reset duration instead of labelling it", () => {
    const normalized = normalizeSnapshot(
      snapshot({ fiveHour: quotaWindow({ resetDurationSeconds: 0 }) }),
    );
    expect(normalized.fiveHour.resetDurationSeconds).toBeNull();
  });

  it("recomputes health so the panel never needs its own thresholds", () => {
    // A cached snapshot can carry a stale or bogus health string.
    const normalized = normalizeSnapshot(
      snapshot({ fiveHour: quotaWindow({ remainingPercent: 4, health: "healthy" }) }),
    );
    expect(normalized.fiveHour.health).toBe("critical");
  });

  it("rejects malformed windows and warnings arrays", () => {
    const normalized = normalizeSnapshot({
      ...snapshot(),
      windows: "nope" as unknown as QuotaWindow[],
      warnings: null as unknown as string[],
    });
    expect(normalized.windows).toBeUndefined();
    expect(normalized.warnings).toEqual([]);
  });
});

describe("normalizeCreditBalance", () => {
  it("keeps zero, unlimited and missing distinct", () => {
    expect(normalizeCreditBalance({ amount: 0, unlimited: false })).toEqual({
      amount: 0,
      unlimited: false,
    });
    expect(normalizeCreditBalance({ amount: null, unlimited: true })).toEqual({
      amount: null,
      unlimited: true,
    });
    expect(normalizeCreditBalance(null)).toBeNull();
    expect(normalizeCreditBalance(undefined)).toBeNull();
  });

  it("discards negative and non-finite amounts", () => {
    expect(normalizeCreditBalance({ amount: -5, unlimited: false })?.amount).toBeNull();
    expect(
      normalizeCreditBalance({ amount: Number.NaN, unlimited: false })?.amount,
    ).toBeNull();
  });
});

describe("formatCreditBalance", () => {
  it("renders the edge cases explicitly", () => {
    expect(formatCreditBalance({ amount: null, unlimited: true }, "zh")).toBe("不限额");
    expect(formatCreditBalance({ amount: null, unlimited: true }, "en")).toBe("Unlimited");
    expect(formatCreditBalance(null, "en")).toBe("—");
    expect(formatCreditBalance({ amount: null, unlimited: false }, "en")).toBe("—");
    expect(formatCreditBalance({ amount: 0.004, unlimited: false }, "en")).toBe(
      "<0.01 credits",
    );
    expect(formatCreditBalance({ amount: 0, unlimited: false }, "en")).toBe("0 credits");
  });

  it("keeps two decimals and switches to compact notation when huge", () => {
    expect(formatCreditBalance({ amount: 298.861599, unlimited: false }, "en")).toBe(
      "298.86 credits",
    );
    const compact = formatCreditBalance({ amount: 1_500_000, unlimited: false }, "en");
    expect(compact.endsWith("credits")).toBe(true);
    // Compact notation must actually shorten the number.
    expect(compact.length).toBeLessThan("1,500,000 credits".length);
  });
});

describe("normalizeResetCredits", () => {
  it("sorts by expiry and puts undated credits last", () => {
    const credits = normalizeResetCredits([
      { expiresAt: "2026-10-09T00:00:00Z" },
      { expiresAt: null },
      { expiresAt: "2026-10-04T00:00:00Z" },
    ]);
    expect(credits?.map((credit) => credit.expiresAt)).toEqual([
      "2026-10-04T00:00:00Z",
      "2026-10-09T00:00:00Z",
      null,
    ]);
  });

  it("nulls an unparseable date rather than propagating it", () => {
    const credits = normalizeResetCredits([{ expiresAt: "not-a-date" }]);
    expect(credits).toEqual([{ expiresAt: null }]);
  });

  it("distinguishes an absent list from an empty one", () => {
    expect(normalizeResetCredits(undefined)).toBeNull();
    expect(normalizeResetCredits([])).toEqual([]);
  });
});

describe("availableWindows", () => {
  it("treats an explicit empty list as authoritative", () => {
    // No window must not be reinterpreted as "unlimited".
    expect(availableWindows(snapshot({ windows: [] }))).toEqual([]);
  });

  it("falls back to the legacy fields only when windows is absent", () => {
    const legacy = snapshot({
      windows: undefined,
      fiveHour: quotaWindow({ remainingPercent: 40, usedPercent: 60 }),
      weekly: quotaWindow({ remainingPercent: 70, usedPercent: 30 }),
    });
    const windows = availableWindows(legacy);
    expect(windows.map((entry) => entry.kind)).toEqual(["fiveHour", "weekly"]);
    // Defaults are filled in so sorting and labelling still work.
    expect(windows[0].window.resetDurationSeconds).toBe(18_000);
    expect(windows[1].window.resetDurationSeconds).toBe(604_800);
  });

  it("classifies unknown durations as custom and sorts shortest first", () => {
    const result = availableWindows(
      snapshot({
        windows: [
          quotaWindow({ remainingPercent: 70, resetDurationSeconds: 604_800 }),
          quotaWindow({ remainingPercent: 90, resetDurationSeconds: 1_440 }),
          quotaWindow({ remainingPercent: 50, resetDurationSeconds: 18_000 }),
        ],
      }),
    );
    expect(result.map((entry) => entry.kind)).toEqual(["custom", "fiveHour", "weekly"]);
  });

  it("filters out windows with no usable remaining value", () => {
    const result = availableWindows(
      snapshot({
        windows: [
          quotaWindow({ remainingPercent: null, resetDurationSeconds: 18_000 }),
          quotaWindow({ remainingPercent: 55, resetDurationSeconds: 604_800 }),
        ],
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0].window.remainingPercent).toBe(55);
  });
});

describe("quotaLabel", () => {
  const entry = (
    kind: DisplayedQuotaWindow["kind"],
    resetDurationSeconds: number | null,
  ): DisplayedQuotaWindow => ({
    kind,
    window: quotaWindow({ remainingPercent: 50, resetDurationSeconds }),
  });

  it("names the weekly window explicitly", () => {
    expect(quotaLabel(entry("weekly", 604_800), "zh")).toBe("本周剩余");
    expect(quotaLabel(entry("weekly", 604_800), "en")).toBe("Weekly remaining");
  });

  it("picks the coarsest exact unit", () => {
    expect(quotaLabel(entry("fiveHour", 18_000), "zh")).toBe("5 小时剩余");
    expect(quotaLabel(entry("fiveHour", 18_000), "en")).toBe("5-hour remaining");
    expect(quotaLabel(entry("custom", 86_400), "zh")).toBe("1 天剩余");
    expect(quotaLabel(entry("custom", 600), "zh")).toBe("10 分钟剩余");
  });

  it("stays generic when the duration is unknown", () => {
    expect(quotaLabel(entry("custom", null), "zh")).toBe("周期剩余");
    expect(quotaLabel(entry("custom", null), "en")).toBe("Quota remaining");
  });
});

describe("inferConsumption", () => {
  const base = (remainingPercent: number, resetsAt: string) =>
    snapshot({
      windows: [
        quotaWindow({ remainingPercent, resetDurationSeconds: 18_000, resetsAt }),
      ],
    });

  it("reports consuming when the same window dropped", () => {
    expect(
      inferConsumption(base(80, "2026-11-03T12:00:00Z"), base(75, "2026-11-03T12:00:00Z")),
    ).toBe("consuming");
  });

  it("reports idle when the same window held steady", () => {
    expect(
      inferConsumption(base(80, "2026-11-03T12:00:00Z"), base(80, "2026-11-03T12:00:00Z")),
    ).toBe("idle");
  });

  it("refuses to compare across a reset boundary", () => {
    // A new window with a lower percentage is a reset, not consumption.
    expect(
      inferConsumption(base(80, "2026-11-03T12:00:00Z"), base(75, "2026-11-03T17:00:00Z")),
    ).toBe("unknown");
  });

  it("returns unknown whenever the two snapshots are not comparable", () => {
    const current = base(75, "2026-11-03T12:00:00Z");
    expect(inferConsumption(null, current)).toBe("unknown");
    expect(inferConsumption({ ...current, providerId: "other" }, current)).toBe("unknown");
    expect(inferConsumption({ ...current, plan: "Pro" }, current)).toBe("unknown");
    expect(inferConsumption({ ...current, authenticated: false }, current)).toBe("unknown");
    expect(inferConsumption(current, { ...current, authenticated: false })).toBe("unknown");
    expect(inferConsumption({ ...current, isCached: true }, current)).toBe("unknown");
    expect(inferConsumption(current, { ...current, isCached: true })).toBe("unknown");
  });

  it("does not treat a window without a duration as comparable", () => {
    const previous = snapshot({
      windows: [quotaWindow({ remainingPercent: 80, resetDurationSeconds: null })],
    });
    const current = snapshot({
      windows: [quotaWindow({ remainingPercent: 10, resetDurationSeconds: null })],
    });
    expect(inferConsumption(previous, current)).toBe("unknown");
  });
});
