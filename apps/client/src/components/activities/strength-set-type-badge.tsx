"use client";

import * as React from "react";
import type { StrengthSetType } from "@shared/strength-workout-ir";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const SET_TYPE_CYCLE: readonly StrengthSetType[] = [
  "WORK",
  "WARMUP",
  "FAILURE",
  "DROP",
];

function nextSetType(current: StrengthSetType): StrengthSetType {
  const index = SET_TYPE_CYCLE.indexOf(current);
  return SET_TYPE_CYCLE[(index + 1) % SET_TYPE_CYCLE.length];
}

export function StrengthSetTypeBadge({
  setType,
  workIndex,
  onChange,
  labels,
  disabled = false,
}: {
  setType: StrengthSetType;
  workIndex: number;
  onChange: (next: StrengthSetType) => void;
  disabled?: boolean;
  labels: {
    chooseType: string;
    work: string;
    warmup: string;
    warmupShort: string;
    failure: string;
    failureShort: string;
    drop: string;
    dropShort: string;
  };
}) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const timerRef = React.useRef<number | null>(null);
  const longPressedRef = React.useRef(false);

  const clearTimer = React.useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  React.useEffect(() => clearTimer, [clearTimer]);

  const badge =
    setType === "WARMUP"
      ? labels.warmupShort
      : setType === "FAILURE"
        ? labels.failureShort
        : setType === "DROP"
          ? labels.dropShort
          : String(workIndex);

  const badgeStyle = {
    WORK: "bg-card text-foreground hover:bg-muted",
    WARMUP:
      "bg-[hsl(var(--amber-500)/0.15)] text-[hsl(var(--amber-800))] hover:bg-[hsl(var(--amber-500)/0.2)] dark:bg-[hsl(var(--amber-400)/0.15)] dark:text-[hsl(var(--amber-300))] dark:hover:bg-[hsl(var(--amber-400)/0.2)]",
    FAILURE:
      "bg-palette-rose-500/15 text-palette-rose-700 hover:bg-palette-rose-500/20 dark:bg-palette-rose-400/15 dark:text-palette-rose-300 dark:hover:bg-palette-rose-400/20",
    DROP: "bg-[hsl(var(--sky-500)/0.15)] text-[hsl(var(--sky-800))] hover:bg-[hsl(var(--sky-500)/0.2)] dark:bg-[hsl(var(--sky-400)/0.15)] dark:text-[hsl(var(--sky-300))] dark:hover:bg-[hsl(var(--sky-400)/0.2)]",
  }[setType];

  const ariaLabel =
    setType === "WARMUP"
      ? labels.warmup
      : setType === "FAILURE"
        ? labels.failure
        : setType === "DROP"
          ? labels.drop
          : `${labels.work} ${workIndex}`;

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={labels.chooseType}
          disabled={disabled}
          aria-label={ariaLabel}
          onPointerDown={(e) => {
            // Prevent Radix DropdownMenuTrigger from opening immediately on tap.
            e.preventDefault();
            if (disabled || e.button !== 0) return;
            longPressedRef.current = false;
            clearTimer();
            timerRef.current = window.setTimeout(() => {
              longPressedRef.current = true;
              setMenuOpen(true);
            }, 380);
          }}
          onPointerUp={clearTimer}
          onPointerLeave={clearTimer}
          onPointerCancel={clearTimer}
          onContextMenu={(e) => {
            e.preventDefault();
            if (disabled) return;
            clearTimer();
            longPressedRef.current = true;
            setMenuOpen(true);
          }}
          onClick={(e) => {
            e.preventDefault();
            clearTimer();
            if (longPressedRef.current) {
              longPressedRef.current = false;
              return;
            }
            onChange(nextSetType(setType));
          }}
          className={cn(
            "inline-flex h-11 w-full select-none items-center justify-center rounded-control text-xs font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring pc:h-8",
          )}
        >
          <span
            className={cn(
              "inline-flex h-9 w-full items-center justify-center whitespace-nowrap rounded-control px-1 transition-colors pc:h-8",
              badgeStyle,
            )}
          >
            {badge}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-36">
        <DropdownMenuRadioGroup
          value={setType}
          onValueChange={(value) => {
            onChange(value as StrengthSetType);
            setMenuOpen(false);
          }}
        >
          <DropdownMenuRadioItem value="WORK">
            {labels.work}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="WARMUP">
            {labels.warmup}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="FAILURE">
            {labels.failure}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="DROP">
            {labels.drop}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
