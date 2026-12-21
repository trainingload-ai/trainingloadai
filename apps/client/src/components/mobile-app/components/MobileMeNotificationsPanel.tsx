"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";


import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight01Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/api/notifications";
import { NotificationMarkdown } from "@/components/notifications/NotificationMarkdown";
import {
  getNotificationPreview,
  resolveNotificationDisplay,
} from "@/lib/notification-display";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { MobileGroupedList } from "./MobileGroupedList";
import { MobileSheet } from "./MobileSheet";
import { ManagedExternalExportFailureActions } from "@deployment/managed-ui";
import { isThirdPartyExportFailureNotification } from "@/lib/notification-display";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { PUBLIC_DEMO_CAPABILITIES } from "@shared/public-demo-policy";

type Tab = "all" | "unread";

function mobileLabels(locale: string) {
  if (locale === "zh" || locale === "zh-hant") {
    return {
      inbox: "收件箱",
      all: "全部",
      unread: "未读",
      markAll: "全部已读",
      markingAll: "处理中…",
      allRead: "全部已读",
      unreadCount: (count: number) => `${count} 条未读`,
      emptyAll: "暂无通知",
      emptyAllDetail: "新的训练与账户消息会显示在这里。",
      emptyUnread: "没有未读通知",
      emptyUnreadDetail: "你已经看完所有消息。",
      detail: "通知详情",
      retry: "加载失败，轻触重试",
      loadMore: "加载更多",
    };
  }
  return {
    inbox: "Inbox",
    all: "All",
    unread: "Unread",
    markAll: "Mark all read",
    markingAll: "Marking…",
    allRead: "All read",
    unreadCount: (count: number) => `${count} unread`,
    emptyAll: "No notifications",
    emptyAllDetail: "New training and account messages will appear here.",
    emptyUnread: "No unread notifications",
    emptyUnreadDetail: "You are all caught up.",
    detail: "Notification detail",
    retry: "Could not load. Tap to retry",
    loadMore: "Load more",
  };
}

