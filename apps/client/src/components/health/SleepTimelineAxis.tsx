"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

export type SleepAxisMarker = {
  timestamp: number;
  x: number;
  edge?: "start" | "end";
  timezone?: string;
};
type LabelPosition = { left: number; row: number };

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
      const candidates = labels
        .map((label, index) => {
          const labelWidth = label.getBoundingClientRect().width;
          const marker = markers[index];
          const anchor = (marker.x / 1000) * width;
          const preferred =
            anchor -
            (marker.edge === "start"
              ? 0
              : marker.edge === "end"
                ? labelWidth
                : labelWidth / 2);
          return {
            index,
            width: labelWidth,
            left: Math.max(0, Math.min(width - labelWidth, preferred)),
          };
        })
        .sort((a, b) => a.left - b.left || a.index - b.index);
      const rowEnds: number[] = [];
      const next: LabelPosition[] = [];
      for (const label of candidates) {
        let row = rowEnds.findIndex((end) => end + 6 <= label.left);
        if (row < 0) row = rowEnds.length;
        rowEnds[row] = label.left + label.width;
        next[label.index] = { left: label.left, row };
      }
      setPositions((previous) =>
        previous.length === next.length &&
        next.every(
          (position, index) =>
            position.left === previous[index].left &&
            position.row === previous[index].row,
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
  const rowCount =
    Math.max(0, ...positions.map((position) => position.row)) + 1;
  return (
    <div
      ref={axisRef}
      className="relative col-start-2 border-t border-border/80 text-mobile-unit text-muted-foreground pc:text-[10px]"
      style={{ height: rowCount * 18 + 6 }}
    >
      {markers.map((marker, index) => {
        const position = positions[index];
        const value = new Intl.DateTimeFormat(locale, {
          hour: "numeric",
          minute: "2-digit",
          ...(marker.edge ? { hour12: true, dayPeriod: "short" as const } : {}),
          timeZone: marker.timezone,
        }).format(marker.timestamp);
        return (
          <span
            key={`${marker.timestamp}-${index}`}
            data-sleep-time-label="true"
            className="absolute whitespace-nowrap tabular-nums"
            style={{
              top: 4 + (position?.row ?? 0) * 18,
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
              <span className="rounded-control bg-muted px-1 py-0.5">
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
