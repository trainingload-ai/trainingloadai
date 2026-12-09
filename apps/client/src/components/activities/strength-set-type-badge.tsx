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
  size = "sm",
}: {
  setType: StrengthSetType;
  workIndex: number;
  onChange: (next: StrengthSetType) => void;
  disabled?: boolean;
  size?: "sm" | "default";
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
    WARMUP: "bg-warning-soft text-warning hover:bg-warning-soft/80",
    FAILURE: "bg-destructive-soft text-destructive hover:bg-destructive-soft/80",
    DROP: "bg-info-soft text-info hover:bg-info-soft/80",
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
            "inline-flex h-11 w-full select-none items-center justify-center rounded-control text-xs font-semibold tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
            size === "default" ? "pc:h-9" : "pc:h-8",
          )}
        >
          <span
            className={cn(
              "inline-flex h-9 w-full items-center justify-center whitespace-nowrap rounded-control px-1 transition-colors",
              size === "default" ? "pc:h-9" : "pc:h-8",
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
