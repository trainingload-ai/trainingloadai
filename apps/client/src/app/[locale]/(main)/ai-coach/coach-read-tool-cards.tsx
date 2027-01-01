"use client";

import dynamic from "next/dynamic";
import type { UIMessage } from "ai";
import { useTranslations } from "next-intl";
import {
  Activity01Icon,
  ArrowRight01Icon,
  Calendar03Icon,
  ChartBarLineIcon,
  DashboardSquare01Icon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { ActivitySportIcon } from "@/components/icons/sport-icon";
import { getActivitySportVisual } from "@shared/activity-visual";
import { Skeleton } from "@/components/ui/skeleton";
import { useContext, useId, useState } from "react";
import { getSportDisplayName } from "@/api/sports";
import { getPlanStatusLabel } from "@/components/plan/detail/plan-detail-utils";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { ActivitySummaryCard } from "@/components/activities/activity-summary-card";
import { ActivityCardFooter } from "@/components/activities/activity-card-footer";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { V2ActivityListItem, V2ActivityThirdPartyMapping } from "@/api/v2-activities";
import { CoachCourseChangeTarget } from "@/components/coach-panel/CoachCourseChangeTarget";
import { Pagination } from "@/components/ui/Pagination";
import { cn } from "@/lib/utils";
import { clockIntlOptions } from "@/lib/time-format";
import { useStore } from "@/lib/store";
import {
  COACH_READ_TOOL_CARD_NAMES,
  getCoachAssistantToolItemsByName,
} from "./coach-conversation-items";
import { CoachCard } from "./cards/CoachCard";
import { CoachInvalidStructuredCard } from "./coach-invalid-structured-card";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import type { TrainingVisualizationV1 } from "@shared/training-visualization";
import { resolveCoachActivityLoad } from "./coach-activity-load";
import { isCoachActivitySection, readCoachActivityView, readCoachEntityView, type CoachActivitySection, type CoachActivityView, type CoachEntityView } from "@shared/ai-coach-schema";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
} from "./coach-preview-panel";
import { CoachNavigationCard } from "./cards/coach-navigation-card";
import { CoachPreviewCard, CoachPreviewMetrics } from "./cards/coach-preview-card";

function CoachChartCardFallback() {
  return (
    <div
      aria-hidden="true"
      className="col-span-full rounded-card bg-card p-4 shadow-card"
    >
      <div className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-44 w-full rounded-control" />
      </div>
    </div>
  );
}

const CoachMetricCard = dynamic(
  () =>
    import("./cards/CoachMetricCard").then((module) => module.CoachMetricCard),
  { ssr: false, loading: CoachChartCardFallback },
);

const CoachHealthCard = dynamic(
  () =>
    import("./coach-health-card").then((module) => module.CoachHealthCard),
  { ssr: false, loading: CoachChartCardFallback },
);

const FitnessAssessmentCard = dynamic(
  () =>
    import("./fitness-assessment-card").then(
      (module) => module.FitnessAssessmentCard,
    ),
  { ssr: false },
);

const FitnessTrackingCard = dynamic(
  () =>
    import("./fitness-assessment-card").then(
      (module) => module.FitnessTrackingCard,
    ),
  { ssr: false },
);

const TrainingVisualizationCard = dynamic(
  () =>
    import("./training-visualization-card").then(
      (module) => module.TrainingVisualizationCard,
    ),
  { ssr: false, loading: CoachChartCardFallback },
);

const TrainingVisualizationContent = dynamic(
  () =>
    import("./training-visualization-card").then(
      (module) => module.TrainingVisualizationContent,
    ),
  { ssr: false },
);

function asRecord(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  return v as Record<string, unknown>;
}

