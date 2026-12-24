import { useCountUp } from "./useCountUp";

/** Animate presentation text without rounding or changing the provider value. */
export default function AnimatedValue({ text }: { text: string }) {
  const match = /^([+-]?)(\d+(?:\.\d+)?)(%?)$/.exec(text);
  const target = match ? Number(`${match[1]}${match[2]}`) : 0;
  const shown = useCountUp(target);
  const precision = match?.[2].split(".")[1]?.length ?? 0;
  const value = match
    ? `${shown >= 0 && match[1] === "+" ? "+" : ""}${shown.toFixed(precision)}${match[3]}`
    : text;
  return <span aria-label={text}><span aria-hidden="true">{value}</span></span>;
}
