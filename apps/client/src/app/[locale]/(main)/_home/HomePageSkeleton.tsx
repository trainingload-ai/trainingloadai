import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartCardSkeleton,
  MetricMiniCardSkeleton,
  TodayAdviceCardSkeleton,
  WeeklyLoadCardSkeleton,
} from "@/components/charts/ChartSkeleton";

export function HomePageSkeleton() {
  const t = useTranslations("SharedUI");

  return (
    <div role="status" className="mx-auto w-full max-w-6xl">
      <span className="sr-only">{t("loadingEllipsis")}</span>
      <div
        aria-hidden="true"
        className="grid gap-3 pb-3 md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-4"
      >
        {/* Left main workbench column */}
        <div className="min-w-0 space-y-3">
          {/* Today AI suggestion card (top-aligned with right column) */}
          <div className="flex flex-col gap-3">
            <div className="flex h-5 items-center px-1">
              <Skeleton className="h-4 w-28" />
            </div>
            <TodayAdviceCardSkeleton />
          </div>

          {/* Weekly load section */}
          <WeeklyLoadCardSkeleton />

          {/* 2-column metric charts */}
          <div className="flex flex-col gap-3">
            <div className="flex h-5 items-center px-1">
              <Skeleton className="h-4 w-24" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ChartCardSkeleton variant="zones" />
              <ChartCardSkeleton variant="area" />
            </div>
          </div>
        </div>

        {/* Right single-value KPI column (strictly top-aligned with left column) */}
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex h-5 items-center px-1">
            <Skeleton className="h-4 w-20" />
          </div>
          {Array.from({ length: 5 }, (_, index) => (
            <MetricMiniCardSkeleton key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}
