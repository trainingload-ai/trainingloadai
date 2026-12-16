"use client";

import dayjs from "dayjs";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { removeActivityAnalysisCaches } from "@/lib/activity-analysis-cache";
import {
  invalidateActivityDerivedCaches,
  invalidateActivePlanAndPlanDetails,
} from "@/lib/query-invalidation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  getV2ActivitiesFeed,
  type V2ActivitiesFeedQuery,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import { useMobileViewport } from "@/hooks/use-mobile";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { getLocalizedActivityTitle } from "@/lib/activity-title";

import type { MobileMeLayout, MobileMeMetric, MobileMeRange } from "../models/mobile-me-model";
import type { MobileMeSport } from "../models/mobile-me-dashboard-model";
import { deleteMobileMeActivity } from "../services/mobile-me-activity-service";

export type MobileMeActivityController = {
  endDate: string;
  feedError: unknown;
  feedItems: V2ActivityListItem[];
  feedLoading: boolean;
  fetchNextPage: () => Promise<unknown>;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  layout: MobileMeLayout;
  metric: MobileMeMetric;
  overviewError: unknown;
  overviewItems: V2ActivityListItem[];
  overviewLoading: boolean;
  refresh: () => Promise<unknown>;
  requestDelete: (activity: V2ActivityListItem) => void;
  setLayout: (layout: MobileMeLayout) => void;
  setMetric: (metric: MobileMeMetric) => void;
  setSport: (sport: MobileMeSport) => void;
  setWeeks: (weeks: MobileMeRange) => void;
  sport: MobileMeSport;
  startDate: string;
  weeks: MobileMeRange;
};

const overviewKey = ["mobile-me-activity-overview"] as const;
const feedKey = ["mobile-me-activity-feed"] as const;

const MobileMeActivityContext = createContext<MobileMeActivityController | null>(null);

export function MobileMeActivityProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("MobileApp.meDashboard");
  const queryClient = useQueryClient();
  const tActivityTitle = useTranslations("ActivityTitle");
  const isMobile = useMobileViewport();
  const [weeks, setWeeks] = useState<MobileMeRange>(4);
  const [metric, setMetric] = useState<MobileMeMetric>("count");
  const [sport, setSport] = useState<MobileMeSport>("ALL");
  const [layout, setLayout] = useState<MobileMeLayout>("masonry");
  const [deleteTarget, setDeleteTarget] = useState<V2ActivityListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const startDate = dayjs()
    .subtract(weeks * 7 - 1, "day")
    .format("YYYY-MM-DD");
  const endDate = dayjs().format("YYYY-MM-DD");
  const baseQuery: V2ActivitiesFeedQuery = {
    startDate,
    endDate,
    sportType: sport,
    orderBy: "startTime",
    orderDirection: "desc",
  };
  const overview = useQuery({
    queryKey: [...overviewKey, weeks, sport],
    queryFn: () => getV2ActivitiesFeed({ ...baseQuery, page: 1, perPage: 80 }),
    enabled: isMobile === true,
  });
  const feed = useInfiniteQuery({
    queryKey: [...feedKey, weeks, sport],
    queryFn: ({ pageParam }) =>
      getV2ActivitiesFeed({
        ...baseQuery,
        page: pageParam,
        perPage: 10,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
    enabled: isMobile === true,
  });
  const overviewItems = overview.data?.items ?? [];
  const feedItems = useMemo(
    () => feed.data?.pages.flatMap((page) => page.items) ?? [],
    [feed.data?.pages],
  );
  const requestDelete = useCallback((activity: V2ActivityListItem) => {
    setDeleteTarget(activity);
  }, []);
  const controller = useMemo<MobileMeActivityController>(
    () => ({
      endDate,
      feedError: feed.error,
      feedItems,
      feedLoading: feed.isLoading,
      fetchNextPage: feed.fetchNextPage,
      hasNextPage: feed.hasNextPage,
      isFetchingNextPage: feed.isFetchingNextPage,
      layout,
      metric,
      overviewError: overview.error,
      overviewItems,
      overviewLoading: overview.isLoading,
      refresh: async () => {
        await Promise.all([overview.refetch(), feed.refetch()]);
      },
      requestDelete,
      setLayout,
      setMetric,
      setSport,
      setWeeks,
      sport,
      startDate,
      weeks,
    }),
    [
      endDate,
      feed.error,
      feed.fetchNextPage,
      feed.hasNextPage,
      feed.isFetchingNextPage,
      feed.isLoading,
      feed.refetch,
      feedItems,
      layout,
      metric,
      overview.error,
      overview.isLoading,
      overview.refetch,
      overviewItems,
      requestDelete,
      sport,
      startDate,
      weeks,
    ],
  );

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteMobileMeActivity(deleteTarget);
      // Clear the shared 8s feed cache before either mobile query can refetch.
      // Reset inactive filters too so revisiting them cannot flash deleted rows.
      await Promise.all([
        invalidateActivityDerivedCaches(queryClient),
        invalidateActivePlanAndPlanDetails(queryClient),
        removeActivityAnalysisCaches(queryClient, deleteTarget.hashId || String(deleteTarget.id)),
        queryClient.resetQueries({ queryKey: overviewKey }),
        queryClient.resetQueries({ queryKey: feedKey }),
      ]);
      setDeleteTarget(null);
      toast.success(t("deleted"));
    } catch {
      toast.error(t("deleteFailed"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <MobileMeActivityContext.Provider value={controller}>
      {children}
      <AlertDialog
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {getLocalizedActivityTitle(deleteTarget, tActivityTitle, "")}
              {" · "}
              {t("deleteConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:justify-end">
            <AlertDialogCancel disabled={deleting} className="mt-0 h-10 w-full sm:w-auto">
              {t("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
              className="h-10 w-full bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:w-auto"
            >
              {deleting ? t("deleting") : t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MobileMeActivityContext.Provider>
  );
}

export function useMobileMeActivityController() {
  const controller = useContext(MobileMeActivityContext);
  if (!controller) {
    throw new Error("Mobile me activity components require their provider");
  }
  return controller;
}
