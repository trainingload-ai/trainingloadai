"use client";

import {
  AiChat02Icon,
  Alert02Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { NotificationItem } from "@/api/notifications";
import {
  getNotificationPreview,
  resolveNotificationDisplay,
  type NotificationTone,
} from "@/lib/notification-display";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore } from "@/lib/store";

export type NotificationListRowVariant = "popover" | "page";

const toneStyles: Record<
  NotificationTone,
  {
    iconWrap: string;
    icon: string;
    chip: string;
    iconData: HugeIconData;
  }
> = {
  success: {
    iconWrap: "bg-success-soft text-success",
    icon: "text-success",
    chip: "bg-success-soft text-success",
    iconData: CheckmarkCircle02Icon,
  },
  warning: {
    iconWrap: "bg-warning-soft text-warning",
    icon: "text-warning",
    chip: "bg-warning-soft text-warning",
    iconData: Alert02Icon,
  },
  insight: {
    iconWrap: "bg-info-soft text-info",
    icon: "text-info",
    chip: "bg-info-soft text-info",
    iconData: AiChat02Icon,
  },
  neutral: {
    iconWrap: "bg-muted text-muted-foreground",
    icon: "text-muted-foreground",
    chip: "bg-muted text-muted-foreground",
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
  variant = "popover",
}: {
  item: NotificationItem;
  onClick: () => void;
  unreadLabel: string;
  variant?: NotificationListRowVariant;
}) {
  const locale = useLocale();
  const t = useTranslations("notifications");
  const tActivityTitle = useTranslations("ActivityTitle");
  const timeFormat = useStore((state) => state.timeFormat);
  const display = resolveNotificationDisplay(item, t, tActivityTitle);
  const { title, bodyMarkdown } = display;
  const preview = display.preview ?? getNotificationPreview(bodyMarkdown);
  const time = formatCompactNotificationTime(
    item.createdAt,
    locale,
    timeFormat,
  );
  const isUnread = !item.readAt;
  const tone = toneStyles[display.tone];
  const isPage = variant === "page";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative flex w-full items-start gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isPage
          ? cn(
              "px-4 py-4 focus-visible:ring-inset",
              isUnread
                ? "bg-muted/40 hover:bg-muted/70"
                : "bg-transparent hover:bg-muted/45",
            )
          : cn(
              "rounded-control px-3 py-3",
              isUnread
                ? "bg-muted/55 hover:bg-muted dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                : "bg-transparent hover:bg-muted/50 dark:hover:bg-white/[0.05]",
            ),
      )}
    >
      <span
        className={cn(
          "mt-1 flex size-8 shrink-0 items-center justify-center rounded-control",
          isUnread ? tone.iconWrap : toneStyles.neutral.iconWrap,
        )}
        aria-hidden="true"
      >
        <HugeIcon
          icon={tone.iconData}
          className={cn(
            "size-4",
            isUnread ? tone.icon : toneStyles.neutral.icon,
          )}
        />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {isUnread ? (
              <span
                className="size-2 shrink-0 rounded-full bg-brand"
                aria-hidden="true"
              />
            ) : null}
            <span className="truncate text-caption font-medium text-muted-foreground">
              {display.eyebrow}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {isUnread ? (
              <>
                <span className="sr-only sm:hidden">{unreadLabel}</span>
                <span className="hidden rounded-badge bg-brand-soft px-2 py-0 text-caption font-medium text-brand-text sm:inline-flex">
                  {unreadLabel}
                </span>
              </>
            ) : null}
            <time
              dateTime={item.createdAt}
              className="whitespace-nowrap text-caption tabular-nums text-muted-foreground"
            >
              {time}
            </time>
          </div>
        </div>

        <div
          className={cn(
            "mt-1 line-clamp-2 text-body leading-snug",
            isUnread
              ? "font-semibold text-foreground"
              : "font-medium text-foreground/85",
          )}
        >
          {title}
        </div>

        {preview ? (
          <div className="mt-1 line-clamp-2 text-caption leading-relaxed text-muted-foreground">
            {preview}
          </div>
        ) : null}

        {display.summary.length ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {display.summary.map((summary) => (
              <span
                key={`${summary.label}:${summary.value}`}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-badge px-2 text-caption font-medium tabular-nums",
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

      {isPage ? (
        <HugeIcon
          icon={ArrowRight01Icon}
          className="mt-2 size-4 shrink-0 text-muted-foreground/45 transition-colors group-hover:text-muted-foreground rtl:rotate-180"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
