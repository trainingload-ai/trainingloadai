"use client";

import dynamic from "next/dynamic";
import { memo, useEffect, useMemo, useState } from "react";
import {
  ArrowRight01Icon,
  BookOpen01Icon,
  Brain02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  File02Icon,
  HelpCircleIcon,
  Loading03Icon,
  PauseCircleIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useFormatter, useTranslations } from "next-intl";
import { isCoachPlanGeneration } from "@shared/coach-plan-generation";

const CoachPlanGenerationCard = dynamic(
  () =>
    import("./coach-plan-generation-calendar").then(
      (module) => module.CoachPlanGenerationCard,
    ),
  { ssr: false },
);
import {
  ChainOfThought,
  ChainOfThoughtHeader,
  ChainOfThoughtContent,
  ChainOfThoughtStep,
} from "@/components/ai-elements/chain-of-thought";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  CoachAssistantToolData,
  CoachUiMessage,
} from "@/lib/ai-coach-ui-parts";
import type {
  CoachActivity,
  CoachInteractionSnapshot,
} from "@shared/ai-coach-run-contract";
import { isCoachPublicReasoningSummary } from "@shared/ai-coach-run-contract";
import {
  coachSkillLabelKey,
  coachToolLabelKey,
} from "@shared/ai-coach-activity-catalog";
import {
  CoachMessageProvider,
  useCoachActions,
  useCoachThread,
} from "./coach-chat-provider";
import {
  groupCoachTranscript,
  coachInteractionIndex,
  runSnapshot,
  selectCoachRunDeliveryMessageIndexes,
  coachActivityResults,
  shouldPinFailedActivity,
  type CoachTranscriptGroup,
} from "./coach-run-view-model";
import { COACH_MESSAGE_COMPONENTS } from "./coach-message-renderer";
import { CoachTranscriptMetaRow } from "./coach-transcript-meta-row";
import { CoachV2AssistantCards } from "./coach-assistant-cards";
import { CoachMarkdown } from "./coach-markdown";
import { useCoachTurnRetry } from "./coach-turn-retry-context";
import { CoachStructuredToolSkeleton } from "./coach-structured-card-skeletons";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import { CoachReadToolCard } from "./coach-read-tool-cards";
import { CoachCardDetailsContext } from "./cards/CoachCard";
import { CoachReasoningSummary } from "./coach-reasoning-summary";
import {
  coachPlanTimelineGroups,
  type CoachPlanTimelineGroup,
} from "@shared/coach-plan-timeline";

const icons = {
  analysis: Brain02Icon,
  skill: BookOpen01Icon,
  tool: Wrench01Icon,
  question: HelpCircleIcon,
  narration: CircleIcon,
  artifact: File02Icon,
  recovery: CircleIcon,
};

