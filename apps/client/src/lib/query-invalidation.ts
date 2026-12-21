import type { QueryClient, QueryFilters, QueryKey } from "@tanstack/react-query";
import type {
  ActivitiesResponse,
  Activity,
  UpdateActivityTitleResult,
} from "@/api/activities";
import type { BodyMetricType } from "@/api/settings";
import {
  clearActivityFeedCaches,
  type V2ActivitiesFeedResponse,
} from "@/api/v2-activities";
import { queryKeys } from "./query-keys";
import { invalidateActivityDetailAndAnalysisCaches } from "./activity-analysis-cache";

export function invalidateProfileAndZones(client: QueryClient) {
  return Promise.all([
    queryKeys.root.userProfile,
    queryKeys.root.userZones,
    queryKeys.pace.zonesRoot(),
    queryKeys.heartRate.zonesRoot(),
    queryKeys.power.zonesRoot(),
  ].map(queryKey => client.invalidateQueries({ queryKey })));
}

export async function invalidateUserMetricCaches(client: QueryClient, bodyType?: BodyMetricType) {
  // Default metrics can feed estimates and zones across multiple sports.
  const keys: QueryKey[] = [
    queryKeys.root.userFitnessMetricPairs,
    queryKeys.root.fitnessStatusMetricPair,
    queryKeys.root.userFitnessMetricDialog,
    queryKeys.root.userFitnessMetricEffectiveHistory,
    queryKeys.root.userCriticalPowerHistory,
    ["fitness-metric-manual-history"],
    ["threshold-historical-max"],
    queryKeys.home.v2(),
  ];
  if (bodyType) keys.push(queryKeys.user.bodyMetrics(bodyType));
  if (bodyType === "WEIGHT") keys.push(["health-data"]);
  await Promise.all([
    invalidateProfileAndZones(client),
    ...keys.map(queryKey => client.invalidateQueries({ queryKey })),
    client.invalidateQueries({
      predicate: ({ queryKey: [root] }) =>
        typeof root === "string" && root.startsWith("metric-history-"),
    }),
  ]);
}

// A numeric ID or an old hash can also resolve to the canonical activity.
// Until the first GET settles we cannot identify an alias, so restart any
// pending detail with no data. Never patch a different activity's data.
function activityTitleQueries(qc: QueryClient, ids: string[]) {
  const targets = new Set(ids);
  const details = qc.getQueryCache().findAll({
    queryKey: queryKeys.root.activity,
    predicate: ({ queryKey, state }) => {
      if (queryKey.length !== 2) return false;
      const activity = state.data as Activity | undefined;
      return targets.has(String(queryKey[1])) ||
        (activity?.hashId != null && targets.has(activity.hashId)) ||
        (activity?.id != null && targets.has(String(activity.id))) ||
        (!activity && state.fetchStatus === "fetching");
    },
  });
  const detailFilter: QueryFilters = {
    queryKey: queryKeys.root.activity,
    predicate: (query) => details.includes(query),
  };
  const filters: QueryFilters[] = [
    detailFilter,
    { queryKey: queryKeys.root.activities },
    { queryKey: queryKeys.root.activitiesMonthly },
    { queryKey: queryKeys.home.recentActivities() },
    { queryKey: queryKeys.coach.recentActivities() },
  ];
  return { filters, detailFilter, targets };
}

export async function syncRenamedActivityCaches(
  qc: QueryClient,
  hashId: string,
  updated: UpdateActivityTitleResult,
) {
  const { filters, detailFilter, targets } = activityTitleQueries(qc, [
    hashId, updated.hashId, String(updated.activityId),
  ]);
  filters.push({ queryKey: queryKeys.home.v2() });
  await Promise.all(filters.map((filter) => qc.cancelQueries(filter)));

  qc.setQueriesData<Activity | undefined>(
    detailFilter,
    (prev) =>
      prev
        ? {
            ...prev,
            activityName: updated.activityName,
            titleSource: updated.titleSource,
            originalTitle: updated.originalTitle,
          }
        : prev,
  );

  qc.setQueriesData<ActivitiesResponse | undefined>(
    { queryKey: queryKeys.root.activitiesMonthly },
    (prev) =>
      prev
        ? {
            ...prev,
            activities: prev.activities.map((item) =>
              (item.hashId && targets.has(item.hashId)) || item.id === updated.activityId
                ? {
                    ...item,
                    activityName: updated.activityName,
                    titleSource: updated.titleSource,
                    originalTitle: updated.originalTitle,
                  }
                : item,
            ),
          }
        : prev,
  );

  qc.setQueriesData<V2ActivitiesFeedResponse | undefined>(
    { queryKey: queryKeys.home.recentActivities() },
    (prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              (item.hashId && targets.has(item.hashId)) || item.id === updated.activityId
                ? {
                    ...item,
                    title: updated.activityName,
                    titleSource: updated.titleSource,
                    originalTitle: updated.originalTitle,
                  }
                : item,
            ),
          }
        : prev,
  );

  clearActivityFeedCaches({ titlesChanged: true });
  await Promise.all(filters.map((filter) => qc.invalidateQueries(filter)));
}

