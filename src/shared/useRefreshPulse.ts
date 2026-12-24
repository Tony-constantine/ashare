import { useEffect, useState } from "react";
import { useReducedMotion } from "./useCountUp";

/** Providers emit this only after a fresh successful refresh, never on cache/failure. */
export function useRefreshPulse(moduleId: "codex" | "stocks"): boolean {
  const reduced = useReducedMotion();
  const [pulse, setPulse] = useState(false);
  useEffect(() => {
    if (reduced) { setPulse(false); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame: number | undefined;
    const onSuccess = (event: Event) => {
      if ((event as CustomEvent<{ module: string }>).detail?.module !== moduleId) return;
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      // Allow a new success to restart a pulse that is still running.
      setPulse(false);
      frame = requestAnimationFrame(() => {
        setPulse(true);
        timer = setTimeout(() => setPulse(false), 600);
      });
    };
    window.addEventListener("ashare:refresh-success", onSuccess);
    return () => {
      window.removeEventListener("ashare:refresh-success", onSuccess);
      clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [moduleId, reduced]);
  return !reduced && pulse;
}
