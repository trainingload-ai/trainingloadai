"use client";

import * as React from "react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);
const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);

const pad2 = (value: number) => String(value).padStart(2, "0");

export function DesktopTimeSelectPopover({
  hour,
  minute,
  timeFormat,
  locale,
  label,
  displayValue,
  compactRow = false,
  onChange,
}: {
  hour: number;
  minute: number;
  timeFormat: "12h" | "24h";
  locale: string;
  label: string;
  displayValue: string;
  /** Compact inline row layout for non-PC tablet widths (`md` to `< pc`). */
  compactRow?: boolean;
  onChange: (nextTimeStr: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const hourListRef = React.useRef<HTMLDivElement | null>(null);
  const minuteListRef = React.useRef<HTMLDivElement | null>(null);
  const twelveHour = timeFormat === "12h";
  const currentPeriod: 0 | 1 = hour >= 12 ? 1 : 0;
  const displayHour = twelveHour ? hour % 12 || 12 : hour;

  const periodLabels = React.useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      hour12: true,
    });
    return [0, 1].map(
      (period) =>
        formatter
          .formatToParts(new Date(2026, 0, 1, period * 12))
          .find((part) => part.type === "dayPeriod")?.value ??
        (period === 0 ? "AM" : "PM"),
    );
  }, [locale]);

  const unitLabels = React.useMemo(() => {
    const format = (unit: "hour" | "minute") =>
      new Intl.NumberFormat(locale, {
        style: "unit",
        unit,
        unitDisplay: "short",
      })
        .formatToParts(1)
        .find((part) => part.type === "unit")?.value ?? unit;
    return { hour: format("hour"), minute: format("minute") };
  }, [locale]);

  React.useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      hourListRef.current
        ?.querySelector<HTMLElement>('[aria-selected="true"]')
        ?.scrollIntoView?.({ block: "center" });
      minuteListRef.current
        ?.querySelector<HTMLElement>('[aria-selected="true"]')
        ?.scrollIntoView?.({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const commit = (nextHour24: number, nextMinute: number) => {
    onChange(`${pad2(nextHour24)}:${pad2(nextMinute)}`);
  };

  const selectHour = (selected: number) => {
    const nextHour24 = twelveHour
      ? (selected % 12) + currentPeriod * 12
      : selected;
    commit(nextHour24, minute);
  };

  const selectMinute = (selected: number) => {
    commit(hour, selected);
  };

  const selectPeriod = (nextPeriod: 0 | 1) => {
    const nextHour24 = (hour % 12) + nextPeriod * 12;
    commit(nextHour24, minute);
  };

  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compactRow ? (
          <button
            type="button"
            data-slot="strength-log-time-select-trigger"
            aria-label={label}
            className="flex min-h-9 w-full items-center justify-between gap-3 rounded-control text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-muted-foreground">{label}</span>
            <span className="ms-auto tabular-nums">{displayValue}</span>
            <HugeIcon
              icon={ArrowDown01Icon}
              className="size-3 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        ) : (
          <button
            type="button"
            data-slot="strength-log-time-select-trigger"
            aria-label={label}
            className="flex h-9 w-full items-center justify-between gap-2 rounded-control bg-card px-3 text-sm tabular-nums text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="truncate">{displayValue}</span>
            <HugeIcon
              icon={ArrowDown01Icon}
              className="size-3 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        data-slot="strength-log-time-select-popover"
        align="start"
        sideOffset={4}
        onEscapeKeyDown={(event) => event.stopPropagation()}
        className="w-auto p-2"
      >
        <div className="flex items-start gap-2">
          <div className="flex flex-col gap-1">
            <span className="px-2 py-1 text-center text-caption font-medium text-muted-foreground">
              {unitLabels.hour}
            </span>
            <div
              ref={hourListRef}
              role="listbox"
              aria-label={unitLabels.hour}
              className="flex h-52 w-16 flex-col gap-1 overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]"
            >
              {(twelveHour ? HOURS_12 : HOURS_24).map((h) => {
                const selected = h === displayHour;
                return (
                  <button
                    key={h}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectHour(h)}
                    className={cn(
                      "flex h-8 w-full shrink-0 cursor-pointer items-center justify-center rounded-control text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-muted font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-surface hover:text-foreground",
                    )}
                  >
                    {pad2(h)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="px-2 py-1 text-center text-caption font-medium text-muted-foreground">
              {unitLabels.minute}
            </span>
            <div
              ref={minuteListRef}
              role="listbox"
              aria-label={unitLabels.minute}
              className="flex h-52 w-16 flex-col gap-1 overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]"
            >
              {MINUTES_60.map((m) => {
                const selected = m === minute;
                return (
                  <button
                    key={m}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectMinute(m)}
                    className={cn(
                      "flex h-8 w-full shrink-0 cursor-pointer items-center justify-center rounded-control text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected
                        ? "bg-muted font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-surface hover:text-foreground",
                    )}
                  >
                    {pad2(m)}
                  </button>
                );
              })}
            </div>
          </div>

          {twelveHour ? (
            <div className="flex flex-col gap-1">
              <span className="px-2 py-1 text-center text-caption font-medium text-muted-foreground">
                &nbsp;
              </span>
              <div
                role="listbox"
                aria-label={label}
                className="flex w-16 flex-col gap-1 p-1"
              >
                {([0, 1] as const).map((period) => {
                  const selected = currentPeriod === period;
                  return (
                    <button
                      key={period}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectPeriod(period)}
                      className={cn(
                        "flex h-8 w-full shrink-0 cursor-pointer items-center justify-center rounded-control text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected
                          ? "bg-muted font-semibold text-foreground"
                          : "text-muted-foreground hover:bg-surface hover:text-foreground",
                      )}
                    >
                      {periodLabels[period]}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
