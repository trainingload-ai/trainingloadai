import { Fragment, type ReactNode, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { isCalendarDate } from "@shared/plan-calendar";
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
  "grid-cols-1 @min-[26rem]:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)]";

function ComparisonVersion({
  side,
  targetSide,
  workoutId,
  label,
  name,
  date,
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
      className={cn("min-w-0", side === "after" && "@min-[26rem]:col-start-3")}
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
      <div className="flex items-center gap-2 px-2.5 @min-[26rem]:hidden">
        <span>{move("before")}</span>
        <ArrowRight className="size-3 rtl:rotate-180" />
        <span>{move("after")}</span>
      </div>
      <div className={cn("hidden gap-2 @min-[26rem]:grid", comparisonColumns)}>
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
}: {
  rows: PlanProposalPresentationRow[];
  mode: PlanProposalMode;
  effectiveFrom?: string;
  initialMove?: PlanCalendarMoveImpact;
  footer?: ReactNode;
}) {
  const t = useTranslations("AiCoachPage.decision");
  const move = useTranslations("CalendarMove");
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
    month: "short",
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
  if (!rows.length) return null;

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
          const versions = [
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
          return (
            <li
              key={`${row.workoutId ?? row.candidateKey ?? row.name}:${index}`}
              className="space-y-1.5"
            >
              <div className={cn("grid gap-2", comparisonColumns)}>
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
                          tone === "empty" || tone === "preserved"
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
                          "min-w-0 rounded-md border border-s-2 px-2.5 py-2.5 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring @min-[26rem]:px-3",
                          planChangeVersionStyles[tone],
                        )}
                      >
                        <p className="mb-1 text-[11px] font-semibold text-muted-foreground @min-[26rem]:hidden">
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
                                      <span className="@min-[26rem]:hidden">
                                        {compactDateFormat.format(
                                          new Date(`${date}T00:00:00Z`),
                                        )}
                                      </span>
                                      <span className="hidden @min-[26rem]:inline">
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
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            {kind === "REPLACED" ? description || "—" : "—"}
                          </p>
                        )}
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
                      {side === "before" && kind === "CHANGED" ? (
                        <ArrowRight
                          aria-hidden
                          className="hidden size-4 self-center justify-self-center text-muted-foreground rtl:rotate-180 @min-[26rem]:block"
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
