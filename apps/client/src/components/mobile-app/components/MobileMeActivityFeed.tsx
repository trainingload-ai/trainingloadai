"use client";

import {
  Bicycle01Icon,
  Route02Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import { useLocale, useTranslations } from "next-intl";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { V2ActivityListItem } from "@/api/v2-activities";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { MobilePullToRefresh } from "./MobilePullToRefresh";
import {
  isTallMobileMeTile,
  splitMobileMeMasonry,
} from "../models/mobile-me-model";
import { MOBILE_ME_FITNESS_DEFINITIONS } from "../models/mobile-me-dashboard-model";
import { useMobileMeActivityController } from "../hooks/use-mobile-me-activity-controller";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import {
  getThirdPartyProviderDisplayName,
  isThirdPartyProviderLogo,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

function ActivityProviderIcon({ provider }: { provider: string }) {
  const label = getThirdPartyProviderDisplayName(provider) ?? provider;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={label}
          title={label}
          className="inline-flex shrink-0 items-center justify-center rounded-xs"
        >
          <ThirdPartyProviderLogo provider={provider} size="sm" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        <span translate="no">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function activityIcon(activity: V2ActivityListItem) {
  const definition = String(activity.subSportType ?? "").toUpperCase();
  return activity.sportType === "CYCLING"
    ? Bicycle01Icon
    : activity.sportType === "RUN"
      ? RunningShoesIcon
      : activity.sportType === "SWIM"
        ? SwimmingIcon
        : activity.sportType === "STRENGTH" ||
            activity.sportType === "FITNESS" ||
            MOBILE_ME_FITNESS_DEFINITIONS.has(definition)
          ? STRENGTH_SPORT_ICON
          : Route02Icon;
}

function ActivityThumbnail({
  activity,
  masonry = false,
  tall = false,
}: {
  activity: V2ActivityListItem;
  masonry?: boolean;
  tall?: boolean;
}) {
  const icon = activityIcon(activity);
  const lightUrl = activity.mapThumbnailUrl;
  const darkUrl = activity.mapThumbnailDarkUrl ?? lightUrl;
  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-2xl bg-muted text-muted-foreground",
        masonry ? (tall ? "h-40 w-full" : "h-32 w-full") : "h-16 w-20",
      )}
    >
      {lightUrl ? (
        <>
          <span
            className="absolute inset-0 bg-cover bg-center dark:hidden"
            style={{ backgroundImage: `url(${JSON.stringify(lightUrl)})` }}
          />
          <span
            className="absolute inset-0 hidden bg-cover bg-center dark:block"
            style={{ backgroundImage: `url(${JSON.stringify(darkUrl)})` }}
          />
        </>
      ) : (
        <>
          <span className="absolute -right-5 -top-5 size-16 rounded-full bg-muted/50" />
          <span className="absolute -bottom-7 -left-7 size-16 rounded-full bg-muted/40" />
          <span className="relative grid size-10 place-items-center rounded-full bg-card text-brand-text shadow-card">
            <HugeIcon icon={icon} className="size-5" aria-hidden="true" />
          </span>
        </>
      )}
    </span>
  );
}

function ActivityMeta({
  activity,
  date,
  sportLabel,
}: {
  activity: V2ActivityListItem;
  date: Intl.DateTimeFormat;
  sportLabel: string;
}) {
  const duration = (() => {
    if (activity.duration == null || !Number.isFinite(activity.duration)) {
      return null;
    }
    const seconds = Math.max(0, Math.floor(activity.duration));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = seconds % 60;
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
      : `${minutes}:${String(remainder).padStart(2, "0")}`;
  })();
  return (
    <>
      {sportLabel}
      {activity.startTime
        ? ` · ${date.format(new Date(activity.startTime))}`
        : ""}
      {duration ? ` · ${duration}` : ""}
    </>
  );
}

