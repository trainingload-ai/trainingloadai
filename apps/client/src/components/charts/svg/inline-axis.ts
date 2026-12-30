import { useLayoutEffect, useState, type RefObject } from "react";

// Measure the formatted ticks in their actual typeface (including units and
// localized digits). The grid spans the entire chart, even under its labels.
export function useTickWidth(
  ref: RefObject<HTMLElement | null>,
  labels: readonly string[],
  width: number,
) {
  const [pixels, setPixels] = useState(0);
  const key = labels.join("\n");
  useLayoutEffect(() => {
    const ticks = ref.current?.querySelectorAll("[data-chart-y]");
    if (!ticks?.length) return;
    const measure = () => {
      const longest = Math.max(...Array.from(ticks, t => t.getBoundingClientRect().width));
      if (longest > 0) setPixels(Math.ceil(longest));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    ticks.forEach(tick => observer.observe(tick));
    return () => observer.disconnect();
  }, [ref, key, width]);
  return pixels;
}

// An outer data point already has half a slot of padding. Only subtract
// the missing clearance, accounting for the change to slot width itself.
export function inlineAxisInset(width: number, count: number, clearance: number) {
  const n = Math.max(1, count);
  return Math.max(0, Math.min(width / 2, (2 * n * clearance - width) / (2 * n - 1)));
}
