import { useEffect, useRef, useState } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function readReducedMotion(): boolean {
  return typeof window === "undefined" || typeof window.matchMedia !== "function"
    || window.matchMedia(REDUCED_MOTION).matches;
}

/** Also observes preference changes while a count-up is already running. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readReducedMotion);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(REDUCED_MOTION);
    const changed = () => setReduced(query.matches);
    changed();
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return reduced;
}

/** Starts at zero, resumes interrupted updates from the currently painted number. */
export function useCountUp(target: number, duration = 700): number {
  const reduced = useReducedMotion();
  const goal = Number.isFinite(target) ? target : 0;
  const [value, setValue] = useState(() => reduced ? goal : 0);
  const current = useRef(value);

  useEffect(() => {
    if (reduced || duration <= 0 || typeof requestAnimationFrame !== "function") {
      current.current = goal;
      setValue(goal);
      return;
    }
    const from = current.current;
    if (from === goal) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      const next = progress === 1 ? goal : from + (goal - from) * (1 - (1 - progress) ** 3);
      current.current = next;
      setValue(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [goal, duration, reduced]);

  // No stale animation frame is exposed when reduced motion changes or data arrives.
  return reduced || duration <= 0 ? goal : value;
}
