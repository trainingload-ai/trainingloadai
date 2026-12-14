"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import dayjs from "dayjs";
import MonthYearPicker from "./MonthYearPicker";
import { useTranslations } from "next-intl";

interface CalendarHeaderProps {
  monthLabel: string;
  displayMode: "week" | "month";
  showDisplayModeToggle?: boolean;
  onDisplayModeChange?: (mode: "week" | "month") => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  currentMonthDate: Date;
  onMonthChange: (month: Date) => void;
  variant?: "default" | "toolbar";
  trailingAction?: React.ReactNode;
}

const CalendarHeader: React.FC<CalendarHeaderProps> = ({
  monthLabel,
  displayMode,
  showDisplayModeToggle = true,
  onDisplayModeChange,
  onPrev,
  onNext,
  onToday,
  currentMonthDate,
  onMonthChange,
  variant = "default",
  trailingAction,
}) => {
  const t = useTranslations("CalendarHeader");

  if (variant === "toolbar") {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 min-w-0 max-w-full gap-1 rounded-md px-2 text-left text-xs font-semibold tracking-tight text-foreground"
            >
              <span className="truncate">{monthLabel}</span>
              <HugeIcon icon={ArrowDown01Icon} className="size-3.5 shrink-0 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <MonthYearPicker
              value={currentMonthDate}
              onChange={(date) => onMonthChange(date)}
              fromYear={2000}
              toYear={dayjs().year() + 5}
            />
          </PopoverContent>
        </Popover>

        <span aria-hidden="true" className="h-3.5 w-px bg-track" />

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-compact"
            onClick={onPrev}
            aria-label={t("prevMonth")}
            title={t("prevMonth")}
          >
            <HugeIcon icon={ArrowLeft01Icon} className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={onToday}
          >
            {t("today")}
          </Button>
          <Button
            variant="ghost"
            size="icon-compact"
            onClick={onNext}
            aria-label={t("nextMonth")}
            title={t("nextMonth")}
          >
            <HugeIcon icon={ArrowRight01Icon} className="size-3.5" />
          </Button>
        </div>

        {trailingAction ? (
          <>
            <span aria-hidden="true" className="h-3.5 w-px bg-track" />
            {trailingAction}
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 md:flex-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-w-0 max-w-full px-2 text-left text-md font-semibold tracking-tight"
                >
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className="truncate">{monthLabel}</span>
                    <HugeIcon icon={ArrowDown01Icon} className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <MonthYearPicker
                  value={currentMonthDate}
                  onChange={(date) => onMonthChange(date)}
                  fromYear={2000}
                  toYear={dayjs().year() + 5}
                />
              </PopoverContent>
            </Popover>

            <div className="flex items-center gap-1 rounded-md bg-background/80">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onPrev}
                aria-label={t("prevMonth")}
              >
                <HugeIcon icon={ArrowLeft01Icon} className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="px-3"
                onClick={onToday}
              >
                {t("today")}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onNext}
                aria-label={t("nextMonth")}
              >
                <HugeIcon icon={ArrowRight01Icon} className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {showDisplayModeToggle && onDisplayModeChange ? (
          <div className="hidden shrink-0 md:flex">
            <div className="inline-flex rounded-md bg-neutral-100 dark:bg-muted/45 p-1">
              {(["week", "month"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onDisplayModeChange(mode)}
                  className={cn(
                    "rounded-control px-3 py-2 text-body font-medium transition-colors",
                    displayMode === mode
                      ? "bg-background text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {mode === "week" ? t("weekMode") : t("monthMode")}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default CalendarHeader;
