"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

export type SleepAxisMarker = {
  timestamp: number;
  x: number;
  edge?: "start" | "end";
  timezone?: string;
};
type LabelPosition = { left: number; hidden: boolean };

export function SleepTimelineAxis({
  markers,
  locale,
}: {
  markers: SleepAxisMarker[];
  locale: string;
}) {
  const t = useTranslations("HealthOverview");
  const axisRef = useRef<HTMLDivElement>(null);
  const [positions, setPositions] = useState<LabelPosition[]>([]);
  useLayoutEffect(() => {
    const axis = axisRef.current;
    if (!axis) return;
    const labels = [
      ...axis.querySelectorAll<HTMLElement>("[data-sleep-time-label]"),
    ];
    const measure = () => {
      const width = axis.getBoundingClientRect().width;
      if (width <= 0) return;
      // Keep the outside endpoints first, followed by interior endpoints
      // (split sleep) and finally optional midpoints on the same line.
      const candidates = labels.map((label, index) => {
        const marker = markers[index];
        const w = label.getBoundingClientRect().width;
        const x = marker.x / 1000 * width;
        const offset = marker.edge === "start" ? 0 : marker.edge === "end" ? w : w / 2;
        const left = Math.max(0, Math.min(width-w, x-offset));
        return {index, left, right: left+w, priority: !marker.edge ? 2 : index === 0 || index === labels.length-1 ? 0 : 1};
      }).sort((a,b)=>a.priority-b.priority);
      const shown: typeof candidates = [];
      const next: LabelPosition[] = [];
      for (const item of candidates) {
        const hidden = shown.some(old => old.left < item.right+5 && item.left < old.right+5);
        next[item.index] = {left:item.left, hidden};
        if (!hidden) shown.push(item);
      }
      setPositions((previous) =>
        previous.length === next.length &&
        next.every(
          (position, index) =>
            position.left === previous[index].left &&
            position.hidden === previous[index].hidden,
        )
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(axis);
    labels.forEach((label) => observer.observe(label));
    return () => observer.disconnect();
  }, [markers, locale]);
  return (
    <div
      ref={axisRef}
      className="relative shadow-[inset_0_1px_0_0_var(--chart-grid)] text-caption text-muted-foreground"
      style={{ height: 24 }}
    >
      {markers.map((marker, index) => {
        const position = positions[index];
        const value = new Intl.DateTimeFormat(locale, {
          hour: "numeric",
          minute: "2-digit",
          ...(marker.edge && locale.startsWith("zh") ? { hour12: true, dayPeriod: "short" as const } : {}),
          timeZone: marker.timezone,
        }).format(marker.timestamp);
        return (
          <span
            key={`${marker.timestamp}-${index}`}
            data-sleep-time-label="true"
            className="absolute whitespace-nowrap tabular-nums"
            style={{
              top: 4,
              visibility: position?.hidden ? "hidden" : undefined,
              left: position ? position.left : `${marker.x / 10}%`,
              transform: position
                ? undefined
                : marker.edge === "start"
                  ? undefined
                  : marker.edge === "end"
                    ? "translateX(-100%)"
                    : "translateX(-50%)",
            }}
          >
            {marker.edge ? (
              <span>
                {t(marker.edge === "start" ? "chart.start" : "chart.end")}{" "}
                {value}
              </span>
            ) : (
              value
            )}
          </span>
        );
      })}
    </div>
  );
}
