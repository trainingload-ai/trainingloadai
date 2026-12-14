"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight01Icon,
  Notification01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { PUBLIC_DEMO_CAPABILITIES } from "@shared/public-demo-policy";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS,
  NOTIFICATION_SUMMARY_STALE_TIME_MS,
  type NotificationItem,
} from "@/api/notifications";
import {
  NotificationListRow,
  NotificationUnreadDot,
} from "@/components/notifications/NotificationListRow";
import { queryKeys } from "@/lib/query-keys";

const NotificationDetailModal = dynamic(
  () =>
    import("@/components/notifications/NotificationDetailModal").then(
      (module) => module.NotificationDetailModal,
    ),
  { ssr: false },
);

function NotificationList(props: {
  title: string;
  isSheet: boolean;
  tab: "unread" | "all";
  setTab: (v: "unread" | "all") => void;
  unreadCount: number;
  items: NotificationItem[];
  loading: boolean;
  markingAllRead: boolean;
  canMarkAllRead: boolean;
  onMarkAllRead: () => void;
  onViewAllClick: () => void;
  onClickItem: (it: NotificationItem) => void;
  labels: {
    unread: string;
    all: string;
    loading: string;
    empty: string;
    unreadBadge: string;
    markAllRead: string;
    markingAllRead: string;
    viewAll: string;
  };
}) {
  return (
    <Tabs
      value={props.tab}
      onValueChange={(value) => {
        if (value === "unread" || value === "all") props.setTab(value);
      }}
      className="flex min-h-0 flex-1 flex-col gap-0"
    >
      {props.isSheet ? (
        <DialogHeader className="px-4 pt-4 text-start">
          <DialogTitle className="text-subheading leading-none">
            {props.title}
          </DialogTitle>
        </DialogHeader>
      ) : (
        <div className="flex shrink-0 items-center justify-between px-4 pt-4">
          <h2 className="text-subheading font-semibold leading-none tracking-tight text-popover-foreground">
            {props.title}
          </h2>
        </div>
      )}

      <div className="shrink-0 px-4 pb-2 pt-3">
        <TabsList className="w-full">
          <TabsTrigger value="unread" className="flex-1">
            {props.labels.unread}
            {props.unreadCount > 0 ? (
              <span className="ms-2 inline-flex h-5 min-w-5 items-center justify-center rounded-badge bg-brand-soft px-2 text-caption tabular-nums text-brand-text">
                {props.unreadCount}
              </span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="all" className="flex-1">
            {props.labels.all}
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent
        value={props.tab}
        className="mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2"
      >
        {props.loading ? (
          <div role="status" className="space-y-2">
            <span className="sr-only">{props.labels.loading}</span>
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton
                key={index}
                className="h-20 w-full rounded-control bg-foreground/10"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : props.items.length ? (
          <div className="space-y-1">
            {props.items.map((it) => (
              <NotificationListRow
                key={it.id}
                item={it}
                variant="popover"
                unreadLabel={props.labels.unreadBadge}
                onClick={() => props.onClickItem(it)}
              />
            ))}
          </div>
        ) : (
          <p className="py-8 text-center text-body text-muted-foreground">
            {props.labels.empty}
          </p>
        )}
      </TabsContent>

      <div className="flex shrink-0 items-center justify-between gap-2 bg-muted/40 px-4 py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!props.canMarkAllRead || props.markingAllRead}
          onClick={props.onMarkAllRead}
          className="h-8 px-2 text-caption font-medium text-muted-foreground hover:text-foreground disabled:opacity-45"
        >
          {props.markingAllRead
            ? props.labels.markingAllRead
            : props.labels.markAllRead}
        </Button>
        <Link
          href="/notifications"
          onClick={props.onViewAllClick}
          className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-caption font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{props.labels.viewAll}</span>
          <HugeIcon
            icon={ArrowRight01Icon}
            className="size-4 rtl:rotate-180"
            aria-hidden="true"
          />
        </Link>
      </div>
    </Tabs>
  );
}

/**
 * Lightweight anchored notification popover on desktop and bottom sheet on mobile.
 * The full notification feed lives at /notifications.
 */
export function NotificationDrawer({
  placement = "header",
}: { placement?: "header" | "rail" | "sidebar" } = {}) {
  const tN = useTranslations("notifications");
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { data: session, isPending } = useViewerSession();
  const publicDemo = usePublicDemo();
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<"unread" | "all">("unread");
  const [detailItem, setDetailItem] = React.useState<NotificationItem | null>(
    null,
  );

  const canReadNotifications =
    !publicDemo.active ||
    publicDemo.can(PUBLIC_DEMO_CAPABILITIES.NOTIFICATIONS_READ);

  const unreadQuery = useQuery({
    queryKey: queryKeys.notifications.unread(),
    queryFn: ({ signal }) =>
      listNotifications({ unread: true, limit: 50, offset: 0, signal }),
    enabled:
      canReadNotifications &&
      !!session &&
      !isPending &&
      !!open &&
      tab === "unread",
  });

  const allQuery = useQuery({
    queryKey: queryKeys.notifications.listAll(),
    queryFn: ({ signal }) =>
      listNotifications({ limit: 50, offset: 0, signal }),
    enabled:
      canReadNotifications && !!session && !isPending && !!open && tab === "all",
  });

  const summaryQuery = useQuery({
    queryKey: queryKeys.notifications.summary(),
    queryFn: ({ signal }) => listNotifications({ limit: 1, offset: 0, signal }),
    staleTime: NOTIFICATION_SUMMARY_STALE_TIME_MS,
    refetchInterval: publicDemo.active
      ? false
      : NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS,
    refetchOnWindowFocus: true,
    enabled: canReadNotifications && !!session && !isPending,
  });

  const unreadCount = summaryQuery.data?.unreadCount ?? 0;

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

  const items =
    tab === "unread"
      ? (unreadQuery.data?.items ?? [])
      : (allQuery.data?.items ?? []);
  const loading = tab === "unread" ? unreadQuery.isLoading : allQuery.isLoading;

  const labels = {
    unread: tN("tabs.unread"),
    all: tN("tabs.all"),
    loading: tN("loading"),
    empty: tN("empty"),
    unreadBadge: tN("unreadBadge"),
    markAllRead: tN("markAllRead"),
    markingAllRead: tN("markingAllRead"),
    viewAll: tN("viewAll"),
  };

  const onClickItem = (it: NotificationItem) => {
    if (!publicDemo.active && !it.readAt) markRead.mutate(it.id);
    setDetailItem(it);
  };

  const onListOpenChange = (v: boolean) => {
    setOpen(v);
    if (!v) {
      setDetailItem(null);
    }
    if (v) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.root.notifications,
      });
    }
  };

  const triggerButton = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        "text-muted-foreground hover:text-foreground",
        placement === "rail" && "desktop-rail-control",
      )}
      aria-label={tN("title")}
    >
      <span className="relative inline-flex size-4" aria-hidden="true">
        <HugeIcon icon={Notification01Icon} className="size-4" />
        <NotificationUnreadDot show={unreadCount > 0} />
      </span>
    </Button>
  );

  const panelContent = (
    <NotificationList
      title={tN("title")}
      isSheet={isMobile}
      tab={tab}
      setTab={setTab}
      unreadCount={unreadCount}
      items={items}
      loading={loading}
      markingAllRead={markAllRead.isPending}
      canMarkAllRead={!publicDemo.active && unreadCount > 0}
      onMarkAllRead={() => {
        if (!publicDemo.active && unreadCount > 0 && !markAllRead.isPending) {
          markAllRead.mutate();
        }
      }}
      onViewAllClick={() => onListOpenChange(false)}
      onClickItem={onClickItem}
      labels={labels}
    />
  );

  const popoverSide = placement === "header" ? "bottom" : "right";
  const popoverAlign = placement === "header" ? "end" : "start";

  return (
    <>
      {detailItem ? (
        <NotificationDetailModal
          item={detailItem}
          open
          onOpenChange={(v) => {
            if (!v) setDetailItem(null);
          }}
          onNavigate={() => onListOpenChange(false)}
          receivedLabel={tN("receivedAt")}
          noBody={tN("noBody")}
        />
      ) : null}
      {isMobile ? (
        <Dialog open={open} onOpenChange={onListOpenChange}>
          <DialogTrigger asChild>{triggerButton}</DialogTrigger>
          <DialogContent
            desktopLayout="workspace"
            aria-label={tN("title")}
            aria-labelledby={undefined}
            aria-describedby={undefined}
            className="flex h-[min(80dvh,36rem)] flex-col gap-0 overflow-hidden p-0"
          >
            {panelContent}
          </DialogContent>
        </Dialog>
      ) : (
        <Popover open={open} onOpenChange={onListOpenChange}>
          <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          <PopoverContent
            side={popoverSide}
            align={popoverAlign}
            sideOffset={8}
            collisionPadding={12}
            aria-label={tN("title")}
            onInteractOutside={(event) => {
              if (detailItem) event.preventDefault();
            }}
            onEscapeKeyDown={(event) => {
              if (detailItem) event.preventDefault();
            }}
            className="flex max-h-[min(70dvh,32rem)] w-[min(calc(100vw-1.5rem),24rem)] flex-col gap-0 overflow-hidden rounded-popover bg-popover p-0 text-popover-foreground shadow-overlay"
          >
            {panelContent}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
