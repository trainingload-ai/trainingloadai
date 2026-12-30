"use client";

import { SectionHeader, sectionActionClassName, sectionStackClassName } from "@/components/ui/section-header";

import {
  ArrowRight02Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import dynamic from "next/dynamic";
import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useActivityMetricSummary,
  type SummaryMetricResponse,
} from "@/api/charts";
import { Link, useRouter } from "@/i18n/navigation";
import type {
  ActivityTimelineItem,
  V2ActivityListItem,
} from "@/api/v2-activities";
import {
  getActivityTimeline,
  getActivityTitleRevision,
  subscribeActivityTitleChanges,
} from "@/api/v2-activities";
import { useTranslations } from "next-intl";
import { ActivityUploadCard } from "@/components/activities/ActivityUploadCard";
import { ActivitiesEmptyState } from "@/components/activities/ActivitiesEmptyState";
import { Button } from "@/components/ui/button";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { ActivityFeedCard } from "./components/ActivityFeedCard";
import { ExternalActivityMirrorCard } from "./components/ExternalActivityMirrorCard";
import { ActivityStatsPreviewCard } from "./components/ActivitiesStats/ActivityStatsPreviewCard";
import {
  V2_ACTIVITIES_FEED_MAX_ITEMS,
  V2_ACTIVITIES_FEED_PAGE_SIZE,
} from "./feed-config";
import {
  buildActivityStatsPreviewDays,
  type ActivityStatsPreviewRange,
} from "./activity-stats-preview-model";
import { cn } from "@/lib/utils";
import { useSportCatalog } from "@/api/sports";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import {
  DEV_EXTERNAL_ACTIVITY_MIRROR,
  DEV_EXTERNAL_ACTIVITY_MIRROR_ID,
  injectDevelopmentActivityFixture,
  isDevActivityFeedFixture,
} from "./dev-activity-feed-fixture";
import { DeferredActivitiesMiniMap } from "./DeferredActivitiesMiniMap";

const LogStrengthActivityDialog = dynamic(
  () =>
    import("@/components/activities/LogStrengthActivityDialog").then(
      (module) => module.LogStrengthActivityDialog,
    ),
  { ssr: false },
);

