"use client";

import { useQuery } from "@tanstack/react-query";
import { listNotifications } from "@/api/notifications";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { queryKeys } from "@/lib/query-keys";

export function useUnreadNotificationCount(options?: { enabled?: boolean }) {
  const { data: session, isPending } = useViewerSession();
  const publicDemo = usePublicDemo();
  const enabled =
    (options?.enabled ?? true) &&
    Boolean(session) &&
    !isPending &&
    !publicDemo.active;
  const query = useQuery({
    queryKey: queryKeys.notifications.summary(),
    queryFn: () => listNotifications({ limit: 1, offset: 0 }),
    enabled,
    staleTime: 30_000,
    refetchInterval: enabled ? 60_000 : false,
  });
  return {
    count: query.data?.unreadCount ?? 0,
    isLoading: enabled && (isPending || query.isLoading),
  };
}
