"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type SessionTag = { id: string; label: string; className: string };
const TAG_CLASS = "min-w-0 max-w-full truncate rounded-compact border border-l-4 px-2 py-1 text-mobile-caption font-medium leading-4 pc:text-xs";
const OVERFLOW_CLASS = "shrink-0 rounded-compact border border-border bg-muted px-2 py-1 text-mobile-caption font-medium leading-4 tabular-nums text-muted-foreground pc:text-xs";
const TAG_GAP = 6;

// A fixed 90px agenda row has room for two tag lines. Reserve space for +N
// before choosing which sessions fit, including after a viewport/font change.
export function visibleCalendarTagCount(widths: number[], availableWidth: number, overflowWidth: number, itemCount: number) {
  for (let count = widths.length; count >= 0; count--) {
    const items = widths.slice(0, count);
    if (itemCount > count) items.push(overflowWidth);
    let line = 1;
    let used = 0;
    for (const width of items) {
      const size = Math.min(width, availableWidth);
      if (used > 0 && used + TAG_GAP + size > availableWidth) {
        line++;
        used = size;
      } else {
        used += (used > 0 ? TAG_GAP : 0) + size;
      }
    }
    if (line <= 2) return count;
  }
  return 0;
}

export function MobileCalendarSessionTags({ tags, itemCount, className, children }: {
  tags: SessionTag[];
  itemCount: number;
  className?: string;
  children?: ReactNode;
}) {
  const measurementRef = useRef<HTMLSpanElement>(null);
  const [visibleCount, setVisibleCount] = useState(tags.length);
  useLayoutEffect(() => {
    const measurement = measurementRef.current;
    if (!measurement) return;
    const measure = () => {
      const available = measurement.clientWidth;
      if (available <= 0) return;
      const items = Array.from(measurement.children) as HTMLElement[];
      const widths = items.slice(0, -1).map((item) => item.getBoundingClientRect().width);
      setVisibleCount(visibleCalendarTagCount(widths, available, items.at(-1)?.getBoundingClientRect().width ?? 0, itemCount));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(measurement);
    for (const item of measurement.children) observer.observe(item);
    return () => observer.disconnect();
  }, [itemCount, tags]);
  const overflowCount = itemCount - Math.min(tags.length, visibleCount);

  return (
    <span className={cn("min-h-0 min-w-0 flex-1", className)}>
      <span className="relative block">
      <span ref={measurementRef} aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 flex flex-col items-start">
        {tags.map((tag) => <span key={tag.id} data-label={tag.label} className={cn(TAG_CLASS, "before:content-[attr(data-label)]", tag.className)} />)}
        <span className={OVERFLOW_CLASS}>+{itemCount}</span>
      </span>
      <span className="flex min-w-0 flex-wrap items-start gap-1.5">
        {tags.slice(0, visibleCount).map((tag) => (
          <span key={tag.id} data-slot="calendar-session-tag" title={tag.label} className={cn(TAG_CLASS, tag.className)}>{tag.label}</span>
        ))}
        {overflowCount > 0 ? <span className={OVERFLOW_CLASS}>+{overflowCount}</span> : null}
        {children}
      </span>
      </span>
    </span>
  );
}
