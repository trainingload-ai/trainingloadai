"use client";

import { RefreshIcon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";

type RetryAction = {
  onRetry: () => void;
  retrying?: boolean;
};

export function ChartRetryButton({
  onRetry,
  retrying,
  label,
}: RetryAction & { label?: string }) {
  const t = useTranslations("ErrorBoundary");
  return (
    <button
      type="button"
      disabled={retrying}
      onClick={onRetry}
      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-control bg-muted px-3 text-caption font-medium text-foreground hover:bg-secondary disabled:opacity-60 pc:min-h-8"
    >
      <HugeIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
      {label ?? t("retry")}
    </button>
  );
}

export function ChartRetry({
  offline,
  compact,
  className,
  role = "status",
  ...action
}: RetryAction & {
  offline?: boolean;
  compact?: boolean;
  className?: string;
  role?: "alert" | "status";
}) {
  const t = useTranslations("ErrorBoundary");
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 text-caption text-muted-foreground",
        compact ? "justify-between" : "justify-center",
        className,
      )}
    >
      <span role={role}>
        {t(offline ? "offline" : "loadFailed")}
      </span>
      {!offline && <ChartRetryButton {...action} />}
    </div>
  );
}
