"use client";

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { WheelColumn } from "@/components/ui/wheel-column";
import { cn } from "@/lib/utils";
import { WORKOUT_CONTROL_STYLE } from "./workout-control-style";

const MINUTES = Array.from({ length: 60 }, (_, n) => n);
const HOURS = Array.from({ length: 169 }, (_, n) => n);
const PACE_MINUTES = Array.from({ length: 181 }, (_, n) => n);
const retain = (options: number[], value: number) =>
  options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
const padded = (value: number) =>
  String(Number(value.toFixed(6))).padStart(2, "0");

export function WorkoutTimeField({
  value,
  onChange,
  label,
  hours = false,
  disabled = false,
  compact = false,
  className,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  label: string;
  hours?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const locale = useLocale();
  const t = useTranslations("LogStrengthActivityDialog");
  const valueId = useId();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(0);
  const [openingValue, setOpeningValue] = useState(0);
  const hour = Math.floor(draft / 3600);
  const minute = Math.floor((hours ? draft % 3600 : draft) / 60);
  const second = Number((draft % 60).toFixed(6));
  const hourOptions = useMemo(
    () => retain(HOURS, Math.floor(openingValue / 3600)),
    [openingValue],
  );
  const minuteOptions = useMemo(
    () =>
      retain(
        hours ? MINUTES : PACE_MINUTES,
        Math.floor((hours ? openingValue % 3600 : openingValue) / 60),
      ),
    [hours, openingValue],
  );
  const secondOptions = useMemo(
    () => retain(MINUTES, Number((openingValue % 60).toFixed(6))),
    [openingValue],
  );
  const unitLabels = useMemo(() => {
    if (!open) return undefined;
    const format = (name: "hour" | "minute" | "second") =>
      new Intl.NumberFormat(locale, {
        style: "unit",
        unit: name,
        unitDisplay: "long",
      })
        .formatToParts(1)
        .find((part) => part.type === "unit")?.value ?? name;
    return {
      hour: format("hour"),
      minute: format("minute"),
      second: format("second"),
    };
  }, [locale, open]);
  const unit = (name: "hour" | "minute" | "second") =>
    unitLabels?.[name] ?? name;
  const total =
    typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : 0;
  const display = hours
    ? `${padded(Math.floor(total / 3600))}:${padded(Math.floor((total % 3600) / 60))}:${padded(total % 60)}`
    : `${padded(Math.floor(total / 60))}:${padded(total % 60)}`;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(total);
          setOpeningValue(total);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-slot="workout-time-field"
          aria-label={label}
          aria-describedby={valueId}
          disabled={disabled}
          style={{
            ...(compact ? WORKOUT_CONTROL_STYLE : undefined),
            width: "max-content",
            minWidth: hours ? "7rem" : "5.25rem",
            flex: "0 0 auto",
          }}
          className={cn(
            "flex h-9 min-w-0 items-center justify-between gap-2 rounded-control bg-card px-2 text-body tabular-nums transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
            className,
          )}
        >
          <span id={valueId}>{display}</span>
          <HugeIcon icon={ArrowDown01Icon}
            aria-hidden="true"
            className="size-3 text-muted-foreground"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        animated={false}
        aria-labelledby={titleId}
        align="start"
        collisionPadding={12}
        className="w-64 max-w-[calc(100vw-1.5rem)] p-3"
        style={{ backgroundColor: "var(--popover)", backdropFilter: "none" }}
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        <h3 id={titleId} className="mb-2 text-xs font-medium">
          {label}
        </h3>
        <div className="flex gap-2">
          {hours ? (
            <div className="min-w-0 flex-1 text-center">
              <div className="text-xs text-muted-foreground">
                {unit("hour")}
              </div>
              <WheelColumn
                size="sm"
                value={hour}
                options={hourOptions}
                label={unit("hour")}
                format={padded}
                onChange={(next) =>
                  setDraft(next * 3600 + minute * 60 + second)
                }
              />
            </div>
          ) : null}
          <div className="min-w-0 flex-1 text-center">
            <div className="text-xs text-muted-foreground">
              {unit("minute")}
            </div>
            <WheelColumn
              size="sm"
              value={minute}
              options={minuteOptions}
              label={unit("minute")}
              format={padded}
              onChange={(next) =>
                setDraft((hours ? hour * 3600 : 0) + next * 60 + second)
              }
            />
          </div>
          <div className="min-w-0 flex-1 text-center">
            <div className="text-xs text-muted-foreground">
              {unit("second")}
            </div>
            <WheelColumn
              size="sm"
              value={second}
              options={secondOptions}
              label={unit("second")}
              format={padded}
              onChange={(next) =>
                setDraft((hours ? hour * 3600 : 0) + minute * 60 + next)
              }
            />
          </div>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button size="compact" variant="ghost" onClick={() => setOpen(false)}>
            {t("cancel")}
          </Button>
          <Button
            size="compact"
            onClick={() => {
              onChange(draft > 0 ? draft : undefined);
              setOpen(false);
            }}
          >
            {t("pickerDone")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
