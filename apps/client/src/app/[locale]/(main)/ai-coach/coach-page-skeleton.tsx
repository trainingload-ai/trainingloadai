import { Skeleton } from "@/components/ui/skeleton";

function DesktopComposerSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl rounded-overlay p-3">
      <div className="mb-3 hidden items-center gap-2 sm:flex">
        <Skeleton className="h-3.5 w-3.5" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-14" />
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="h-8 min-w-0 flex-1 sm:h-20" />
        <Skeleton className="h-8 w-8 shrink-0 rounded-full sm:hidden" />
      </div>
      <div className="mt-3 hidden items-center justify-between pt-3 sm:flex">
        <Skeleton className="hidden h-3 w-48 sm:block" />
        <div className="ml-auto flex items-center gap-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-20" />
        </div>
      </div>
    </div>
  );
}

function MobileCoachSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col pc:hidden">
      <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col gap-5 overflow-hidden px-4 pt-5">
        <Skeleton className="ml-auto h-11 w-3/5 shrink-0 rounded-overlay" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
        <Skeleton className="ml-auto h-11 w-2/5 shrink-0 rounded-overlay" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>

      <div className="shrink-0 bg-background/95 px-2 pb-safe-or-1 pt-2">
        <div className="mx-auto flex h-12 w-full max-w-lg items-center gap-2 rounded-overlay bg-surface p-2">
          <Skeleton className="h-7 min-w-0 flex-1" />
          <Skeleton className="size-8 shrink-0 rounded-full" />
        </div>
      </div>
    </div>
  );
}

function DesktopCoachSkeleton() {
  return (
    <div className="hidden min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-6 py-8 pc:flex">
      <div className="mx-auto flex min-h-full w-full min-w-0 max-w-[920px] flex-col justify-center gap-5">
        <div className="space-y-5">
          <div className="space-y-2 text-center">
            <Skeleton className="mx-auto h-8 w-72" />
            <Skeleton className="mx-auto h-4 w-full max-w-xl" />
            <Skeleton className="mx-auto h-4 w-4/5 max-w-md" />
          </div>
          <DesktopComposerSkeleton />
          <div className="space-y-3 pt-2">
            <Skeleton className="mx-auto h-4 w-28" />
            <div className="flex flex-wrap justify-center gap-2">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-7 w-36" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiCoachPageSkeleton() {
  return (
    <div aria-busy="true" aria-hidden="true" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background text-foreground">
      <MobileCoachSkeleton />
      <DesktopCoachSkeleton />
    </div>
  );
}
