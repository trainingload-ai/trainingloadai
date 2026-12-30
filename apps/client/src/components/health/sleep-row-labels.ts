import { useLayoutEffect, useRef, useState } from "react";
import type { buildSleepTimelineLayout } from "./health-overview-model";

type Segment = ReturnType<typeof buildSleepTimelineLayout>["segments"][number];
type Placement = {left: number; stage?: string; inset?: number};

// Keep a common leading edge, including over a solid block if its boundaries
// stay clear. Never put a label across a change of stage.
export function sleepLabelPosition(
  segments: Segment[], width: number, label: number, height: number,
): Placement {
  let left = 5;
  let solid: Placement | undefined;
  for (const segment of segments) {
    const start = segment.x * width / 1000;
    const end = (segment.x + segment.width) * width / 1000;
    if (left + label + 3 <= start) return {left};
    if (end - start >= label + 8) {
      const candidate = {left: Math.max(5,start+4), stage: segment.point.stage || "sleep"};
      if (candidate.left === 5) return candidate;
      solid ??= candidate;
    }
    left = Math.max(left, end + 4);
  }
  if (left + label + 2 <= width) return {left};
  // A dense row with neither a gap nor a solid run gets a caption within
  // its own row. Only the block height changes, never its duration or hit x.
  return solid ?? {left: 5, inset: height};
}

export function useSleepRowLabels(segments: Segment[]) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<Placement[]>([]);
  useLayoutEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const labels = Array.from(plot.querySelectorAll<HTMLElement>("[data-sleep-row-label]"));
    const update = () => {
      const {width,height} = plot.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const next = labels.map((el, i) => {
        const rect = el.getBoundingClientRect();
        return sleepLabelPosition(segments.filter(s => s.row === i), width, rect.width,
          Math.min(60 / labels.length, (rect.height / height) * 100));
      });
      setPositions(prev => prev.length === next.length && next.every((v,i) =>
        v.left === prev[i].left && v.stage === prev[i].stage && v.inset === prev[i].inset) ? prev : next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(plot);
    labels.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [segments]);
  return {plotRef,positions};
}
