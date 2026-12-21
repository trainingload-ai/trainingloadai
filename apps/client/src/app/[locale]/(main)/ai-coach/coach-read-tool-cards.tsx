"use client";

import dynamic from "next/dynamic";
import type { UIMessage } from "ai";
import { useTranslations } from "next-intl";
import {
  Activity01Icon,
  ArrowRight01Icon,
  Bicycle01Icon,
  Calendar03Icon,
  ChartBarLineIcon,
  CheckmarkCircle02Icon,
  DashboardSpeed01Icon,
  DashboardSquare01Icon,
  Dumbbell01Icon,
  RemoveCircleIcon,
  RunningShoesIcon,
  StretchHorizontalIcon,
  SwimmingIcon,
  Task01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useContext, useId, useState } from "react";
import { getSportDisplayName } from "@/api/sports";
import { getPlanStatusLabel } from "@/components/plan/detail/plan-detail-utils";
import { Link } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { ActivitySummaryCard } from "@/components/activities/activity-summary-card";
import { CoachCourseChangeTarget } from "@/components/coach-panel/CoachCourseChangeTarget";
import { Pagination } from "@/components/ui/Pagination";
import type { WorkoutRendererValue } from "@/components/workout/WorkoutRenderer";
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
import { parseCoachCompetitionEvents } from "@shared/coach-competition-events";
import { isCoachActivitySection, readCoachActivityView, readCoachEntityView, type CoachActivitySection, type CoachActivityView, type CoachEntityView } from "@shared/ai-coach-schema";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachLocalPreviewContext,
  CoachSidePanelDismissContext,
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

const ProfileZoneRangesCard = dynamic(
  () =>
    import("./profile-zone-ranges-card").then(
      (module) => module.ProfileZoneRangesCard,
    ),
  { ssr: false },
);

