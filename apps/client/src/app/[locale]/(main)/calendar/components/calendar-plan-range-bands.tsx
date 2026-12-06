import type { Dayjs } from "dayjs";
import { cn } from "@/lib/utils";
import { calendarPlanRangeClass } from "./calendar-plan-day-appearance";

export function CalendarPlanRangeBands({
  days,
  range,
  isDateIncluded,
  className,
  bandClassName,
}: {
  days: Dayjs[];
  range?: { startOfWeek: Dayjs; end: Dayjs } | null;
  isDateIncluded?: (date: Dayjs) => boolean;
  className?: string;
  bandClassName?: string;
}) {
  if (!range) return null;
  const bands: { row: number; start: number; end: number }[] = [];
  days.forEach((date, index) => {
    if (date.isBefore(range.startOfWeek, "day") || date.isAfter(range.end, "day") ||
      (isDateIncluded && !isDateIncluded(date))) return;
    const row = Math.floor(index / 7) + 1;
    const column = index % 7 + 1;
    const previous = bands.at(-1);
    if (previous?.row === row && previous.end === column) previous.end = column + 1;
    else bands.push({ row, start: column, end: column + 1 });
  });
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-x-0 grid grid-cols-7", className)}>
      {bands.map(({ row, start, end }) => (
        <div key={`${row}-${start}`} data-calendar-plan-band
          className={cn("h-7 rounded-compact", calendarPlanRangeClass, bandClassName)}
          style={{ gridRow: row, gridColumn: `${start} / ${end}` }} />
      ))}
    </div>
  );
}
