import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CANCEL_PANEL_GESTURE } from "../../app/useWindowDrag";
import type { WatchStock } from "./types";

const DRAG_THRESHOLD = 5;
const EDGE = 20;
const MAX_SPEED = 360; // CSS pixels per second

/** Keep the real watch order intact until release. Only the preview moves during a drag. */
export function useStockReorder(watch: WatchStock[], reorder: (ids: number[]) => Promise<void>) {
  const [dragId, setDragId] = useState<number | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  // Quote updates can re-render the rows. A change to the IDs themselves invalidates the gesture.
  const order = watch.map(stock => stock.id).join(",");
  useLayoutEffect(() => () => cancel.current?.(), [order]);

  function beginReorder(event: ReactPointerEvent<HTMLDivElement>, from: number) {
    if (event.button !== 0 || !event.isPrimary || watch.length < 2 ||
        (event.target as Element).closest("button")) return;
    cancel.current?.();
    const row = event.currentTarget;
    const list = row.parentElement!;
    const rows = Array.from(list.querySelectorAll<HTMLElement>(".stock-row"));
    const height = row.getBoundingClientRect().height;
    if (!height) return;

    const { pointerId, clientX: startX, clientY: startY } = event;
    const initialScroll = list.scrollTop;
    const maxScroll = Math.max(0, rows.length * height - list.clientHeight);
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    let active = false;
    let x = startX, y = startY;
    let destination = from;
    let offset = 0;
    let frame = 0, previousTime = 0;
    let speed = 0;

    function scroll(time: number) {
      frame = 0;
      const elapsed = Math.min(40, time - previousTime);
      previousTime = time;
      const step = Math.sign(speed) * Math.max(1, Math.abs(speed) * elapsed / 1000);
      list.scrollTop = Math.max(0, Math.min(maxScroll, list.scrollTop + step));
      preview();
    }

    function preview() {
      const rect = list.getBoundingClientRect();
      const inside = x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
      // Measure in untransformed list coordinates so animating neighbours cannot flip the target.
      const top = from * height;
      const bottom = (rows.length - 1) * height;
      offset = Math.max(-top, Math.min(bottom - top, y - startY + list.scrollTop - initialScroll));
      row.style.translate = `0 ${offset}px`;
      const next = inside ? Math.round((top + offset) / height) : from;
      if (next !== destination) {
        destination = next;
        rows.forEach((element, index) => {
          if (index === from) return;
          const shift = index > from && index <= next ? -height : index < from && index >= next ? height : 0;
          element.style.translate = shift ? `0 ${shift}px` : "";
        });
        const line = next * height + (next > from ? height - 2 : 0);
        list.style.setProperty("--insert-y", next === from ? "-2px" : `${line}px`);
      }

      speed = 0;
      if (inside && y < rect.top + EDGE && list.scrollTop >= 1) {
        speed = -MAX_SPEED * (1 - (y - rect.top) / EDGE);
      } else if (inside && y > rect.bottom - EDGE && maxScroll - list.scrollTop >= 1) {
        speed = MAX_SPEED * (1 - (rect.bottom - y) / EDGE);
      }
      if (speed && !frame) {
        previousTime = performance.now();
        frame = requestAnimationFrame(scroll);
      } else if (!speed && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      return inside;
    }

    function finish(commit = false) {
      controller.abort();
      cancel.current = null;
      if (frame) cancelAnimationFrame(frame);
      if (list.hasPointerCapture?.(pointerId)) list.releasePointerCapture(pointerId);
      if (!active) return;

      const to = commit ? destination : from;
      if (!commit) list.scrollTop = initialScroll;
      list.style.removeProperty("--insert-y");
      rows.forEach(element => { element.style.translate = ""; });
      setDragId(null);
      const distance = offset - (to - from) * height;
      if (distance && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        row.animate?.([{ translate: `0 ${distance}px` }, { translate: "0 0" }], { duration: 160, easing: "ease-out" });
      }
      if (to === from) return;
      const ids = watch.map(stock => stock.id);
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      void reorder(ids);
    }

    cancel.current = () => finish();
    list.setPointerCapture?.(pointerId);
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1)) return finish();
      x = e.clientX;
      y = e.clientY;
      if (!active) {
        if (Math.hypot(x - startX, y - startY) < DRAG_THRESHOLD) return;
        active = true;
        // Moving existing nodes must not replay their staggered entrance or extend scrollHeight.
        rows.forEach(element => { element.style.animationName = "none"; });
        setDragId(watch[from].id);
      }
      preview();
    }, options);
    window.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      finish(active && preview());
    }, options);
    const interrupt = (e: PointerEvent) => { if (e.pointerId === pointerId) finish(); };
    window.addEventListener("pointercancel", interrupt, options);
    list.addEventListener("lostpointercapture", interrupt, options);
    list.addEventListener("scroll", () => { if (active) preview(); }, options);
    window.addEventListener("blur", () => finish(), { signal: controller.signal });
    window.addEventListener(CANCEL_PANEL_GESTURE, cancel.current, options);
    window.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    }, options);
  }

  return { dragId, beginReorder };
}