export function ActivityMasonry({
  items,
  date,
  onDeleteRequest,
  sportLabel,
}: {
  items: V2ActivityListItem[];
  date: Intl.DateTimeFormat;
  onDeleteRequest: (activity: V2ActivityListItem) => void;
  sportLabel: (activity: V2ActivityListItem) => string;
}) {
  const columns = useMemo(() => splitMobileMeMasonry(items), [items]);
  return (
    <div className="grid grid-cols-2 gap-3">
      {columns.map((column, columnIndex) => (
        <div key={columnIndex} className="min-w-0">
          {column.map((activity, index) => (
            <ActivityMasonryTile
              key={`${activity.id}-${activity.hashId}`}
              activity={activity}
              date={date}
              onDeleteRequest={onDeleteRequest}
              sportLabel={sportLabel(activity)}
              tall={isTallMobileMeTile(index, columnIndex)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function ActivityMasonryTile({
  activity,
  date,
  onDeleteRequest,
  sportLabel,
  tall,
}: {
  activity: V2ActivityListItem;
  date: Intl.DateTimeFormat;
  onDeleteRequest: (activity: V2ActivityListItem) => void;
  sportLabel: string;
  tall: boolean;
}) {
  const t = useTranslations("MobileApp.meDashboard");
  const tActivityTitle = useTranslations("ActivityTitle");
  const title = getLocalizedActivityTitle(activity, tActivityTitle, t("untitled"));
  const press = useRef<{
    timer: ReturnType<typeof setTimeout>;
    x: number;
    y: number;
  } | null>(null);
  const suppressClick = useRef(false);

  useEffect(
    () => () => {
      if (press.current) clearTimeout(press.current.timer);
    },
    [],
  );

  const clearPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (event.isPrimary === false || event.button !== 0) return;
    clearPress();
    suppressClick.current = false;
    press.current = {
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        suppressClick.current = true;
        onDeleteRequest(activity);
      }, 360),
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (
      press.current &&
      (Math.abs(event.clientX - press.current.x) > 10 ||
        Math.abs(event.clientY - press.current.y) > 10)
    ) {
      clearPress();
    }
  };

  return (
    <Link
      href={`/activities/${activity.hashId || activity.id}`}
      data-tap-feedback="false"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={clearPress}
      onPointerCancel={clearPress}
      onContextMenu={(event) => {
        event.preventDefault();
        clearPress();
        suppressClick.current = true;
        onDeleteRequest(activity);
      }}
      onClick={(event) => {
        if (!suppressClick.current) return;
        event.preventDefault();
        suppressClick.current = false;
      }}
      className="mb-3 block select-none touch-pan-y rounded-surface bg-card p-2 text-card-foreground active:bg-muted"
    >
      <ActivityThumbnail activity={activity} masonry tall={tall} />
      <span className="mt-2 line-clamp-2 block text-mobile-control font-semibold leading-5">
        {title}
      </span>
      <span className="mt-1 line-clamp-2 block text-mobile-caption text-muted-foreground">
        <ActivityMeta activity={activity} date={date} sportLabel={sportLabel} />
      </span>
      {isThirdPartyProviderLogo(activity.primaryProvider) ? (
        <span className="mt-1 flex min-w-0 items-center">
          <ActivityProviderIcon provider={activity.primaryProvider} />
        </span>
      ) : null}
    </Link>
  );
}

export function ActivityList({
  items,
  date,
  number,
  loadLabel,
  onDeleteRequest,
  sportLabel,
}: {
  items: V2ActivityListItem[];
  date: Intl.DateTimeFormat;
  number: Intl.NumberFormat;
  loadLabel: string;
  onDeleteRequest: (activity: V2ActivityListItem) => void;
  sportLabel: (activity: V2ActivityListItem) => string;
}) {
  const [openId, setOpenId] = useState<V2ActivityListItem["id"] | null>(null);
  return (
    <div className="space-y-2">
      {items.map((activity) => (
        <ActivityListRow
          key={`${activity.id}-${activity.hashId}`}
          activity={activity}
          date={date}
          open={openId === activity.id}
          setOpenId={setOpenId}
          loadLabel={loadLabel}
          number={number}
          onDeleteRequest={onDeleteRequest}
          sportLabel={sportLabel(activity)}
        />
      ))}
    </div>
  );
}

const DELETE_WIDTH = 80;

function ActivityListRow({
  activity,
  open,
  setOpenId,
  date,
  loadLabel,
  number,
  onDeleteRequest,
  sportLabel,
}: {
  activity: V2ActivityListItem;
  open: boolean;
  setOpenId: (id: V2ActivityListItem["id"] | null) => void;
  date: Intl.DateTimeFormat;
  loadLabel: string;
  number: Intl.NumberFormat;
  onDeleteRequest: (activity: V2ActivityListItem) => void;
  sportLabel: string;
}) {
  const t = useTranslations("MobileApp.meDashboard");
  const tActivityTitle = useTranslations("ActivityTitle");
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const offset = dragOffset ?? (open ? -DELETE_WIDTH : 0);
  const suppressClick = useRef(false);
  const swipe = useRef<{
    id: number;
    x: number;
    y: number;
    initial: number;
    current: number;
  } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    if (event.isPrimary === false || event.button !== 0) return;
    suppressClick.current = false;
    if (!open) setOpenId(null);
    swipe.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      initial: offset,
      current: offset,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    const start = swipe.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!suppressClick.current) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        swipe.current = null;
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      suppressClick.current = true;
    }
    start.current = Math.max(-DELETE_WIDTH, Math.min(0, start.initial + dx));
    setDragOffset(start.current);
  };
  const finishSwipe = (event: ReactPointerEvent<HTMLAnchorElement>) => {
    const start = swipe.current;
    if (!start || start.id !== event.pointerId) return;
    if (event.type === "pointerup" && suppressClick.current) {
      setOpenId(start.current < -DELETE_WIDTH / 2 ? activity.id : null);
    }
    swipe.current = null;
    setDragOffset(null);
  };

  return (
    <div className="relative overflow-hidden rounded-surface bg-card">
      <button
        type="button"
        onClick={() => {
          setOpenId(null);
          onDeleteRequest(activity);
        }}
        aria-label={t("delete")}
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        data-tap-feedback="false"
        className={cn(
          "absolute inset-y-0 right-0 flex w-20 items-center justify-center bg-destructive text-mobile-body font-semibold text-destructive-foreground active:opacity-80",
          offset === 0 && "invisible pointer-events-none motion-safe:transition-[visibility] motion-safe:duration-200",
        )}
      >
        {t("delete")}
      </button>
      <Link
        href={`/activities/${activity.hashId || activity.id}`}
        data-tap-feedback="false"
        draggable={false}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishSwipe}
        onPointerCancel={finishSwipe}
        onKeyDown={(event) => {
          suppressClick.current = false;
          if (event.key === "Delete") onDeleteRequest(activity);
          if (event.key === "Escape") setOpenId(null);
        }}
        onClick={(event) => {
          if (suppressClick.current) {
            event.preventDefault();
            suppressClick.current = false;
          } else if (open) {
            event.preventDefault();
            setOpenId(null);
          }
        }}
        className={cn(
          "relative flex min-h-[82px] touch-pan-y touch-pinch-zoom items-center gap-3 bg-card px-3 py-3 text-card-foreground active:bg-muted",
          dragOffset === null && "transition-transform duration-200 motion-reduce:transition-none",
        )}
        style={{ transform: `translate3d(${offset}px, 0, 0)` }}
      >
        <ActivityThumbnail activity={activity} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-mobile-body font-semibold">
            {getLocalizedActivityTitle(
              activity,
              tActivityTitle,
              t("untitled"),
            )}
          </span>
          <span className="mt-1 block truncate text-mobile-caption text-muted-foreground">
            <ActivityMeta
              activity={activity}
              date={date}
              sportLabel={sportLabel}
            />
          </span>
          {activity.distance != null ||
          isThirdPartyProviderLogo(activity.primaryProvider) ? (
            <span className="mt-1 flex min-w-0 items-center gap-2 text-mobile-caption text-muted-foreground/75">
              {activity.distance != null ? (
                <span className="shrink-0 truncate">
                  {number.format(activity.distance / 1000)} km
                </span>
              ) : null}
              {isThirdPartyProviderLogo(activity.primaryProvider) ? (
                <ActivityProviderIcon provider={activity.primaryProvider} />
              ) : null}
            </span>
          ) : null}
        </span>
        {activity.load != null ? (
          <span className="shrink-0 text-right">
            <span className="block text-mobile-headline font-semibold tabular-nums">
              {Math.round(activity.load)}
            </span>
            <span className="block text-mobile-micro text-muted-foreground">
              {loadLabel}
            </span>
          </span>
        ) : null}
      </Link>
    </div>
  );
}

export function MobileMeLoadMore() {
  const t = useTranslations("MobileApp.meDashboard");
  const { feedItems, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useMobileMeActivityController();
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void fetchNextPage();
      },
      { rootMargin: "260px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  return (
    <div ref={loadMoreRef} className="grid min-h-8 place-items-center">
      {isFetchingNextPage ? (
        <span className="size-5 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
      ) : feedItems.length > 0 && !hasNextPage ? (
        <span className="text-mobile-caption text-muted-foreground">
          {t("noMore")}
        </span>
      ) : null}
    </div>
  );
}

export function useMobileMeActivityFormatting() {
  const t = useTranslations("MobileApp.meDashboard");
  const locale = useLocale();
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [locale],
  );
  const number = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: false,
      }),
    [locale],
  );
  const sportLabel = (activity: V2ActivityListItem) => {
    const definition = String(activity.subSportType ?? "").toUpperCase();
    if (
      activity.sportType === "FITNESS" ||
      MOBILE_ME_FITNESS_DEFINITIONS.has(definition)
    ) {
      return t("sports.FITNESS");
    }
    if (activity.sportType === "RUN") return t("sports.RUN");
    if (activity.sportType === "CYCLING") return t("sports.CYCLING");
    if (activity.sportType === "SWIM") return t("sports.SWIM");
    return t("training");
  };
  return { date, number, sportLabel };
}

export function MobileMeActivitiesPanel() {
  const t = useTranslations("MobileApp.meDashboard");
  const { feedItems, feedLoading, refresh, requestDelete } =
    useMobileMeActivityController();
  const { date, number, sportLabel } = useMobileMeActivityFormatting();

  return (
    <MobilePullToRefresh className="-mx-4" onRefresh={refresh}>
      <div className="space-y-3 pb-3">
        {feedLoading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="h-[82px] animate-pulse rounded-surface bg-muted"
              />
            ))}
          </div>
        ) : feedItems.length ? (
          <ActivityList
            items={feedItems}
            date={date}
            number={number}
            loadLabel={t("metrics.load")}
            onDeleteRequest={requestDelete}
            sportLabel={sportLabel}
          />
        ) : (
          <p className="px-4 py-8 text-mobile-control text-muted-foreground">
            {t("empty")}
          </p>
        )}
        <MobileMeLoadMore />
      </div>
    </MobilePullToRefresh>
  );
}
