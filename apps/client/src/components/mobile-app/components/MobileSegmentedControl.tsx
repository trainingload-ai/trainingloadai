"use client";

import { cn } from "@/lib/utils";

export function MobileSegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex h-[52px] rounded-control bg-muted p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          data-tap-feedback="false"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-11 min-w-0 flex-1 touch-manipulation truncate rounded-xs px-1 text-mobile-body transition-colors motion-reduce:transition-none active:bg-primary active:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            value === option.value
              ? "bg-card font-medium text-card-foreground shadow-sm dark:bg-background dark:text-foreground"
              : "text-muted-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
