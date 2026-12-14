import { calendarWorkingDraftListQueryOptions } from "../calendar/components/use-calendar-working-draft";
import {
  isCoachPlanGeneration,
  type CoachPlanGeneration,
} from "@shared/coach-plan-generation";
import type { CoachRunStatus } from "@shared/ai-coach-run-contract";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  readCoachPlanCalendar,
  type CoachPlanCalendar,
} from "@shared/ai-coach-schema";
import { isCalendarDate } from "@shared/plan-calendar";
import {
  type PlanCalendarMovePreview,
  type PlanProposalPresentation,
} from "@shared/plan-proposal";
import {
  safeParseCoachPlanDraftToolUseInput,
  type CoachPlanDraft,
} from "@/lib/coach-plan-draft";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { useCoachThread, type CoachMessageView } from "./coach-chat-provider";
import { readCoachTurnError } from "./coach-turn-error-model";
import { normalizeCoachRenderableToolName } from "./coach-conversation-items";
import type { CalendarEditDraft } from "../calendar/components/calendar-edit-draft";

export type CoachScheduleArtifact = {
  kind: "schedule-calendar";
  id: string;
  state: string;
  assistantId: string;
  adjustmentId: string;
  planId: string;
  presentation: PlanProposalPresentation;
};

export type CoachPlanDraftArtifact = {
  kind: "plan-draft-calendar";
  id: string;
  draft: CoachPlanDraft;
  runId?: string;
};

export type CoachPlanGenerationArtifact = {
  kind: "plan-generation-calendar";
  id: string;
  generation: CoachPlanGeneration;
  status: CoachRunStatus;
  attemptId: string;
};

export type CoachCalendarAdjustmentArtifact = {
  kind: "calendar-adjustment";
  id: string;
  planId: string;
  initialDate: string;
  presentation: PlanProposalPresentation;
  confirmationId: string;
};

export type CoachCalendarArtifact =
  | CoachScheduleArtifact
  | CoachPlanDraftArtifact
  | CoachPlanGenerationArtifact
  | CoachCalendarAdjustmentArtifact
  | CoachPublishedCalendarArtifact;

export type CoachPublishedCalendarArtifact = CoachPlanCalendar & {
  kind: "published-calendar";
  id: string;
  workingDraft?: boolean;
  editRunId?: string;
  explicitOpen?: boolean;
  isRunning?: boolean;
};

export function calendarAdjustmentArtifact(
  preview: PlanCalendarMovePreview | undefined,
): CoachCalendarAdjustmentArtifact | null {
  if (
    !preview?.planId ||
    !preview.confirmationId ||
    preview.state === "CANCELLED" ||
    preview.state === "APPLIED"
  )
    return null;
  return {
    kind: "calendar-adjustment",
    id: preview.previewId,
    planId: preview.planId,
    initialDate: preview.impact.to,
    presentation: preview.presentation,
    confirmationId: preview.confirmationId,
  };
}

export const isReviewableSchedule = (state: string) =>
  ["PROPOSED", "DRAFT", "PENDING", "APPROVED"].includes(state);

const artifactCache = new WeakMap<CoachUiMessage, CoachCalendarArtifact[]>();

