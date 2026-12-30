"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Link, useRouter } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  clearActivityFeedCaches,
  getV2ActivitiesFeed,
  setActivityFeedCacheUser,
  type V2ActivitiesFeedQuery,
  type V2ActivityListItem,
} from "@/api/v2-activities";
import { ActivitiesEmptyState } from "@/components/activities/ActivitiesEmptyState";
import { Button } from "@/components/ui/button";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { MOBILE_MEDIA_QUERY, useIsMobile } from "@/hooks/use-mobile";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { ActivityFeedCard } from "../components/ActivityFeedCard";
import { V2_ACTIVITIES_FEED_PAGE_SIZE } from "../feed-config";
import { useSportCatalog } from "@/api/sports";

type QuickFilterId = "recent7d" | "recent30d" | "run" | "cycling" | "swim";

const quickFilters: QuickFilterId[] = [
  "recent7d",
  "recent30d",
  "run",
  "cycling",
  "swim",
];

function appendUniqueActivities(
  previous: V2ActivityListItem[],
  next: V2ActivityListItem[],
) {
  const seen = new Set(previous.map((item) => `${item.id}:${item.hashId}`));
  const merged = [...previous];
  for (const item of next) {
    const key = `${item.id}:${item.hashId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function getPageScrollElement() {
  if (typeof document === "undefined") return null;
  const mainScrollElement = Array.from(
    document.querySelectorAll<HTMLElement>("main"),
  ).find((element) => element.classList.contains("overflow-y-auto"));
  return mainScrollElement ?? document.documentElement;
}

function isNearBottom(element: HTMLElement, threshold = 80) {
  return (
    element.scrollTop + element.clientHeight >= element.scrollHeight - threshold
  );
}

function shouldUsePageScroll() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(MOBILE_MEDIA_QUERY).matches
  );
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function quickFilterToQuery(item: QuickFilterId): {
  sportType?: string;
  startDate?: string;
  endDate?: string;
} {
  const today = new Date();
  const endDate = formatLocalDate(today);
  if (item === "recent7d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return {
      startDate: formatLocalDate(start),
      endDate,
    };
  }
  if (item === "recent30d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return {
      startDate: formatLocalDate(start),
      endDate,
    };
  }
  if (item === "run") return { sportType: "RUN" };
  if (item === "cycling") return { sportType: "CYCLING" };
  if (item === "swim") return { sportType: "SWIM" };
  return {};
}

function getFirstSearchValue(params: URLSearchParams, key: string) {
  const value = params.get(key);
  return value && value.trim().length > 0 ? value : undefined;
}

function buildQueryFromSearchParams(
  params: URLSearchParams,
): Omit<V2ActivitiesFeedQuery, "page" | "perPage"> {
  return {
    sportType: getFirstSearchValue(params, "sportType") as
      | "RUN"
      | "CYCLING"
      | "SWIM"
      | "UNKNOWN"
      | "ALL"
      | undefined,
    provider: getFirstSearchValue(params, "provider"),
    startDate: getFirstSearchValue(params, "startDate"),
    endDate: getFirstSearchValue(params, "endDate"),
    minDuration: getFirstSearchValue(params, "minDuration"),
    maxDuration: getFirstSearchValue(params, "maxDuration"),
    minDistance: getFirstSearchValue(params, "minDistance"),
    maxDistance: getFirstSearchValue(params, "maxDistance"),
    orderBy: getFirstSearchValue(params, "orderBy"),
    orderDirection: getFirstSearchValue(params, "orderDirection") as
      | "asc"
      | "desc"
      | undefined,
  };
}

function appendFilterQueryParams(
  params: URLSearchParams,
  query: Omit<V2ActivitiesFeedQuery, "page" | "perPage">,
) {
  if (query.startDate) params.set("startDate", query.startDate);
  if (query.endDate) params.set("endDate", query.endDate);
  if (query.minDuration) params.set("minDuration", query.minDuration);
  if (query.maxDuration) params.set("maxDuration", query.maxDuration);
  if (query.minDistance) params.set("minDistance", query.minDistance);
  if (query.maxDistance) params.set("maxDistance", query.maxDistance);
  if (query.orderBy) params.set("orderBy", query.orderBy);
  if (query.orderDirection) params.set("orderDirection", query.orderDirection);
  if (query.provider) params.set("provider", query.provider);
}

function detectActiveQuickFilter(
  query: Omit<V2ActivitiesFeedQuery, "page" | "perPage">,
): QuickFilterId | null {
  if (query.sportType === "RUN") return "run";
  if (query.sportType === "CYCLING") return "cycling";
  if (query.sportType === "SWIM") return "swim";

  const today = new Date();
  const end = formatLocalDate(today);
  if (query.endDate === end && query.startDate) {
    const d7 = new Date(today);
    d7.setDate(d7.getDate() - 6);
    if (query.startDate === formatLocalDate(d7)) return "recent7d";

    const d30 = new Date(today);
    d30.setDate(d30.getDate() - 29);
    if (query.startDate === formatLocalDate(d30)) return "recent30d";
  }

  return null;
}

export function ActivitiesSearchPageClient() {
  const { data: sportCatalog = [] } = useSportCatalog();
  const { data: viewer, isPending: isViewerPending } = useViewerSession();
  const viewerUserId = viewer?.user?.id ?? null;
  const t = useTranslations("V2ActivitiesSearchPage");
  const tCard = useTranslations("V2ActivitiesPage");
  const tError = useTranslations("ErrorBoundary");
  const tRetry = useTranslations("CalendarWorkoutSession");
  useSetPageTitle(t("feed.title"));
  const router = useRouter();
  const isMobile = useIsMobile();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const queryModel = React.useMemo(
    () => buildQueryFromSearchParams(new URLSearchParams(searchParamsKey)),
    [searchParamsKey],
  );
  const [items, setItems] = React.useState<V2ActivityListItem[]>([]);
  const [nextPage, setNextPage] = React.useState<number | null>(null);
  const [total, setTotal] = React.useState(0);
  const [isInitialLoading, setIsInitialLoading] = React.useState(true);
  const [initialFetchError, setInitialFetchError] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState(false);
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [isFetchingMore, setIsFetchingMore] = React.useState(false);
  const [isFilterSwitching, setIsFilterSwitching] = React.useState(false);
  const [listHeight, setListHeight] = React.useState(560);
  const activityListRef = React.useRef<HTMLDivElement>(null);
  const requestEpochRef = React.useRef(0);
  const loadMoreAbortRef = React.useRef<AbortController | null>(null);
  const deleteReconcileAbortRef = React.useRef<AbortController | null>(null);
  const loadedPagesRef = React.useRef(0);

  const handleDeletedActivity = React.useCallback(
    (hashId: string) => {
      // Abort any concurrent pagination request so offset shifts cannot skip items.
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
      deleteReconcileAbortRef.current?.abort();
      setIsFetchingMore(false);

      setItems((prev) => prev.filter((item) => item.hashId !== hashId));
      setTotal((prev) => Math.max(0, prev - 1));
      clearActivityFeedCaches();

      const pagesToReload = Math.max(1, loadedPagesRef.current);
      const epoch = ++requestEpochRef.current;
      const controller = new AbortController();
      deleteReconcileAbortRef.current = controller;

      void (async () => {
        try {
          let merged: V2ActivityListItem[] = [];
          let latestNextPage: number | null = null;
          let latestTotal = 0;
          let loadedPages = 0;

          for (let page = 1; page <= pagesToReload; page += 1) {
            const res = await getV2ActivitiesFeed(
              {
                ...queryModel,
                page,
                perPage: V2_ACTIVITIES_FEED_PAGE_SIZE,
              },
              { forceRefresh: true, signal: controller.signal },
            );
            if (
              controller.signal.aborted ||
              requestEpochRef.current !== epoch
            ) {
              return;
            }
            merged = appendUniqueActivities(merged, res.items);
            latestNextPage = res.nextPage;
            latestTotal = res.summary.count;
            loadedPages = page;
            if (!res.nextPage) break;
          }

          loadedPagesRef.current = loadedPages;
          setItems(merged);
          setNextPage(latestNextPage);
          setTotal(latestTotal);
        } catch (error) {
          if (
            controller.signal.aborted ||
            (error instanceof Error && error.name === "AbortError")
          ) {
            return;
          }
          console.error("Failed to reconcile activities after deletion:", error);
        } finally {
          if (deleteReconcileAbortRef.current === controller) {
            deleteReconcileAbortRef.current = null;
          }
        }
      })();
    },
    [queryModel],
  );
  const handlePlanLinkChange = React.useCallback(
    (hashId: string, linked: V2ActivityListItem["linkedPlanWorkout"]) => {
      setItems((prev) =>
        prev.map((item) =>
          item.hashId === hashId
            ? { ...item, linkedPlanWorkout: linked }
            : item,
        ),
      );
    },
    [],
  );
  const activeQuickFilter = React.useMemo(
    () => detectActiveQuickFilter(queryModel),
    [queryModel],
  );

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => activityListRef.current,
    estimateSize: () => 162,
    overscan: 8,
    measureElement:
      typeof window !== "undefined" && "HTMLElement" in window
        ? (el) => el.getBoundingClientRect().height
        : undefined,
  });

  const virtualItems = virtualizer.getVirtualItems();

  React.useEffect(() => {
    if (isViewerPending) return;
    setActivityFeedCacheUser(viewerUserId);
    const epoch = ++requestEpochRef.current;
    loadMoreAbortRef.current?.abort();
    loadMoreAbortRef.current = null;
    deleteReconcileAbortRef.current?.abort();
    deleteReconcileAbortRef.current = null;
    loadedPagesRef.current = 0;

    // Reset previous filter/account state before fetching so a failed first page
    // can never leave stale items or pagination cursors from another query/user.
    setItems([]);
    setNextPage(null);
    setTotal(0);
    setInitialFetchError(false);
    setLoadMoreError(false);
    setIsInitialLoading(true);
    setIsFetchingMore(false);

    const controller = new AbortController();
    void getV2ActivitiesFeed(
      {
        ...queryModel,
        page: 1,
        perPage: V2_ACTIVITIES_FEED_PAGE_SIZE,
      },
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted || requestEpochRef.current !== epoch) {
          return;
        }
        loadedPagesRef.current = 1;
        setItems(res.items);
        setNextPage(res.nextPage);
        setTotal(res.summary.count);
        setInitialFetchError(false);
        if (shouldUsePageScroll()) {
          getPageScrollElement()?.scrollTo({ top: 0 });
        } else {
          activityListRef.current?.scrollTo({ top: 0 });
        }
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          requestEpochRef.current !== epoch ||
          (error instanceof Error && error.name === "AbortError")
        ) {
          return;
        }
        loadedPagesRef.current = 0;
        setItems([]);
        setNextPage(null);
        setTotal(0);
        setInitialFetchError(true);
        console.error("Failed to fetch search activities:", error);
      })
      .finally(() => {
        if (!controller.signal.aborted && requestEpochRef.current === epoch) {
          setIsInitialLoading(false);
          setIsFilterSwitching(false);
        }
      });

    return () => {
      controller.abort();
      loadMoreAbortRef.current?.abort();
      loadMoreAbortRef.current = null;
      deleteReconcileAbortRef.current?.abort();
      deleteReconcileAbortRef.current = null;
    };
  }, [isViewerPending, queryModel, retryNonce, viewerUserId]);

  const loadMore = React.useCallback(async () => {
    if (
      isInitialLoading ||
      initialFetchError ||
      !nextPage ||
      isFetchingMore ||
      deleteReconcileAbortRef.current
    ) {
      return;
    }
    const epoch = requestEpochRef.current;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setLoadMoreError(false);
    setIsFetchingMore(true);
    try {
      const requestedPage = nextPage;
      const res = await getV2ActivitiesFeed(
        {
          ...queryModel,
          page: requestedPage,
          perPage: V2_ACTIVITIES_FEED_PAGE_SIZE,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || requestEpochRef.current !== epoch) {
        return;
      }
      loadedPagesRef.current = Math.max(loadedPagesRef.current, requestedPage);
      setItems((prev) => appendUniqueActivities(prev, res.items));
      setNextPage(res.nextPage);
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return;
      }
      if (requestEpochRef.current === epoch) {
        setLoadMoreError(true);
      }
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null;
      }
      if (!controller.signal.aborted && requestEpochRef.current === epoch) {
        setIsFetchingMore(false);
      }
    }
  }, [
    initialFetchError,
    isFetchingMore,
    isInitialLoading,
    nextPage,
    queryModel,
  ]);

  const handleListScroll = React.useCallback(() => {
    const container = activityListRef.current;
    if (!container || loadMoreError || isFetchingMore || !nextPage) return;
    if (isNearBottom(container)) {
      void loadMore();
    }
  }, [isFetchingMore, loadMore, loadMoreError, nextPage]);

  const updateListHeight = React.useCallback(() => {
    if (isMobile) return;
    const container = activityListRef.current;
    if (!container) return;
    const top = container.getBoundingClientRect().top;
    const viewportHeight = window.innerHeight;
    const bottomGap = 66;
    const nextHeight = Math.max(
      320,
      Math.floor(viewportHeight - top - bottomGap),
    );
    setListHeight(nextHeight);
  }, [isMobile]);

  React.useEffect(() => {
    if (typeof window === "undefined" || isMobile) return;
    const raf = window.requestAnimationFrame(updateListHeight);
    const onResize = () => updateListHeight();
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [isMobile, updateListHeight]);

  React.useEffect(() => {
    if (isMobile || isInitialLoading || items.length === 0) return;
    const raf = window.requestAnimationFrame(updateListHeight);
    return () => window.cancelAnimationFrame(raf);
  }, [
    isInitialLoading,
    isMobile,
    items.length,
    isFilterSwitching,
    updateListHeight,
  ]);

  React.useEffect(() => {
    if (
      !isMobile ||
      isInitialLoading ||
      initialFetchError ||
      !nextPage ||
      isFetchingMore ||
      loadMoreError
    ) {
      return;
    }
    const scrollElement = getPageScrollElement();
    if (!scrollElement) return;
    const handlePageScroll = () => {
      if (isNearBottom(scrollElement, 240)) {
        void loadMore();
      }
    };
    scrollElement.addEventListener("scroll", handlePageScroll, {
      passive: true,
    });
    handlePageScroll();
    return () => scrollElement.removeEventListener("scroll", handlePageScroll);
  }, [
    initialFetchError,
    isFetchingMore,
    isInitialLoading,
    isMobile,
    loadMore,
    loadMoreError,
    nextPage,
  ]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col pb-3">
      <div className="flex flex-col gap-3">
        <header className="hidden items-center justify-between gap-3 pc:flex">
          <Link
            href="/activities"
            className="inline-flex items-center gap-2 text-body text-muted-foreground transition-colors hover:text-foreground tablet:hidden"
          >
            <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
            {t("back")}
          </Link>
        </header>

        <section>
          <div className="flex flex-wrap gap-2">
            {quickFilters.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  const nextFilter = activeQuickFilter === item ? null : item;
                  setIsFilterSwitching(true);
                  const params = new URLSearchParams();
                  appendFilterQueryParams(params, queryModel);
                  params.delete("sportType");
                  params.delete("startDate");
                  params.delete("endDate");
                  if (nextFilter) {
                    const mapped = quickFilterToQuery(nextFilter);
                    if (mapped.sportType) params.set("sportType", mapped.sportType);
                    if (mapped.startDate) params.set("startDate", mapped.startDate);
                    if (mapped.endDate) params.set("endDate", mapped.endDate);
                  }
                  const qs = params.toString();
                  router.push(qs ? `/activities/search?${qs}` : "/activities/search");
                }}
                className={`cursor-pointer rounded-control px-3 py-2 text-mobile-caption pc:text-caption transition-colors ${
                  activeQuickFilter === item
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {t(`quickFilters.${item}`)}
              </button>
            ))}
          </div>
          {isFilterSwitching ? (
            <div className="mt-2 text-mobile-caption pc:text-caption text-muted-foreground">
              {t("feed.filtering")}
            </div>
          ) : null}
        </section>
      </div>
      <section>
        <div className={sectionHeaderClassName}>
          <h2 className="text-sm font-semibold">{t("feed.title")}</h2>
          <span className="text-mobile-caption pc:text-caption tabular-nums text-muted-foreground">
            {t("feed.total", { count: total })}
          </span>
        </div>
        {isInitialLoading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">
            {t("feed.loadingMore")}
          </div>
        ) : initialFetchError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-3 py-10 text-center"
          >
            <p className="text-sm text-muted-foreground">{t("status.failed")}</p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setRetryNonce((prev) => prev + 1)}
            >
              {tRetry("retry")}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <ActivitiesEmptyState
            title={t("empty.title")}
            description={t("empty.description")}
            uploadCardTitle={t("upload.cardTitle")}
            uploadDescription={t("upload.description")}
            uploadButtonLabel={t("upload.selectFile")}
          />
        ) : (
          <div
            ref={activityListRef}
            onScroll={isMobile ? undefined : handleListScroll}
            className={isMobile ? "space-y-2" : "overflow-y-auto pr-1"}
            style={isMobile ? undefined : { height: `${listHeight}px` }}
          >
            {isMobile ? (
              <div className="space-y-2">
                {items.map((activity) => (
                  <div key={activity.id}>
                    <ActivityFeedCard
                      sportCatalog={sportCatalog}
                      activity={activity}
                      t={tCard}
                      onDeleted={handleDeletedActivity}
                      onPlanLinkChange={handlePlanLinkChange}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
                {virtualItems.map((vi) => {
                  const activity = items[vi.index];
                  if (!activity) return null;
                  return (
                    <div
                      key={activity.id}
                      data-index={vi.index}
                      ref={virtualizer.measureElement}
                      className="absolute left-0 top-0 w-full pb-2"
                      style={{ transform: `translateY(${vi.start}px)` }}
                    >
                      <ActivityFeedCard
                        sportCatalog={sportCatalog}
                        activity={activity}
                        t={tCard}
                        onDeleted={handleDeletedActivity}
                        onPlanLinkChange={handlePlanLinkChange}
                      />
                    </div>
                  );
                })}
              </div>
            )}
            {isFetchingMore ? (
              <div className="flex min-h-[44px] items-center justify-center py-3 text-center text-mobile-caption pc:text-caption text-muted-foreground">
                {t("feed.loadingMore")}
              </div>
            ) : loadMoreError && nextPage ? (
              <div
                role="alert"
                className="flex min-h-[44px] items-center justify-center gap-3 py-3 text-center text-mobile-caption pc:text-caption text-muted-foreground"
              >
                <span>{tError("loadFailed")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void loadMore()}
                >
                  {tRetry("retry")}
                </Button>
              </div>
            ) : !nextPage && items.length > 0 ? (
              <div className="flex min-h-[44px] items-center justify-center py-3 text-center text-mobile-caption pc:text-caption text-muted-foreground">
                {t("feed.noMore")}
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
