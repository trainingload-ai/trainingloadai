import { Search01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";

function ActivityCardSkeleton() {
  return (
    <article className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-8 rounded-full bg-muted" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-36 bg-muted" />
              <Skeleton className="h-3 w-24 bg-muted" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2">
            <Skeleton className="h-10 bg-muted" />
            <Skeleton className="h-10 bg-muted" />
            <Skeleton className="h-10 bg-muted" />
          </div>
        </div>
        <Skeleton className="h-8 w-8 rounded-full bg-muted" />
      </div>
      <Skeleton className="mt-3 h-12 w-full bg-muted" />
    </article>
  );
}

function MiniMapSkeleton() {
  return (
    <section className="overflow-hidden rounded-card bg-card p-0 shadow-card md:p-4">
      <div className="mb-2 hidden items-center justify-between sm:flex">
        <Skeleton className="h-3 w-32 bg-muted" />
        <Skeleton className="h-4 w-4 rounded-full bg-muted" />
      </div>
      <div className="relative h-[200px] overflow-hidden rounded-control bg-surface md:h-[144px]">
        <Skeleton className="absolute left-5 top-8 h-2 w-28 rotate-12 bg-muted" />
        <Skeleton className="absolute left-16 top-20 h-2 w-36 -rotate-6 bg-muted" />
        <Skeleton className="absolute bottom-8 right-8 h-12 w-12 rounded-full bg-muted" />
      </div>
    </section>
  );
}

function StatsPreviewSkeleton() {
  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-24 bg-muted" />
          <Skeleton className="h-3 w-32 bg-muted" />
        </div>
        <Skeleton className="h-7 w-7 rounded-full bg-muted" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Skeleton className="h-16 bg-muted" />
        <Skeleton className="h-16 bg-muted" />
        <Skeleton className="h-16 bg-muted" />
        <Skeleton className="h-16 bg-muted" />
      </div>
    </section>
  );
}

function UploadSkeleton() {
  return (
    <section className="hidden rounded-card bg-card p-4 shadow-card md:block">
      <Skeleton className="h-4 w-28 bg-muted" />
      <Skeleton className="mt-2 h-3 w-44 bg-muted" />
      <Skeleton className="mt-4 h-28 w-full bg-muted" />
      <Skeleton className="mt-3 h-9 w-full bg-muted" />
    </section>
  );
}

export default function V2ActivitiesLoading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col pb-3 pc:min-h-0 pc:flex-1 pc:pb-0">
      <div className="flex flex-col gap-4 pc:grid pc:min-h-0 pc:flex-1 pc:grid-cols-[minmax(0,1fr)_320px] pc:grid-rows-[minmax(0,1fr)] pc:[grid-template-areas:'main_aside']">
        <aside className="order-1 flex min-w-0 flex-col gap-4 pc:order-none pc:overflow-clip pc:[grid-area:aside]">
          <MiniMapSkeleton />
          <StatsPreviewSkeleton />
          <UploadSkeleton />
        </aside>

        <main className="order-3 flex min-w-0 flex-col gap-4 pc:order-none pc:min-h-0 pc:[grid-area:main]">
          <section className="flex h-9 shrink-0 items-center gap-2 rounded-control bg-input-surface px-3">
            <HugeIcon icon={Search01Icon} className="h-4 w-4 text-muted-foreground" />
            <Skeleton className="h-4 w-36 bg-muted" />
          </section>

          <section className="pc:flex pc:min-h-0 pc:flex-1 pc:flex-col">
            <div className="flex shrink-0 items-center justify-between gap-3 pb-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
            </div>
            <div className="space-y-3 pc:flex-1 pc:overflow-clip">
              {Array.from({ length: 5 }).map((_, index) => (
                <ActivityCardSkeleton key={index} />
              ))}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
