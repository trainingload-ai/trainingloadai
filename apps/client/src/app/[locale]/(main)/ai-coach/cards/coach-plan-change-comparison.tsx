import { Fragment, type ReactNode, type CSSProperties } from "react";
import { AlertTriangle, ArrowRight, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { isCalendarDate } from "@shared/plan-calendar";
import type { CalendarDateContext } from "@shared/plan-calendar-draft";
import {
  planProposalComparisonKind,
  planProposalComparisonMetadata,
  type PlanCalendarMoveImpact,
  type PlanProposalMode,
  type PlanProposalPresentationRow,
} from "@shared/plan-proposal";
import { cn } from "@/lib/utils";
import { calendarProposalStyle } from "../../calendar/components/calendar-proposal-appearance";
import { CoachCourseChangeTarget } from "@/components/coach-panel/CoachCourseChangeTarget";

export const planChangeVersionStyles = {
  before: "border-border/50 border-s-[color:var(--proposal-color)]",
  after: "border-border/50 border-s-[color:var(--proposal-color)]",
  removed: "border-border/50 border-s-[color:var(--proposal-color)]",
  preserved: "border-border bg-background/60",
  empty: "border-dashed border-border",
};

const protectedReasonKeys = {
  OUTSIDE_RANGE: "protectedOutsideRange",
  PLAN_STATUS: "protectedPlanStatus",
  WORKOUT_STATUS: "protectedWorkoutStatus",
  ACTIVITY_LINKED: "protectedActivityLinked",
  HISTORY: "protectedHistory",
  PENDING_SUPERSESSION: "protectedSuccessor",
} as const;

const comparisonColumns =
  "grid-cols-1 @min-[40rem]:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)]";

export type CompactChangeVariant = "ADD" | "DELETE" | "MOVE" | "UPDATE";

export type CalendarDateConflict = CalendarDateContext["conflicts"][number];

const compactVariantStyles: Record<
  CompactChangeVariant,
  { border: string; badge: string }
> = {
  ADD: {
    border: "border-s-palette-emerald-500",
    badge:
      "bg-palette-emerald-500/15 text-palette-emerald-700 dark:text-palette-emerald-400",
  },
  DELETE: {
    border: "border-s-palette-rose-500",
    badge:
      "bg-palette-rose-500/15 text-palette-rose-700 dark:text-palette-rose-400",
  },
  MOVE: {
    border: "border-s-palette-sky-500",
    badge:
      "bg-palette-sky-500/15 text-palette-sky-700 dark:text-palette-sky-400",
  },
  UPDATE: {
    border: "border-s-palette-amber-500",
    badge:
      "bg-palette-amber-500/15 text-palette-amber-700 dark:text-palette-amber-400",
  },
};

export function resolveCompactChangeVariant(
  kind: ReturnType<typeof planProposalComparisonKind>,
  row: PlanProposalPresentationRow,
  meta: { dateChanged: boolean; sportChanged: boolean },
): CompactChangeVariant {
  if (kind === "ADDED") return "ADD";
  if (kind === "DELETED" || kind === "REPLACED") return "DELETE";
  const sameName = !row.beforeName || row.beforeName === row.name;
  const sameSummary = row.before === row.after;
  if (meta.dateChanged && sameName && sameSummary && !meta.sportChanged) {
    return "MOVE";
  }
  return "UPDATE";
}

function ComparisonVersion({
  side,
  targetSide,
  workoutId,
  label,
  name,
  date,
  singleColumn,
  children,
  className,
  style,
}: {
  side: "before" | "after";
  targetSide: "before" | "after";
  workoutId?: string;
  label: string;
  name: string;
  date?: string | null;
  singleColumn?: boolean;
  children: ReactNode;
  className: string;
  style?: CSSProperties;
}) {
  const appearance = {
    className: cn("block h-full w-full text-start", className),
    style,
  };
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "min-w-0",
        !singleColumn && side === "after" && "@min-[40rem]:col-start-3",
      )}
    >
      <CoachCourseChangeTarget
        {...appearance}
        workoutId={workoutId}
        date={date}
        side={targetSide}
        aria-label={`${label} · ${name} · ${date ?? ""}`}
      >
        {children}
      </CoachCourseChangeTarget>
    </div>
  );
}

