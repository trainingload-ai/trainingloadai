import { useEffect, useMemo, useState, type RefObject } from "react";
import dayjs, { type Dayjs } from "dayjs";
import {
  useCalendarDayMarkers,
  type CalendarDayMarker,
} from "@/api/calendar-markers";
import { calendarScrollFetchRange, type CalendarDateWindowYmd } from "./utils";

// A tall viewport can show dates beyond the initial month before the scroll
// controller changes months. Observe just the first uncovered cell on each side.
function useMarkerExtension(
  viewport: RefObject<HTMLElement | null>,
  edge: string | undefined,
  start: string | undefined,
  end: string | undefined,
  continues: boolean,
  weekStartsOn: number | undefined,
) {
  const [visibleEdge, setVisibleEdge] = useState<string>();
  const enabled = !!edge && (continues || visibleEdge === edge);
  // A changed week start remounts the rows, including the observed cell.
  useEffect(() => {
    const root = viewport.current;
    if (
      !root ||
      !edge ||
      enabled ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const cell = root.querySelector(`[data-calendar-date="${edge}"]`);
    if (!cell) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setVisibleEdge(edge);
      },
      { root },
    );
    observer.observe(cell);
    return () => observer.disconnect();
  }, [edge, enabled, viewport, weekStartsOn]);
  const { data } = useCalendarDayMarkers(start, end, enabled);
  return enabled ? data : undefined;
}

export function useCalendarStageMarkers(
  viewport: RefObject<HTMLElement | null>,
  currentMonth: Dayjs,
  weeks: Dayjs[][],
  desktopScroll: boolean,
  initialWindow?: CalendarDateWindowYmd,
) {
  const { start, end } = desktopScroll
    ? calendarScrollFetchRange(currentMonth)
    : {
        start: (weeks[0]?.[0] ?? currentMonth.startOf("month")).subtract(
          42,
          "day",
        ),
        end: (weeks.at(-1)?.[6] ?? currentMonth.endOf("month")).add(42, "day"),
      };
  const first = start.format("YYYY-MM-DD");
  const last = end.format("YYYY-MM-DD");
  const { data: markers } = useCalendarDayMarkers(
    initialWindow?.start ?? first,
    initialWindow?.end ?? last,
  );

  // A marker touching a boundary may be part of a longer editable span.
  // Only request the missing half, preserving the hydrated dates throughout.
  const before =
    initialWindow &&
    dayjs(initialWindow.start).subtract(1, "day").format("YYYY-MM-DD");
  const after =
    initialWindow &&
    dayjs(initialWindow.end).add(1, "day").format("YYYY-MM-DD");
  const weekStartsOn = weeks[0]?.[0]?.day();
  const earlier = useMarkerExtension(
    viewport,
    before,
    first,
    before,
    !!markers?.some((marker) => marker.date === initialWindow?.start),
    weekStartsOn,
  );
  const later = useMarkerExtension(
    viewport,
    after,
    after,
    last,
    !!markers?.some((marker) => marker.date === initialWindow?.end),
    weekStartsOn,
  );
  return useMemo(() => {
    const byDate: Record<string, CalendarDayMarker> = {};
    for (const batch of [earlier, markers, later]) {
      for (const marker of batch ?? []) byDate[marker.date] = marker;
    }
    return byDate;
  }, [earlier, markers, later]);
}
