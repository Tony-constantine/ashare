import {expect,it} from "vitest";
import {sparklineGeometry,tradingMinute} from "./sparklineGeometry";
it("uses actual trading time, including missing intervals and the lunch break",()=>{
  expect(tradingMinute("2026-11-04 11:30:00")).toBe(120);
  expect(tradingMinute("2026-11-04 13:00:00")).toBe(120);
  expect(tradingMinute("2026-11-04 12:00:00")).toBeNull();
  const chart=sparklineGeometry({samples:[{timestamp:"2026-11-04 09:30:00",price:10},{timestamp:"2026-11-04 09:31:00",price:10.01},{timestamp:"2026-11-04 10:30:00",price:10}],prevClose:10})!;
  expect(chart.segments).toHaveLength(2); // do not imply a continuous line across an hour without observations
  expect(chart.path.split(' ').map(point=>point.split(',')[0])).toEqual(['2.000','2.250','17.000']);
  expect(chart.path.split(' ')[1].split(',')[1]).toBe('13.800'); // one cent is not a full-height spike
});
it("excludes invalid and previous-day prices without inventing missing data",()=>{
  const samples=[{timestamp:"2026-11-03 15:00:00",price:20},{timestamp:"2026-11-04 09:30:00",price:10},{timestamp:"2026-11-04 09:31:00",price:NaN}];
  expect(sparklineGeometry({samples,prevClose:10})).toBeNull();
});
