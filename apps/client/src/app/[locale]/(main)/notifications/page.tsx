"use client";

import * as React from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  CheckmarkCircle02Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "@/api/notifications";
import { Button } from "@/components/ui/button";
import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { sectionTitleSpacingClassName } from "@/components/ui/section-header";
import { NotificationListRow } from "@/components/notifications/NotificationListRow";
import { NotificationDetailModal } from "@/components/notifications/NotificationDetailModal";
import { MobileNotificationsPanel } from "@/components/mobile-app/components/MobileMeNotificationsPanel";
import { useMobileViewport } from "@/hooks/use-mobile";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { PUBLIC_DEMO_CAPABILITIES } from "@shared/public-demo-policy";

const PAGE_SIZE = 30;

function NotificationRowsSkeleton({ label }: { label?: string }) {
  return (
    <div
      role={label ? "status" : undefined}
      aria-label={label}
      className="divide-y divide-divider overflow-hidden rounded-card bg-card shadow-card"
    >
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="flex items-start gap-3 px-4 py-4"
          aria-hidden="true"
        >
          <Skeleton className="mt-1 size-8 shrink-0 rounded-control bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-3 w-20 rounded-xs bg-muted" />
              <Skeleton className="h-3 w-24 rounded-xs bg-muted" />
            </div>
            <Skeleton className="h-4 w-2/5 rounded-xs bg-muted" />
            <Skeleton className="h-3 w-3/4 rounded-xs bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function NotificationsPage() {
  const t = useTranslations("notifications");
  useSetPageTitle(t("title"));
  const isMobile = useMobileViewport();

  if (isMobile === undefined) {
    return (
      <MainScrollPageShell maxWidthClass="max-w-4xl" className="pb-8">
        <NotificationRowsSkeleton />
      </MainScrollPageShell>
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
  const loadMoreRef = React.useRef<HTMLDivElement>(null);

  const canReadNotifications =
    !publicDemo.active ||
    publicDemo.can(PUBLIC_DEMO_CAPABILITIES.NOTIFICATIONS_READ);

  const infinite = useInfiniteQuery({
    queryKey: queryKeys.notifications.infinite(tab),
    queryFn: async ({ pageParam }) =>
      listNotifications({
        offset: pageParam as number,
        limit: PAGE_SIZE,
        unread: tab === "unread",
      }),
    initialPageParam: 0,
    enabled: canReadNotifications,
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

  React.useEffect(() => {
    if (
      !infinite.hasNextPage ||
      infinite.isFetchingNextPage ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    const target = loadMoreRef.current;
    if (!target) return;
    const root =
      typeof document !== "undefined"
        ? document.getElementById("main-content")
        : null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void infinite.fetchNextPage();
        }
      },
      { root, rootMargin: "160px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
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
    <MainScrollPageShell maxWidthClass="max-w-4xl" className="pb-8">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === "unread" || value === "all") setTab(value);
        }}
        className="flex min-w-0 flex-col gap-3 pc:gap-0"
      >
        <header
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 py-1",
            sectionTitleSpacingClassName,
          )}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h1 className="text-subheading font-semibold tracking-tight text-foreground">
              {t("title")}
            </h1>
            <TabsList aria-label={t("title")} className="h-8 w-fit">
              <TabsTrigger
                value="unread"
                className="h-6 gap-2 px-3 py-1 text-caption"
              >
                <span>{labels.unread}</span>
                {unreadCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-badge bg-brand-soft px-1 text-caption leading-none tabular-nums text-brand-text">
                    {unreadCount}
                  </span>
                ) : null}
              </TabsTrigger>
              <TabsTrigger
                value="all"
                className="h-6 px-3 py-1 text-caption"
              >
                {labels.all}
              </TabsTrigger>
            </TabsList>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={
              publicDemo.active || unreadCount === 0 || markAllRead.isPending
            }
            onClick={() => markAllRead.mutate()}
            className="shrink-0"
          >
            <HugeIcon
              icon={CheckmarkCircle02Icon}
              className="size-4"
              aria-hidden="true"
            />
            <span>
              {markAllRead.isPending ? t("markingAllRead") : t("markAllRead")}
            </span>
          </Button>
        </header>

        <TabsContent
          value={tab}
          className="mt-0 min-w-0 focus-visible:outline-none"
        >
          {isInitialLoading ? (
            <NotificationRowsSkeleton label={labels.loading} />
          ) : infinite.isError ? (
            <div className="rounded-card bg-card shadow-card">
              <LoadErrorState
                compact
                onRetry={() => void infinite.refetch()}
                retrying={infinite.isFetching}
              />
            </div>
          ) : flatItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-card bg-card px-6 py-12 text-center shadow-card">
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <HugeIcon
                  icon={Notification01Icon}
                  className="size-5"
                  aria-hidden="true"
                />
              </div>
              <p className="text-body font-medium text-muted-foreground">
                {labels.empty}
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-card bg-card shadow-card">
              <ul
                role="list"
                aria-label={t("title")}
                className="divide-y divide-divider"
              >
                {flatItems.map((it) => (
                  <li key={it.id}>
                    <NotificationListRow
                      item={it}
                      variant="page"
                      unreadLabel={labels.unreadBadge}
                      onClick={() => onRowClick(it)}
                    />
                  </li>
                ))}
              </ul>

              {infinite.hasNextPage ? (
                <div
                  ref={loadMoreRef}
                  className="border-t border-divider px-4 py-3 text-center"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={infinite.isFetchingNextPage}
                    onClick={() => void infinite.fetchNextPage()}
                    className="text-caption text-muted-foreground hover:text-foreground"
                  >
                    {t("loadingMore")}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <NotificationDetailModal
        item={detailItem}
        open={!!detailItem}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null);
        }}
        receivedLabel={t("receivedAt")}
        noBody={t("noBody")}
      />
    </MainScrollPageShell>
  );
}