/**
 * 活动入库 / PMC 依赖侧缓存（不含导入批次自身 query）。
 *
 * 手动 QA：变更活动后应在 Network 中看到 DELETE/RPE 等请求返回完成后，
 * 再出现 `/pmc/status`；服务端对应 mutation 已 `await recalculatePMC`，避免抢先 refetch 读到全 0。
 */
export async function invalidateActivityDerivedCaches(qc: QueryClient) {
  clearActivityFeedCaches();
  await Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.root.activities }),
    qc.invalidateQueries({ queryKey: queryKeys.root.activityStats }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.data() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.fitnessStatus() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.extremes() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.projections() }),
    qc.invalidateQueries({ queryKey: ["pmc", "vdot-forecast"] }),
    // Activity mutations affect homepage workout/threshold/analytics widgets
    // that maintain independent 5-minute query caches across ranges and sports.
    qc.invalidateQueries({
      predicate: (query) => {
        const [root, kind] = query.queryKey;
        if (typeof root !== "string") return false;
        return (
          root.startsWith("metric-history-") ||
          root === "fitness-metric-manual-history" ||
          root === "fitness-metric-auto-history" ||
          root === "threshold-historical-max" ||
          root === "weekly-summary-pair" ||
          root === "charts-summary-rows" ||
          root === "charts-summary-metadata" ||
          root === "activity-metric-summary" ||
          root === "power/duration-curve" ||
          root === "power/duration-curve-points" ||
          root === "power/mmp-history" ||
          root === "power/zones-distribution" ||
          root === "pace/distance-curve" ||
          root === "pace/zones-distribution" ||
          root === "heart-rate/duration-curve" ||
          root === "heart-rate/zones-distribution" ||
          (root === "charts" && kind === "strength-summary")
        );
      },
    }),
    qc.invalidateQueries({ queryKey: queryKeys.root.userProfile }),
    qc.invalidateQueries({ queryKey: queryKeys.root.userFitnessMetricPairs }),
    qc.invalidateQueries({ queryKey: queryKeys.root.fitnessStatusMetricPair }),
    qc.invalidateQueries({ queryKey: queryKeys.home.v2() }),
    qc.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
    qc.invalidateQueries({ queryKey: queryKeys.home.recentActivities() }),
    qc.invalidateQueries({ queryKey: queryKeys.coach.recentActivities() }),
    qc.invalidateQueries({ queryKey: queryKeys.timezone.prompt() }),
    qc.invalidateQueries({ queryKey: queryKeys.root.activitiesLayer }),
    qc.invalidateQueries({ queryKey: queryKeys.root.activitiesMonthly }),
  ]);
}

/**
 * 导入批次 + 后处理整体完成（materialize / PMC 等结束后）刷新首页、列表与负荷相关缓存。
 */
export async function invalidateAfterActivityPipelineComplete(
  qc: QueryClient,
  options?: { batchId?: string; activityIds?: readonly string[] },
) {
  const extra: Promise<unknown>[] = [];
  if (options?.batchId) {
    extra.push(
      qc.invalidateQueries({
        queryKey: queryKeys.import.batch(options.batchId),
      }),
      qc.invalidateQueries({
        queryKey: queryKeys.import.batchItems(options.batchId),
      }),
    );
  }
  await Promise.all([
    ...extra,
    invalidateActivityDerivedCaches(qc),
    invalidateActivityDetailAndAnalysisCaches(qc, options?.activityIds),
  ]);
}

/** 与计划文档命名对齐：导入流水线完成后刷新活动衍生缓存 */
export const invalidateAfterActivityImportComplete =
  invalidateAfterActivityPipelineComplete;

/** 当前激活计划 + 所有 plan-detail 子查询（推迟/跳过等仅刷新计划树） */
export async function invalidateActivePlanAndPlanDetails(qc: QueryClient) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.home.v2() }),
    qc.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
    qc.invalidateQueries({ queryKey: queryKeys.plans.active() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.projections() }),
    qc.invalidateQueries({ queryKey: queryKeys.root.planDetail }),
  ]);
}

