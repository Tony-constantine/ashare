import { useEffect, useRef, useState } from "react";
import { bandFor, clampPercent, type QuotaPalette } from "./quotaPalette";
import { useReducedMotion } from "./useCountUp";

/** The hidden layer changes gradient before fading in. Rapid changes are coalesced
 * until it is fully hidden again, avoiding a visible gradient swap mid-crossfade. */
export function useQuotaLayers(percent: number | null) {
  const reduced = useReducedMotion();
  const valid = percent != null && Number.isFinite(percent);
  const target = valid ? clampPercent(percent) : 0;
  const band = bandFor(target);
  const latest = useRef(band);
  latest.current = band;
  const [entered, setEntered] = useState(reduced);
  const [layers, setLayers] = useState<{ active: 0 | 1; bands: [QuotaPalette, QuotaPalette] }>(
    () => ({ active: 0, bands: [band, band] }),
  );
  const layerState = useRef(layers);
  const fading = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => { clearTimeout(timer.current); }, []);

  useEffect(() => {
    if (reduced) { setEntered(true); return; }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, [reduced]);

  useEffect(() => {
    if (reduced) {
      clearTimeout(timer.current);
      fading.current = false;
      const next = { active: 0 as const, bands: [band, band] as [QuotaPalette, QuotaPalette] };
      layerState.current = next;
      setLayers(next);
      return;
    }
    if (fading.current) return;
    const fade = () => {
      const previous = layerState.current;
      const wanted = latest.current;
      if (previous.bands[previous.active].id === wanted.id) { fading.current = false; return; }
      const active: 0 | 1 = previous.active === 0 ? 1 : 0;
      const bands: [QuotaPalette, QuotaPalette] = [...previous.bands];
      bands[active] = wanted;
      const next = { active, bands };
      fading.current = true;
      layerState.current = next;
      setLayers(next);
      timer.current = setTimeout(() => { fading.current = false; fade(); }, 350);
    };
    fade();
  }, [band.id, reduced]);

  return { valid, target, band, entered: entered || reduced, layers };
}
