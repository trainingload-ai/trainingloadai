import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import type { TranslateFn } from "@/components/plan/detail/plan-detail-utils";

export function PlanDetailLoadingState() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-2">
      <div className="rounded-card bg-card p-4 shadow-card">
        <div className="h-4 w-24 rounded-xs bg-muted" />
        <div className="mt-3 h-6 w-52 rounded-xs bg-muted" />
      </div>
      <div className="flex flex-col gap-4 pc:grid pc:grid-cols-[minmax(0,1fr)_320px] pc:items-start pc:gap-4">
        <div className="order-1 h-48 rounded-card bg-card shadow-card pc:col-start-2 pc:row-start-1 pc:order-none" />
        <div className="order-2 h-56 rounded-card bg-card shadow-card pc:col-start-2 pc:row-start-2 pc:order-none" />
        <div className="order-3 h-44 rounded-card bg-card shadow-card pc:col-start-2 pc:row-start-3 pc:order-none" />
        <div className="order-4 space-y-4 pc:col-start-1 pc:row-span-3 pc:row-start-1 pc:order-none">
          <div className="h-40 rounded-card bg-card shadow-card" />
          <div className="h-96 rounded-card bg-card shadow-card" />
        </div>
      </div>
    </div>
  );
}

export function PlanDetailNotFoundState({
  t,
  backHref,
}: {
  t: TranslateFn;
  backHref: "/calendar" | "/plans";
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-3">
      <div className="tablet:hidden">
        <Link
          href={backHref}
          className="inline-flex items-center gap-2 text-caption font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
          {t("notFound.backToPlans")}
        </Link>
      </div>
      <div className="rounded-card bg-card p-6 shadow-card">
        <div className="text-subheading font-semibold">{t("notFound.title")}</div>
        <p className="mt-2 text-body text-muted-foreground">
          {t("notFound.description")}
        </p>
      </div>
    </div>
  );
}
