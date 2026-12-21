"use client";

import * as React from "react";
import {
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  Loading03Icon,
  RotateLeft01Icon,
  ShieldAlertIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  type CoachActionRiskTier,
  type CoachActionType,
  undoCoachAction,
} from "@/api/ai-coach";
import { Link } from "@/i18n/navigation";
import { getLocalizedActivityTitle } from "@/lib/activity-title";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { isCalendarDate } from "@shared/plan-calendar";
import { coachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";
import {
  CoachActivityPreviewContext,
  CoachConversationVariantContext,
  CoachSidePanelDismissContext,
} from "../coach-preview-panel";
import { CoachCard } from "./CoachCard";

/**
 * MutationAppliedCard
 * ============================================
 * 渲染一次「教练已替你完成」的写动作回执。
 *
 * 数据来源：mutation tool 通过 SSE 流回的 tool_result.content（见 apps/server/src/api/ai/core/mutation-tool.factory.ts）：
 *   { kind: 'mutation_applied', actionId, summary, undoUntil, riskTier, type, payload }
 *
 * 行为：
 * - LOW 风险：展示 30s 倒计时撤销按钮；窗口过期后按钮自动消失
 * - HIGH 风险：不展示撤销按钮；附 ShieldAlert 标识「已确认变更」
 * - 已撤销：展示「已撤销」标签 + 灰底
 *
 * 注意：本卡片**不**关心具体业务（是新增 workout 还是改阈值），它只渲染服务端已落账的总结；
 *       特定卡（如「已加临时课」要展示 dayIndex / DSL 缩略）应组合本卡 + 自身扩展，
 *       但 Phase 0 提供这一通用形态作为兜底。
 */

type MutationAppliedToolResult = {
  kind: "mutation_applied";
  ok: true;
  actionId: string;
  type: CoachActionType;
  riskTier: CoachActionRiskTier;
  summary: string;
  /** ISO；HIGH 风险动作恒为 null */
  undoUntil: string | null;
  /** Non-null when already undone on the server */
  undoneAt?: string | null;
  payload: unknown;
};

export type MutationAppliedCardProps = {
  /** 服务端回执（即 SSE tool_result.content） */
  result: MutationAppliedToolResult;
  /** Server-confirmed undone flag (e.g. from coach actions list after reload) */
  undone?: boolean;
  /** 撤销成功后的回调（用于 invalidate plan/activity 缓存） */
  onUndone?: (actionId: string) => void;
  /** 标题（不传则按 type 用默认 i18n key） */
  title?: React.ReactNode;
  /** 副标题（不传则用 result.summary 作为正文摘要） */
  subtitle?: React.ReactNode;
  /** 自定义正文（如展示加的课次 DSL 缩略），不传则用 summary 作为唯一行 */
  children?: React.ReactNode;
  /** 是否 dense（嵌在多卡片里） */
  dense?: boolean;
};

/**
 * 计算撤销窗口剩余秒数；过期返回 0。
 * 内部用 Date.now() 而不是 useState 上初值，避免 SSR/hydration 与时区漂移。
 */
function useUndoCountdown(undoUntilIso: string | null): number {
  const target = React.useMemo(() => {
    if (!undoUntilIso) return null;
    const t = Date.parse(undoUntilIso);
    return Number.isFinite(t) ? t : null;
  }, [undoUntilIso]);

  const [remaining, setRemaining] = React.useState(() => {
    if (target == null) return 0;
    return Math.max(0, Math.ceil((target - Date.now()) / 1000));
  });

  React.useEffect(() => {
    if (target == null) {
      setRemaining(0);
      return;
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      const next = Math.max(0, Math.ceil((target - Date.now()) / 1000));
      setRemaining(next);
      if (next === 0 && timer != null) {
        clearInterval(timer);
        timer = null;
      }
    };
    tick();
    timer = setInterval(tick, 250);
    return () => {
      if (timer != null) clearInterval(timer);
    };
  }, [target]);

  return remaining;
}

export function MutationAppliedCard({
  result,
  undone = false,
  onUndone,
  title,
  subtitle,
  children,
  dense,
}: MutationAppliedCardProps) {
  const t = useTranslations("AiCoachPage.mutationApplied");
  const tActivityTitle = useTranslations("ActivityTitle");
  const tMeasures = useTranslations("AiCoachPage.trainingVisualization.measures");
  const tSportFamilies = useTranslations("SportCatalog.families");
  const variant = React.useContext(CoachConversationVariantContext);
  const openActivity = React.useContext(CoachActivityPreviewContext);
  const dismissSidePanel = React.useContext(CoachSidePanelDismissContext);
  const remaining = useUndoCountdown(result.undoUntil);
  const [localUndone, setLocalUndone] = React.useState(false);
  const [isUndoing, setIsUndoing] = React.useState(false);

  const isUndone = localUndone || undone || Boolean(result.undoneAt);
  const isHighRisk = result.riskTier === "HIGH";
  const canUndo = !isHighRisk && !isUndone && remaining > 0;
  const summary = formatLocalizedMutationSummary(result, {
    t,
    tActivityTitle,
    tMeasures,
    tSportFamilies,
  });
  const entityLink = React.useMemo(
    () => (isUndone ? null : resolveMutationEntityLink(result)),
    [isUndone, result],
  );

  const handleUndo = React.useCallback(async () => {
    if (!canUndo) return;
    setIsUndoing(true);
    try {
      await undoCoachAction(result.actionId);
      setLocalUndone(true);
      onUndone?.(result.actionId);
      toast.success(t("undoSuccess"));
    } catch (err) {
      const message = err instanceof Error ? err.message : t("undoFailed");
      toast.error(message);
    } finally {
      setIsUndoing(false);
    }
  }, [canUndo, onUndone, result.actionId, t]);

  const tone = isUndone ? "neutral" : isHighRisk ? "info" : "success";
  const icon = isUndone ? (
    <HugeIcon icon={RotateLeft01Icon} className="h-4 w-4" />
  ) : isHighRisk ? (
    <HugeIcon icon={ShieldAlertIcon} className="h-4 w-4" />
  ) : (
    <HugeIcon icon={CheckmarkCircle02Icon} className="h-4 w-4" />
  );

  const headerRight = canUndo ? (
    <span className="text-xs tabular-nums text-muted-foreground">
      {t("undoCountdown", { seconds: remaining })}
    </span>
  ) : isUndone ? (
    <span className="rounded-badge bg-muted px-2 py-1 text-mobile-caption pc:text-caption font-medium text-muted-foreground">
      {t("undoneTag")}
    </span>
  ) : null;

  return (
    <CoachCard
      tone={tone}
      icon={icon}
      title={title ?? t(`title.${result.type}`)}
      subtitle={subtitle ?? summary}
      headerRight={headerRight}
      dense={dense}
      className="bg-card shadow-card"
      footer={
        canUndo || entityLink ? (
          <>
            {entityLink ? (
              entityLink.activityHashId &&
              variant === "page" &&
              openActivity ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-mutation-entity-link=""
                  onClick={() =>
                    openActivity(
                      {
                        kind: "activity_detail",
                        hashId: entityLink.activityHashId!,
                        section: "overview",
                      },
                      summary || entityLink.activityHashId!,
                    )
                  }
                >
                  {t("viewEntity")}
                  <HugeIcon
                    icon={ArrowUpRight01Icon}
                    className="ml-2 size-3.5"
                    aria-hidden="true"
                  />
                </Button>
              ) : (
                <Button
                  asChild
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  <Link
                    href={entityLink.href}
                    data-mutation-entity-link=""
                    onClick={() => {
                      if (entityLink.focusDate) {
                        coachWorkspaceBridge.setFocusDate(entityLink.focusDate);
                      }
                      dismissSidePanel?.();
                    }}
                  >
                    {t("viewEntity")}
                    <HugeIcon
                      icon={ArrowUpRight01Icon}
                      className="ml-2 size-3.5"
                      aria-hidden="true"
                    />
                  </Link>
                </Button>
              )
            ) : null}
            {canUndo ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isUndoing}
                onClick={handleUndo}
              >
                {isUndoing ? (
                  <HugeIcon icon={Loading03Icon} className="mr-2 size-4 animate-spin" />
                ) : (
                  <HugeIcon icon={RotateLeft01Icon} className="mr-2 size-4" />
                )}
                {isUndoing ? t("undoing") : t("undoButton")}
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {children}
    </CoachCard>
  );
}

export type { MutationAppliedToolResult };

/** Translate structured receipts at render time, including persisted history. */
export function getLifecycleReceipt(
  result: Pick<MutationAppliedToolResult, "type" | "payload">,
) {
  if (
    result.type !== "PLAN_LIFECYCLE" ||
    !result.payload ||
    typeof result.payload !== "object"
  )
    return null;
  const { action, title } = result.payload as Record<string, unknown>;
  if (
    action !== "activate" &&
    action !== "pause" &&
    action !== "complete" &&
    action !== "cancel"
  )
    return null;
  return { action, title: typeof title === "string" ? title : "" };
}

/** Competition receipts already have an action-specific localized heading. */
export function getCompetitionReceiptTitle(
  result: Pick<MutationAppliedToolResult, "type" | "payload" | "summary">,
) {
  if (result.type !== "COMPETITION_EVENT_MUTATION") return null;
  if (result.payload && typeof result.payload === "object") {
    const event = (result.payload as Record<string, unknown>).event;
    if (event && typeof event === "object") {
      const title = (event as Record<string, unknown>).title;
      if (typeof title === "string" && title.trim()) return title.trim();
    }
  }
  return (
    result.summary
      .trim()
      .match(
        /^(?:create|update|cancel|restore|delete)\s+competition\s+event\s+(.+)$/i,
      )?.[1]
      ?.trim() || null
  );
}

function parseLegacyActivityRpeSummary(summary: string): {
  status: "saved" | "cleared" | "unchanged";
  rpe?: number;
  title?: string;
} | null {
  const trimmed = summary.trim();
  const savedWithTitle = trimmed.match(
    /^Saved session RPE\s+([\d.]+)\s+(?:on|for)\s+"(.+)"\.?$/i,
  );
  if (savedWithTitle) {
    const rpe = Number(savedWithTitle[1]);
    return {
      status: "saved",
      ...(Number.isFinite(rpe) ? { rpe } : {}),
      title: savedWithTitle[2].trim(),
    };
  }
  const savedNoTitle = trimmed.match(/^Saved session RPE\s+([\d.]+)\.?$/i);
  if (savedNoTitle) {
    const rpe = Number(savedNoTitle[1]);
    return {
      status: "saved",
      ...(Number.isFinite(rpe) ? { rpe } : {}),
    };
  }
  const clearedWithTitle = trimmed.match(
    /^Cleared session RPE\s+(?:on|for)\s+"(.+)"\.?$/i,
  );
  if (clearedWithTitle) {
    return { status: "cleared", title: clearedWithTitle[1].trim() };
  }
  const unchangedWithTitle = trimmed.match(
    /^Session RPE unchanged\s+for\s+"(.+)"\.?$/i,
  );
  if (unchangedWithTitle) {
    return { status: "unchanged", title: unchangedWithTitle[1].trim() };
  }
  return null;
}

function parseLegacyActivityNotesSummary(summary: string): {
  status: "updated" | "cleared" | "unchanged";
  title?: string;
} | null {
  const trimmed = summary.trim();
  const updatedWithTitle = trimmed.match(
    /^Updated notes\s+(?:on|for)\s+"(.+)"\.?$/i,
  );
  if (updatedWithTitle) {
    return { status: "updated", title: updatedWithTitle[1].trim() };
  }
  const clearedWithTitle = trimmed.match(
    /^Cleared notes\s+(?:on|for)\s+"(.+)"\.?$/i,
  );
  if (clearedWithTitle) {
    return { status: "cleared", title: clearedWithTitle[1].trim() };
  }
  const unchangedWithTitle = trimmed.match(
    /^Notes unchanged\s+for\s+"(.+)"\.?$/i,
  );
  if (unchangedWithTitle) {
    return { status: "unchanged", title: unchangedWithTitle[1].trim() };
  }
  return null;
}

function formatLocalizedMutationSummary(
  result: Pick<MutationAppliedToolResult, "type" | "payload" | "summary">,
  translators: {
    t: ReturnType<typeof useTranslations<"AiCoachPage.mutationApplied">>;
    tActivityTitle: ReturnType<typeof useTranslations<"ActivityTitle">>;
    tMeasures: ReturnType<
      typeof useTranslations<"AiCoachPage.trainingVisualization.measures">
    >;
    tSportFamilies: ReturnType<typeof useTranslations<"SportCatalog.families">>;
  },
): string {
  const { t, tActivityTitle, tMeasures, tSportFamilies } = translators;

  const lifecycle = getLifecycleReceipt(result);
  if (lifecycle) {
    return [t(`lifecycle.${lifecycle.action}`), lifecycle.title]
      .filter(Boolean)
      .join(" · ");
  }

  const competitionTitle = getCompetitionReceiptTitle(result);
  if (competitionTitle) return competitionTitle;

  const payload = asPayloadRecord(result.payload);

  if (result.type === "ACTIVITY_SESSION_RPE") {
    const legacy = parseLegacyActivityRpeSummary(result.summary);
    const rawTitle =
      readStringField(payload, "activityName", "title") ?? legacy?.title;
    const sportType = readStringField(payload, "sportType");
    const startTime = readStringField(payload, "startTime");
    const timezone = readStringField(payload, "timezone");
    const localizedTitle = rawTitle
      ? getLocalizedActivityTitle(
          { activityName: rawTitle, sportType, startTime, timezone },
          tActivityTitle,
          rawTitle,
        )
      : undefined;
    const unchanged =
      payload?.unchanged === true || legacy?.status === "unchanged";
    const payloadRpe =
      typeof payload?.sessionRpe === "number" &&
      Number.isFinite(payload.sessionRpe)
        ? payload.sessionRpe
        : payload?.sessionRpe === null
          ? null
          : undefined;
    const rpe = payloadRpe !== undefined ? payloadRpe : legacy?.rpe;

    if (unchanged) {
      return localizedTitle
        ? t("summary.activitySessionRpeUnchanged", { title: localizedTitle })
        : t("summary.activitySessionRpeUnchangedNoTitle");
    }
    if (rpe === null || legacy?.status === "cleared") {
      return localizedTitle
        ? t("summary.activitySessionRpeCleared", { title: localizedTitle })
        : t("summary.activitySessionRpeClearedNoTitle");
    }
    if (typeof rpe === "number" && Number.isFinite(rpe)) {
      return localizedTitle
        ? t("summary.activitySessionRpeSaved", { rpe, title: localizedTitle })
        : t("summary.activitySessionRpeSavedNoTitle", { rpe });
    }
  }

  if (result.type === "ACTIVITY_META_UPDATE") {
    const legacy = parseLegacyActivityNotesSummary(result.summary);
    const rawTitle =
      readStringField(payload, "activityName", "title") ?? legacy?.title;
    const sportType = readStringField(payload, "sportType");
    const startTime = readStringField(payload, "startTime");
    const timezone = readStringField(payload, "timezone");
    const localizedTitle = rawTitle
      ? getLocalizedActivityTitle(
          { activityName: rawTitle, sportType, startTime, timezone },
          tActivityTitle,
          rawTitle,
        )
      : undefined;
    const hasDescriptionField =
      payload != null && Object.prototype.hasOwnProperty.call(payload, "description");
    const unchanged =
      payload?.unchanged === true || legacy?.status === "unchanged";

    if (unchanged) {
      return localizedTitle
        ? t("summary.activityNotesUnchanged", { title: localizedTitle })
        : t("summary.activityNotesUnchangedNoTitle");
    }
    if (
      (hasDescriptionField &&
        (payload.description === null ||
          (typeof payload.description === "string" &&
            !payload.description.trim()))) ||
      legacy?.status === "cleared"
    ) {
      return localizedTitle
        ? t("summary.activityNotesCleared", { title: localizedTitle })
        : t("summary.activityNotesClearedNoTitle");
    }
    if (hasDescriptionField || legacy?.status === "updated") {
      return localizedTitle
        ? t("summary.activityNotesUpdated", { title: localizedTitle })
        : t("summary.activityNotesUpdatedNoTitle");
    }
  }

  if (result.type === "USER_BODY_METRIC_UPDATE" && payload) {
    const valueKg = payload.valueKg;
    const effectiveDate = readStringField(payload, "effectiveDate");
    if (
      typeof valueKg === "number" &&
      Number.isFinite(valueKg) &&
      effectiveDate
    ) {
      return payload.changed === false
        ? t("summary.userBodyWeightUnchanged", { weightKg: valueKg, effectiveDate })
        : t("summary.userBodyWeightSaved", { weightKg: valueKg, effectiveDate });
    }
  }

  if (result.type === "USER_THRESHOLD_UPDATE" && payload) {
    const rawChanges = Array.isArray(payload.changes) ? payload.changes : null;
    if (rawChanges && rawChanges.length > 0) {
      const formattedChanges = rawChanges
        .map((entry) => {
          const rec = asPayloadRecord(entry);
          const metric = readStringField(rec, "metric");
          const value = rec?.value;
          const unit = readStringField(rec, "unit");
          if (!metric || (typeof value !== "number" && typeof value !== "string")) {
            return null;
          }
          const metricLabel = tMeasures.has(metric as never)
            ? tMeasures(metric as never)
            : metric;
          return `${metricLabel}: ${value}${unit ? ` ${unit}` : ""}`;
        })
        .filter((item): item is string => Boolean(item));
      if (formattedChanges.length > 0) {
        const sport = readStringField(payload, "sport", "sportType")?.toUpperCase();
        const sportLabel =
          sport && sport !== "UNKNOWN" && tSportFamilies.has(sport as never)
            ? tSportFamilies(sport as never)
            : null;
        const effectiveDate = readStringField(payload, "effectiveDate");
        const prefix = sportLabel ? `${sportLabel} · ` : "";
        const suffix = effectiveDate ? ` (${effectiveDate})` : "";
        return `${prefix}${formattedChanges.join(", ")}${suffix}`;
      }
    }
  }

  return result.summary;
}

function asPayloadRecord(payload: unknown): Record<string, unknown> | null {
  return payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
}

function readStringField(
  record: Record<string, unknown> | null,
  ...keys: string[]
): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

export function resolveMutationEntityLink(
  result: Pick<MutationAppliedToolResult, "type" | "payload">,
): { href: string; focusDate?: string; activityHashId?: string } | null {
  const payload = asPayloadRecord(result.payload);
  const hashId = readStringField(payload, "hashId", "activityHashId");

  if (
    hashId &&
    (result.type === "ACTIVITY_META_UPDATE" ||
      result.type === "ACTIVITY_SESSION_RPE" ||
      result.type === "ACTIVITY_LINK" ||
      result.type === "ACTIVITY_UNLINK")
  ) {
    return {
      href: `/activities/${encodeURIComponent(hashId)}`,
      activityHashId: hashId,
    };
  }

  if (result.type === "USER_BODY_METRIC_UPDATE") {
    return { href: "/" };
  }

  if (result.type === "USER_THRESHOLD_UPDATE") {
    return { href: "/account#zones" };
  }

  if (result.type === "COMPETITION_EVENT_MUTATION") {
    const action = readStringField(payload, "action")?.toUpperCase();
    if (action === "DELETE") return null;
    const event = asPayloadRecord(payload?.event);
    const eventId =
      readStringField(event, "id") ?? readStringField(payload, "eventId");
    const startDate =
      readStringField(event, "startDate") ??
      readStringField(payload, "startDate");
    const year =
      startDate && /^\d{4}-/.test(startDate) ? startDate.slice(0, 4) : undefined;
    const params = new URLSearchParams();
    if (eventId) params.set("eventId", eventId);
    if (year) params.set("year", year);
    const query = params.size > 0 ? `?${params.toString()}` : "";
    return { href: `/competitions${query}` };
  }

  if (
    result.type === "PLAN_WORKOUT_ADD" ||
    result.type === "PLAN_WORKOUT_UPDATE" ||
    result.type === "PLAN_WORKOUT_STATUS" ||
    result.type === "PLAN_SHIFT" ||
    result.type === "PLAN_LIFECYCLE"
  ) {
    const rawDate = readStringField(
      payload,
      "scheduledDate",
      "date",
      "startDate",
    )?.slice(0, 10);
    const date = isCalendarDate(rawDate) ? rawDate : undefined;
    const planId = readStringField(payload, "planId");
    if (date || planId) {
      return {
        href: buildCalendarDateHref(date),
        focusDate: date,
      };
    }
  }

  return null;
}
