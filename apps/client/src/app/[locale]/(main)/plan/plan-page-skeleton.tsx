import { Skeleton } from "@/components/ui/skeleton";

function WeekStripSkeleton() {
  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-24 bg-muted" />
        <Skeleton className="h-4 w-16 bg-muted" />
      </div>
      <div className="-mx-5 mt-3 overflow-hidden px-5 pb-1">
        <div className="flex min-w-max gap-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton
              key={index}
              className="h-40 w-[82px] shrink-0 bg-muted"
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function WeekLoadSkeleton() {
  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <Skeleton className="h-4 w-24 bg-muted" />
      <div className="mt-5 grid grid-cols-7 gap-2">
        {Array.from({ length: 7 }).map((_, index) => (
          <div key={index} className="flex min-w-0 flex-col items-center gap-2">
            <Skeleton className="h-3 w-8 bg-muted" />
            <Skeleton
              className="w-full bg-muted"
              style={{ height: `${68 + ((index * 17) % 54)}px` }}
            />
            <Skeleton className="h-3 w-7 bg-muted" />
          </div>
        ))}
      </div>
    </section>
  );
}

function WorkoutListSkeleton() {
  return (
    <section className="rounded-surface bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-24 bg-muted" />
        <Skeleton className="h-4 w-16 bg-muted" />
      </div>
      <div className="mt-3 space-y-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="rounded-card bg-card px-4 py-3 shadow-card"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-40 bg-muted" />
                <Skeleton className="h-3 w-28 bg-muted" />
              </div>
              <Skeleton className="h-4 w-12 bg-muted" />
            </div>
            <Skeleton className="mt-2 h-4 w-24 bg-muted" />
          </div>
        ))}
      </div>
    </section>
  );
}

function MobilePlanPageSkeleton() {
  return (
    <div className="flex flex-col gap-4 pc:hidden">
      <section className="overflow-hidden rounded-card bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3 w-24 bg-muted" />
            <Skeleton className="h-3 w-40 bg-muted" />
          </div>
          <Skeleton className="size-10 shrink-0 rounded-control bg-muted" />
        </div>
        <Skeleton className="mt-4 h-5 w-full bg-muted" />
        <Skeleton className="mt-2 h-5 w-4/5 bg-muted" />
        <div className="mt-3 flex gap-2">
          <Skeleton className="h-6 w-20 rounded-badge bg-muted" />
          <Skeleton className="h-6 w-24 rounded-badge bg-muted" />
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              className="rounded-control bg-surface px-3 py-2"
            >
              <Skeleton className="h-3 w-10 bg-muted" />
              <Skeleton className="mt-2 h-4 w-12 bg-muted" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-3 h-11 w-full rounded-control bg-muted" />
      </section>

      <section className="rounded-card bg-card p-4 shadow-card">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-control bg-muted" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-2/5 bg-muted" />
            <Skeleton className="h-3 w-4/5 bg-muted" />
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3 px-1">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="rounded-card bg-card p-4 shadow-card">
          <div className="flex items-center gap-3">
            <Skeleton className="h-14 w-16 shrink-0 rounded-control bg-muted" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-3/5 bg-muted" />
              <Skeleton className="h-3 w-4/5 bg-muted" />
              <Skeleton className="h-3 w-2/5 bg-muted" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function PlanPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-4">
      <MobilePlanPageSkeleton />
      <div className="hidden flex-col gap-6 pc:flex">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="rounded-card bg-card p-4 shadow-card"
            >
              <Skeleton className="h-3 w-16 bg-muted" />
              <Skeleton className="mt-2 h-6 w-12 bg-muted" />
            </div>
          ))}
        </div>
        <WeekStripSkeleton />
        <WeekLoadSkeleton />
        <WorkoutListSkeleton />
      </div>
    </div>
  );
}
