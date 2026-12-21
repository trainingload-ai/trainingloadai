"use client";
import { fitnessNotificationTarget } from "@shared/fitness-assessment";

import {
  AiChat02Icon,
  Alert02Icon,
  CheckmarkCircle02Icon,
  LinkSquare02Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import {
  ResponsiveModal,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalHeader,
  ResponsiveModalFooter,
  ResponsiveModalTitle,
} from "@/components/ui/responsive-modal";
import { Button } from "@/components/ui/button";
import type { NotificationItem } from "@/api/notifications";
import {
  isReviewReport,
  NotificationMarkdown,
} from "@/components/notifications/NotificationMarkdown";
import {
  isThirdPartyExportFailureNotification,
  resolveNotificationDisplay,
  type NotificationTone,
} from "@/lib/notification-display";
import { cn } from "@/lib/utils";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore } from "@/lib/store";
import { ManagedExternalExportFailureActions } from "@deployment/managed-ui";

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
    iconWrap:
      "bg-[hsl(var(--emerald-500)/0.1)] text-[hsl(var(--emerald-700))] dark:text-[hsl(var(--emerald-300))]",
    icon: "text-[hsl(var(--emerald-700))] dark:text-[hsl(var(--emerald-300))]",
    chip: "bg-[hsl(var(--emerald-500)/0.1)] text-[hsl(var(--emerald-700))] dark:bg-[hsl(var(--emerald-500)/0.15)] dark:text-[hsl(var(--emerald-300))]",
    iconData: CheckmarkCircle02Icon,
  },
  warning: {
    iconWrap:
      "bg-[hsl(var(--amber-500)/0.12)] text-[hsl(var(--amber-700))] dark:text-[hsl(var(--amber-300))]",
    icon: "text-[hsl(var(--amber-700))] dark:text-[hsl(var(--amber-300))]",
    chip: "bg-[hsl(var(--amber-500)/0.12)] text-[hsl(var(--amber-800))] dark:bg-[hsl(var(--amber-500)/0.15)] dark:text-[hsl(var(--amber-300))]",
    iconData: Alert02Icon,
  },
  insight: {
    iconWrap:
      "bg-[hsl(var(--sky-500)/0.1)] text-[hsl(var(--sky-700))] dark:text-[hsl(var(--sky-300))]",
    icon: "text-[hsl(var(--sky-700))] dark:text-[hsl(var(--sky-300))]",
    chip: "bg-[hsl(var(--sky-500)/0.1)] text-[hsl(var(--sky-700))] dark:bg-[hsl(var(--sky-500)/0.15)] dark:text-[hsl(var(--sky-300))]",
    iconData: AiChat02Icon,
  },
  neutral: {
    iconWrap: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300",
    icon: "text-neutral-700 dark:text-neutral-300",
    chip: "bg-neutral-500/10 text-neutral-700 dark:bg-white/10 dark:text-neutral-300",
    iconData: Notification01Icon,
  },
};