function getPlanWorkoutSportIconChrome(
  sportType: string,
  structureKind?: unknown,
  subSportType?: string | null,
): { sportType: string; className: string } {
  const effectiveSport =
    structureKind === "STRENGTH" ? "STRENGTH" : sportType;
  const visual = getActivitySportVisual(effectiveSport, subSportType);
  if (visual === "strength" || visual === "hiit") {
    return {
      sportType: effectiveSport,
      className: "bg-warning-soft text-warning",
    };
  }
  if (visual === "swim" || visual === "rowing") {
    return {
      sportType: effectiveSport,
      className: "bg-info-soft text-info",
    };
  }
  if (visual === "stretching" || visual === "yoga") {
    return {
      sportType: effectiveSport,
      className: "bg-load-soft text-load",
    };
  }
  if (visual === "cycling") {
    return {
      sportType: effectiveSport,
      className: "bg-secondary text-slate-600 dark:text-slate-300",
    };
  }
  if (visual === "unknown") {
    return {
      sportType: effectiveSport,
      className: "bg-muted text-muted-foreground",
    };
  }
  return {
    sportType: effectiveSport,
    className: "bg-success-soft text-success",
  };
}

function resolvePlanWorkoutDurationSeconds(
  row: Record<string, unknown>,
): number | null {
  const summary = asRecord(row.summary);
  const secondsCandidates = [
    row.plannedDurationSeconds,
    row.durationSeconds,
    row.durationSec,
    summary?.durationSeconds,
  ];
  for (const candidate of secondsCandidates) {
    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate > 0
    ) {
      return Math.round(candidate);
    }
  }
  const minutesCandidates = [row.durationMinutes, row.durationMin];
  for (const candidate of minutesCandidates) {
    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate > 0
    ) {
      return Math.round(candidate * 60);
    }
  }
  return null;
}

