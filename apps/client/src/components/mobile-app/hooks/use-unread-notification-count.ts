"use client";

import { useQuery } from "@tanstack/react-query";
import {
  listNotifications,
  NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS,
  NOTIFICATION_SUMMARY_STALE_TIME_MS,
} from "@/api/notifications";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { PUBLIC_DEMO_CAPABILITIES } from "@shared/public-demo-policy";
import { queryKeys } from "@/lib/query-keys";

export function useUnreadNotificationCount(options?: { enabled?: boolean }) {
  const { data: session, isPending } = useViewerSession();
  const publicDemo = usePublicDemo();
  const canReadNotifications =
    !publicDemo.active ||
    publicDemo.can(PUBLIC_DEMO_CAPABILITIES.NOTIFICATIONS_READ);
  const enabled =
    (options?.enabled ?? true) &&
    Boolean(session) &&
    !isPending &&
    canReadNotifications;
  const query = useQuery({
    queryKey: queryKeys.notifications.summary(),
    queryFn: ({ signal }) => listNotifications({ limit: 1, offset: 0, signal }),
    enabled,
    staleTime: NOTIFICATION_SUMMARY_STALE_TIME_MS,
    refetchInterval:
      enabled && !publicDemo.active
        ? NOTIFICATION_SUMMARY_REFETCH_INTERVAL_MS
        : false,
    refetchOnWindowFocus: true,
  });
  return {
    count: query.data?.unreadCount ?? 0,
    isLoading: enabled && (isPending || query.isLoading),
  };
}