export function MobileNotificationsPanel() {
  const publicDemo = usePublicDemo();
  const locale = useLocale();
  const t = useTranslations("notifications");
  const tActivityTitle = useTranslations("ActivityTitle");
  const labels = mobileLabels(locale);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("all");
  const [limit, setLimit] = useState(20);
  const [selected, setSelected] = useState<NotificationItem | null>(null);
  const queryKey = useMemo(
    () => [...queryKeys.root.notifications, "mobile", tab, limit],
    [limit, tab],
  );
  const notifications = useQuery({
    queryKey,
    queryFn: () =>
      listNotifications({ offset: 0, limit, unread: tab === "unread" }),
    enabled:
      !publicDemo.active ||
      publicDemo.can(PUBLIC_DEMO_CAPABILITIES.NOTIFICATIONS_READ),
  });
  const items = notifications.data?.items ?? [];
  const total = notifications.data?.total ?? 0;
  const unreadCount = notifications.data?.unreadCount ?? 0;

  const refreshNotifications = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.root.notifications });

  const markRead = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: refreshNotifications,
  });
  const markAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: refreshNotifications,
  });

  const openNotification = (item: NotificationItem) => {
    setSelected(
      item.readAt ? item : { ...item, readAt: new Date().toISOString() },
    );
    if (!publicDemo.active && !item.readAt) markRead.mutate(item.id);
  };

  const inboxStatus =
    unreadCount > 0
      ? labels.unreadCount(unreadCount)
      : total > 0
        ? labels.allRead
        : t("empty");
  const selectedDisplay = selected
    ? resolveNotificationDisplay(selected, t, tActivityTitle)
    : null;

  return (
    <>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === "all" || value === "unread") {
            setTab(value);
            setLimit(20);
          }
        }}
        className="flex flex-col gap-3"
      >
        <div className="px-1">
          <div className={sectionHeaderClassName}>
            <h2 className="text-mobile-caption font-medium text-muted-foreground">
              {labels.inbox}
            </h2>
            <div className="flex min-w-0 items-center justify-end gap-2">
              <span className="truncate text-mobile-caption text-muted-foreground">
                {inboxStatus}
              </span>
              {unreadCount > 0 && !publicDemo.active ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="touch-sm"
                  disabled={markAll.isPending}
                  onClick={() => markAll.mutate()}
                >
                  {markAll.isPending ? labels.markingAll : labels.markAll}
                </Button>
              ) : null}
            </div>
          </div>
          <TabsList aria-label={labels.inbox} className="h-9 w-fit rounded-control p-1">
            <TabsTrigger value="all" className="h-7 min-w-[64px] rounded-xs px-3 py-0 text-mobile-control">
              {labels.all}
            </TabsTrigger>
            <TabsTrigger
              value="unread"
              className="h-7 min-w-[64px] gap-2 rounded-xs px-3 py-0 text-mobile-control"
            >
              <span>{labels.unread}</span>
              {unreadCount > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-badge bg-brand-soft px-1 text-caption leading-none tabular-nums text-brand-text">
                  {unreadCount}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value={tab}
          className="mt-0 focus-visible:outline-none"
        >
          <MobileGroupedList>
            {notifications.isLoading ? (
              <div
                role="status"
                aria-label={t("loading")}
                className="divide-y divide-divider"
              >
                {[0, 1, 2].map((row) => (
                  <div
                    key={row}
                    className="flex min-h-20 items-center px-4 py-3"
                    aria-hidden="true"
                  >
                    <Skeleton className="mr-3 size-2 rounded-full bg-muted" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3 w-24 rounded-xs bg-muted" />
                      <Skeleton className="h-4 w-3/5 rounded-xs bg-muted" />
                      <Skeleton className="h-3 w-4/5 rounded-xs bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : notifications.isError ? (
              <button
                type="button"
                onClick={() => void notifications.refetch()}
                className="w-full px-6 py-12 text-center text-mobile-control text-destructive"
              >
                {labels.retry}
              </button>
            ) : items.length ? (
              <ul role="list" className="divide-y divide-divider">
                {items.map((item) => {
                  const display = resolveNotificationDisplay(
                    item,
                    t,
                    tActivityTitle,
                  );
                  const unread = !item.readAt;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openNotification(item)}
                        className="flex min-h-20 w-full items-center bg-transparent px-4 text-left transition-colors active:bg-muted/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span
                          className="mr-3 grid size-2 shrink-0 place-items-center"
                          aria-hidden="true"
                        >
                          {unread ? (
                            <span className="size-2 rounded-full bg-brand" />
                          ) : null}
                        </span>
                        <span className="min-w-0 flex-1 py-3">
                          <span className="flex items-center gap-2 text-mobile-caption">
                            <span
                              className={cn(
                                "truncate font-medium",
                                unread
                                  ? "text-brand-text"
                                  : "text-muted-foreground",
                              )}
                            >
                              {display.eyebrow}
                            </span>
                            <span
                              className="text-muted-foreground/40"
                              aria-hidden="true"
                            >
                              ·
                            </span>
                            <time
                              className="truncate tabular-nums text-muted-foreground"
                              dateTime={item.createdAt}
                            >
                              {new Intl.DateTimeFormat(locale, {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              }).format(new Date(item.createdAt))}
                            </time>
                          </span>
                          <span
                            className={cn(
                              "mt-1 block truncate text-mobile-subtitle",
                              unread
                                ? "font-semibold text-foreground"
                                : "font-medium text-foreground/80",
                            )}
                          >
                            {display.title}
                          </span>
                          <span className="mt-1 block truncate text-mobile-caption leading-snug text-muted-foreground">
                            {display.preview ??
                              getNotificationPreview(display.bodyMarkdown)}
                          </span>
                        </span>
                        <HugeIcon
                          icon={ArrowRight01Icon}
                          className="ml-2 size-4 shrink-0 text-muted-foreground/45 rtl:rotate-180"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
                {items.length < total ? (
                  <li>
                    <button
                      type="button"
                      disabled={notifications.isFetching}
                      onClick={() => setLimit((value) => value + 20)}
                      className="min-h-12 w-full text-caption font-medium text-muted-foreground transition-colors active:bg-muted/65 disabled:opacity-55"
                    >
                      {notifications.isFetching
                        ? t("loadingMore")
                        : labels.loadMore}
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <HugeIcon
                    icon={Notification01Icon}
                    className="size-5"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-mobile-headline font-semibold">
                  {tab === "unread" ? labels.emptyUnread : labels.emptyAll}
                </p>
                <p className="text-mobile-control leading-5 text-muted-foreground">
                  {tab === "unread"
                    ? labels.emptyUnreadDetail
                    : labels.emptyAllDetail}
                </p>
              </div>
            )}
          </MobileGroupedList>
        </TabsContent>
      </Tabs>

      <MobileSheet
        open={selected != null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        backgroundVariant="grouped"
        fullScreen
        title={labels.detail}
      >
        {selected && selectedDisplay ? (
          <article className="pb-8">
            <div className="pb-4">
              <div className="flex items-center gap-2 text-mobile-caption text-muted-foreground">
                <span className="rounded-badge bg-brand-soft px-2 py-1 font-medium text-brand-text">
                  {selectedDisplay.eyebrow}
                </span>
                <span>·</span>
                <time dateTime={selected.createdAt}>
                  {t("receivedAt")}{" "}
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(selected.createdAt))}
                </time>
              </div>
              <h2 className="mt-3 text-display">
                {selectedDisplay.title}
              </h2>
            </div>
            <div className="py-4">
              {selectedDisplay.bodyMarkdown?.trim() ? (
                <NotificationMarkdown
                  item={selected}
                  markdown={selectedDisplay.bodyMarkdown}
                />
              ) : (
                <p className="text-mobile-control text-muted-foreground">
                  {t("noBody")}
                </p>
              )}
            </div>
            {isThirdPartyExportFailureNotification(selected) ? (
              <div className="pt-4">
                <ManagedExternalExportFailureActions
                  item={selected}
                  onResolved={() => setSelected(null)}
                />
              </div>
            ) : null}
          </article>
        ) : null}
      </MobileSheet>
    </>
  );
}
