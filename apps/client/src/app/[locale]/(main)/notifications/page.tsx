"use client";

import { cn } from "@/lib/utils";
import { sectionStackClassName, sectionTitleSpacingClassName } from "@/components/ui/section-header";
import * as React from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTranslations } from "next-intl";
import { Notification01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/api/notifications";
import { Button } from "@/components/ui/button";
import { NotificationListRow } from "@/components/notifications/NotificationListRow";
import { NotificationDetailModal } from "@/components/notifications/NotificationDetailModal";
import { MobileNotificationsPanel } from "@/components/mobile-app/components/MobileMeNotificationsPanel";
import { useMobileViewport } from "@/hooks/use-mobile";
import { queryKeys } from "@/lib/query-keys";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

const PAGE_SIZE = 30;

export default function NotificationsPage() {
  const t = useTranslations("notifications");
  useSetPageTitle(t("title"));
  const isMobile = useMobileViewport();

  if (isMobile === undefined) {
    return (
      <div className="h-[420px] animate-pulse rounded-surface bg-muted pc:hidden" />
    );
  }

  return isMobile ? <MobileNotificationsPanel /> : <DesktopNotificationsPage />;
}

function DesktopNotificationsPage() {
  const t = useTranslations("notifications");
  const publicDemo = usePublicDemo();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<"unread" | "all">("unread");
  const [detailItem, setDetailItem] = React.useState<NotificationItem | null>(
    null,
  );

  const parentRef = React.useRef<HTMLDivElement>(null);

  const infinite = useInfiniteQuery({
    queryKey: queryKeys.notifications.infinite(tab),
    queryFn: async ({ pageParam }) =>
      listNotifications({
        offset: pageParam as number,
        limit: PAGE_SIZE,
        unread: tab === "unread",
      }),
    initialPageParam: 0,
    enabled: !publicDemo.active,
    placeholderData: keepPreviousData,
    getNextPageParam: (lastPage) => {
      const nextOffset = lastPage.offset + lastPage.items.length;
      if (nextOffset < lastPage.total) return nextOffset;
      return undefined;
    },
  });

  const flatItems = React.useMemo(
    () => infinite.data?.pages.flatMap((p) => p.items) ?? [],
    [infinite.data?.pages],
  );

  const virtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 92,
    overscan: 8,
    measureElement:
      typeof window !== "undefined" && "HTMLElement" in window
        ? (el) => el.getBoundingClientRect().height
        : undefined,
  });

  const virtualItems = virtualizer.getVirtualItems();

  React.useEffect(() => {
    const last = virtualItems[virtualItems.length - 1];
    if (!last) return;
    if (
      last.index >= flatItems.length - 3 &&
      infinite.hasNextPage &&
      !infinite.isFetchingNextPage
    ) {
      void infinite.fetchNextPage();
    }
  }, [
    virtualItems,
    flatItems.length,
    infinite.hasNextPage,
    infinite.isFetchingNextPage,
    infinite.fetchNextPage,
  ]);

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.notifications,
      });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () => markAllNotificationsRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.notifications,
      });
    },
  });

  const onRowClick = (it: NotificationItem) => {
    if (!publicDemo.active && !it.readAt) markRead.mutate(it.id);
    setDetailItem(it);
  };

  const unreadCount = infinite.data?.pages[0]?.unreadCount ?? 0;
  const isInitialLoading = infinite.isLoading;

  const labels = {
    unread: t("tabs.unread"),
    all: t("tabs.all"),
    loading: t("loading"),
    empty: t("empty"),
    unreadBadge: t("unreadBadge"),
  };

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", sectionStackClassName)}>
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2",
          sectionTitleSpacingClassName,
        )}
      >
        <h1 className="text-lg font-semibold tracking-tight">{t("title")}</h1>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={publicDemo.active || unreadCount === 0 || markAllRead.isPending}
          onClick={() => markAllRead.mutate()}
          className="text-caption text-muted-foreground hover:text-foreground disabled:opacity-45"
        >
          {markAllRead.isPending ? t("markingAllRead") : t("markAllRead")}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "unread" | "all")}>
        <TabsList className="w-full max-w-md">
          <TabsTrigger value="unread" className="flex-1">
            {labels.unread}
            {unreadCount > 0 ? (
              <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-badge bg-brand-soft px-2 text-caption text-brand-text">
                {unreadCount}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="all" className="flex-1">
            {labels.all}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="unread" className="hidden" />
        <TabsContent value="all" className="hidden" />
      </Tabs>

      <div
        ref={parentRef}
        className={cn(
          "min-h-0 w-full rounded-surface bg-surface",
          flatItems.length > 0 && "overflow-y-auto",
        )}
        style={
          flatItems.length > 0
            ? {
                height: "min(72dvh, calc(100dvh - 12rem))",
                maxHeight: "72dvh",
              }
            : undefined
        }
      >
        {isInitialLoading ? (
          <div role="status" aria-label={labels.loading} className="space-y-2 p-4">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton
                key={index}
                className="h-20 w-full rounded-control bg-foreground/10"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : flatItems.length === 0 ? (
          <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-card text-muted-foreground shadow-card">
              <HugeIcon icon={Notification01Icon} className="size-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">
              {labels.empty}
            </p>
          </div>
        ) : (
          <div
            className="relative w-full"
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {virtualItems.map((vi) => {
              const it = flatItems[vi.index];
              if (!it) return null;
              return (
                <div
                  key={it.id}
                  data-index={vi.index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 top-0 w-full px-3 py-2"
                  style={{ transform: `translateY(${vi.start}px)` }}
                >
                  <NotificationListRow
                    item={it}
                    unreadLabel={labels.unreadBadge}
                    onClick={() => onRowClick(it)}
                  />
                </div>
              );
            })}
          </div>
        )}

        {infinite.isFetchingNextPage ? (
          <div className="px-3 py-2 text-center text-caption text-muted-foreground">
            {t("loadingMore")}
          </div>
        ) : null}
      </div>

      <NotificationDetailModal
        item={detailItem}
        open={!!detailItem}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null);
        }}
        receivedLabel={t("receivedAt")}
        noBody={t("noBody")}
      />
    </div>
  );
}