function formatCompactPlanDuration(seconds: number | null): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes}m`;
}

function formatActivityStart(startTime: unknown, timeFormat: string) {
  if (typeof startTime !== "string" || !startTime) return "";
  const date = new Date(startTime);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...clockIntlOptions(timeFormat),
  }).format(date);
}

function inlineTitle(title: string, subtitle?: string | null) {
  const cleanSubtitle = String(subtitle ?? "").trim();
  return cleanSubtitle ? `${title} ｜ ${cleanSubtitle}` : title;
}

/** 落库助手消息 metadata 内的 read 工具卡片（每条助手气泡下渲染） */
export function CoachAssistantReadToolCards({
  message,
  variant,
}: {
  message: UIMessage;
  variant?: "page" | "embedded";
}) {
  const contextVariant = useContext(CoachConversationVariantContext);
  const isEmbedded = (variant ?? contextVariant) === "embedded";
  if (message.role !== "assistant") return null;
  const blocks = getCoachAssistantToolItemsByName(
    message,
    COACH_READ_TOOL_CARD_NAMES,
  );
  if (!blocks.length) return null;
  return (
    <div className="@container mt-2">
      <div
        className={cn(
          "grid grid-cols-1 gap-2",
          !isEmbedded && "@[460px]:grid-cols-2",
        )}
      >
        {blocks.map((b) => (
          <CoachReadToolCard key={b.id} name={b.name ?? ""} input={b.payload} />
        ))}
      </div>
    </div>
  );
}

/** 流式阶段 SSE 下发的卡片（尚无落库 metadata 时） */
export function CoachVolatileReadToolCards({
  cards,
  variant,
}: {
  cards: Array<{ name: string; input: unknown }>;
  variant?: "page" | "embedded";
}) {
  const contextVariant = useContext(CoachConversationVariantContext);
  const isEmbedded = (variant ?? contextVariant) === "embedded";
  if (!cards.length) return null;
  return (
    <div className="@container mt-2">
      <div
        className={cn(
          "grid grid-cols-1 gap-2",
          !isEmbedded && "@[460px]:grid-cols-2",
        )}
      >
        {cards.map((c, i) => (
          <CoachReadToolCard
            key={`${c.name}-${i}`}
            name={c.name}
            input={c.input}
          />
        ))}
      </div>
    </div>
  );
}

const WIDE_READ_TOOL_CARDS = new Set([
  "FitnessAssessment",
  "FitnessTracking",
  "PlanDayView",
  "ActivityRecent",
  "ActivityDayView",
  "PmcRange",
  "TrainingVisualization",
  "CoachHealthVisualization",
]);

export function CoachReadToolCard({
  name,
  input,
  onAction,
  disabled,
  chartRef,
}: {
  name: string;
  input: unknown;
  disabled?: boolean;
  chartRef?: { messageId: string; deliveryId: string };
  onAction?: (text: string, content: unknown) => void | Promise<void>;
}) {
  const variant = useContext(CoachConversationVariantContext);
  const isEmbedded = variant === "embedded";
  if (
    name === "ProfileZones" ||
    name === "ProfileZoneRanges" ||
    name === "CompetitionEvents"
  ) {
    return null;
  }
  const expectedKind: Record<string, string> = {
    CoachMetricCard: "coach_metric_card",
    PlanDayView: "plan_day_view",
    ActivityRecent: "activity_recent",
    ActivityDayView: "activity_day_view",
    PmcRange: "pmc_range",
    TrainingVisualization: "training_visualization",
    CoachHealthVisualization: "coach_health_visualization",
  };
  const payloadKind = asRecord(input)?.kind;
  if (expectedKind[name] && payloadKind !== expectedKind[name]) {
    return <CoachInvalidStructuredCard />;
  }
  const wrapWide = (node: React.ReactNode) =>
    !isEmbedded && WIDE_READ_TOOL_CARDS.has(name) ? (
      <div className="col-span-full min-w-0">{node}</div>
    ) : (
      node
    );
  switch (name) {
    case "CoachMetricCard":
      return <CoachMetricCard payload={input} />;
    case "FitnessTracking":
      return wrapWide(
        <FitnessTrackingCard
          input={input}
          onAction={onAction}
          disabled={disabled}
        />,
      );
    case "FitnessAssessment":
      return wrapWide(
        <FitnessAssessmentCard
          input={input}
          onAction={onAction}
          disabled={disabled}
        />,
      );
    case "PlanDayView":
      return wrapWide(<PlanDayViewCard payload={input} />);
    case "ActivityRecent":
      return wrapWide(<ActivityRecentCard payload={input} />);
    case "ActivityDayView":
      return wrapWide(<ActivityDayViewCard payload={input} />);
    case "PmcRange":
      return wrapWide(<PmcRangeCard payload={input} />);
    case "TrainingVisualization":
      return wrapWide(
        <TrainingVisualizationCard payload={input} chartRef={chartRef} summary />,
      );
    case "CoachHealthVisualization":
      return wrapWide(
        <CoachHealthCard payload={input} chartRef={chartRef} summary />,
      );
    case "CoachDetailView":
      return <CoachDetailLink payload={input} />;
    default:
      return null;
  }
}

function CoachDetailLink({ payload }: { payload: unknown }) {
  const t = useTranslations();
  const open = useContext(CoachActivityPreviewContext);
  const view = readCoachActivityView(payload) ?? readCoachEntityView(payload);
  if (!view) return <CoachInvalidStructuredCard />;
  if (view.kind === "activity_detail") {
    return <ActivitySummaryList items={[{ hashId: view.hashId, title: t("ActivityDetail.title") }]} target={view} />;
  }
  if (view.kind === "plan_detail") return <CoachPlanDetailCard view={view} />;
  const title = t("sidebar.dashboard");
  const destination = open ? { onOpen: () => open(view, title) } : { href: "/dashboard" };
  return <CoachNavigationCard icon={DashboardSquare01Icon} title={title} {...destination} />;
}

function CoachPlanDetailCard({ view }: { view: Extract<CoachEntityView, { kind: "plan_detail" }> }) {
  const t = useTranslations();
  const planText = useTranslations("V2PlanDetailPage");
  const open = useContext(CoachActivityPreviewContext);
  const title = view.title;
  const dates = [view.startDate?.slice(0, 10), view.endDate?.slice(0, 10)].filter(Boolean).join(" – ");
  const subtitle = [
    view.status
      ? getPlanStatusLabel(
          planText,
          view.status as Parameters<typeof getPlanStatusLabel>[1],
        )
      : null,
    dates || null,
  ].filter(Boolean).join(" · ") || undefined;
  if (!open) {
    return (
      <CoachNavigationCard
        icon={Task01Icon}
        title={title}
        subtitle={subtitle}
        href={buildCalendarDateHref(view.startDate ?? undefined)}
      />
    );
  }
  const hasStats =
    view.currentWeekIndex != null ||
    view.completedCount != null ||
    view.plannedCount != null;
  return (
    <CoachPreviewCard icon={Task01Icon} title={title} subtitle={subtitle} onOpen={() => open(view, title)}>
      {view.goal ? <p className="line-clamp-2 text-sm text-muted-foreground">{view.goal}</p> : null}
      {hasStats ? (
        <CoachPreviewMetrics items={[
          {
            label: t("V2PlanDetailPage.mobile.currentWeek"),
            value: view.planningMode === "ROLLING"
              ? view.currentWeekIndex ?? "—"
              : [view.currentWeekIndex, view.periodWeeks].filter((week) => week != null).join(" / ") || "—",
          },
          { label: t("V2PlansPage.stats.completed"), value: view.completedCount ?? "—" },
          { label: t("V2PlansPage.stats.plannedSessions"), value: view.plannedCount ?? "—" },
        ]} />
      ) : null}
    </CoachPreviewCard>
  );
}

function PlanDayViewCard({ payload }: { payload: unknown }) {
  const t = useTranslations("AiCoachPage.readCards.planDay");
  const td = useTranslations("AiCoachPage.decision");
  const tw = useTranslations("WorkoutEditor.fields.sportType.options");
  const o = asRecord(payload);
  const date = o?.kind === "plan_day_view" ? String(o.date ?? "") : "";
  const plan =
    o?.kind === "plan_day_view"
      ? (o.plan as { id?: string; title?: string | null } | null)
      : null;
  const workouts =
    o?.kind === "plan_day_view" && Array.isArray(o.workouts) ? o.workouts : [];
  const outside = o?.kind === "plan_day_view" && o.outsidePlanRange === true;
  const sportLabel = (sportType: string) => {
    if (sportType === "CYCLING") return tw("cycling");
    if (sportType === "SWIM") return tw("swim");
    if (sportType === "RUN") return tw("run");
    return sportType || "—";
  };
  const statusLabel = (status: string) => {
    if (status === "PLANNED") return td("statusValue.PLANNED");
    if (status === "IN_PROGRESS") return td("statusValue.IN_PROGRESS");
    if (status === "DONE") return td("statusValue.DONE");
    if (status === "SKIPPED") return td("statusValue.SKIPPED");
    if (status === "MOVED") return td("statusValue.MOVED");
    return status;
  };
  if (!o || o.kind !== "plan_day_view") return null;

  return (
    <div className="space-y-2">
      {outside && plan ? (
        <p className="rounded-card bg-surface px-3 py-2 text-mobile-caption text-muted-foreground pc:text-xs">
          {t("outsideRange")}
        </p>
      ) : null}
      {workouts.length === 0 ? (
        <div className="flex items-center gap-3 rounded-card bg-card px-4 py-3 shadow-card">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
            <HugeIcon icon={Calendar03Icon} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-5 text-foreground">
              {date}
            </p>
            <p className="mt-1 truncate text-mobile-caption text-muted-foreground pc:text-caption">
              {t("emptyDay")}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {workouts.map((w: unknown, idx: number) => {
            const row = asRecord(w);
            if (!row) return null;
            const sportType = String(row.sportType ?? "RUN");
            const subSportType =
              typeof row.subSportType === "string"
                ? row.subSportType
                : typeof row.sportDefinitionCode === "string"
                  ? row.sportDefinitionCode
                  : undefined;
            const sportBadge = getPlanWorkoutSportIconChrome(
              sportType,
              row.structureKind,
              subSportType,
            );
            const label =
              String(row.name ?? "").trim() ||
              String(row.notes ?? "").trim() ||
              sportLabel(sportType);
            const status = String(row.status ?? "");
            const targetId =
              String(row.workoutId ?? row.draftItemId ?? row.id ?? "").trim() ||
              undefined;
            const targetDate =
              typeof row.date === "string" && row.date.trim()
                ? row.date.trim().slice(0, 10)
                : date;
            const durationLabel = formatCompactPlanDuration(
              resolvePlanWorkoutDurationSeconds(row),
            );
            const showDurationInMeta =
              Boolean(durationLabel) &&
              !label.toLowerCase().includes(durationLabel!.toLowerCase());
            const meta =
              [
                targetDate || date,
                showDurationInMeta ? durationLabel : null,
                status ? statusLabel(status) : null,
              ]
                .filter(Boolean)
                .join(" · ") || sportLabel(sportType);

            return (
              <CoachCourseChangeTarget
                key={String(targetId ?? idx)}
                workoutId={targetId}
                date={targetDate}
                side="after"
                aria-label={label}
                className="w-full min-w-0 rounded-card bg-card px-4 py-3 text-left shadow-card transition-colors hover:bg-muted/60"
              >
                <div
                  data-plan-day-compact-card=""
                  className="flex items-center gap-3"
                >
                  <span
                    data-plan-day-sport-icon=""
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-control",
                      sportBadge.className,
                    )}
                  >
                    <ActivitySportIcon
                      sportType={sportBadge.sportType}
                      subSportType={subSportType}
                      className="h-4 w-4"
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold leading-5 text-foreground">
                      {label}
                    </div>
                    <div className="mt-1 truncate text-mobile-caption tabular-nums text-muted-foreground pc:text-caption">
                      {meta}
                    </div>
                  </div>
                  <HugeIcon
                    icon={ArrowRight01Icon}
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground opacity-60 rtl:rotate-180"
                  />
                </div>
              </CoachCourseChangeTarget>
            );
          })}
        </div>
      )}
    </div>
  );
}

const RECENT_ACTIVITY_PAGE_SIZE = 10;

function ActivityRecentCard({ payload }: { payload: unknown }) {
  const t = useTranslations("AiCoachPage.readCards.activityRecent");
  const tc = useTranslations("AiCoachPage.readCards");
  const [open, setOpen] = useState(true);
  const [page, setPage] = useState(1);
  const o = asRecord(payload);
  if (!o || o.kind !== "activity_recent") return null;
  const items = Array.isArray(o.items) ? o.items : [];
  const totalPages = Math.ceil(items.length / RECENT_ACTIVITY_PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(1, totalPages));
  const pageStart = (currentPage - 1) * RECENT_ACTIVITY_PAGE_SIZE;
  return (
    <CoachCard
      tone="neutral"
      icon={<HugeIcon icon={Activity01Icon} className="h-4 w-4" />}
      title={inlineTitle(t("title"), t("subtitle", { count: items.length }))}
      headerRight={open && totalPages > 1 ? (
        <Pagination
          variant="compact"
          currentPage={currentPage}
          totalItems={items.length}
          itemsPerPage={RECENT_ACTIVITY_PAGE_SIZE}
          onPageChange={setPage}
        />
      ) : null}
      contentClassName="ml-0 bg-transparent p-0 dark:bg-transparent"
      dense
      appearance="strip"
      collapsible
      open={open}
      onOpenChange={setOpen}
      toggleAriaLabel={tc("toggleDetails")}
    >
      {items.length === 0 ? (
        <p className="text-mobile-caption pc:text-xs text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ActivitySummaryList items={items.slice(pageStart, pageStart + RECENT_ACTIVITY_PAGE_SIZE)} />
      )}
    </CoachCard>
  );
}

function ActivityDayViewCard({ payload }: { payload: unknown }) {
  const requestedSection = asRecord(payload)?.section;
  const t = useTranslations("AiCoachPage.readCards.activityDay");
  const tc = useTranslations("AiCoachPage.readCards");
  const o = asRecord(payload);
  if (!o || o.kind !== "activity_day_view") return null;
  const date = String(o.date ?? "");
  const items = Array.isArray(o.items) ? o.items : [];
  return (
    <CoachCard
      tone="neutral"
      icon={<HugeIcon icon={Calendar03Icon} className="h-4 w-4" />}
      title={inlineTitle(
        t("title", { date }),
        t("subtitle", { count: items.length }),
      )}
      contentClassName="bg-transparent p-0 dark:bg-transparent"
      dense
      appearance="strip"
      collapsible
      defaultCollapsed={requestedSection == null && items.length > 1}
      toggleAriaLabel={tc("toggleDetails")}
    >
      {items.length === 0 ? (
        <p className="text-mobile-caption pc:text-xs text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ActivitySummaryList
          items={items}
          section={isCoachActivitySection(requestedSection) ? requestedSection : undefined}
        />
      )}
    </CoachCard>
  );
}

function ActivitySummaryList({
  items, section = "overview", target,
}: { items: unknown[]; section?: CoachActivitySection; target?: CoachActivityView }) {
  const openPreview = useContext(CoachActivityPreviewContext);
  const tActivityCommon = useTranslations("V2ActivitiesPage.common");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tSports = useTranslations("SportCatalog");
  const { timeFormat } = useStore();
  const activities = items.flatMap((raw) => {
    const item = asRecord(raw);
    if (!item) return [];
    const activityView = target ?? readCoachActivityView({
      kind: "activity_detail", hashId: item.hashId, section,
    });
    return [{ item, activityView }];
  });

  return (
    <div className="space-y-2">
      {activities.map(({ item, activityView }, idx) => {
        const sportType = typeof item.sportType === "string" ? item.sportType : "UNKNOWN";
        const subSportType =
          typeof item.subSportType === "string"
            ? item.subSportType
            : typeof item.sportDefinitionCode === "string"
              ? item.sportDefinitionCode
              : undefined;
        const title = getLocalizedActivityTitle(
          {
            title:
              typeof item.displayTitle === "string"
                ? item.displayTitle
                : typeof item.title === "string"
                  ? item.title
                  : undefined,
            activityName:
              typeof item.activityName === "string"
                ? item.activityName
                : undefined,
            titleSource:
              typeof item.titleSource === "string"
                ? item.titleSource
                : undefined,
            sportType,
            sportDefinitionCode: subSportType,
            startTime: typeof item.startTime === "string" ? item.startTime : undefined,
            timezone: typeof item.timezone === "string" ? item.timezone : undefined,
          },
          tActivityTitle,
          tActivityCommon("untitledActivity"),
        );
        const destination = !activityView ? {}
          : openPreview ? { onOpen: () => openPreview(activityView, title) }
            : { href: `/activities/${encodeURIComponent(activityView.hashId)}` };

        const distanceMeters =
          typeof item.distanceKm === "number" && Number.isFinite(item.distanceKm)
            ? item.distanceKm * 1000
            : typeof item.distanceMeters === "number" &&
                Number.isFinite(item.distanceMeters)
              ? item.distanceMeters
              : typeof item.distance === "number" &&
                  Number.isFinite(item.distance)
                ? item.distance
                : undefined;
        const durationSeconds =
          typeof item.durationMin === "number" && Number.isFinite(item.durationMin)
            ? item.durationMin * 60
            : typeof item.durationSeconds === "number" &&
                Number.isFinite(item.durationSeconds)
              ? item.durationSeconds
              : typeof item.durationSec === "number" &&
                  Number.isFinite(item.durationSec)
                ? item.durationSec
                : typeof item.duration === "number" &&
                    Number.isFinite(item.duration)
                  ? item.duration
                  : undefined;
        const rawPrimaryProvider =
          typeof item.primaryProvider === "string"
            ? item.primaryProvider.trim().toLowerCase()
            : typeof item.thirdPartyProvider === "string"
              ? item.thirdPartyProvider.trim().toLowerCase()
              : typeof item.provider === "string"
                ? item.provider.trim().toLowerCase()
                : typeof item.source === "string"
                  ? item.source.trim().toLowerCase()
                  : undefined;
        const rawMappings = Array.isArray(item.thirdPartyMappings)
          ? (item.thirdPartyMappings as V2ActivityThirdPartyMapping[]).map(
              (mapping) =>
                typeof mapping?.provider === "string"
                  ? {
                      ...mapping,
                      provider: mapping.provider.trim().toLowerCase(),
                    }
                  : mapping,
            )
          : [];
        const hasSourceInfo =
          Boolean(rawPrimaryProvider) || rawMappings.length > 0;
        const footer = hasSourceInfo ? (
          <TooltipProvider delayDuration={200}>
            <ActivityCardFooter
              activity={{
                hashId: String(item.hashId ?? idx),
                status:
                  (typeof item.status === "string"
                    ? item.status
                    : "READY") as V2ActivityListItem["status"],
                primaryProvider:
                  rawPrimaryProvider as V2ActivityListItem["primaryProvider"],
                thirdPartyMappings: rawMappings,
                planLinkUiVisible: false,
                linkedPlanWorkout: null,
              }}
            />
          </TooltipProvider>
        ) : undefined;

        return (
          <ActivitySummaryCard
            key={String(item.hashId ?? idx)}
            title={title}
            sportType={sportType}
            subSportType={subSportType}
            sportLabel={getSportDisplayName([], { sportType, subSportType }, tSports)}
            startLabel={formatActivityStart(item.startTime, timeFormat)}
            distanceMeters={distanceMeters}
            durationSeconds={durationSeconds}
            load={resolveCoachActivityLoad(item)}
            loadLabel={tActivityCommon("load")}
            mapThumbnailUrl={
              typeof item.mapThumbnailUrl === "string" ? item.mapThumbnailUrl : null
            }
            mapThumbnailDarkUrl={
              typeof item.mapThumbnailDarkUrl === "string" ? item.mapThumbnailDarkUrl : null
            }
            footer={footer}
            {...destination}
          />
        );
      })}
    </div>
  );
}

function PmcRangeCard({ payload }: { payload: unknown }) {
  const t = useTranslations("AiCoachPage.readCards.pmc");
  const openPreview = useContext(CoachLocalPreviewContext);
  const id = useId();
  const tPmc = useTranslations("PMC");
  const o = asRecord(payload);
  if (!o || o.kind !== "pmc_range") return null;
  const summary = asRecord(o.summary);
  const points = Array.isArray(o.points) ? o.points : [];
  const last = points.length > 0 ? asRecord(points[points.length - 1]) : null;
  const chartValue: TrainingVisualizationV1 = {
    kind: "training_visualization",
    schemaVersion: 1,
    title: t("title"),
    intent: "TREND",
    view: "LINE",
    x: { key: "label", type: "TIME" },
    series: [
      { key: "ATL", unit: "load" },
      { key: "CTL", unit: "load" },
      { key: "TSB", unit: "load" },
    ],
    rows: points.flatMap((point, index) => {
      const row = asRecord(point);
      if (!row) return [];
      return [
        {
          key: String(row.date ?? index),
          label: String(row.date ?? ""),
          start: String(row.date ?? ""),
          end: String(row.date ?? ""),
          values: {
            ATL: typeof row.ATL === "number" ? row.ATL : null,
            CTL: typeof row.CTL === "number" ? row.CTL : null,
            TSB: typeof row.TSB === "number" ? row.TSB : null,
          },
        },
      ];
    }),
    summary: {
      ATL: typeof last?.ATL === "number" ? last.ATL : null,
      CTL: typeof last?.CTL === "number" ? last.CTL : null,
      TSB: typeof last?.TSB === "number" ? last.TSB : null,
    },
    provenance: {
      source: "PMC",
      from: String(o.from ?? ""),
      to: String(o.to ?? ""),
      timezone: "",
      groupBy: String(o.granularity) === "week" ? "WEEK" : "DAY",
      sportTypes: [],
      complete: true,
      truncated: false,
      coverage: { ATL: 1, CTL: 1, TSB: 1 },
      fingerprint: `legacy-pmc:${String(o.from ?? "")}:${String(o.to ?? "")}`,
    },
  };
  const summaryItems = [
    { label: t("stats.activeDays"), value: String(summary?.activeDays ?? "—") },
    { label: t("stats.restDays"), value: String(summary?.restDays ?? "—") },
    { label: t("stats.totalLoad"), value: String(summary?.totalLoad ?? "—") },
    { label: t("stats.avgDaily"), value: String(summary?.avgDailyLoad ?? "—") },
  ];
  const trend = chartValue.rows.some(({ values }) =>
    [values.ATL, values.CTL, values.TSB].some((value) => value != null));
  const subtitle = `${chartValue.provenance.from} – ${chartValue.provenance.to}`;
  const detail = trend ? <TrainingVisualizationContent value={chartValue} /> : null;
  return (
    <CoachPreviewCard icon={ChartBarLineIcon} title={t("title")} subtitle={subtitle}
      onOpen={trend && openPreview ? () => openPreview(id, t("title"), (
        <div className="space-y-3">
          <CoachPreviewMetrics items={[
            { label: `${tPmc("fatigue.title")} (ATL)`, value: String(chartValue.summary.ATL ?? "—") },
            { label: `${tPmc("fitness.title")} (CTL)`, value: String(chartValue.summary.CTL ?? "—") },
            { label: `${tPmc("form.title")} (TSB)`, value: String(chartValue.summary.TSB ?? "—") },
          ]} />
          {detail}
        </div>
      ), { kind: "chart", measure: "PMC", source: "PMC" }) : undefined}>
      <CoachPreviewMetrics items={summaryItems} />
      {!openPreview ? detail : null}
    </CoachPreviewCard>
  );
}
