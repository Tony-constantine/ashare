import { expect, it } from "vitest";
import { formatReset } from "./formatReset";
it("formats reset times in Beijing time across UTC midnight", () => {
  expect(formatReset("2026-11-03T20:05:00Z", "zh")).toContain("11/04 04:05");
  expect(formatReset("2026-11-03T20:05:00Z", "zh")).toContain("北京时间");
  expect(formatReset("invalid", "zh")).toBe("—");
  expect(formatReset(null, "en")).toBe("—");
});