const WorkoutRenderer = dynamic(
  () =>
    import("@/components/workout/WorkoutRenderer").then(
      (module) => module.WorkoutRenderer,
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

function getSportIcon(sportType?: string) {
  if (sportType === "CYCLING") return Bicycle01Icon;
  if (sportType === "SWIM") return SwimmingIcon;
  return RunningShoesIcon;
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
  "ProfileZoneRanges",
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
  const expectedKind: Record<string, string> = {
    CoachMetricCard: "coach_metric_card",
    PlanDayView: "plan_day_view",
    ActivityRecent: "activity_recent",
    ActivityDayView: "activity_day_view",
    PmcRange: "pmc_range",
    TrainingVisualization: "training_visualization",
    CoachHealthVisualization: "coach_health_visualization",
    ProfileZones: "profile_zones",
    ProfileZoneRanges: "profile_zone_ranges",
    CompetitionEvents: "competition_events",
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
    case "ProfileZones":
      return <ProfileZonesCard payload={input} />;
    case "ProfileZoneRanges":
      return wrapWide(<ProfileZoneRangesCard payload={input} />);
    case "CompetitionEvents":
      return <CompetitionEventsCard payload={input} />;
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

function buildCompetitionEventsHref(date?: string): string {
  const year =
    typeof date === "string" && /^\d{4}-/.test(date.trim())
      ? date.trim().slice(0, 4)
      : "";
  return year ? `/competitions?year=${year}` : "/competitions";
}

function CompetitionEventsCard({ payload }: { payload: unknown }) {
  const t = useTranslations("AiCoachPage.readCards.competitionEvents");
  const dismissSidePanel = useContext(CoachSidePanelDismissContext);
  const data = parseCoachCompetitionEvents(payload);
  if (!data) return <CoachInvalidStructuredCard />;
  const cardHref = buildCompetitionEventsHref(
    data.events[0]?.startDate ?? data.startDate,
  );
  const eventsList = data.events.length ? (
    <ul className="space-y-2">
      {data.events.map((event, index) => (
        <li key={`${event.startDate}:${index}`}>
          <Link
            href={buildCompetitionEventsHref(event.startDate)}
            onClick={() => dismissSidePanel?.()}
            className="relative z-10 block rounded-control bg-surface px-3 py-2 transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <p className="text-sm font-medium text-foreground">{event.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {event.startDate}
              {event.endDate && event.endDate !== event.startDate
                ? ` — ${event.endDate}`
                : ""}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted-foreground">{t("empty")}</p>
  );

  return (
    <CoachPreviewCard
      icon={Calendar03Icon}
      title={t("title")}
      subtitle={`${data.startDate} — ${data.endDate}`}
      href={cardHref}
      onNavigate={() => dismissSidePanel?.()}
    >
      {eventsList}
      {data.total > data.events.length ? (
        <p className="text-xs text-muted-foreground">
          {t("limited", { count: data.events.length, total: data.total })}
        </p>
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
  const wk =
    o?.kind === "plan_day_view" && o.weekIndex != null
      ? Number(o.weekIndex)
      : null;
  const dk =
    o?.kind === "plan_day_view" && o.dayIndex != null
      ? Number(o.dayIndex)
      : null;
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
        <div className="flex items-start gap-3 rounded-card bg-surface px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
            <HugeIcon icon={Calendar03Icon} className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{date}</p>
            <p className="mt-1 text-mobile-caption text-muted-foreground pc:text-xs">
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
            const sportIcon =
              row.structureKind === "STRENGTH"
                ? Dumbbell01Icon
                : sportType === "STRETCHING"
                  ? StretchHorizontalIcon
                  : getSportIcon(sportType);
            const label =
              String(row.name ?? "").trim() ||
              String(row.notes ?? "").trim() ||
              sportLabel(sportType);
            const status = String(row.status ?? "");
            const sessionIndex =
              typeof row.sessionIndex === "number" ? row.sessionIndex : null;
            const workoutWeek =
              typeof row.weekIndex === "number" ? row.weekIndex : wk;
            const workoutDay =
              typeof row.dayIndex === "number" ? row.dayIndex : dk;
            const meta = [
              date,
              workoutWeek != null && workoutDay != null
                ? t("weekDay", { week: workoutWeek, day: workoutDay })
                : null,
              sessionIndex != null
                ? t("session", { index: sessionIndex })
                : sportLabel(sportType),
            ]
              .filter(Boolean)
              .join(" · ");
            const rendererWorkout = {
              sportType,
              text: String(row.text ?? ""),
              structureKind: row.structureKind,
              structure: row.structure,
              summary: row.summary,
              blocks: row.blocks,
            } as WorkoutRendererValue;
            const targetId =
              String(row.workoutId ?? row.draftItemId ?? row.id ?? "").trim() ||
              undefined;
            const targetDate =
              typeof row.date === "string" && row.date.trim()
                ? row.date.trim().slice(0, 10)
                : date;
            return (
              <CoachCourseChangeTarget
                key={String(targetId ?? idx)}
                workoutId={targetId}
                date={targetDate}
                side="after"
                aria-label={label}
                className="w-full min-w-0 rounded-card bg-surface p-4 text-left transition-colors hover:bg-muted"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-1 shrink-0 text-muted-foreground">
                    <HugeIcon icon={sportIcon} className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <div className="break-words text-sm font-medium">
                            {label}
                          </div>
                          {status ? (
                            <span className="shrink-0 rounded-badge bg-muted px-2 py-1 text-mobile-caption pc:text-caption font-medium text-muted-foreground">
                              {statusLabel(status)}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-mobile-caption text-muted-foreground pc:text-xs">
                          {meta}
                        </div>
                      </div>
                      <HugeIcon
                        icon={ArrowRight01Icon}
                        aria-hidden
                        className="mt-1 h-4 w-4 shrink-0 opacity-60"
                      />
                    </div>
                  </div>
                </div>
                <WorkoutRenderer
                  workout={rendererWorkout}
                  density="COMPACT"
                  chartHeight={72}
                  className="mt-3 overflow-hidden rounded-md"
                />
                {typeof row.notes === "string" &&
                row.notes.trim() &&
                row.notes !== label ? (
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {row.notes}
                  </p>
                ) : null}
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

        return (
          <ActivitySummaryCard
            key={String(item.hashId ?? idx)}
            title={title}
            sportType={sportType}
            subSportType={subSportType}
            sportLabel={getSportDisplayName([], { sportType, subSportType }, tSports)}
            startLabel={formatActivityStart(item.startTime, timeFormat)}
            distanceMeters={typeof item.distanceKm === "number" ? item.distanceKm * 1000 : undefined}
            durationSeconds={typeof item.durationMin === "number" ? item.durationMin * 60 : undefined}
            load={resolveCoachActivityLoad(item)}
            loadLabel={tActivityCommon("load")}
            mapThumbnailUrl={
              typeof item.mapThumbnailUrl === "string" ? item.mapThumbnailUrl : null
            }
            mapThumbnailDarkUrl={
              typeof item.mapThumbnailDarkUrl === "string" ? item.mapThumbnailDarkUrl : null
            }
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

function ProfileZonesCard({ payload }: { payload: unknown }) {
  const t = useTranslations("AiCoachPage.readCards.profileZones");
  const o = asRecord(payload);
  if (!o || o.kind !== "profile_zones") return null;
  const za = asRecord(o.zoneAvailability);
  const status = asRecord(o.zoneStatus);
  const available = [
    { label: t("zonesHr"), enabled: za?.hasHeartRateZones === true || asRecord(status?.heartRate)?.configured === true },
    { label: t("zonesPace"), enabled: za?.hasPaceZones === true || asRecord(status?.pace)?.configured === true },
    { label: t("zonesPower"), enabled: za?.hasPowerZones === true || asRecord(status?.power)?.configured === true },
  ];
  const metricItems = [
    { label: "FTP", value: String(o.ftp ?? "—") },
    { label: "LTHR", value: String(o.lthr ?? "—") },
    { label: t("maxHr"), value: String(o.maxHeartRate ?? "—") },
    ...(o.cp != null ? [{ label: "CP", value: String(o.cp) }] : []),
  ];
  return (
    <CoachPreviewCard
      icon={DashboardSpeed01Icon} title={t("title")}
      subtitle={[o.timezone, o.heartRateZoneModel]
        .filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
        .join(" · ")}
    >
      <CoachPreviewMetrics items={metricItems} />
      <ul className="flex flex-wrap gap-2">
        {available.map(({ label, enabled }) => {
          const icon = enabled ? CheckmarkCircle02Icon : RemoveCircleIcon;
          return (
            <li key={label} className={cn("inline-flex items-center gap-2 rounded-control px-2 py-1 text-xs",
              enabled ? "bg-success-soft text-success" : "bg-surface text-muted-foreground")}>
              <HugeIcon icon={icon} size={13} role="img" aria-label={enabled ? "✓" : "—"} />
              {label}
            </li>
          );
        })}
      </ul>
    </CoachPreviewCard>
  );
}