/** 仅刷新计划列表与当前 ACTIVE（创建计划等轻量变更） */
export async function invalidatePlanListsAndActive(qc: QueryClient) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.home.v2() }),
    qc.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
    qc.invalidateQueries({ queryKey: queryKeys.plans.list() }),
    qc.invalidateQueries({ queryKey: queryKeys.plans.active() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.projections() }),
  ]);
}

const PLAN_MUTATION_CHANNEL = "trainingload-plan-sync";

type PlanMutationBroadcastMessage = {
  type: "plan-mutated";
  planId?: string;
  activityHashIds?: string[];
};

function broadcastPlanMutation(planId?: string, activityHashIds?: string[]) {
  if (
    typeof window === "undefined" ||
    typeof BroadcastChannel === "undefined"
  ) {
    return;
  }
  try {
    const channel = new BroadcastChannel(PLAN_MUTATION_CHANNEL);
    const message: PlanMutationBroadcastMessage = {
      type: "plan-mutated",
      activityHashIds,
      ...(planId ? { planId } : {}),
    };
    channel.postMessage(message);
    channel.close();
  } catch {
    // Ignore restricted browser contexts where BroadcastChannel cannot open.
  }
}

export function subscribePlanMutationBroadcast(qc: QueryClient): () => void {
  if (
    typeof window === "undefined" ||
    typeof BroadcastChannel === "undefined"
  ) {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(PLAN_MUTATION_CHANNEL);
    channel.onmessage = (event: MessageEvent<PlanMutationBroadcastMessage>) => {
      if (event.data?.type !== "plan-mutated") return;
      void invalidateAfterPlanMutation(qc, {
        planId: event.data.planId,
        activityHashIds: event.data.activityHashIds,
        skipBroadcast: true,
      });
      // Mark coach conversation caches stale without immediately refetching inactive threads.
      void qc.invalidateQueries({
        queryKey: ["ai-coach-messages"],
        refetchType: "none",
      });
    };
    return () => {
      channel.close();
    };
  } catch {
    return () => {};
  }
}

/**
 * 计划结构或状态变更后的通用失效（含 plan-detail / plan-workout-detail 前缀）。
 */
export async function invalidateAfterPlanMutation(
  qc: QueryClient,
  options?: {
    planId?: string;
    workout?: { planId: string; workoutId: string };
    activityHashIds?: string[];
    /** Defaults to true only when no specific planId/workout target is passed. */
    includePlanDetailTrees?: boolean;
    /** Internal: avoid cross-tab broadcast loops. */
    skipBroadcast?: boolean;
    /** Internal: avoid double-invalidating home queries when caller already did. */
    skipHomeInvalidation?: boolean;
  },
) {
  const hasSpecificTarget = Boolean(options?.planId || options?.workout);
  const includeTrees = options?.includePlanDetailTrees ?? !hasSpecificTarget;
  const titleFilters = options?.activityHashIds?.length
    ? activityTitleQueries(qc, options.activityHashIds).filters
    : [];
  if (titleFilters.length) {
    await Promise.all(titleFilters.map((filter) => qc.cancelQueries(filter)));
    clearActivityFeedCaches({ titlesChanged: true });
  }

  const tasks: Promise<unknown>[] = [
    qc.invalidateQueries({ queryKey: ["scheduled-workouts"] }),
    qc.invalidateQueries({ queryKey: ["coach-calendar-move"] }),
    qc.invalidateQueries({ queryKey: ["calendar-adjustments"] }),
    ...(titleFilters.length
      ? titleFilters.map((filter) => qc.invalidateQueries(filter))
      : [qc.invalidateQueries({ queryKey: queryKeys.activity.cards() })]),
    qc.invalidateQueries({ queryKey: queryKeys.activity.planLink() }),
    qc.invalidateQueries({ queryKey: queryKeys.root.planAutomation }),
    qc.invalidateQueries({ queryKey: ["ai-plan-execution-advice"] }),
    qc.invalidateQueries({ queryKey: queryKeys.ai.pendingDecisions() }),
    qc.invalidateQueries({ queryKey: ["coach-pending-entity-proposals"] }),
    ...(options?.skipHomeInvalidation
      ? []
      : [
          qc.invalidateQueries({ queryKey: queryKeys.home.v2() }),
          qc.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
        ]),
    qc.invalidateQueries({ queryKey: queryKeys.plans.list() }),
    qc.invalidateQueries({ queryKey: queryKeys.plans.active() }),
    qc.invalidateQueries({ queryKey: queryKeys.pmc.projections() }),
    // Refresh Garmin workout delivery candidates/status without refetching unrelated OAuth connection cards.
    qc.invalidateQueries({
      queryKey: queryKeys.account.externalProvider("garmin", "training"),
    }),
  ];

  if (includeTrees) {
    tasks.push(
      qc.invalidateQueries({ queryKey: queryKeys.root.planDetail }),
      qc.invalidateQueries({ queryKey: queryKeys.root.planWorkoutDetail }),
    );
  }

  const targetPlanId = options?.planId ?? options?.workout?.planId;
  if (targetPlanId) {
    tasks.push(
      qc.invalidateQueries({
        queryKey: queryKeys.plans.detail(targetPlanId),
      }),
    );
    if (!includeTrees && !options?.workout) {
      tasks.push(
        qc.invalidateQueries({
          queryKey: [...queryKeys.root.planWorkoutDetail, targetPlanId],
        }),
      );
    }
  }

  if (options?.workout) {
    const { planId: wpId, workoutId } = options.workout;
    tasks.push(
      qc.invalidateQueries({
        queryKey: queryKeys.plans.workoutDetail(wpId, workoutId),
      }),
    );
  }

  await Promise.all(tasks);
  if (!options?.skipBroadcast) {
    broadcastPlanMutation(options?.planId, options?.activityHashIds);
  }
}

