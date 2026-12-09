import { Skeleton } from "@/components/ui/skeleton";

export function PlanPageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-6">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-7 w-20 bg-muted" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-20 rounded-control bg-muted" />
          <Skeleton className="h-8 w-20 rounded-control bg-muted" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 pc:grid-cols-[minmax(0,1.32fr)_minmax(340px,1fr)]">
        <section className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-24 bg-muted" />
            <Skeleton className="h-4 w-20 bg-muted" />
          </div>
          <Skeleton className="h-24 w-full rounded-control bg-surface" />
          <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2">
            <Skeleton className="h-28 w-full rounded-control bg-surface" />
            <Skeleton className="h-28 w-full rounded-control bg-surface" />
          </div>
        </section>

        <section className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-24 bg-muted" />
            <Skeleton className="h-6 w-28 rounded-badge bg-muted" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-24 w-full rounded-control bg-surface" />
            <Skeleton className="h-24 w-full rounded-control bg-surface" />
          </div>
          <Skeleton className="h-32 w-full rounded-control bg-surface" />
        </section>
      </div>

      <section className="flex flex-col gap-3 rounded-surface bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-32 bg-muted" />
          <Skeleton className="h-8 w-40 rounded-control bg-muted" />
        </div>
        <div className="hidden grid-cols-7 gap-2 pc:grid">
          {Array.from({ length: 14 }).map((_, index) => (
            <Skeleton
              key={index}
              className="h-36 w-full rounded-card bg-card"
            />
          ))}
        </div>
        <div className="flex flex-col gap-2 pc:hidden">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton
              key={index}
              className="h-16 w-full rounded-card bg-card"
            />
          ))}
        </div>
      </section>
    </div>
  );
}