function readCoachCalendarArtifacts(
  message: CoachMessageView,
): CoachCalendarArtifact[] {
  if (message.role !== "assistant") return [];
  const cached = artifactCache.get(message.ui);
  if (cached) return cached;
  const artifacts: CoachCalendarArtifact[] = [];
  const turnFailed = Boolean(readCoachTurnError(message.content));
  const run = message.ui.parts.find(
    (part) => part.type === "data-coach-run",
  )?.data;
  const generation = message.ui.parts
    .flatMap((part) =>
      part.type === "data-coach-plan-generation" &&
      isCoachPlanGeneration(part.data)
        ? [part.data]
        : [],
    )
    .at(-1);
  if (run && generation)
    artifacts.push({
      kind: "plan-generation-calendar",
      id: run.runId,
      generation,
      status: run.status,
      attemptId: run.attemptId,
    });
  for (const part of message.ui.parts) {
    if (part.type === "data-coach-activity" && part.data.calendarEdit) {
      artifacts.push({
        ...part.data.calendarEdit,
        kind: "published-calendar",
        id: `${message.id}:working:${part.data.calendarEdit.planId}`,
        workingDraft: true,
        editRunId: part.data.runId,
      });
    }
    if (part.type !== "data-coach-tool") continue;
    if (part.data.name === "PlanCalendarView") {
      if (turnFailed) continue;
      const view = readCoachPlanCalendar(part.data.input);
      if (view)
        artifacts.push({
          ...view,
          kind: "published-calendar",
          id: `${message.id}:tool:${part.data.toolCallId}`,
          explicitOpen: true,
          isRunning: message.status?.type === "running",
        });
      continue;
    }
    const name = normalizeCoachRenderableToolName(part.data.name);
    if (name === "PresentCoachPlanDraft") {
      const draft = safeParseCoachPlanDraftToolUseInput(part.data.input);
      if (draft?.workouts.length)
        artifacts.push({
          kind: "plan-draft-calendar",
          id: `${message.id}:tool:${part.data.toolCallId}`,
          draft,
          runId: run?.runId,
        });
    }
    if (name !== "CoachDecisionDraft") continue;
    const result = part.data.input as {
      decisionId?: string;
      decisionType?: string;
      state?: string;
      payload?: {
        planId?: string;
        calendarAdjustmentId?: string;
        presentation?: PlanProposalPresentation;
      };
    } | null;
    const presentation = result?.payload?.presentation;
    const targetPlan = result?.payload?.planId;
    if (
      result?.decisionType === "PLAN_SCHEDULE" &&
      targetPlan &&
      result.decisionId &&
      result.state &&
      presentation?.mode === "SCHEDULE" &&
      Array.isArray(presentation.rows) &&
      presentation.rows.some(
        (row) => row.changeKind && row.changeKind !== "PRESERVED",
      )
    ) {
      artifacts.push({
        kind: "schedule-calendar",
        id: result.decisionId,
        state: result.state,
        presentation,
        assistantId: message.id,
        adjustmentId: result.payload?.calendarAdjustmentId ?? result.decisionId,
        planId: targetPlan,
      });
    }
  }
  artifactCache.set(message.ui, artifacts);
  return artifacts;
}

const publishedCalendarCache = new WeakMap<
  CoachUiMessage,
  CoachPublishedCalendarArtifact[]
>();
export function readCoachPublishedCalendars(message: CoachMessageView) {
  const cached = publishedCalendarCache.get(message.ui);
  if (cached) return cached;
  const all = readCoachCalendarArtifacts(message).filter(
    (artifact): artifact is CoachPublishedCalendarArtifact =>
      artifact.kind === "published-calendar",
  );
  const explicitPlans = new Set(
    all
      .filter((artifact) => artifact.explicitOpen)
      .map((artifact) => artifact.planId),
  );
  const calendars = all
    .filter(
      (artifact, index, list) =>
        list.findLastIndex((other) => other.planId === artifact.planId) ===
        index,
    )
    .map((artifact) =>
      explicitPlans.has(artifact.planId) && !artifact.explicitOpen
        ? { ...artifact, explicitOpen: true }
        : artifact,
    );
  publishedCalendarCache.set(message.ui, calendars);
  return calendars;
}
export function readCoachPublishedCalendar(message: CoachMessageView) {
  return readCoachPublishedCalendars(message).at(-1);
}

export function latestPublishedCalendarId(
  messages: readonly CoachMessageView[],
  planId?: string,
) {
  if (!planId) return undefined;
  for (let index = messages.length - 1; index >= 0; index--) {
    const calendar = readCoachPublishedCalendars(messages[index]).findLast(
      (calendar) => calendar.planId === planId,
    );
    if (calendar) return calendar.id;
  }
  return undefined;
}

