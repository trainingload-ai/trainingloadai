"use client";

import { MainScrollPageShell } from "@/components/layout/MainScrollPageShell";
import { Skeleton } from "@/components/ui/skeleton";

export function McpHubSkeleton({
  deploymentMode = "local",
  label,
}: {
  deploymentMode?: "local" | "cloud";
  label: string;
}) {
  return (
    <MainScrollPageShell
      maxWidthClass="max-w-4xl"
      className="flex flex-col gap-5 pb-12"
    >
      <div role="status" aria-busy="true" className="space-y-5">
        <span className="sr-only">{label}</span>

        {/* Header + Hero Card Skeleton */}
        <section aria-hidden="true" className="space-y-3">
          <div className="space-y-2 px-1 py-1">
            <div className="flex items-center gap-3">
              <Skeleton className="h-7 w-40" />
              {deploymentMode === "local" ? (
                <Skeleton className="h-5 w-16 rounded-full" />
              ) : null}
            </div>
            <Skeleton className="h-4 w-80 max-w-full" />
          </div>
          <div className="space-y-4 rounded-control bg-card p-4 shadow-card sm:p-5">
            <div className="space-y-2">
              <Skeleton className="h-3 w-28" />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Skeleton className="h-10 flex-1 rounded-control bg-muted/70" />
                <Skeleton className="h-9 w-24 shrink-0 rounded-control" />
              </div>
            </div>
            <Skeleton className="h-4 w-full max-w-xl" />
          </div>
        </section>

        {/* Token / OAuth List Section Skeleton */}
        <section aria-hidden="true" className="space-y-3">
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <Skeleton className="h-8 w-24 shrink-0 rounded-control" />
          </div>
          <McpListSkeletonSurface rows={2} />
        </section>

        {/* Connect Client Section Skeleton */}
        <section aria-hidden="true" className="space-y-3">
          <div className="space-y-2 px-1">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-3 w-80 max-w-full" />
          </div>
          <div className="rounded-control bg-card p-4 shadow-card sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2">
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-3 w-72 max-w-full" />
              </div>
              <Skeleton className="h-9 w-36 shrink-0 rounded-control" />
            </div>
          </div>
        </section>
      </div>
    </MainScrollPageShell>
  );
}

function McpListSkeletonSurface({ rows }: { rows: number }) {
  return (
    <div className="divide-y divide-divider rounded-control bg-neutral-100 px-4 dark:bg-muted/45">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-4 w-36 bg-background/80" />
              <Skeleton className="h-5 w-14 rounded-full bg-background/80" />
              <Skeleton className="h-5 w-28 rounded-compact bg-background/80" />
            </div>
            <Skeleton className="h-3 w-52 max-w-full bg-background/80" />
          </div>
          <Skeleton className="h-8 w-16 shrink-0 rounded-control bg-background/80" />
        </div>
      ))}
    </div>
  );
}

export function McpTokenListSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">
        <McpListSkeletonSurface rows={2} />
      </div>
    </div>
  );
}

export function McpAuditLogsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div
        aria-hidden="true"
        className="divide-y divide-divider rounded-control bg-neutral-100 px-4 dark:bg-muted/45"
      >
        {Array.from({ length: 3 }, (_, index) => (
          <div
            key={index}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[7.5rem_minmax(0,1.25fr)_minmax(0,1fr)_auto]"
          >
            <Skeleton className="h-3 w-24 bg-background/80" />
            <Skeleton className="h-3 w-36 bg-background/80" />
            <Skeleton className="h-3 w-40 bg-background/80" />
            <Skeleton className="h-5 w-12 justify-self-end rounded-full bg-background/80" />
          </div>
        ))}
      </div>
    </div>
  );
}
