// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useCountUp } from "./useCountUp";
import { useRefreshPulse } from "./useRefreshPulse";

let host: HTMLDivElement;
let root: Root;
let now = 0;
let nextId = 0;
let frames: Map<number, FrameRequestCallback>;
let reduced = false;
let listeners: Set<() => void>;
function Probe({ target, duration }: { target: number; duration?: number }) {
  const value = useCountUp(target, duration);
  return <output>{value}</output>;
}
async function frame(at: number) {
  now = at;
  const pending = [...frames.values()];
  frames.clear();
  await act(async () => pending.forEach((callback) => callback(at)));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  now = 0; nextId = 0; reduced = false; frames = new Map(); listeners = new Set();
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduced; }, addEventListener: (_: string, callback: () => void) => listeners.add(callback), removeEventListener: (_: string, callback: () => void) => listeners.delete(callback) }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { const id = ++nextId; frames.set(id, callback); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.spyOn(performance, "now").mockImplementation(() => now);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("enters from zero and lands on the exact fractional target", async () => {
  await act(async () => root.render(<Probe target={83.127} />));
  expect(host.textContent).toBe("0");
  await frame(350);
  expect(Number(host.textContent)).toBeCloseTo(83.127 * .875, 8);
  await frame(700);
  expect(host.textContent).toBe("83.127");
  expect(frames.size).toBe(0);
});
it("starts a new target at the current value instead of jumping back", async () => {
  await act(async () => root.render(<Probe target={100} />));
  await frame(350);
  expect(host.textContent).toBe("87.5");
  await act(async () => root.render(<Probe target={20.02} />));
  expect(host.textContent).toBe("87.5");
  await frame(700);
  expect(Number(host.textContent)).toBeCloseTo(87.5 + (20.02 - 87.5) * .875, 8);
  await frame(1050);
  expect(host.textContent).toBe("20.02");
});
it("returns final values instantly under reduced motion without scheduling frames", async () => {
  reduced = true;
  await act(async () => root.render(<Probe target={12.345} />));
  expect(host.textContent).toBe("12.345");
  await act(async () => root.render(<Probe target={-8.16} />));
  expect(host.textContent).toBe("-8.16");
  expect(frames.size).toBe(0);
});
it("cancels an in-flight count-up when reduced motion is enabled", async () => {
  await act(async () => root.render(<Probe target={99.99} />));
  await frame(100);
  reduced = true;
  await act(async () => listeners.forEach((listener) => listener()));
  expect(host.textContent).toBe("99.99");
  expect(frames.size).toBe(0);
  expect(listeners.size).toBe(1);
});
it("cleans the current pending frame on unmount", async () => {
  await act(async () => root.render(<Probe target={100} />));
  await frame(100);
  expect(frames.size).toBe(1);
  await act(async () => root.render(null));
  expect(frames.size).toBe(0);
  expect(listeners.size).toBe(0);
});
it("uses immediate values without matchMedia or with zero duration", async () => {
  vi.stubGlobal("matchMedia", undefined);
  await act(async () => root.render(<Probe target={10.01} />));
  expect(host.textContent).toBe("10.01");
  expect(frames.size).toBe(0);
});

it("pulses only on a fresh success for its module, once for 600ms", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  function Pulse() { return <output>{String(useRefreshPulse("codex"))}</output>; }
  await act(async () => root.render(<Pulse />));
  expect(host.textContent).toBe("false");
  await act(async () => window.dispatchEvent(new CustomEvent("ashare:refresh-success", { detail: { module: "stocks" } })));
  await frame(16);
  expect(host.textContent).toBe("false");
  await act(async () => window.dispatchEvent(new CustomEvent("ashare:refresh-success", { detail: { module: "codex" } })));
  await frame(32);
  expect(host.textContent).toBe("true");
  await act(async () => vi.advanceTimersByTime(600));
  expect(host.textContent).toBe("false");
});