function ActivityRow({
  activity,
  result,
  messageId,
  details,
  results,
}: {
  activity: CoachActivity;
  result?: CoachAssistantToolData;
  messageId: string;
  details?: CoachActivity[];
  results?: Map<string, CoachAssistantToolData>;
}) {
  const t = useTranslations("AiCoachPage.timeline");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const skillKey = coachSkillLabelKey(activity.skillName);
  const toolKey = coachToolLabelKey(activity.toolName);
  const baseLabel = activity.calendarEdit
    ? t("calendarEditing")
    : activity.planning
      ? `${t(`planStages.${activity.status === "running" && activity.planning.adjusting ? "adjusting" : activity.planning.stage}`)}${activity.planning.currentWeek && activity.planning.totalWeeks ? ` · ${t("planStages.weekProgress", { current: activity.planning.currentWeek, total: activity.planning.totalWeeks })}` : ""}`
      : activity.kind === "skill"
        ? skillKey
          ? `${t("kind.skill")} · ${t(`skills.${skillKey}`)}`
          : t("kind.skill")
        : toolKey
          ? t(`tools.${toolKey}`)
          : t(`kind.${activity.kind}`);
  const input = result?.input as { kind?: string; date?: string } | undefined;
  const date =
    result?.name === "PlanDayView" &&
    input?.kind === "plan_day_view" &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")
      ? input.date
      : undefined;
  const label = date
    ? `${baseLabel} · ${format.dateTime(new Date(`${date}T00:00:00Z`), {
        month: "numeric",
        day: "numeric",
        weekday: "short",
        timeZone: "UTC",
      })}`
    : baseLabel;
  const failed =
    activity.status === "failed" || activity.status === "interrupted";
  const duration =
    activity.startedAt && (activity.endedAt || activity.status === "running")
      ? Math.max(
          0,
          Math.round(
            ((activity.endedAt ? Date.parse(activity.endedAt) : Date.now()) -
              Date.parse(activity.startedAt)) /
              1000,
          ),
        )
      : null;
  const expandable = Boolean(result || details?.length);
  const rowLabel = (
    <span className="grid min-h-6 w-full grid-cols-[minmax(0,1fr)_3.25rem_2.75rem] items-center gap-x-2 leading-6">
      <span className="flex min-w-0 items-center gap-1">
        <span
          className={cn(
            "truncate text-body leading-6",
            failed
              ? "font-medium text-destructive"
              : activity.status === "running"
                ? "font-medium text-foreground"
                : "font-normal text-foreground/85",
          )}
        >
          {label}
        </span>
        {expandable ? (
          <HugeIcon
            icon={ArrowRight01Icon}
            aria-hidden
            className={cn(
              "size-3 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-90",
            )}
          />
        ) : null}
      </span>
      <span
        className={cn(
          "truncate text-right text-caption font-normal leading-6",
          failed
            ? "text-destructive"
            : activity.status === "running"
              ? "text-foreground"
              : "text-muted-foreground",
        )}
      >
        {t(`activity.${activity.status}`)}
      </span>
      <span className="truncate text-right text-caption font-normal leading-6 tabular-nums text-muted-foreground">
        {duration !== null ? t("seconds", { count: duration }) : ""}
      </span>
    </span>
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <ChainOfThoughtStep
        data-activity-id={activity.activityId}
        icon={
          failed || activity.status === "cancelled"
            ? CancelCircleIcon
            : activity.status === "running"
              ? Loading03Icon
              : icons[activity.kind]
        }
        status={
          activity.status === "running"
            ? "active"
            : activity.status === "queued"
              ? "pending"
              : "complete"
        }
        className={cn(
          "motion-reduce:animate-none",
          failed && "text-destructive",
        )}
        description={
          activity.summary === "late_outcome" ? t("lateOutcome") : undefined
        }
        label={
          expandable ? (
            <CollapsibleTrigger className="flex min-h-6 w-full items-center rounded-xs text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {rowLabel}
            </CollapsibleTrigger>
          ) : (
            rowLabel
          )
        }
      >
        {details?.length ? (
          <CollapsibleContent className="space-y-1 pl-2 pt-1">
            {details
              .filter((item) => item.display !== "hidden")
              .map((item) =>
                isCoachPublicReasoningSummary(item.publicSummary) ? (
                  <CoachReasoningSummary
                    key={item.activityId}
                    activity={item}
                    runActive={activity.status === "running"}
                  />
                ) : (
                  <ActivityRow
                    key={item.activityId}
                    activity={{ ...item, planning: undefined }}
                    messageId={messageId}
                    result={results?.get(item.activityId)}
                  />
                ),
              )}
          </CollapsibleContent>
        ) : result ? (
          <CollapsibleContent
            className="pt-2"
            data-activity-result={result.toolCallId}
          >
            <CoachCardDetailsContext.Provider value={true}>
              <CoachReadToolCard
                name={result.name}
                input={result.input}
                chartRef={{ messageId, deliveryId: result.toolCallId }}
              />
            </CoachCardDetailsContext.Provider>
          </CollapsibleContent>
        ) : null}
        {activity.status === "running" && activity.toolName ? (
          <CoachStructuredToolSkeleton toolName={activity.toolName} />
        ) : null}
      </ChainOfThoughtStep>
    </Collapsible>
  );
}