/**
 * Invalidate domain caches after undoing a Coach mutation receipt (MutationAppliedCard).
 */
export async function invalidateAfterCoachActionUndo(
  qc: QueryClient,
  actionType: string,
) {
  const isActivityAction = [
    "ACTIVITY_META_UPDATE",
    "ACTIVITY_SESSION_RPE",
    "ACTIVITY_DELETE",
    "ACTIVITY_LINK",
    "ACTIVITY_UNLINK",
  ].includes(actionType);
  const isActivityPlanLinkAction =
    actionType === "ACTIVITY_LINK" || actionType === "ACTIVITY_UNLINK";
  const isPlanAction = actionType.startsWith("PLAN_");
  const delegatesHomeInvalidation = isActivityAction || isPlanAction;

  const tasks: Promise<unknown>[] = [
    qc.invalidateQueries({ queryKey: ["ai-coach", "actions"] }),
    qc.invalidateQueries({ queryKey: ["athlete-memory", "document"] }),
  ];

  if (!delegatesHomeInvalidation) {
    tasks.push(
      qc.invalidateQueries({ queryKey: queryKeys.home.v2() }),
      qc.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
    );
  }

  if (isActivityAction) {
    tasks.push(
      invalidateActivityDerivedCaches(qc),
      qc.invalidateQueries({ queryKey: queryKeys.root.activity }),
    );
    if (isActivityPlanLinkAction) {
      // invalidateAfterPlanMutation already invalidates activity.cards() and activity.planLink().
      tasks.push(invalidateAfterPlanMutation(qc, { skipHomeInvalidation: true }));
    } else {
      tasks.push(
        qc.invalidateQueries({ queryKey: queryKeys.activity.cards() }),
        qc.invalidateQueries({ queryKey: queryKeys.activity.planLink() }),
      );
    }
  } else if (actionType === "USER_BODY_METRIC_UPDATE") {
    tasks.push(
      qc.invalidateQueries({ queryKey: queryKeys.root.userProfile }),
      qc.invalidateQueries({ queryKey: ["userBodyMetrics"] }),
      qc.invalidateQueries({ queryKey: ["health-data"] }),
      qc.invalidateQueries({ queryKey: ["threshold-historical-max"] }),
      qc.invalidateQueries({ queryKey: ["metric-history-weight"] }),
      qc.invalidateQueries({ queryKey: queryKeys.user.settings() }),
    );
  } else if (actionType === "USER_THRESHOLD_UPDATE") {
    tasks.push(
      qc.invalidateQueries({ queryKey: queryKeys.root.userProfile }),
      qc.invalidateQueries({ queryKey: queryKeys.root.userZones }),
      qc.invalidateQueries({ queryKey: queryKeys.root.userFitnessMetricPairs }),
      qc.invalidateQueries({
        queryKey: queryKeys.root.fitnessStatusMetricPair,
      }),
      qc.invalidateQueries({ queryKey: queryKeys.pmc.data() }),
      qc.invalidateQueries({ queryKey: queryKeys.pmc.fitnessStatus() }),
    );
  } else if (actionType === "COMPETITION_EVENT_MUTATION") {
    tasks.push(
      qc.invalidateQueries({ queryKey: queryKeys.root.competitionEvents }),
      qc.invalidateQueries({ queryKey: queryKeys.competitionImpact.all() }),
    );
  } else if (isPlanAction) {
    tasks.push(invalidateAfterPlanMutation(qc));
  }

  await Promise.all(tasks);
}