export function useCoachCalendarArtifacts(planId?: string) {
  const messages = useCoachThread((state) => state.messages);
  const { data: working = [] } = useQuery(calendarWorkingDraftListQueryOptions());
  return useMemo(
    () =>
      [
        ...working.slice().reverse().map((d) => ({
          kind: "published-calendar" as const,
          id: `working:${d.planId}`,
          planId: d.planId,
          title: d.title,
          initialDate: d.updatedAt.slice(0, 10),
          workingDraft: true,
        })),
        ...messages
          .flatMap(readCoachCalendarArtifacts)
          .map((a) =>
            a.kind === "published-calendar" &&
            working.some((d) => d.planId === a.planId)
              ? { ...a, workingDraft: true }
              : a,
          ),
      ]
        .filter(
          (artifact, index, all) =>
            all.findLastIndex(
              (a) => calendarArtifactKey(a) === calendarArtifactKey(artifact),
            ) === index,
        )
        .filter(
          (artifact, _, all) =>
            artifact.kind !== "plan-generation-calendar" ||
            !all.some(
              (other) =>
                other.kind === "plan-draft-calendar" &&
                other.runId === artifact.id,
            ),
        )
        .filter(
          (artifact) =>
            !planId ||
            artifact.kind !== "schedule-calendar" ||
            artifact.planId === planId,
        ),
    [messages, planId, working],
  );
}

export const calendarDraftKey = (artifact: CoachCalendarArtifact) =>
  artifact.kind === "schedule-calendar"
    ? artifact.adjustmentId
    : artifact.kind === "published-calendar"
      ? artifact.planId
      : artifact.id;

export const calendarArtifactKey = (artifact: CoachCalendarArtifact) =>
  `${artifact.kind}:${calendarDraftKey(artifact)}`;

