"use client";

import { sectionHeaderClassName, sectionHeaderInsetClassName } from "@/components/ui/section-header";


import { useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useParams } from "next/navigation";
import {
  Alert02Icon,
  ArrowLeft02Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import {
  getVdotPlanImportPreview,
  importVdotPlanDraft,
  type VdotPlanImportPreview,
} from "@/api/plans";
import { formatVdotPaceRange } from "@shared/vdot";
import { getVdotPlanImportCopy } from "@/lib/vdot-plan-import-content";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";

export default function VdotPlanImportPage() {
  const locale = useLocale();
  const copy = getVdotPlanImportCopy(locale);
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<VdotPlanImportPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  const [importError, setImportError] = useState("");
  useSetPageTitle(copy.title);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const result = await getVdotPlanImportPreview(params.token);
      if (!result) throw new Error("empty_preview");
      setPreview(result);
    } catch {
      setFailed(true);
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [params.token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirm() {
    if (confirming) return;
    setConfirming(true);
    setImportError("");
    try {
      const result = await importVdotPlanDraft(params.token);
      if (!result?.plan) throw new Error("empty_plan");
      const addedCount =
        typeof result.addedCount === "number"
          ? result.addedCount
          : (preview?.summary.workoutCount ?? 0);
      const overlapCount = result.overlappedDates?.length ?? 0;
      if (overlapCount > 0) {
        toast.success(copy.importedOverlapToast(addedCount, overlapCount));
      } else if (addedCount > 0) {
        toast.success(copy.importedToast(addedCount));
      }
      const targetDate =
        result.firstWorkoutDate ??
        preview?.summary.startDate ??
        result.plan.startDate;
      router.replace(buildCalendarDateHref(targetDate));
    } catch {
      setImportError(copy.importError);
      setConfirming(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-5xl items-center justify-center p-6">
        <div
          role="status"
          className="flex items-center gap-3 text-sm text-muted-foreground"
        >
          <HugeIcon icon={Loading03Icon} className="h-5 w-5 animate-spin" />
          {copy.loading}
        </div>
      </main>
    );
  }

  if (failed || !preview) {
    return (
      <main className="mx-auto max-w-3xl p-6 py-16">
        <div className="rounded-card bg-card p-6 shadow-card">
          <HugeIcon icon={Alert02Icon} className="h-7 w-7 text-warning" />
          <h1 className="mt-5 text-display font-semibold">{copy.errorTitle}</h1>
          <p className="mt-3 leading-7 text-muted-foreground">
            {copy.errorText}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-8 items-center rounded-control bg-primary px-3 text-mobile-caption font-medium text-primary-foreground hover:bg-primary/90 pc:text-xs"
            >
              {copy.retry}
            </button>
            <Link
              href="/calendar"
              className="inline-flex h-8 items-center rounded-control bg-secondary px-3 text-mobile-caption font-medium text-secondary-foreground hover:bg-muted pc:text-xs"
            >
              {copy.back}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { draft, summary } = preview;

  return (
    <main className="mx-auto max-w-6xl p-4 pb-24 pt-8 sm:p-6 sm:pt-10">
      <Link
        href="/calendar"
        className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground tablet:hidden"
      >
        <HugeIcon icon={ArrowLeft02Icon} className="h-4 w-4" />
        {copy.back}
      </Link>

      <div className="mt-6 max-w-3xl tablet:mt-0">
        <p className="text-caption font-semibold uppercase tracking-wider text-brand-text">
          {copy.eyebrow}
        </p>
        <h1 className="mt-3 text-display font-semibold tracking-tight">
          {copy.title}
        </h1>
        <p className="mt-4 leading-7 text-muted-foreground">{copy.subtitle}</p>
      </div>

      <section className="mt-8 rounded-card bg-card p-4 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-title font-semibold">{summary.title}</h2>
            <p className="mt-2 text-body text-muted-foreground">{summary.goal}</p>
          </div>
          <span className="rounded-badge bg-success-soft px-3 py-1 text-caption font-semibold text-success">
            {copy.badge}
          </span>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            [copy.vdot, summary.vdot],
            [copy.weeks, summary.periodWeeks],
            [copy.workouts, summary.workoutCount],
            [copy.starts, summary.startDate],
          ].map(([label, value]) => (
            <div key={label} className="rounded-control bg-surface p-3">
              <dt className="text-caption font-medium text-muted-foreground">
                {label}
              </dt>
              <dd className="mt-1 font-mono text-body font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 font-mono text-caption tabular-nums text-muted-foreground">
          {copy.generated}:{" "}
          {new Date(summary.generatedAt).toLocaleString(locale)}
        </p>
      </section>

      <section className="mt-6 rounded-card bg-card p-4 shadow-card sm:p-6">
        <header className={sectionHeaderInsetClassName}>
          <h2 className="text-subheading font-semibold">{copy.paces}</h2>
        </header>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {(["E", "M", "T", "I", "R"] as const).map((zone) => (
            <div key={zone} className="rounded-control bg-surface p-4">
              <p className="font-mono text-subheading font-semibold text-brand-text">
                {zone} · {copy.zones[zone]}
              </p>
              <p className="mt-2 font-mono text-caption font-semibold tabular-nums">
                {formatVdotPaceRange(draft.paceSnapshot.zones[zone], "METRIC")}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6">
        <div className={`${sectionHeaderClassName}`}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <HugeIcon icon={Calendar03Icon} className="h-5 w-5 text-brand-text" />
          <h2 className="text-subheading font-semibold">{copy.schedule}</h2>

          </div>
        </div>
        <div className="space-y-4">
          {draft.weeks.map((week) => {
            const workouts = draft.workouts.filter(
              (workout) => workout.weekIndex === week.weekIndex,
            );
            return (
              <details
                key={week.weekIndex}
                className="rounded-card bg-card p-4 shadow-card"
              >
                <summary className="cursor-pointer list-none">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <span className="font-semibold">
                        {copy.week} {week.weekIndex}
                      </span>
                      <span className="ml-2 text-caption font-semibold text-brand-text">
                        {week.phase}
                      </span>
                    </div>
                    <span className="font-mono text-caption tabular-nums text-muted-foreground">
                      {week.plannedTrainingDistanceKm.toFixed(1)} km
                    </span>
                  </div>
                </summary>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {workouts.map((workout) => (
                    <article
                      key={`${workout.dayIndex}-${workout.sessionIndex}`}
                      className="rounded-control bg-surface p-4"
                    >
                      <p className="text-caption font-semibold text-brand-text">
                        {copy.weekdays[workout.dayIndex - 1]}
                      </p>
                      <h3 className="mt-1 text-body font-semibold">{workout.name}</h3>
                      <p className="mt-1 text-caption tabular-nums text-muted-foreground">
                        {workout.plannedDistanceKm.toFixed(1)} km ·{" "}
                        {workout.intent.primary}
                      </p>
                      <p className="mt-3 text-caption leading-5 text-muted-foreground">
                        {workout.notes}
                      </p>
                    </article>
                  ))}
                </div>
              </details>
            );
          })}
        </div>
      </section>

      <aside className="mt-6 rounded-card bg-warning-soft p-4 text-body leading-6 text-warning">
        {copy.disclosure}
      </aside>

      {draft.validation.warnings.length > 0 && (
        <aside className="mt-4 rounded-card bg-warning-soft p-4">
          <h2 className="text-subheading font-semibold text-warning">{copy.warning}</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-body text-muted-foreground">
            {draft.validation.warnings.map((warning) => (
              <li key={warning.code}>{warning.message}</li>
            ))}
          </ul>
        </aside>
      )}

      <div className="mt-8 rounded-card bg-card p-4 shadow-card sm:flex sm:items-center sm:justify-between sm:gap-6">
        <p className="max-w-2xl text-body leading-6 text-muted-foreground">
          {copy.draftNote}
        </p>
        <div className="mt-5 flex shrink-0 flex-wrap gap-3 sm:mt-0">
          <Link
            href="/calendar"
            className="inline-flex h-8 items-center rounded-control bg-secondary px-3 text-mobile-caption font-medium text-secondary-foreground hover:bg-muted pc:text-xs"
          >
            {copy.cancel}
          </Link>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={confirming}
            className="inline-flex h-8 items-center gap-2 rounded-control bg-primary px-3 text-mobile-caption font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60 pc:text-xs"
          >
            {confirming ? (
              <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
            ) : (
              <HugeIcon icon={CheckmarkCircle02Icon} className="h-4 w-4" />
            )}
            {confirming ? copy.confirming : copy.confirm}
          </button>
        </div>
        {importError && (
          <p
            role="alert"
            className="mt-3 text-sm font-semibold text-destructive"
          >
            {importError}
          </p>
        )}
      </div>
    </main>
  );
}