const RunTimeline = memo(function RunTimeline({
  group,
  interactions,
  latestAttempt,
}: {
  group: CoachTranscriptGroup;
  interactions: ReadonlyMap<string, CoachInteractionSnapshot>;
  latestAttempt: boolean;
}) {
  const t = useTranslations("AiCoachPage.timeline");
  const last = group.messages.at(-1)!;
  const run = runSnapshot(last);
  const actions = useCoachActions();
  const retryControls = useCoachTurnRetry();
  const busy = useCoachThread((state) => state.isRunning);
  const [userOpen, setUserOpen] = useState<boolean>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (run?.status !== "running") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [run?.status]);
  if (!run) return null;
  const answered =
    run.status === "awaiting_input" &&
    run.pendingInteractionId &&
    interactions.get(run.pendingInteractionId)?.status !== "pending";
  const displayStatus = answered ? "completed" : run.status;
  const hasCancelledQuestion =
    displayStatus === "cancelled" &&
    group.messages.some((message) =>
      message.parts.some(
        (part) =>
          part.type === "data-coach-tool" &&
          part.data.name === "AskUserQuestion",
      ),
    );
  const open =
    userOpen ??
    (displayStatus === "running" ||
      displayStatus === "awaiting_input" ||
      hasCancelledQuestion ||
      (displayStatus === "cancelled" && run.cancelReason === "facts_changed"));
  const cancelReasonText =
    run.cancelReason === "facts_changed"
      ? t("questionCancelledFactsChanged")
      : run.cancelReason === "user_cancelled"
        ? t("questionCancelledByUser")
        : t("questionInactive");
  const duration =
    run.status === "running"
      ? run.previousExecutionMs + Math.max(0, now - Date.parse(run.startedAt))
      : run.executionMs;
  const nodes: React.ReactNode[] = [];
  const pinned: React.ReactNode[] = [];
  for (const message of group.messages) {
    const results = coachActivityResults(message);
    const messageRun = runSnapshot(message);
    const messageStatus =
      messageRun?.status === "awaiting_input" &&
      messageRun.pendingInteractionId &&
      interactions.get(messageRun.pendingInteractionId)?.status !== "pending"
        ? "completed"
        : (messageRun?.status ?? run.status);
    const planGroups = coachPlanTimelineGroups(
      message.parts.flatMap((part) =>
        part.type === "data-coach-activity" ? [part.data] : [],
      ),
      messageStatus,
    );
    const calendarEditing = message.parts.some(
      (p) => p.type === "data-coach-activity" && p.data.calendarEdit,
    );
    const planned = planGroups
      ? new Map<string, CoachPlanTimelineGroup>(
          planGroups.map((item) => [item.activity.activityId, item]),
        )
      : null;
    let textOrdinal = 0;
    const segments = new Map(
      message.parts.flatMap((part) =>
        part.type === "data-coach-text-segment"
          ? [[part.data.textOrdinal, part.data] as const]
          : [],
      ),
    );
    for (const part of message.parts) {
      if (
        part.type === "data-coach-activity" &&
        part.data.kind !== "question" &&
        part.data.kind !== "artifact"
      ) {
        if (
          calendarEditing &&
          (part.data.kind === "analysis" ||
            (part.data.toolName === "plan.calendar_edit" &&
              !part.data.calendarEdit))
        )
          continue;
        const projection = planned?.get(part.data.activityId);
        if (planned && !projection) continue;
        const activity = projection?.activity ?? part.data;
        if (activity.display === "hidden") continue;
        const node =
          !projection &&
          activity.kind === "analysis" &&
          isCoachPublicReasoningSummary(activity.publicSummary) ? (
            <CoachReasoningSummary
              key={part.data.activityId}
              activity={activity}
              runActive={runSnapshot(message)?.status === "running"}
            />
          ) : (
            <ActivityRow
              key={part.data.activityId}
              activity={
                planned ? activity : { ...activity, planning: undefined }
              }
              messageId={message.id}
              result={results.get(part.data.activityId)}
              details={projection?.details}
              results={results}
            />
          );
        nodes.push(node);
        if (
          shouldPinFailedActivity({
            open,
            runStatus: displayStatus,
            activityStatus: activity.status,
          })
        )
          pinned.push(node);
      } else if (part.type === "text") {
        if (segments.get(textOrdinal++)?.placement !== "activity") continue;
        nodes.push(
          <div
            key={`${message.id}:text:${textOrdinal}`}
            className="pl-6 text-sm text-muted-foreground"
          >
            <CoachMarkdown>{part.text}</CoachMarkdown>
          </div>,
        );
      } else if (
        part.type === "data-coach-tool" &&
        part.data.name === "AskUserQuestion"
      ) {
        const interaction = [...interactions.values()].find(
          (item) =>
            item.questionMessageId === message.id &&
            item.questionToolCallId === part.data.toolCallId,
        );
        const awaiting = runSnapshot(message)?.status === "awaiting_input";
        const card = (
          <CoachMessageProvider
            key={`${message.id}:${part.data.toolCallId}`}
            id={message.id}
          >
            {interaction?.status === "cancelled" ||
            (interaction?.status === "pending" && !awaiting) ? (
              <p className="mb-2 text-xs text-muted-foreground">
                {cancelReasonText}
              </p>
            ) : null}
            <CoachV2AssistantCards
              questionDisabled={!awaiting}
              toolsOverride={[part.data]}
            />
          </CoachMessageProvider>
        );
        if (interaction?.status === "pending" && awaiting) pinned.push(card);
        else nodes.push(card);
      }
    }
  }
  const hasErrorCard = last.parts.some(
    (part) => part.type === "data-coach-turn-error",
  );
  const hasAnswerText = group.messages.some((message) => {
    const segments = new Map(
      message.parts.flatMap((part) =>
        part.type === "data-coach-text-segment"
          ? [[part.data.textOrdinal, part.data] as const]
          : [],
      ),
    );
    let ordinal = 0;
    return message.parts.some((part) => {
      if (part.type !== "text") return false;
      const segment = segments.get(ordinal++);
      if (segment && segment.placement !== "answer") return false;
      return part.text.trim().length > 0;
    });
  });
  const showEmptyInterruptedRecoveryCard =
    !hasErrorCard && !hasAnswerText && run.status === "interrupted";
  const generation = group.messages
    .flatMap((message) =>
      message.parts.flatMap((part) =>
        part.type === "data-coach-plan-generation" &&
        isCoachPlanGeneration(part.data)
          ? [part.data]
          : [],
      ),
    )
    .at(-1);
  const deliveredPlan = group.messages.some((message) =>
    message.parts.some(
      (part) =>
        part.type === "data-coach-tool" &&
        part.data.name === "PresentCoachPlanDraft",
    ),
  );
  return (
    <section className="min-w-0 space-y-3" data-run-id={run.runId}>
      {group.resumed ? (
        <p className="text-xs text-muted-foreground">{t("resumed")}</p>
      ) : null}
      {generation && !deliveredPlan ? (
        <CoachPlanGenerationCard
          generation={generation}
          status={displayStatus}
          runId={run.runId}
        />
      ) : null}
      <ChainOfThought
        open={open}
        onOpenChange={setUserOpen}
        className="space-y-2"
      >
        <ChainOfThoughtHeader
          icon={
            displayStatus === "running"
              ? Loading03Icon
              : displayStatus === "awaiting_input"
                ? HelpCircleIcon
                : displayStatus === "completed"
                  ? CheckmarkCircle02Icon
                  : displayStatus === "failed"
                    ? CancelCircleIcon
                    : PauseCircleIcon
          }
          aria-label={`${t(`run.${displayStatus}`)} · ${t("seconds", { count: Math.floor(duration / 1000) })}`}
          className={cn(
            "w-auto gap-2 rounded-sm py-1 pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            displayStatus === "running" &&
              "[&>svg:first-child]:animate-spin motion-reduce:[&>svg:first-child]:animate-none",
          )}
        >
          <span role="status">{t(`run.${displayStatus}`)}</span>
          <span className="ml-2 tabular-nums">
            {t("seconds", { count: Math.floor(duration / 1000) })}
          </span>
        </ChainOfThoughtHeader>
        <ChainOfThoughtContent className="mt-1 space-y-1">
          {nodes}
        </ChainOfThoughtContent>
      </ChainOfThought>
      {pinned}
      {run.retryBlocked &&
      ["failed", "interrupted", "cancelled"].includes(run.status) ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("retryBlocked")}
        </p>
      ) : null}
      {showEmptyInterruptedRecoveryCard ? (
        <div data-coach-interrupted-recovery-card="">
          <CoachTranscriptMetaRow
            item={{
              id: `${last.id}:interrupted`,
              type: "turn_failed",
              reason: "disconnect",
              message: t("interruptedRecoveryBody"),
              retryable: latestAttempt && !run.retryBlocked,
            }}
            title={t("interruptedRecoveryTitle")}
            retryLabel={t("continueGenerating")}
            onRetry={
              latestAttempt && !run.retryBlocked
                ? () => {
                    retryControls?.prepareRetry();
                    void actions.retry(last.id);
                  }
                : undefined
            }
            retryDisabled={busy}
          />
        </div>
      ) : null}
      {!hasErrorCard &&
      !showEmptyInterruptedRecoveryCard &&
      latestAttempt &&
      ["failed", "interrupted", "cancelled"].includes(run.status) &&
      !run.retryBlocked ? (
        <div className="flex flex-wrap items-center gap-2">
          {run.status === "cancelled" && !hasCancelledQuestion ? (
            <p role="status" className="text-xs text-muted-foreground">
              {cancelReasonText}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              retryControls?.prepareRetry();
              void actions.retry(last.id);
            }}
          >
            {run.status === "cancelled" ? t("regenerate") : t("retry")}
          </Button>
        </div>
      ) : null}
      {(() => {
        const seenMessageIds = new Map<string, number>();
        const visibleIndexes = selectCoachRunDeliveryMessageIndexes(
          group.messages,
        );
        return group.messages.map((message, index) => {
          if (!visibleIndexes.has(index)) {
            return null;
          }
          const count = seenMessageIds.get(message.id) ?? 0;
          seenMessageIds.set(message.id, count + 1);
          const key = count === 0 ? message.id : `${message.id}#${count}`;
          return (
            <CoachMessageProvider key={key} id={message.id}>
              <COACH_MESSAGE_COMPONENTS.AssistantMessage
                showTurnError={latestAttempt && message.id === last.id}
                showInterruptedRecovery={false}
              />
            </CoachMessageProvider>
          );
        });
      })()}
    </section>
  );
}, (prev, next) =>
  prev.group.key === next.group.key &&
  prev.group.runId === next.group.runId &&
  prev.latestAttempt === next.latestAttempt &&
  sameGroupMessages(prev.group.messages, next.group.messages) &&
  sameInteractionIndex(prev.interactions, next.interactions),
);

