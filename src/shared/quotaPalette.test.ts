import { expect, it } from "vitest";
import { bandFor, clampPercent, QUOTA_BANDS, TRACK_COLOR } from "./quotaPalette";

it.each([[0, "red"], [24, "red"], [25, "amber"], [49, "amber"], [50, "cyan"], [74, "cyan"], [75, "ocean"], [100, "ocean"]])(
  "assigns %s percent to %s independently of provider health", (percent, band) => {
    expect(bandFor(Number(percent)).id).toBe(band);
  },
);
it("uses the requested stops and common neutral track", () => {
  expect(TRACK_COLOR).toBe("#eef1f7");
  expect(QUOTA_BANDS.map((band) => band.stops.map((stop) => stop[1]))).toEqual([
    ["#5aa9ff", "#2f6fe0"], ["#3fe0e8", "#1fb6d6"],
    ["#ffd166", "#f59e0b", "#f97316"], ["#ff8a80", "#d32f2f"],
  ]);
});
it("clamps invalid and out-of-range numeric inputs", () => {
  expect(bandFor(-10).id).toBe("red");
  expect(bandFor(110).id).toBe("ocean");
  expect(bandFor(NaN).id).toBe("red");
  expect(clampPercent(Infinity)).toBe(100);
  expect(clampPercent(-Infinity)).toBe(0);
});
