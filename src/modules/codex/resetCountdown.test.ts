import { expect, it } from "vitest";
import { resetCountdown } from "./resetCountdown";
it("counts down to the quota reset, independent of polling cadence", () => {
  const now=Date.parse("2026-11-03T12:00:00Z");
  expect(resetCountdown("2026-11-03T14:35:00Z",now,"zh")).toBe("2:35 后重置");
  expect(resetCountdown("2026-11-03T12:00:01Z",now,"zh")).toBe("0:01 后重置");
  expect(resetCountdown("2026-11-03T11:59:00Z",now,"zh")).toBe("等待重置");
  expect(resetCountdown(null,now,"zh")).toBe("重置时间未知");
});
