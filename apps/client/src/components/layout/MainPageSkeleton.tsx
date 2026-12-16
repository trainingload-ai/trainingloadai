import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function PanelSkeleton({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-md p-3", className)}>{children}</section>
  );
}

function MetricBlockSkeleton() {
  return (
    <div className="rounded-card bg-surface px-4 py-3">
      <Skeleton className="h-3 w-20 bg-background/75 dark:bg-background/35" />
      <Skeleton className="mt-2 h-6 w-16 bg-background/75 dark:bg-background/35" />
    </div>
  );
}

function ListItemSkeleton() {
  return (
    <div className="rounded-md bg-neutral-100 p-3 dark:bg-muted/45">
      <div className="flex items-start gap-3">
        <Skeleton className="h-10 w-10 shrink-0 bg-background/75 dark:bg-background/35" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-4 w-2/3 bg-background/75 dark:bg-background/35" />
          <Skeleton className="mt-2 h-3 w-full bg-background/75 dark:bg-background/35" />
          <Skeleton className="mt-2 h-3 w-4/5 bg-background/75 dark:bg-background/35" />
        </div>
      </div>
    </div>
  );
}

export function MainPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 pb-3 md:gap-4">
      <header className="px-1 py-1">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-3 h-7 w-56" />
        <Skeleton className="mt-2 h-4 w-full max-w-lg" />
      </header>

      <div className="flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-4">
        <PanelSkeleton className="order-1 md:col-start-2 md:row-start-1 md:order-none">
          <Skeleton className="mb-3 h-4 w-24" />
          <div className="grid gap-2 sm:grid-cols-2">
            <MetricBlockSkeleton />
            <MetricBlockSkeleton />
          </div>
        </PanelSkeleton>

        <div className="order-2 md:hidden">
          <Skeleton className="h-11 w-full rounded-md" />
        </div>

        <div className="order-3 flex min-w-0 flex-col gap-3 md:gap-4 md:col-start-1 md:row-span-3 md:row-start-1 md:order-none">
          <PanelSkeleton>
            <div className="mb-3 flex items-center justify-between">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-20" />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <MetricBlockSkeleton />
              <MetricBlockSkeleton />
              <MetricBlockSkeleton />
            </div>
          </PanelSkeleton>

          <PanelSkeleton>
            <Skeleton className="mb-3 h-4 w-28" />
            <div className="grid gap-2 sm:grid-cols-2">
              <ListItemSkeleton />
              <ListItemSkeleton />
              <ListItemSkeleton />
              <ListItemSkeleton />
            </div>
          </PanelSkeleton>
        </div>

        <PanelSkeleton className="order-4 md:col-start-2 md:row-start-2 md:order-none">
          <Skeleton className="mb-3 h-4 w-24" />
          <div className="space-y-2">
            <ListItemSkeleton />
            <ListItemSkeleton />
          </div>
        </PanelSkeleton>

        <PanelSkeleton className="order-5 hidden md:block md:col-start-2 md:row-start-3 md:order-none">
          <Skeleton className="mb-3 h-4 w-28" />
          <div className="space-y-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-4/5" />
          </div>
        </PanelSkeleton>
      </div>
    </div>
  );
}

export function CalendarToolbarSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="hidden min-w-0 items-center gap-2 pc:only:flex"
    >
      <Skeleton className="h-7 w-24" />
      <Skeleton className="size-7" />
      <Skeleton className="h-7 w-12" />
      <Skeleton className="size-7" />
      <Skeleton className="h-7 w-20" />
    </div>
  );
}

export function CalendarPageSkeleton() {
  return (
    <div
      aria-busy="true"
      className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
    >
      <section className="min-h-0 flex-1 overflow-hidden pc:hidden">
        <div className="bg-surface px-3 py-2">
          <Skeleton className="h-4 w-20" />
        </div>
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className="grid h-[90px] grid-cols-[86px_minmax(0,1fr)]"
          >
            <div className="bg-surface px-3 py-3">
              <Skeleton className="h-3 w-9" />
              <Skeleton className="mt-2 h-7 w-8" />
            </div>
            <div className="bg-card px-3 py-3">
              <Skeleton className="h-6 w-28 rounded-compact" />
            </div>
          </div>
        ))}
      </section>
      <CalendarGridPreview />
    </div>
  );
}

export function CalendarGridPreview({
  weekdays,
  summaryLabel,
  renderDay,
  renderWeekLabel,
  centered,
}: {
  weekdays?: string[];
  summaryLabel?: string;
  renderDay?: (offset: number) => React.ReactNode;
  renderWeekLabel?: (offset: number) => string;
  centered?: boolean;
}) {
  return (
    <section className="@container/calendar-stage hidden min-h-0 flex-1 flex-col overflow-hidden rounded-surface bg-surface px-3 pb-3 pt-2 pc:flex">
      <div className="mb-2 grid h-6 shrink-0 grid-cols-[minmax(0,1fr)_104px] items-center gap-2 px-1 text-center text-caption font-medium uppercase tracking-[0.14em] text-muted-foreground @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]">
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }, (_, index) => (
            <div key={index}>
              {weekdays?.[index] ?? <Skeleton className="mx-auto h-3.5 w-8" />}
            </div>
          ))}
        </div>
        {summaryLabel ?? <Skeleton className="mx-auto h-3.5 w-10" />}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "grid gap-1",
            centered && "relative top-1/2 -translate-y-1/2",
          )}
        >
          {Array.from({ length: centered ? 7 : 6 }, (_, row) => {
            const offset = (row - (centered ? 3 : 0)) * 7;
            return (
              <div
                key={row}
                className="grid min-h-[176px] grid-cols-[minmax(0,1fr)_104px] gap-2 @min-[900px]/calendar-stage:grid-cols-[minmax(0,1fr)_148px]"
              >
                <div className="grid grid-cols-7 gap-2">
                  {Array.from({ length: 7 }, (_, col) => (
                    <div key={col} className="min-w-0">
                      {renderDay ? (
                        renderDay(offset + col)
                      ) : (
                        <div className="h-full rounded-control bg-card p-2">
                          <Skeleton className="h-4 w-5" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="rounded-card bg-card p-2 text-caption font-medium @min-[900px]/calendar-stage:p-3">
                  {renderWeekLabel?.(offset) ?? (
                    <Skeleton className="h-4 w-9" />
                  )}
                  <Skeleton className="mt-2 h-4 w-2/3" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