export function useCoachCalendarTabs(
  artifacts: CoachCalendarArtifact[],
  excludedIds: readonly string[] = [],
  options?: { autoOpen?: boolean },
) {
  const autoOpen = options?.autoOpen ?? true;
  const [ids, setIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [focusDates, setFocusDates] = useState<
    Record<string, { date: string; seq: number }>
  >({});
  const queryClient = useQueryClient();
  const draftKey = ["coach-calendar-drafts"] as const;
  const { data: drafts } = useQuery<Record<string, CalendarEditDraft>>({
    queryKey: draftKey,
    queryFn: async () => ({}),
    initialData: {},
    enabled: false,
  });
  const [mobileView, setMobileView] = useState<"conversation" | "preview">(
    "conversation",
  );
  const autoOpened = useRef<Set<string> | null>(null);
  if (autoOpened.current === null) {
    const initialSeen = new Set<string>();
    for (const artifact of artifacts) {
      if (
        artifact.kind === "published-calendar" &&
        artifact.explicitOpen &&
        !artifact.isRunning
      ) {
        initialSeen.add(`${calendarArtifactKey(artifact)}:${artifact.id}`);
      }
    }
    autoOpened.current = initialSeen;
  }
  const openers = useRef(new Map<string, HTMLElement>());
  const conversationRef = useRef<HTMLDivElement>(null);
  const available = new Map(
    artifacts
      .filter(
        (artifact) =>
          artifact.kind !== "schedule-calendar" ||
          (isReviewableSchedule(artifact.state) &&
            !excludedIds.includes(artifact.id)),
      )
      .map((artifact) => [calendarArtifactKey(artifact), artifact]),
  );
  const latest = artifacts.at(-1);
  const latestKey = latest && calendarArtifactKey(latest);
  const autoKey =
    (latest?.kind !== "published-calendar" ||
      latest.explicitOpen ||
      (latest.workingDraft && !latest.id.startsWith("working:"))) &&
    latestKey &&
    available.has(latestKey)
      ? latestKey
      : null;
  const autoToken =
    latest?.kind === "plan-generation-calendar" && autoKey
      ? `${autoKey}:${latest.attemptId}`
      : latest?.kind === "published-calendar" && autoKey
        ? `${autoKey}:${latest.editRunId ?? latest.id}`
        : autoKey;
  const open = useCallback((key: string) => {
    setIds((current) => (current.includes(key) ? current : [...current, key]));
    setSelection(key);
    setVisible(true);
  }, []);
  useEffect(() => {
    if (!autoOpen || !autoKey || !autoToken || autoOpened.current?.has(autoToken))
      return;
    autoOpened.current?.add(autoToken);
    open(autoKey);
  }, [autoKey, autoOpen, autoToken, open]);
  const openTab = (id: string) => {
    const trigger = document.activeElement;
    if (trigger instanceof HTMLElement && trigger !== document.body)
      openers.current.set(id, trigger);
    open(id);
    setMobileView("preview");
  };
  const openFromCard = (
    kind: CoachCalendarArtifact["kind"],
    id: string,
    options?: { initialDate?: string; planId?: string },
  ) => {
    let requested =
      artifacts.find(
        (artifact) => artifact.kind === kind && artifact.id === id,
      ) ??
      artifacts.find((artifact) => calendarArtifactKey(artifact) === id);
    if (!requested && kind === "published-calendar") {
      if (options?.planId) {
        requested = artifacts.find(
          (artifact) =>
            artifact.kind === "published-calendar" &&
            artifact.planId === options.planId,
        );
      } else {
        requested =
          artifacts.find(
            (artifact) =>
              artifact.kind === "published-calendar" &&
              artifact.planId === id,
          ) ??
          artifacts.findLast(
            (artifact) => artifact.kind === "published-calendar",
          );
      }
    }
    if (!requested) return;
    const key = calendarArtifactKey(requested);
    if (!available.has(key)) return;
    const rawDate =
      options?.initialDate ??
      (requested.kind === "published-calendar" ||
      requested.kind === "calendar-adjustment"
        ? requested.initialDate
        : undefined);
    const normalizedDate =
      typeof rawDate === "string" ? rawDate.trim().slice(0, 10) : undefined;
    const targetDate = isCalendarDate(normalizedDate)
      ? normalizedDate
      : undefined;
    if (targetDate) {
      setFocusDates((current) => ({
        ...current,
        [key]: { date: targetDate, seq: (current[key]?.seq ?? 0) + 1 },
      }));
    }
    openTab(key);
  };
  const close = () => {
    if (autoToken) autoOpened.current?.add(autoToken);
    openers.current.clear();
    setIds([]);
    setSelection(null);
    setVisible(false);
    setMobileView("conversation");
  };
  const closeTab = (id: string, nextId: string | null) => {
    autoOpened.current?.add(id === autoKey && autoToken ? autoToken : id);
    const opener = openers.current.get(id);
    openers.current.delete(id);
    setIds((current) => current.filter((item) => item !== id));
    setSelection(nextId);
    if (nextId) return;
    close();
    requestAnimationFrame(() => {
      const conversation = conversationRef.current;
      const target =
        opener?.isConnected && opener.getClientRects().length
          ? opener
          : (conversation?.querySelector<HTMLElement>("textarea") ??
            conversation);
      target?.focus({ preventScroll: true });
    });
  };
  const tabs = ids.flatMap((id) => {
    const artifact = available.get(id);
    return artifact ? [artifact] : [];
  });
  const active = (selection && available.get(selection)) || tabs.at(-1) || null;
  const updateDraft = (
    id: string,
    update: (draft: CalendarEditDraft | null) => CalendarEditDraft | null,
  ) =>
    queryClient.setQueryData<Record<string, CalendarEditDraft>>(
      draftKey,
      (current = {}) => {
        const next = update(current[id] ?? null);
        if (next === current[id]) return current;
        const drafts = { ...current };
        if (next) drafts[id] = next;
        else delete drafts[id];
        return drafts;
      },
    );
  return {
    tabs,
    active,
    visible,
    mobileView,
    setMobileView,
    openFromCard,
    openTab,
    openedIds: ids,
    selection,
    conversationRef,
    close,
    closeTab,
    setSelection,
    focusDates,
    drafts,
    updateDraft,
    isEditingAdjustment: (id: string) => {
      const artifact = artifacts.find((item) => item.id === id);
      return Boolean(drafts[artifact ? calendarDraftKey(artifact) : id]);
    },
  };
}
