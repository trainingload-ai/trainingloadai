import { useTranslations } from "next-intl";
import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { Skeleton } from "@/components/ui/skeleton";

export function PlanPageSkeleton() {
  const t = useTranslations("SharedUI");

  return (
    <MainScrollPageShell className="pb-6">
      <div role="status" className="flex flex-col gap-6">
        <span className="sr-only">{t("loadingEllipsis")}</span>

        <div
          aria-hidden="true"
          className="grid grid-cols-1 gap-4 pc:grid-cols-[minmax(0,1.32fr)_minmax(340px,1fr)]"
        >
          <div className="flex flex-col gap-3">
            <div className="flex h-8 items-center justify-between gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="h-24 w-full rounded-card bg-card shadow-card" />
            <div className="grid grid-cols-1 gap-3 tablet:grid-cols-2">
              <Skeleton className="h-32 w-full rounded-card bg-card shadow-card" />
              <Skeleton className="h-32 w-full rounded-card bg-card shadow-card" />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex h-8 items-center justify-between gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-6 w-24 rounded-badge" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-24 w-full rounded-card bg-card shadow-card" />
              <Skeleton className="h-24 w-full rounded-card bg-card shadow-card" />
            </div>
            <Skeleton className="h-44 w-full rounded-card bg-card shadow-card" />
          </div>
        </div>

        <div aria-hidden="true" className="flex flex-col gap-3">
          <div className="flex h-8 items-center justify-between gap-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-8 w-40 rounded-control" />
          </div>
          <div className="hidden grid-cols-7 gap-2 pc:grid">
            {Array.from({ length: 14 }).map((_, index) => (
              <Skeleton
                key={index}
                className="h-36 w-full rounded-card bg-card shadow-card"
              />
            ))}
          </div>
          <div className="flex flex-col gap-2 pc:hidden">
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton
                key={index}
                className="h-16 w-full rounded-card bg-card shadow-card"
              />
            ))}
          </div>
        </div>
      </div>
    </MainScrollPageShell>
  );
}
