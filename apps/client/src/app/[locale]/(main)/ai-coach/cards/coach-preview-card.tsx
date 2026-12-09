"use client";

import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function CoachPreviewCard({
  title,
  subtitle,
  icon: Icon,
  actionLabel,
  onOpen,
  children,
  actions,
  disabled = false,
  actionsClassName,
  trailingValue,
}: {
  title: string;
  subtitle?: string;
  icon: LucideIcon;
  actionLabel?: string;
  onOpen?: () => void;
  children?: ReactNode;
  actions?: ReactNode;
  disabled?: boolean;
  actionsClassName?: string;
  trailingValue?: ReactNode;
}) {
  return (
    <article
      className={cn(
        "relative w-full min-w-0 rounded-lg border border-border/40 bg-muted/45 px-2.5 py-2 transition-colors",
        children ? "space-y-1.5" : "",
        onOpen && !disabled && "hover:bg-muted/75",
      )}
    >
      <header className="flex items-center gap-2">
        <Icon
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h3 className="truncate text-xs font-semibold text-foreground">
              {onOpen ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={disabled ? undefined : onOpen}
                  className="text-start after:absolute after:inset-0 after:rounded-lg disabled:cursor-default focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  {title}
                  {actionLabel ? (
                    <span className="sr-only"> · {actionLabel}</span>
                  ) : null}
                </button>
              ) : (
                title
              )}
            </h3>
            {subtitle ? (
              <p className="truncate text-[10px] text-muted-foreground/80">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        {trailingValue ? (
          <div className="flex shrink-0 items-baseline gap-1.5 text-right">
            {trailingValue}
          </div>
        ) : null}
        {onOpen && !disabled ? (
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground/70"
          />
        ) : null}
      </header>
      {children}
      {actions ? (
        <footer
          className={cn("relative z-10 w-fit max-w-full", actionsClassName)}
        >
          {actions}
        </footer>
      ) : null}
    </article>
  );
}

export function CoachPreviewMetrics({
  items,
}: {
  items: readonly { label: string; value: ReactNode }[];
}) {
  if (!items.length) return null;
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.25rem),1fr))] gap-2">
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="min-w-0 rounded-control bg-background/65 px-2.5 py-2"
        >
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