function sameGroupMessages(
  prev: readonly CoachUiMessage[],
  next: readonly CoachUiMessage[],
) {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}

function sameInteractionIndex(
  prev: ReadonlyMap<string, CoachInteractionSnapshot>,
  next: ReadonlyMap<string, CoachInteractionSnapshot>,
) {
  if (prev.size !== next.size) return false;
  for (const [id, snapshot] of next) {
    const existing = prev.get(id);
    if (
      !existing ||
      existing.status !== snapshot.status ||
      existing.revision !== snapshot.revision
    ) {
      return false;
    }
  }
  return true;
}

export function CoachMessageList() {
  const views = useCoachThread((state) => state.messages);
  const messages = useMemo(() => views.map((view) => view.ui), [views]);
  const groups = useMemo(() => groupCoachTranscript(messages), [messages]);
  const interactions = useMemo(
    () => coachInteractionIndex(messages),
    [messages],
  );
  const latestMessageIdByRun = useMemo(() => {
    const map = new Map<string, string>();
    for (const message of messages) {
      const runId = runSnapshot(message)?.runId;
      if (runId) map.set(runId, message.id);
    }
    return map;
  }, [messages]);

  const seenGroupKeys = new Map<string, number>();
  return groups.map((group) => {
    const count = seenGroupKeys.get(group.key) ?? 0;
    seenGroupKeys.set(group.key, count + 1);
    const renderKey = count === 0 ? group.key : `${group.key}#${count}`;
    return group.runId ? (
      <RunTimeline
        key={renderKey}
        group={group}
        interactions={interactions}
        latestAttempt={
          latestMessageIdByRun.get(group.runId) === group.messages.at(-1)?.id
        }
      />
    ) : (
      <CoachMessageProvider key={renderKey} id={group.key}>
        {group.messages[0].role === "user" ? (
          <COACH_MESSAGE_COMPONENTS.UserMessage />
        ) : (
          <COACH_MESSAGE_COMPONENTS.AssistantMessage />
        )}
      </CoachMessageProvider>
    );
  });
}
