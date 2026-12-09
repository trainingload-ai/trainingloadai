import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";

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
          {/* Today AI suggestion card */}
          <div className="space-y-1.5">
            <div className="flex h-7 items-center gap-2">
              <Skeleton className="h-3.5 w-28" />
            </div>
            <div className="space-y-2.5 rounded-surface bg-neutral-100 p-4 dark:bg-muted/45">
              <Skeleton className="h-4 w-2/3 bg-background/80 dark:bg-black/20" />
              <Skeleton className="h-3 w-full bg-background/80 dark:bg-black/20" />
              <Skeleton className="h-3 w-5/6 bg-background/80 dark:bg-black/20" />
              <div className="flex gap-3 pt-1">
                <Skeleton className="h-4 w-20 bg-background/80 dark:bg-black/20" />
                <Skeleton className="h-4 w-24 bg-background/80 dark:bg-black/20" />
              </div>
            </div>
          </div>

          {/* Weekly load section */}
          <div className="space-y-2">
            <Skeleton className="h-4 w-20" />
            <div className="grid grid-cols-2 gap-2.5">
              <Skeleton className="h-24 rounded-surface bg-neutral-100 dark:bg-muted/45" />
              <Skeleton className="h-24 rounded-surface bg-neutral-100 dark:bg-muted/45" />
            </div>
            <Skeleton className="h-48 w-full rounded-surface bg-neutral-100 dark:bg-muted/45" />
          </div>

          {/* 2-column metric charts */}
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Skeleton className="h-[240px] rounded-surface bg-neutral-100 dark:bg-muted/45" />
              <Skeleton className="h-[240px] rounded-surface bg-neutral-100 dark:bg-muted/45" />
            </div>
          </div>
        </div>

        {/* Right single-value KPI column (flush with top) */}
        <div className="min-w-0 space-y-2.5">
          <div className="flex h-7 items-center">
            <Skeleton className="h-4 w-20" />
          </div>
          {Array.from({ length: 5 }, (_, index) => (
            <div
              key={index}
              className="space-y-2 rounded-surface bg-neutral-100 p-2 dark:bg-muted/45"
            >
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-20 bg-background/80 dark:bg-black/20" />
                <Skeleton className="size-4 rounded bg-background/80 dark:bg-black/20" />
              </div>
              <Skeleton className="h-7 w-16 bg-background/80 dark:bg-black/20" />
              <Skeleton className="h-2.5 w-full rounded-full bg-background/80 dark:bg-black/20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