function formatNotificationTime(
  iso: string,
  locale: string,
  timeFormat: string,
) {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      ...clockIntlOptions(timeFormat),
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function NotificationDetailModal(props: {
  item: NotificationItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate?: () => void;
  receivedLabel: string;
  noBody: string;
}) {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations("notifications");
  const tActivityTitle = useTranslations("ActivityTitle");
  const fitnessT = useTranslations("AiCoachPage.fitnessAssessment");
  const timeFormat = useStore((state) => state.timeFormat);
  const item = props.item;
  const created = item
    ? formatNotificationTime(item.createdAt, locale, timeFormat)
    : "";
  const resolved = item
    ? resolveNotificationDisplay(item, t, tActivityTitle)
    : null;
  const body = resolved ? (resolved.bodyMarkdown ?? "").trim() : "";
  const titleText = resolved?.title ?? "";
  const tone = toneStyles[resolved?.tone ?? "neutral"];
  const fitnessTarget = fitnessNotificationTarget(item);
  const isReview = isReviewReport(item);
  const reviewSid =
    item?.kind === "REVIEW_DIGEST" && item.digestId
      ? `review-digest-${item.digestId}`
      : (fitnessTarget?.sid ?? null);
  const navigate = (href: string) => {
    props.onOpenChange(false);
    props.onNavigate?.();
    router.push(href);
  };
  const openReview = () => {
    if (!reviewSid) return;
    navigate(
      `/${locale}/ai-coach?sid=${encodeURIComponent(reviewSid)}${fitnessTarget?.branchId ? `&branchId=${encodeURIComponent(fitnessTarget.branchId)}` : ""}`,
    );
  };
  const openAction = () => {
    if (!resolved?.actionHref) return;
    navigate(`/${locale}${resolved.actionHref}`);
  };

  return (
    <ResponsiveModal open={props.open} onOpenChange={props.onOpenChange}>
      <ResponsiveModalContent
        desktopLayout="workspace"
        className={cn(
          "flex min-h-0 max-h-[min(85dvh,720px)] flex-col gap-0 overflow-hidden p-0",
          isReview ? "pc:w-[calc(100%-2rem)] pc:max-w-4xl pc:p-0" : "sm:max-w-md",
        )}
      >
        {item && resolved ? (
          <>
            <ResponsiveModalHeader className={cn(
              "shrink-0 px-4 pb-4 pt-4 pr-12",
              isReview && "pc:pl-8 pc:pt-6",
            )}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-badge px-2 py-1 text-caption font-medium",
                    tone.chip,
                  )}
                >
                  <HugeIcon icon={tone.iconData} className={cn("h-3 w-3", tone.icon)} aria-hidden />
                  {resolved.eyebrow}
                </span>
                <span aria-hidden className="text-muted-foreground/40">
                  ·
                </span>
                <time dateTime={item.createdAt}>
                  {props.receivedLabel} {created}
                </time>
              </div>

              <>
                <ResponsiveModalTitle className="line-clamp-3 text-sm font-semibold leading-snug tracking-tight text-foreground">
                  {titleText}
                </ResponsiveModalTitle>
                <ResponsiveModalDescription className="sr-only">
                  {props.receivedLabel} {created}
                </ResponsiveModalDescription>
              </>

              {resolved.summary.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {resolved.summary.map((summary) => (
                    <span
                      key={`${summary.label}:${summary.value}`}
                      className={cn(
                        "inline-flex h-6 max-w-full items-center gap-1 rounded-badge px-2 text-caption font-medium",
                        toneStyles[summary.tone ?? "neutral"].chip,
                      )}
                    >
                      <span className="truncate text-muted-foreground">
                        {summary.label}
                      </span>
                      <span className="truncate">{summary.value}</span>
                    </span>
                  ))}
                </div>
              ) : null}
            </ResponsiveModalHeader>

            <div className={cn(
              "min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3",
              isReview && "pc:px-8 pc:py-5",
            )}>
              {body ? (
                <NotificationMarkdown item={item} markdown={body} />
              ) : (
                <p className="text-sm text-muted-foreground">{props.noBody}</p>
              )}
            </div>

            {reviewSid ? (
              <ResponsiveModalFooter className={cn(
                "shrink-0 px-4 py-3",
                isReview && "pc:px-8",
              )}>
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={openReview}
                >
                  {fitnessTarget ? fitnessT("openAssessment") : t("openReview")}
                  <HugeIcon icon={LinkSquare02Icon} className="ml-2 h-4 w-4" />
                </Button>
              </ResponsiveModalFooter>
            ) : resolved.actionHref && resolved.actionLabel ? (
              <ResponsiveModalFooter className="shrink-0 px-4 py-3">
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={openAction}
                >
                  {resolved.actionLabel}
                  <HugeIcon icon={LinkSquare02Icon} className="ml-2 h-4 w-4" />
                </Button>
              </ResponsiveModalFooter>
            ) : item && isThirdPartyExportFailureNotification(item) ? (
              <ResponsiveModalFooter className="shrink-0 px-4 py-3">
                <ManagedExternalExportFailureActions
                  item={item}
                  onResolved={() => props.onOpenChange(false)}
                />
              </ResponsiveModalFooter>
            ) : null}
          </>
        ) : null}
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}
