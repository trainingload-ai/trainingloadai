"use client";

import {
  AiChat02Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/api/notifications";
import {
  getNotificationPreview,
  resolveNotificationDisplay,
  type NotificationTone,
} from "@/lib/notification-display";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore } from "@/lib/store";

const toneStyles: Record<
  NotificationTone,
  {
    row: string;
    iconWrap: string;
    icon: string;
    chip: string;
    iconData: HugeIconData;
  }
> = {
  success: {
    row: "bg-success-soft hover:bg-success/15",
    iconWrap:
      "bg-[hsl(var(--emerald-500)/0.1)] text-[hsl(var(--emerald-700))] dark:text-[hsl(var(--emerald-300))]",
    icon: "text-[hsl(var(--emerald-700))] dark:text-[hsl(var(--emerald-300))]",
    chip: "bg-[hsl(var(--emerald-500)/0.1)] text-[hsl(var(--emerald-700))] dark:bg-[hsl(var(--emerald-500)/0.15)] dark:text-[hsl(var(--emerald-300))]",
    iconData: CheckmarkCircle02Icon,
  },
  warning: {
    row: "bg-warning-soft hover:bg-warning/15",
    iconWrap:
      "bg-[hsl(var(--amber-500)/0.12)] text-[hsl(var(--amber-700))] dark:text-[hsl(var(--amber-300))]",
    icon: "text-[hsl(var(--amber-700))] dark:text-[hsl(var(--amber-300))]",
    chip: "bg-[hsl(var(--amber-500)/0.12)] text-[hsl(var(--amber-800))] dark:bg-[hsl(var(--amber-500)/0.15)] dark:text-[hsl(var(--amber-300))]",
    iconData: Alert02Icon,
  },
  insight: {
    row: "bg-info-soft hover:bg-info/15",
    iconWrap:
      "bg-[hsl(var(--sky-500)/0.1)] text-[hsl(var(--sky-700))] dark:text-[hsl(var(--sky-300))]",
    icon: "text-[hsl(var(--sky-700))] dark:text-[hsl(var(--sky-300))]",
    chip: "bg-[hsl(var(--sky-500)/0.1)] text-[hsl(var(--sky-700))] dark:bg-[hsl(var(--sky-500)/0.15)] dark:text-[hsl(var(--sky-300))]",
    iconData: AiChat02Icon,
  },
  neutral: {
    row: "bg-card shadow-card hover:bg-muted/60",
    iconWrap: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300",
    icon: "text-neutral-700 dark:text-neutral-300",
    chip: "bg-neutral-500/10 text-neutral-700 dark:bg-white/10 dark:text-neutral-300",
    iconData: Notification01Icon,
  },
};

function formatCompactNotificationTime(
  iso: string,
  locale: string,
  timeFormat: string,
) {
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      ...clockIntlOptions(timeFormat),
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function NotificationUnreadDot({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span
      className="pointer-events-none absolute -end-1 -top-1 size-2 rounded-full bg-brand ring-1 ring-background"
      aria-hidden
    />
  );
}

export function NotificationListRow({
  item,
  onClick,
  unreadLabel,
}: {
  item: NotificationItem;
  onClick: () => void;
  unreadLabel: string;
}) {
  const locale = useLocale();
  const t = useTranslations("notifications");
  const timeFormat = useStore((state) => state.timeFormat);
  const display = resolveNotificationDisplay(item, t);
  const { title, bodyMarkdown } = display;
  const preview = display.preview ?? getNotificationPreview(bodyMarkdown);
  const time = formatCompactNotificationTime(
    item.createdAt,
    locale,
    timeFormat,
  );
  const isUnread = !item.readAt;
  const tone = toneStyles[display.tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative w-full rounded-card px-4 py-3 text-left transition-colors",
        isUnread ? tone.row : toneStyles.neutral.row,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-control",
            isUnread ? tone.iconWrap : toneStyles.neutral.iconWrap,
          )}
          aria-hidden
        >
          <HugeIcon
            icon={tone.iconData}
            className={cn(
              "h-4 w-4",
              isUnread ? tone.icon : toneStyles.neutral.icon,
            )}
          />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-caption font-medium uppercase text-muted-foreground">
                  {display.eyebrow}
                </span>
                {isUnread ? (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[hsl(var(--emerald-500))]" />
                ) : null}
              </div>
              <div
                className={cn(
                  "mt-1 line-clamp-2 text-body leading-snug",
                  isUnread ? "font-semibold" : "font-medium",
                )}
              >
                {title}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="whitespace-nowrap text-caption text-muted-foreground">
                {time}
              </span>
              {isUnread ? (
                <Badge
                  variant="secondary"
                  className="hidden rounded-badge bg-brand-soft px-2 py-0 text-caption text-brand-text sm:inline-flex"
                >
                  {unreadLabel}
                </Badge>
              ) : null}
            </div>
          </div>

          {preview ? (
            <div className="mt-2 line-clamp-2 text-caption leading-relaxed text-muted-foreground">
              {preview}
            </div>
          ) : null}

          {display.summary.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {display.summary.map((summary) => (
                <span
                  key={`${summary.label}:${summary.value}`}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-badge px-2 text-caption font-medium",
                    toneStyles[summary.tone ?? "neutral"].chip,
                  )}
                >
                  <span className="text-muted-foreground">{summary.label}</span>
                  <span>{summary.value}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </button>
  );
}
