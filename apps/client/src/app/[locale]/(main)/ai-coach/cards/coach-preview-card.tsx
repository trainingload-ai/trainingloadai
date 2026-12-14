"use client";

import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export function CoachPreviewCard({
  title,
  subtitle,
  icon,
  actionLabel,
  onOpen,
  href,
  onNavigate,
  children,
  actions,
  disabled = false,
  actionsClassName,
  trailingValue,
}: {
  title: string;
  subtitle?: string;
  icon: HugeIconData;
  actionLabel?: string;
  onOpen?: () => void;
  href?: string;
  onNavigate?: () => void;
  children?: ReactNode;
  actions?: ReactNode;
  disabled?: boolean;
  actionsClassName?: string;
  trailingValue?: ReactNode;
}) {
  const interactive = Boolean((onOpen || href) && !disabled);
  return (
    <article
      className={cn(
        "relative w-full min-w-0 rounded-card bg-card px-4 py-3 shadow-card transition-colors",
        children ? "space-y-2" : "",
        interactive && "tap-feedback hover:bg-muted/60",
      )}
    >
      <header className="flex items-center gap-2">
        <HugeIcon
          icon={icon}
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <h3 className="truncate text-xs font-semibold text-foreground">
              {/* Keep tap feedback on the card so pointer:coarse scale/filter rules do not trap after:inset-0 inside the title trigger. */}
              {onOpen ? (
                <button
                  type="button"
                  disabled={disabled}
                  data-tap-feedback="false"
                  onClick={disabled ? undefined : onOpen}
                  className="text-start after:absolute after:inset-0 after:rounded-card disabled:cursor-default focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  {title}
                  {actionLabel ? (
                    <span className="sr-only"> · {actionLabel}</span>
                  ) : null}
                </button>
              ) : href && !disabled ? (
                <Link
                  href={href}
                  data-tap-feedback="false"
                  onClick={onNavigate}
                  className="text-start after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                >
                  {title}
                  {actionLabel ? (
                    <span className="sr-only"> · {actionLabel}</span>
                  ) : null}
                </Link>
              ) : (
                title
              )}
            </h3>
            {subtitle ? (
              <p className="truncate text-caption text-muted-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        {trailingValue ? (
          <div className="flex shrink-0 items-baseline gap-2 text-right tabular-nums">
            {trailingValue}
          </div>
        ) : null}
        {interactive ? (
          <HugeIcon
            icon={ArrowRight01Icon}
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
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
          className="min-w-0 rounded-control bg-surface px-3 py-2"
        >
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 break-words text-sm font-semibold tabular-nums">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