function Panel({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <section className={className}>{children}</section>;
}

function getPageScrollElement() {
  if (typeof document === "undefined") return null;
  return document.getElementById("main-content");
}

function isNearBottom(element: HTMLElement, threshold: number) {
  return (
    element.scrollTop + element.clientHeight >= element.scrollHeight - threshold
  );
}

function SectionTitle({
  title,
  action,
  onActionHover,
  className,
}: {
  title: string;
  action?: string;
  onActionHover?: () => void;
  className?: string;
}) {
  return (
    <SectionHeader
      title={title}
      className={className}
      action={
        action ? (
          <Link
            href="/activities/search"
            onMouseEnter={onActionHover}
            onFocus={onActionHover}
            className={sectionActionClassName}
          >
            {action}
            <HugeIcon icon={ArrowRight02Icon} className="size-3.5" aria-hidden="true" />
          </Link>
        ) : undefined
      }
    />
  );
}

function timelineItemKey(item: ActivityTimelineItem) {
  return item.kind === "activity"
    ? `activity:${item.activity.id}:${item.activity.hashId}`
    : `mirror:${item.mirror.id}`;
}

function appendUniqueTimelineItems(
  previous: ActivityTimelineItem[],
  next: ActivityTimelineItem[],
) {
  // cursor 正常不会重复；这里仅防刷新与并发请求交界处出现同一身份。
  const seen = new Set(previous.map(timelineItemKey));
  const merged = [...previous];
  for (const item of next) {
    const key = timelineItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function injectDevelopmentTimelineFixture(
  items: ActivityTimelineItem[],
  publicDemoActive = false,
) {
  if (process.env.NODE_ENV !== "development" || publicDemoActive) return items;
  const activities = items.flatMap((item) =>
    item.kind === "activity" ? [item.activity] : [],
  );
  const injected = injectDevelopmentActivityFixture(activities);
  const existingIds = new Set(activities.map((activity) => activity.id));
  const fixtures = injected
    .filter((activity) => !existingIds.has(activity.id))
    .map((activity) => ({ kind: "activity" as const, activity }));
  const mirrorFixtures = items.some(
    (item) =>
      item.kind === "external_activity_mirror" &&
      item.mirror.id === DEV_EXTERNAL_ACTIVITY_MIRROR_ID,
  )
    ? []
    : [
        {
          kind: "external_activity_mirror" as const,
          mirror: DEV_EXTERNAL_ACTIVITY_MIRROR,
        },
      ];
  return [...mirrorFixtures, ...fixtures, ...items];
}

const ACTIVITIES_TWO_COLUMN_MIN_WIDTH = 860;
const ACTIVITIES_FEED_CARD_GAP_PX = 12;
const ACTIVITY_CARD_ESTIMATED_HEIGHT_PX = 112;
const MIRROR_CARD_ESTIMATED_HEIGHT_PX = 148;

export function ActivitiesPageClient({
  initialItems,
  initialNextCursor,
  initialStatsPreview,
  statsPreviewRange,
}: {
  initialItems: ActivityTimelineItem[];
  initialNextCursor: string | null;
  initialStatsPreview: SummaryMetricResponse;
  statsPreviewRange: ActivityStatsPreviewRange;
}) {
  // Server-seeded timeline with virtualized scroll when the main container is wide enough for 2 columns.
  const t = useTranslations("V2ActivitiesPage");
  const tError = useTranslations("ErrorBoundary");
  useSetPageTitle(t("feed.title"));
  const publicDemo = usePublicDemo();
  const router = useRouter();
  const isMobile = useIsMobile();
  const isPcViewport = usePcViewport();
  const [mainContainerWidth, setMainContainerWidth] = React.useState<
    number | null
  >(null);

  React.useEffect(() => {
    const target = getPageScrollElement();
    if (!target) return;
    const updateWidth = () => {
      const nextWidth = Math.round(target.getBoundingClientRect().width);
      if (nextWidth > 0) {
        setMainContainerWidth((prev) =>
          prev === nextWidth ? prev : nextWidth,
        );
      }
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateWidth);
      return () => window.removeEventListener("resize", updateWidth);
    }
    const observer = new ResizeObserver(updateWidth);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  const isDesktopFeed =
    mainContainerWidth !== null
      ? mainContainerWidth >= ACTIVITIES_TWO_COLUMN_MIN_WIDTH
      : isPcViewport === true;
  const { data: sportCatalog = [] } = useSportCatalog();
  const [items, setItems] = React.useState<ActivityTimelineItem[]>(() =>
    injectDevelopmentTimelineFixture(initialItems, publicDemo.active),
  );
  const [nextCursor, setNextCursor] = React.useState<string | null>(
    initialNextCursor,
  );
  const [isFetchingMore, setIsFetchingMore] = React.useState(false);
  const [loadMoreError, setLoadMoreError] = React.useState(false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [logStrengthOpen, setLogStrengthOpen] = React.useState(false);
  const [pullDistance, setPullDistance] = React.useState(0);
  const [pullReady, setPullReady] = React.useState(false);
  const touchStartYRef = React.useRef<number | null>(null);
  const searchPrefetchedRef = React.useRef(false);
  const statsPrefetchedRef = React.useRef(false);

  const feedScrollRef = React.useRef<HTMLDivElement>(null);
  const getFeedScrollElement = React.useCallback(
    () => (isDesktopFeed ? feedScrollRef.current : getPageScrollElement()),
    [isDesktopFeed],
  );

  const statsPreviewParams = React.useMemo(
    () => ({
      start: statsPreviewRange.start,
      end: statsPreviewRange.end,
      mode: "range" as const,
    }),
    [statsPreviewRange.end, statsPreviewRange.start],
  );
  const { data: statsPreviewData, refetch: refetchStatsPreview } =
    useActivityMetricSummary("count", statsPreviewParams, {
      initialData: initialStatsPreview,
    });
  const statsPreviewDays = React.useMemo(
    () => buildActivityStatsPreviewDays(statsPreviewData?.rows),
    [statsPreviewData?.rows],
  );
  const handleDeletedActivity = React.useCallback(
    (hashId: string) => {
      setItems((prev) =>
        prev.filter(
          (item) => item.kind !== "activity" || item.activity.hashId !== hashId,
        ),
      );
      void refetchStatsPreview().catch(() => undefined);
    },
    [refetchStatsPreview],
  );

  const handlePlanLinkChange = React.useCallback(
    (hashId: string, linked: V2ActivityListItem["linkedPlanWorkout"]) => {
      setItems((prev) =>
        prev.map((item) =>
          item.kind === "activity" && item.activity.hashId === hashId
            ? {
                ...item,
                activity: { ...item.activity, linkedPlanWorkout: linked },
              }
            : item,
        ),
      );
    },
    [],
  );
  const getVirtualItemKey = React.useCallback(
    (index: number) => {
      const item = items[index];
      return item ? timelineItemKey(item) : index;
    },
    [items],
  );

  const estimateVirtualItemSize = React.useCallback(
    (index: number) =>
      items[index]?.kind === "external_activity_mirror"
        ? MIRROR_CARD_ESTIMATED_HEIGHT_PX
        : ACTIVITY_CARD_ESTIMATED_HEIGHT_PX,
    [items],
  );

  const virtualizer = useVirtualizer({
    enabled: isDesktopFeed,
    count: items.length,
    getScrollElement: () => feedScrollRef.current,
    getItemKey: getVirtualItemKey,
    estimateSize: estimateVirtualItemSize,
    gap: ACTIVITIES_FEED_CARD_GAP_PX,
    overscan: 8,
    measureElement:
      typeof window !== "undefined" && "HTMLElement" in window
        ? (el, entry, instance) => {
            const borderBlockSize = entry?.borderBoxSize?.[0]?.blockSize;
            const rawHeight =
              typeof borderBlockSize === "number" && borderBlockSize > 0
                ? borderBlockSize
                : el.getBoundingClientRect().height;
            if (rawHeight > 0) {
              return Math.ceil(rawHeight);
            }
            const index = instance.indexFromElement(el);
            return instance.options.estimateSize(index >= 0 ? index : 0);
          }
        : undefined,
  });
  const virtualItems = virtualizer.getVirtualItems();

  // A retained tab or a back navigation may still have pre-mutation RSC items.
  const titleRevision = React.useSyncExternalStore(
    subscribeActivityTitleChanges, getActivityTitleRevision, () => 0,
  );
  React.useEffect(() => {
    if (!titleRevision) return;
    let cancelled = false;
    void getActivityTimeline({ limit: V2_ACTIVITIES_FEED_PAGE_SIZE })
      .then((page) => {
        if (cancelled || titleRevision !== getActivityTitleRevision()) return;
        setItems(injectDevelopmentTimelineFixture(page.items, publicDemo.active));
        setNextCursor(page.nextCursor);
        setLoadMoreError(false);
      })
      .catch(() => {
        // Keep the last successful page available for manual refresh.
      });
    return () => { cancelled = true; };
  }, [titleRevision, publicDemo.active]);

  const refreshFeed = React.useCallback(async () => {
    if (isRefreshing) return;
    setLoadMoreError(false);
    setIsRefreshing(true);
    try {
      const [res] = await Promise.all([
        getActivityTimeline(
          {
            limit: V2_ACTIVITIES_FEED_PAGE_SIZE,
          },
          { forceRefresh: true },
        ),
        refetchStatsPreview().catch(() => undefined),
      ]);
      if (titleRevision !== getActivityTitleRevision()) return;
      setItems(injectDevelopmentTimelineFixture(res.items, publicDemo.active));
      setNextCursor(res.nextCursor);
      getFeedScrollElement()?.scrollTo({ top: 0 });
    } finally {
      setIsRefreshing(false);
    }
  }, [getFeedScrollElement, isRefreshing, publicDemo.active, refetchStatsPreview, titleRevision]);

  const demoHydratedRef = React.useRef(false);
  React.useEffect(() => {
    if (
      !publicDemo.active ||
      publicDemo.loading ||
      demoHydratedRef.current ||
      initialItems.length > 0
    ) {
      return;
    }
    demoHydratedRef.current = true;
    void refreshFeed();
  }, [initialItems.length, publicDemo.active, publicDemo.loading, refreshFeed]);

  const loadMore = React.useCallback(async () => {
    if (!nextCursor || isFetchingMore) return;
    if (items.length >= V2_ACTIVITIES_FEED_MAX_ITEMS) return;

    setLoadMoreError(false);
    setIsFetchingMore(true);
    try {
      const res = await getActivityTimeline({
        cursor: nextCursor,
        limit: V2_ACTIVITIES_FEED_PAGE_SIZE,
      });
      if (titleRevision !== getActivityTitleRevision()) return;
      setItems((prev) => {
        const merged = appendUniqueTimelineItems(prev, res.items);
        if (merged.length >= V2_ACTIVITIES_FEED_MAX_ITEMS) {
          setNextCursor(null);
          return merged.slice(0, V2_ACTIVITIES_FEED_MAX_ITEMS);
        }
        setNextCursor(res.nextCursor);
        return merged;
      });
    } catch {
      setLoadMoreError(true);
    } finally {
      setIsFetchingMore(false);
    }
  }, [items.length, isFetchingMore, nextCursor, titleRevision]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    if ((getPageScrollElement()?.scrollTop ?? 0) > 0 || isRefreshing) return;
    touchStartYRef.current = event.touches[0]?.clientY ?? null;
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    if ((getPageScrollElement()?.scrollTop ?? 0) > 0) return;
    const startY = touchStartYRef.current;
    if (startY == null) return;
    const currentY = event.touches[0]?.clientY ?? startY;
    const delta = currentY - startY;
    if (delta <= 0) return;
    const distance = Math.min(88, Math.floor(delta * 0.4));
    setPullDistance(distance);
    setPullReady(distance >= 56);
  };

  const handleTouchEnd = () => {
    if (!isMobile) {
      touchStartYRef.current = null;
      setPullDistance(0);
      setPullReady(false);
      return;
    }
    touchStartYRef.current = null;
    const shouldRefresh = pullReady;
    setPullDistance(0);
    setPullReady(false);
    if (shouldRefresh) {
      void refreshFeed();
    }
  };

  React.useEffect(() => {
    if (!nextCursor || isFetchingMore || isRefreshing || loadMoreError) return;
    const scrollElement = getFeedScrollElement();
    if (!scrollElement) return;
    const handleFeedScroll = () => {
      if (isNearBottom(scrollElement, 240)) {
        void loadMore();
      }
    };
    scrollElement.addEventListener("scroll", handleFeedScroll, {
      passive: true,
    });

    // Defer any non-scroll auto-fill check until idle, and only when the
    // rendered list does not fill the viewport (avoids a premature page-2
    // timeline fetch during initial load on desktop).
    let cancelIdle: (() => void) | undefined;
    if (items.length < V2_ACTIVITIES_FEED_PAGE_SIZE) {
      const checkShortViewport = () => {
        if (scrollElement.scrollHeight <= scrollElement.clientHeight + 48) {
          void loadMore();
        }
      };
      const maybeWindow = window as Window & {
        requestIdleCallback?: (
          callback: IdleRequestCallback,
          options?: IdleRequestOptions,
        ) => number;
        cancelIdleCallback?: (handle: number) => void;
      };
      if (typeof maybeWindow.requestIdleCallback === "function") {
        const idleId = maybeWindow.requestIdleCallback(checkShortViewport, {
          timeout: 2_000,
        });
        cancelIdle = () => maybeWindow.cancelIdleCallback?.(idleId);
      } else {
        const timer = window.setTimeout(checkShortViewport, 1_500);
        cancelIdle = () => window.clearTimeout(timer);
      }
    }

    return () => {
      scrollElement.removeEventListener("scroll", handleFeedScroll);
      cancelIdle?.();
    };
  }, [
    getFeedScrollElement,
    isFetchingMore,
    isRefreshing,
    items.length,
    loadMore,
    loadMoreError,
    nextCursor,
  ]);

  const prefetchSearchPage = React.useCallback(() => {
    if (searchPrefetchedRef.current) return;
    searchPrefetchedRef.current = true;
    router.prefetch("/activities/search");
  }, [router]);

  const prefetchStatsPage = React.useCallback(() => {
    if (statsPrefetchedRef.current) return;
    statsPrefetchedRef.current = true;
    router.prefetch("/activities/stats");
  }, [router]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col pb-3 @min-[860px]/main:min-h-0 @min-[860px]/main:flex-1 @min-[860px]/main:pb-0">
      <div
        data-testid="activities-layout-grid"
        className={cn(
          "flex flex-col gap-4 @min-[860px]/main:grid @min-[860px]/main:min-h-0 @min-[860px]/main:flex-1 @min-[860px]/main:grid-cols-[minmax(0,1fr)_320px] @min-[860px]/main:grid-rows-[minmax(0,1fr)]",
          // Named grid areas keep main and aside aligned with DOM/tab order.
          "@min-[860px]/main:[grid-template-areas:'main_aside']",
          sectionStackClassName,
        )}
      >
        <main
          className={cn(
            "flex min-w-0 flex-col gap-4 @min-[860px]/main:min-h-0 @min-[860px]/main:[grid-area:main]",
            sectionStackClassName,
          )}
        >
          <Panel className="@min-[860px]/main:shrink-0">
            <Link
              href="/activities/search"
              onMouseEnter={prefetchSearchPage}
              onFocus={prefetchSearchPage}
              className="flex h-9 items-center gap-2 rounded-control bg-input-surface px-3 transition-colors hover:bg-muted"
            >
              <HugeIcon icon={Search01Icon} className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">
                {t("searchEntry")}
              </span>
            </Link>
          </Panel>

          <Panel className="@min-[860px]/main:flex @min-[860px]/main:min-h-0 @min-[860px]/main:flex-1 @min-[860px]/main:flex-col">
            <SectionTitle
              title={t("feed.title")}
              action={t("feed.filter")}
              onActionHover={prefetchSearchPage}
              className="shrink-0 pb-2"
            />
            <div
              ref={feedScrollRef}
              role={isDesktopFeed ? "region" : undefined}
              aria-label={isDesktopFeed ? t("feed.title") : undefined}
              tabIndex={isDesktopFeed ? 0 : undefined}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className="@min-[860px]/main:min-h-0 @min-[860px]/main:flex-1 @min-[860px]/main:overflow-y-auto @min-[860px]/main:overscroll-y-contain @min-[860px]/main:[scrollbar-width:thin]"
            >
              {items.length === 0 ? (
                <ActivitiesEmptyState
                  title={t("empty.title")}
                  description={t("empty.description")}
                  uploadCardTitle={t("import.cardTitle")}
                  uploadDescription={t("import.description")}
                  uploadButtonLabel={t("import.selectFile")}
                  onUploaded={() => void refreshFeed()}
                />
              ) : (
                <div className={isDesktopFeed ? "space-y-0" : "space-y-2"}>
                  <div
                    className="flex h-0 items-end justify-center overflow-clip text-mobile-caption pc:text-caption text-muted-foreground transition-all"
                    style={{ height: pullDistance > 0 ? `${pullDistance}px` : 0 }}
                  >
                    {isRefreshing
                      ? t("feed.refreshing")
                      : pullReady
                        ? t("feed.releaseToRefresh")
                        : t("feed.pullToRefresh")}
                  </div>
                  {!isDesktopFeed ? (
                    <div className="space-y-3">
                      {items.map((item, index) =>
                        item.kind === "external_activity_mirror" ? (
                          <ExternalActivityMirrorCard
                            key={timelineItemKey(item)}
                            mirror={item.mirror}
                            t={t}
                            onRetried={() => void refreshFeed()}
                          />
                        ) : (
                          <div key={timelineItemKey(item)}>
                            <ActivityFeedCard
                              sportCatalog={sportCatalog}
                              activity={item.activity}
                              t={t}
                              thumbnailPriority={index === 0}
                              previewOnly={isDevActivityFeedFixture(
                                item.activity,
                              )}
                              onDeleted={handleDeletedActivity}
                              onPlanLinkChange={handlePlanLinkChange}
                            />
                          </div>
                        ),
                      )}
                    </div>
                  ) : (
                    <div
                      className="relative w-full"
                      style={{ height: `${virtualizer.getTotalSize()}px` }}
                    >
                      {virtualItems.map((vi) => {
                        const item = items[vi.index];
                        if (!item) return null;
                        return (
                          <div
                            key={timelineItemKey(item)}
                            data-index={vi.index}
                            ref={virtualizer.measureElement}
                            className="absolute left-0 top-0 w-full"
                            style={{ transform: `translateY(${vi.start}px)` }}
                          >
                            {item.kind === "external_activity_mirror" ? (
                              <ExternalActivityMirrorCard
                                mirror={item.mirror}
                                t={t}
                                onRetried={() => void refreshFeed()}
                              />
                            ) : (
                              <ActivityFeedCard
                                sportCatalog={sportCatalog}
                                activity={item.activity}
                                t={t}
                                thumbnailPriority={vi.index === 0}
                                previewOnly={isDevActivityFeedFixture(
                                  item.activity,
                                )}
                                onDeleted={handleDeletedActivity}
                                onPlanLinkChange={handlePlanLinkChange}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {isFetchingMore ? (
                    <div className="flex min-h-[44px] items-center justify-center py-3 text-center text-mobile-caption pc:text-caption text-muted-foreground">
                      {t("feed.loadingMore")}
                    </div>
                  ) : loadMoreError && nextCursor ? (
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
                        {tError("retry")}
                      </Button>
                    </div>
                  ) : !nextCursor && items.length > 0 ? (
                    <div className="flex min-h-[44px] items-center justify-center py-3 text-center text-mobile-caption pc:text-caption text-muted-foreground">
                      {t("feed.noMore")}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </Panel>
        </main>

        {/* Right rail in wide containers; stacks cleanly below the feed when main container is narrow. */}
        <aside
          className={cn(
            "flex min-w-0 flex-col gap-4 @min-[860px]/main:min-h-0 @min-[860px]/main:overflow-y-auto @min-[860px]/main:overscroll-y-contain @min-[860px]/main:[scrollbar-width:thin] @min-[860px]/main:[&>*]:shrink-0",
            "@min-[860px]/main:[grid-area:aside]",
          )}
        >
          <Panel className="overflow-hidden">
            <div className="h-[200px] overflow-hidden rounded-card bg-card p-0 shadow-card pc:p-4">
              <Link
                href="/map"
                className="group mb-2 hidden items-center justify-between transition-colors hover:text-foreground pc:flex"
              >
                <p className="text-mobile-caption pc:text-caption text-muted-foreground transition-colors group-hover:text-foreground">
                  {t("map.description")}
                </p>
                <HugeIcon icon={ArrowRight02Icon} className="h-3.5 w-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
              <DeferredActivitiesMiniMap
                ready={!isRefreshing}
                title={t("map.description")}
              />
            </div>
          </Panel>

          <Panel>
            <ActivityStatsPreviewCard
              days={statsPreviewDays}
              onHover={prefetchStatsPage}
            />
          </Panel>

          <div id="import" className="scroll-mt-20">
            <Panel>
              <ActivityUploadCard
                cardTitle={t("import.cardTitle")}
                description={t("import.description")}
                buttonLabel={t("import.selectFile")}
                onUploaded={() => void refreshFeed()}
              />
            </Panel>
          </div>

          <Panel>
            <div className="rounded-card bg-card p-4 text-center shadow-card">
              <HugeIcon
                icon={STRENGTH_SPORT_ICON}
                aria-hidden="true"
                data-sport-visual="strength"
                className="mx-auto h-6 w-6 text-warning/80"
              />
              <div className="mt-2 text-body font-semibold">
                {t("logStrength.cardTitle")}
              </div>
              <p className="mt-1 text-mobile-caption pc:text-caption leading-5 text-muted-foreground">
                {t("logStrength.description")}
              </p>
              <button
                type="button"
                onClick={() => setLogStrengthOpen(true)}
                className="mt-3 inline-flex h-8 w-full max-w-[220px] items-center justify-center rounded-control bg-secondary px-3 text-mobile-caption font-medium text-secondary-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pc:text-xs"
              >
                {t("logStrength.action")}
              </button>
            </div>
          </Panel>
        </aside>
      </div>
      {logStrengthOpen ? (
        <LogStrengthActivityDialog
          open
          onOpenChange={setLogStrengthOpen}
          onLogged={() => void refreshFeed()}
        />
      ) : null}
    </div>
  );
}
