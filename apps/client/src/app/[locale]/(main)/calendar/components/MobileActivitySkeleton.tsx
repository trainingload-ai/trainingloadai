import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "next-intl";

export function MobileActivitySkeleton({ fullPage = false }: { fullPage?: boolean }) {
  const t = useTranslations("ActivityDetail");
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t("loading")}</span>
      <div aria-hidden="true" className="space-y-3">
        {fullPage && (
          <>
            <Skeleton className="h-[clamp(360px,44dvh,410px)] rounded-none" />
            <div className="grid grid-cols-3 gap-2 px-3">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-16" />
              ))}
            </div>
          </>
        )}
        <div className={fullPage ? "px-3" : undefined}>
          <div className="flex gap-1 rounded-control bg-surface p-1">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-11 flex-1" />
            ))}
          </div>
          <div className="mt-3 space-y-3 rounded-surface bg-card p-3">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-[232px] w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