export function CoachPlanChangeComparisonHeader({
  className,
}: {
  className?: string;
}) {
  const move = useTranslations("CalendarMove");
  return (
    <div
      data-plan-change-header
      aria-hidden
      className={cn(
        "@container text-xs font-semibold text-muted-foreground",
        className,
      )}
    >
      <div className="flex items-center gap-2 px-2.5 @min-[40rem]:hidden">
        <span>{move("before")}</span>
        <ArrowRight className="size-3 rtl:rotate-180" />
        <span>{move("after")}</span>
      </div>
      <div className={cn("hidden gap-2 @min-[40rem]:grid", comparisonColumns)}>
        <span className="px-3">{move("before")}</span>
        <span className="col-start-3 px-3">{move("after")}</span>
      </div>
    </div>
  );
}

export function CoachPlanChangeComparison({
  rows,
  mode,
  effectiveFrom,
  initialMove,
  footer,
  layout = "comparison",
  conflictsByDate,
  onWithdrawItem,
  withdrawDisabled = false,
}: {
  rows: PlanProposalPresentationRow[];
  mode: PlanProposalMode;
  effectiveFrom?: string;
  initialMove?: PlanCalendarMoveImpact;
  footer?: ReactNode;
  layout?: "compact" | "comparison";
  conflictsByDate?: Record<string, CalendarDateConflict[]>;
  onWithdrawItem?: (itemId: string) => void;
  withdrawDisabled?: boolean;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const move = useTranslations("CalendarMove");
  const wd = useTranslations("CalendarMove.workingDraft");
  const schedule = useTranslations("CalendarSchedule.types");
  const sports = useTranslations("SportCatalog");
  const locale = useLocale();
  const dateFormat = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  });
  const compactDateFormat = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  });
  const shortMonthDayFormat = new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  });

  function sportLabel(sport?: string) {
    if (!sport) return "";
    const sportKey =
      `sports.${sport === "STRENGTH" ? "STRENGTH_TRAINING" : sport}` as Parameters<
        typeof sports
      >[0];
    const familyKey = `families.${sport}` as Parameters<typeof sports>[0];
    return sports.has(sportKey)
      ? sports(sportKey)
      : sports.has(familyKey)
        ? sports(familyKey)
        : sport;
  }

  function formatCompactDate(ymd: string) {
    return compactDateFormat.format(new Date(`${ymd}T00:00:00Z`));
  }

  function formatShortMonthDay(ymd: string) {
    return shortMonthDayFormat.format(new Date(`${ymd}T00:00:00Z`));
  }

  if (!rows.length) return null;

  if (layout === "compact") {
    const badgeLabels: Record<CompactChangeVariant, string> = {
      ADD: wd("badgeAdd"),
      DELETE: wd("badgeDelete"),
      MOVE: wd("badgeMove"),
      UPDATE: wd("badgeUpdate"),
    };

    return (
      <div className="space-y-1.5">
        <ul className="space-y-1.5">
          {rows.map((row, index) => {
            const kind = planProposalComparisonKind(row, mode, effectiveFrom);
            const meta = planProposalComparisonMetadata(
              row,
              mode,
              kind,
              initialMove?.workoutId === row.workoutId
                ? initialMove?.from
                : undefined,
            );
            const variant = resolveCompactChangeVariant(kind, row, meta);
            const styles = compactVariantStyles[variant];
            const itemId = row.workoutId || row.candidateKey || "";
            const targetDate =
              variant === "DELETE"
                ? (meta.beforeDate ?? row.scheduledDate)
                : (row.scheduledDate ?? meta.beforeDate);
            const targetSide = variant === "DELETE" ? "before" : "after";
            const displayName =
              variant === "DELETE"
                ? row.beforeName || row.name
                : row.name || row.beforeName || "";
            const sport = sportLabel(
              variant === "DELETE"
                ? meta.beforeSportType || row.sportType
                : row.sportType,
            );
            const durationSummary =
              variant === "DELETE"
                ? row.before
                : variant === "UPDATE" &&
                    row.before &&
                    row.after &&
                    row.before !== row.after
                  ? `${row.before} → ${row.after}`
                  : row.after || row.before;
            const rowConflicts =
              variant !== "DELETE" &&
              isCalendarDate(targetDate) &&
              conflictsByDate?.[targetDate]
                ? conflictsByDate[targetDate]
                : [];

            return (
              <li
                key={`${itemId || row.name}:${index}`}
                data-compact-change-variant={variant}
                className={cn(
                  "relative flex items-start gap-1.5 rounded-md border border-border/60 border-s-2 bg-background/80 transition-colors hover:bg-muted/40",
                  styles.border,
                )}
              >
                <CoachCourseChangeTarget
                  workoutId={itemId || undefined}
                  date={targetDate}
                  side={targetSide}
                  aria-label={`${badgeLabels[variant]} · ${displayName} · ${targetDate ?? ""}`}
                  className="min-w-0 flex-1 rounded-md px-2.5 py-2 text-start [overflow-wrap:anywhere]"
                >
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-none",
                        styles.badge,
                      )}
                    >
                      {badgeLabels[variant]}
                    </span>
                    {variant === "MOVE" ||
                    (variant === "UPDATE" && meta.dateChanged) ? (
                      <span className="inline-flex flex-wrap items-center gap-1 text-muted-foreground">
                        {isCalendarDate(meta.beforeDate) ? (
                          <time dateTime={meta.beforeDate}>
                            {formatCompactDate(meta.beforeDate)}
                          </time>
                        ) : null}
                        <ArrowRight
                          aria-hidden="true"
                          className="size-3 shrink-0 rtl:rotate-180"
                        />
                        {isCalendarDate(row.scheduledDate) ? (
                          <time
                            dateTime={row.scheduledDate}
                            className="font-medium text-foreground"
                          >
                            {formatCompactDate(row.scheduledDate)}
                          </time>
                        ) : null}
                      </span>
                    ) : isCalendarDate(targetDate) ? (
                      <time
                        dateTime={targetDate}
                        className="text-muted-foreground"
                      >
                        {formatCompactDate(targetDate)}
                      </time>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
                    <span
                      className={cn(
                        "font-semibold",
                        variant === "DELETE"
                          ? "text-muted-foreground line-through"
                          : "text-foreground",
                      )}
                    >
                      {displayName}
                    </span>
                    {sport ? (
                      <span className="text-muted-foreground">· {sport}</span>
                    ) : null}
                    {durationSummary ? (
                      <span className="text-muted-foreground">
                        · {durationSummary}
                      </span>
                    ) : null}
                  </div>
                  {rowConflicts.length > 0 ? (
                    <div className="mt-1.5 space-y-0.5">
                      {rowConflicts.map((conflict, cIdx) => (
                        <p
                          key={`${conflict.date}:${conflict.kind}:${cIdx}`}
                          className="flex items-center gap-1 rounded bg-palette-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-palette-amber-700 dark:text-palette-amber-400"
                        >
                          <AlertTriangle
                            aria-hidden="true"
                            className="size-3 shrink-0"
                          />
                          <span>
                            {wd("inlineConflict", {
                              date: formatShortMonthDay(conflict.date),
                              kind: schedule(conflict.kind),
                            })}
                            {conflict.title ? ` · ${conflict.title}` : ""}
                          </span>
                        </p>
                      ))}
                    </div>
                  ) : null}
                </CoachCourseChangeTarget>
                {onWithdrawItem && itemId ? (
                  <button
                    type="button"
                    disabled={withdrawDisabled}
                    onClick={() => onWithdrawItem(itemId)}
                    aria-label={`${wd("undo")} · ${displayName}`}
                    className="relative z-10 me-1 mt-1 inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {footer}
      </div>
    );
  }

  return (
    <div className="@container space-y-2.5">
      <CoachPlanChangeComparisonHeader />
      <ul className="space-y-3">
        {rows.map((row, index) => {
          const kind = planProposalComparisonKind(row, mode, effectiveFrom);
          const {
            beforeDate,
            beforeSportType,
            dateChanged,
            sportChanged,
            yearChanged,
          } = planProposalComparisonMetadata(
            row,
            mode,
            kind,
            initialMove?.workoutId === row.workoutId
              ? initialMove?.from
              : undefined,
          );
          const protectedReason = row.protectedReason
            ? t(
                protectedReasonKeys[
                  row.protectedReason as keyof typeof protectedReasonKeys
                ] ?? "protected",
              )
            : undefined;
          const allVersions = [
            {
              side: "before" as const,
              tone:
                kind === "ADDED"
                  ? "empty"
                  : kind === "DELETED"
                    ? "removed"
                    : kind === "PRESERVED"
                      ? "preserved"
                      : "before",
              name: kind === "ADDED" ? undefined : row.beforeName || row.name,
              date: beforeDate,
              sport: sportLabel(beforeSportType),
              highlight: "font-semibold text-foreground",
              description: row.before,
              status: kind === "DELETED" ? t("deleted") : undefined,
            },
            {
              side: "after" as const,
              tone:
                kind === "DELETED" || kind === "REPLACED"
                  ? "empty"
                  : kind === "PRESERVED"
                    ? "preserved"
                    : "after",
              name:
                kind === "DELETED" || kind === "REPLACED"
                  ? undefined
                  : row.name,
              date: row.scheduledDate,
              sport: sportLabel(row.sportType),
              highlight: "font-semibold text-foreground",
              description: row.after,
              status:
                kind === "ADDED"
                  ? t("added")
                  : kind === "PRESERVED"
                    ? (protectedReason ?? t("preserved"))
                    : undefined,
            },
          ] as const;
          // Spec 5.2 C: Never render dashed empty placeholder boxes for ADD or DELETE.
          const versions = allVersions.filter((v) => v.tone !== "empty");
          const singleColumn = versions.length === 1;
          return (
            <li
              key={`${row.workoutId ?? row.candidateKey ?? row.name}:${index}`}
              className="space-y-1.5"
            >
              <div
                className={cn(
                  "grid gap-2",
                  singleColumn ? "grid-cols-1" : comparisonColumns,
                )}
              >
                {versions.map(
                  ({
                    side,
                    tone,
                    name,
                    date,
                    sport,
                    highlight,
                    description,
                    status,
                  }) => (
                    <Fragment key={side}>
                      <ComparisonVersion
                        side={side}
                        singleColumn={singleColumn}
                        targetSide={
                          kind === "ADDED"
                            ? "after"
                            : kind === "DELETED" || kind === "REPLACED"
                              ? "before"
                              : side
                        }
                        workoutId={row.workoutId || row.candidateKey}
                        label={move(side)}
                        name={name || row.name}
                        date={
                          isCalendarDate(date)
                            ? date
                            : side === "after"
                              ? beforeDate
                              : row.scheduledDate
                        }
                        style={
                          tone === "preserved"
                            ? undefined
                            : calendarProposalStyle(
                                {
                                  number: index + 1,
                                  side,
                                  action: kind === "ADDED" ? "add" : undefined,
                                },
                                "card",
                              )
                        }
                        className={cn(
                          "min-w-0 rounded-md border border-s-2 px-2.5 py-2.5 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @min-[40rem]:px-3",
                          planChangeVersionStyles[tone],
                        )}
                      >
                        <p className="mb-1 text-[11px] font-semibold text-muted-foreground @min-[40rem]:hidden">
                          {move(side)}
                        </p>
                        {name ? (
                          <>
                            <p className="text-sm font-semibold text-foreground">
                              {name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-muted-foreground">
                              {isCalendarDate(date) ? (
                                <time
                                  dateTime={date}
                                  className={cn(dateChanged && highlight)}
                                >
                                  {yearChanged ? (
                                    dateFormat.format(
                                      new Date(`${date}T00:00:00Z`),
                                    )
                                  ) : (
                                    <>
                                      <span className="@min-[40rem]:hidden">
                                        {formatShortMonthDay(date)}
                                      </span>
                                      <span className="hidden @min-[40rem]:inline">
                                        {dateFormat.format(
                                          new Date(`${date}T00:00:00Z`),
                                        )}
                                      </span>
                                    </>
                                  )}
                                </time>
                              ) : null}
                              {sport ? (
                                <span className={cn(sportChanged && highlight)}>
                                  {sport}
                                </span>
                              ) : null}
                            </div>
                            {description ? (
                              <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-foreground">
                                {description}
                              </p>
                            ) : null}
                          </>
                        ) : null}
                        {status ? (
                          <p
                            className={cn(
                              "mt-1 text-xs font-medium",
                              kind === "DELETED"
                                ? "text-palette-rose-700 dark:text-palette-rose-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {status}
                          </p>
                        ) : null}
                      </ComparisonVersion>
                      {!singleColumn && side === "before" && kind === "CHANGED" ? (
                        <ArrowRight
                          aria-hidden="true"
                          className="hidden size-4 self-center justify-self-center text-muted-foreground rtl:rotate-180 @min-[40rem]:block"
                        />
                      ) : null}
                    </Fragment>
                  ),
                )}
              </div>
              {row.rationale ? (
                <p className="px-1 text-xs leading-5 text-muted-foreground">
                  {row.rationale}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {footer}
    </div>
  );
}
