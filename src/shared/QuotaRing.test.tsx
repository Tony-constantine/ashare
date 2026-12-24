// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import QuotaRing from "./QuotaRing";
import QuotaBar from "./QuotaBar";
import { QUOTA_BANDS } from "./quotaPalette";

let host: HTMLDivElement;
let root: Root;
let reduced = true;
let frames: Map<number, FrameRequestCallback>;
let serial = 0;
async function nextFrame() {
  const pending = [...frames.values()]; frames.clear();
  await act(async () => pending.forEach((callback) => callback(performance.now())));
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  reduced = true; serial = 0; frames = new Map();
  vi.stubGlobal("matchMedia", () => ({ get matches() { return reduced; }, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { const id = ++serial; frames.set(id, callback); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  host = document.createElement("div"); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("uses percent for four bands with real progress semantics and unique SVG ids", async () => {
  await act(async () => root.render(<><QuotaRing percent={75} label="5小时" /><QuotaRing percent={50} size={40} strokeWidth={2.5} label="周" /></>));
  const rings = host.querySelectorAll('[role="progressbar"]');
  expect(rings[0].getAttribute("data-band")).toBe("ocean");
  expect(rings[1].getAttribute("data-band")).toBe("cyan");
  expect(rings[0].getAttribute("aria-valuenow")).toBe("75");
  expect(rings[0].getAttribute("aria-valuemin")).toBe("0");
  expect(rings[0].getAttribute("aria-valuemax")).toBe("100");
  expect(host.querySelectorAll("linearGradient")).toHaveLength(8);
  const ids = Array.from(host.querySelectorAll("linearGradient"), (element) => element.id);
  expect(new Set(ids).size).toBe(8);
  expect((rings[1] as HTMLElement).style.width).toBe("40px");
  expect(rings[1].querySelector(".ring-prog")?.getAttribute("stroke-width")).toBe("2.5");
  expect(frames.size).toBe(0);
});
it("shows unavailable data neutrally while zero keeps a real critical semantic", async () => {
  await act(async () => root.render(<QuotaRing percent={null} />));
  expect(host.querySelector(".quota-ring")?.getAttribute("data-band")).toBe("unknown");
  expect(host.querySelector(".quota-ring")?.hasAttribute("aria-valuenow")).toBe(false);
  expect(host.querySelector(".quota-ring-value")?.textContent).toBe("—");
  await act(async () => root.render(<QuotaRing percent={0} />));
  expect(host.querySelector(".quota-ring")?.getAttribute("aria-valuenow")).toBe("0");
  expect(host.querySelector(".quota-ring")?.getAttribute("data-critical")).toBe("true");
  expect(host.querySelectorAll('.ring-prog[opacity="0"]')).toHaveLength(2);
  expect(host.querySelector('.ring-glow')?.hasAttribute('stroke-dasharray')).toBe(false);
});
it("keeps 25 in amber while enabling the requested <=25 red glow", async () => {
  await act(async () => root.render(<QuotaRing percent={25} />));
  expect(host.querySelector(".quota-ring")?.getAttribute("data-band")).toBe("amber");
  expect(host.querySelector(".quota-ring")?.getAttribute("data-critical")).toBe("true");
});
it("paints entrance from zero and retains both layers when the color band changes", async () => {
  reduced = false;
  await act(async () => root.render(<QuotaRing percent={80} />));
  const progress = () => Array.from(host.querySelectorAll(".ring-prog"));
  const initial = Number(progress()[0].getAttribute("stroke-dashoffset"));
  expect(initial).toBeCloseTo(2 * Math.PI * 43);
  await nextFrame(); await nextFrame();
  expect(Number(progress()[0].getAttribute("stroke-dashoffset"))).toBeCloseTo(initial * .2);
  await act(async () => root.render(<QuotaRing percent={49} />));
  expect(progress()).toHaveLength(2);
  expect(progress()[0].getAttribute("stroke")).toContain("ocean");
  expect(progress()[1].getAttribute("stroke")).toContain("amber");
  expect(progress()[0].getAttribute("opacity")).toBe("0");
  expect(progress()[1].getAttribute("opacity")).toBe("1");
});
it("coalesces rapid band changes until the previous color has faded away", async () => {
  reduced = false; vi.useFakeTimers();
  await act(async () => root.render(<QuotaRing percent={90} />));
  await act(async () => root.render(<QuotaRing percent={49} />));
  await act(async () => root.render(<QuotaRing percent={10} />));
  const progress = () => Array.from(host.querySelectorAll(".ring-prog"));
  expect(progress()[0].getAttribute("stroke")).toContain("ocean");
  expect(progress()[1].getAttribute("stroke")).toContain("amber");
  await act(async () => vi.advanceTimersByTime(350));
  expect(progress()[0].getAttribute("stroke")).toContain("red");
  expect(progress()[0].getAttribute("opacity")).toBe("1");
  expect(host.querySelector(".quota-ring")?.getAttribute("aria-valuenow")).toBe("10");
});
it("retains the detail track dimensions and animates its SVG paint with transform", async () => {
  await act(async () => root.render(<QuotaBar percent={58.1} label="剩余额度" />));
  const bar = host.querySelector("svg")!;
  expect(bar.getAttribute("aria-valuenow")).toBe("58.1");
  expect(bar.getAttribute("data-band")).toBe("cyan");
  expect(bar.querySelectorAll(".quota-bar-progress")).toHaveLength(2);
  expect((bar.querySelector(".quota-bar-progress") as SVGRectElement).style.transform).toBe("scaleX(0.581)");
});

it.each([
  [0, "red"], [24, "red"], [25, "amber"], [50, "cyan"], [75, "ocean"], [100, "ocean"],
] as const)("keeps mini tip geometry and progress semantics at %s percent (%s)", async (percent, band) => {
  await act(async () => root.render(<QuotaRing percent={percent} size={40} strokeWidth={2.5} label="5小时剩余" />));
  const ring = host.querySelector('[role="progressbar"]')!;
  expect(ring.getAttribute("data-band")).toBe(band);
  expect(ring.getAttribute("aria-label")).toBe("5小时剩余");
  expect(ring.getAttribute("aria-valuenow")).toBe(String(percent));
  expect(ring.getAttribute("aria-valuemin")).toBe("0");
  expect(ring.getAttribute("aria-valuemax")).toBe("100");
  expect(ring.querySelectorAll("linearGradient")).toHaveLength(4);
  expect(ring.querySelectorAll(".ring-prog")).toHaveLength(2);
  expect(ring.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  expect(host.querySelector(".quota-ring-value")!.textContent).toBe(`${percent}%`);
  // Reduced motion settles directly on the truthful endpoint without rAF work.
  expect(frames.size).toBe(0);
  if (percent === 0) {
    expect(ring.querySelector(".ring-tip-position")).toBeNull();
    expect(ring.querySelector(".ring-tip-halo")).toBeNull();
    expect(ring.querySelector(".ring-tip-core")).toBeNull();
    return;
  }
  const group = ring.querySelector<SVGGElement>(".ring-tip-position")!;
  const halo = group.querySelector<SVGCircleElement>(".ring-tip-halo")!;
  const core = group.querySelector<SVGCircleElement>(".ring-tip-core")!;
  expect(group.getAttribute("data-tip-variant")).toBe("halo");
  expect(Array.from(group.children)).toEqual([halo, core]);
  expect(core.classList.contains("ring-tip")).toBe(true);
  expect(core.getAttribute("fill")).toBe("#fff");
  expect(halo.getAttribute("cx")).toBe(core.getAttribute("cx"));
  expect(halo.getAttribute("cy")).toBe(core.getAttribute("cy"));
  expect(Number(core.getAttribute("cx"))).toBe(20 + Number(ring.querySelector(".ring-prog")!.getAttribute("r")));
  expect(Number(core.getAttribute("cy"))).toBe(20);
  expect(group.style.transform).toBe(`rotate(${percent * 3.6}deg)`);
  expect(group.style.transformOrigin).toBe("20px 20px");
});

it("keeps unknown mini data without an endpoint and leaves the large ring endpoint unchanged", async () => {
  await act(async () => root.render(<><QuotaRing percent={null} size={40} strokeWidth={2.5} /><QuotaRing percent={50} size={100} /></>));
  const [mini, large] = Array.from(host.querySelectorAll('[role="progressbar"]'));
  expect(mini.hasAttribute("aria-valuenow")).toBe(false);
  expect(mini.getAttribute("aria-valuetext")).toBe("—");
  expect(mini.querySelector(".ring-tip-position")).toBeNull();
  const group = large.querySelector(".ring-tip-position")!;
  expect(group.hasAttribute("data-tip-variant")).toBe(false);
  expect(group.children).toHaveLength(1);
  expect(group.firstElementChild!.getAttribute("class")).toBe("ring-tip");
  expect(large.hasAttribute("data-variant")).toBe(false);
  expect(large.classList.contains("quota-ring-orb")).toBe(false);
  expect(large.querySelector(".ring-prog")!.getAttribute("r")).toBe("43");
  expect(large.querySelector(".ring-tip")!.getAttribute("r")).toBe(String(7 * .31));
  expect(large.querySelector("linearGradient")!.getAttribute("x1")).toBe("50");
  expect(large.querySelector("linearGradient")!.getAttribute("x2")).toBe("50");
  expect(large.querySelector(".ring-tip-halo")).toBeNull();
  expect(large.querySelector(".ring-tip-core")).toBeNull();
});

it("moves both mini endpoint layers together through entrance and percent changes", async () => {
  reduced = false;
  await act(async () => root.render(<QuotaRing percent={25} size={40} strokeWidth={2.5} />));
  const group = () => host.querySelector<SVGGElement>(".ring-tip-position")!;
  expect(group().style.transform).toBe("rotate(0deg)");
  expect(group().querySelectorAll("circle")).toHaveLength(2);
  await nextFrame(); await nextFrame();
  expect(group().style.transform).toBe("rotate(90deg)");
  await act(async () => root.render(<QuotaRing percent={75} size={40} strokeWidth={2.5} />));
  expect(group().style.transform).toBe("rotate(270deg)");
  expect(group().querySelectorAll("circle")).toHaveLength(2);
  expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("75");
});

it.each([
  [0, "red"], [24, "red"], [25, "amber"], [49, "amber"], [50, "cyan"], [74, "cyan"], [75, "ocean"], [100, "ocean"],
] as const)("renders orb geometry without changing quota boundaries at %s (%s)", async (percent, band) => {
  await act(async () => root.render(<QuotaRing percent={percent} size={52} strokeWidth={3.64} variant="orb" label="5小时剩余" />));
  const ring = host.querySelector<HTMLElement>('[role="progressbar"]')!;
  expect(ring.classList.contains("quota-ring-mini")).toBe(true);
  expect(ring.classList.contains("quota-ring-orb")).toBe(true);
  expect(ring.dataset.variant).toBe("orb");
  expect(ring.dataset.band).toBe(band);
  expect(ring.style.width).toBe("52px");
  expect(ring.style.height).toBe("52px");
  expect(ring.getAttribute("aria-valuenow")).toBe(String(percent));
  expect(ring.getAttribute("aria-valuemin")).toBe("0");
  expect(ring.getAttribute("aria-valuemax")).toBe("100");
  expect(ring.getAttribute("aria-label")).toBe("5小时剩余");
  expect(ring.querySelector(".quota-ring-value")!.textContent).toBe(`${percent}%`);
  expect(ring.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 52 52");
  const circles = Array.from(ring.querySelectorAll(".ring-prog"));
  expect(circles).toHaveLength(2);
  for (const circle of circles) {
    expect(Number(circle.getAttribute("r"))).toBeCloseTo(21.84);
    expect(circle.getAttribute("cx")).toBe("26");
    expect(circle.getAttribute("cy")).toBe("26");
    expect(circle.getAttribute("stroke-width")).toBe("3.64");
    expect(Number(circle.getAttribute("stroke-dasharray"))).toBeCloseTo(2 * Math.PI * 21.84);
    expect(Number(circle.getAttribute("stroke-dashoffset"))).toBeCloseTo(2 * Math.PI * 21.84 * (1 - percent / 100));
  }
  const gradients = Array.from(ring.querySelectorAll("linearGradient"));
  expect(gradients).toHaveLength(4);
  gradients.forEach((gradient, index) => {
    expect(gradient.getAttribute("gradientUnits")).toBe("userSpaceOnUse");
    expect(["x1", "y1", "x2", "y2"].map(key => gradient.getAttribute(key))).toEqual(["0", "0", "52", "52"]);
    expect(Array.from(gradient.querySelectorAll("stop"), stop => [Number(stop.getAttribute("offset")), stop.getAttribute("stop-color")])).toEqual(QUOTA_BANDS[index].stops);
  });
  expect(frames.size).toBe(0);
  if (percent === 0) {
    expect(ring.querySelector(".ring-tip-position")).toBeNull();
    expect(circles.every(circle => circle.getAttribute("opacity") === "0")).toBe(true);
    return;
  }
  const group = ring.querySelector<SVGGElement>(".ring-tip-position")!;
  const halo = group.querySelector(".ring-tip-halo")!;
  const core = group.querySelector(".ring-tip-core")!;
  expect(halo.getAttribute("fill")).toBe("white");
  expect(core.getAttribute("fill")).toBe("#fff");
  expect(Number(halo.getAttribute("r"))).toBeCloseTo(3.64 * .9);
  expect(Number(core.getAttribute("r"))).toBeCloseTo(3.64 * .46);
  expect(halo.getAttribute("cx")).toBe(core.getAttribute("cx"));
  expect(Number(core.getAttribute("cx"))).toBeCloseTo(47.84);
  expect(core.getAttribute("cy")).toBe("26");
  expect(group.style.transform).toBe(`rotate(${percent * 3.6}deg)`);
  expect(group.style.transformOrigin).toBe("26px 26px");
});

it("keeps an unavailable orb neutral and without a tip", async () => {
  await act(async () => root.render(<QuotaRing percent={null} size={52} strokeWidth={3.64} variant="orb" />));
  const ring = host.querySelector('[role="progressbar"]')!;
  expect(ring.getAttribute("data-band")).toBe("unknown");
  expect(ring.hasAttribute("aria-valuenow")).toBe(false);
  expect(ring.getAttribute("aria-valuetext")).toBe("—");
  expect(ring.querySelector(".ring-tip-position")).toBeNull();
  expect(ring.querySelector(".quota-ring-value")!.textContent).toBe("—");
});

it("retains entrance and two-layer color crossfade in orb mode", async () => {
  reduced = false;
  await act(async () => root.render(<QuotaRing percent={80} size={52} strokeWidth={3.64} variant="orb" />));
  const progress = () => Array.from(host.querySelectorAll(".ring-prog"));
  expect(Number(progress()[0].getAttribute("stroke-dashoffset"))).toBeCloseTo(2 * Math.PI * 21.84);
  await nextFrame(); await nextFrame();
  expect(Number(progress()[0].getAttribute("stroke-dashoffset"))).toBeCloseTo(2 * Math.PI * 21.84 * .2);
  await act(async () => root.render(<QuotaRing percent={49} size={52} strokeWidth={3.64} variant="orb" />));
  expect(progress()).toHaveLength(2);
  expect(progress()[0].getAttribute("stroke")).toContain("ocean");
  expect(progress()[1].getAttribute("stroke")).toContain("amber");
  expect(progress()[0].getAttribute("opacity")).toBe("0");
  expect(progress()[1].getAttribute("opacity")).toBe("1");
});
