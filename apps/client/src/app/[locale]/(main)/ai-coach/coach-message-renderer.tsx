"use client";

import dynamic from "next/dynamic";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  useCoachActions,
  useCoachMessage,
  useCoachThread,
  type CoachMessageView,
} from "./coach-chat-provider";
import {
  Copy01Icon,
  Loading03Icon,
  RefreshIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import ErrorBoundary from "@/components/ui/ErrorBoundary";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { CoachAssistantToolData } from "@/lib/ai-coach-ui-parts";
import { isCoachRunMetadata } from "@shared/ai-coach-run-contract";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import {
  CoachConversationVariantContext,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import { readCoachPublishedCalendars } from "./coach-calendar-artifact";
import { CoachMarkdown } from "./coach-markdown";
import {
  readCoachProgressSnapshot,
  resolveCoachProgressMessageKey,
} from "./coach-progress-model";
import { normalizeCoachRenderableToolName } from "./coach-conversation-items";
import { useSmoothStreamingText } from "./use-smooth-streaming-text";
import { shouldShowTrailingCoachWaiting } from "./coach-streaming-content";
import { useCoachThinkingEnabled } from "./coach-thinking-context";
import { CoachV2AssistantCards } from "./coach-assistant-cards";
import {
  isCoachTurnErrorEchoText,
  readCoachTurnError,
} from "./coach-turn-error-model";
import { CoachTurnErrorCard } from "./coach-turn-error-card";
import { CoachTranscriptMetaRow } from "./coach-transcript-meta-row";
import { coachActivityResults, runSnapshot } from "./coach-run-view-model";
import { useCoachTurnRetry } from "./coach-turn-retry-context";
import {
  calendarSaveFromMessage,
  CoachCalendarSaveMessage,
} from "./coach-calendar-save-message";

const CoachPublishedCalendarCard = dynamic(
  () =>
    import("./coach-published-calendar-card").then(
      (module) => module.CoachPublishedCalendarCard,
    ),
  { ssr: false },
);

function isOnlyStreamingPunctuation(text: string) {
  const compact = text.trim();
  return compact.length > 0 && /^[\s:：,，.。!！?？、;-]*$/.test(compact);
}

function AssistantMessageWaiting() {
  const t = useTranslations("AiCoachPage");
  const thinkingEnabled = useCoachThinkingEnabled();
  const progressMessageKey = useCoachMessage((state) =>
    resolveCoachProgressMessageKey(readCoachProgressSnapshot(state.content)),
  );
  const waitingLabel = thinkingEnabled
    ? t("rendering.thinking")
    : t(progressMessageKey);
  return (
    <div className="inline-flex items-center gap-2 py-1 text-sm text-muted-foreground">
      <HugeIcon icon={Loading03Icon} className="h-4 w-4 animate-spin" />
      <span>{waitingLabel}</span>
    </div>
  );
}

function AssistantMessageTextBlock({
  id,
  isStreaming,
  text,
}: {
  id: string;
  isStreaming: boolean;
  text: string;
}) {
  const rendered = useSmoothStreamingText(text, isStreaming, id);
  if (!rendered.text.trim()) return null;
  if (rendered.isRendering && isOnlyStreamingPunctuation(rendered.text)) {
    return <AssistantMessageWaiting />;
  }
  return (
    <CoachMarkdown streaming={rendered.isRendering}>
      {rendered.text}
    </CoachMarkdown>
  );
}

type OrderedAssistantContent =
  | { kind: "text"; id: string; text: string }
  | { kind: "tools"; id: string; tools: CoachAssistantToolData[] };

type OrderedAssistantContentResult = {
  content: OrderedAssistantContent[];
  messageId: string;
  status: CoachMessageView["status"];
  turnError: ReturnType<typeof readCoachTurnError>;
};

const orderedAssistantContentCache = new WeakMap<
  CoachMessageView,
  OrderedAssistantContentResult
>();

function deriveOrderedAssistantContent(
  message: CoachMessageView,
): OrderedAssistantContentResult {
  const cached = orderedAssistantContentCache.get(message);
  if (cached) return cached;

  const content: OrderedAssistantContent[] = [];
  let textOrdinal = 0;
  const hasRun = message.ui.parts.some(
    (part) => part.type === "data-coach-run",
  );
  const ownedResults = new Set(
    [...coachActivityResults(message.ui).values()].map(
      (tool) => tool.toolCallId,
    ),
  );
  const activityText = new Set(
    message.ui.parts.flatMap((part) =>
      part.type === "data-coach-text-segment" &&
      part.data.placement !== "answer"
        ? [part.data.textOrdinal]
        : [],
    ),
  );
  const turnError = readCoachTurnError(message.content);
  for (const part of message.content) {
    if (part.type === "text") {
      const ordinal = textOrdinal++;
      if (activityText.has(ordinal)) continue;
      if (isCoachTurnErrorEchoText(part.text, turnError)) continue;
      if (!part.text.trim()) continue;
      content.push({
        kind: "text",
        // Text parts are append-only during a response, while tool parts can
        // appear between them. An ordinal scoped only to text keeps the
        // component (and its typewriter buffer) mounted when that happens.
        id: `${message.id}:text:${ordinal}`,
        text: part.text,
      });
      continue;
    }
    if (part.type !== "data" || part.name !== "coach-tool") continue;
    const data = part.data as CoachAssistantToolData;
    const name = normalizeCoachRenderableToolName(data?.name);
    if (!name || !data?.toolCallId) continue;
    if (hasRun && name === "AskUserQuestion") continue;
    if (ownedResults.has(data.toolCallId)) continue;
    const tool: CoachAssistantToolData = { ...data, name };
    const last = content.at(-1);
    if (last?.kind === "tools") {
      last.tools.push(tool);
    } else {
      content.push({
        kind: "tools",
        id: `${message.id}:tool:${data.toolCallId}`,
        tools: [tool],
      });
    }
  }

  const result: OrderedAssistantContentResult = {
    content,
    messageId: message.id,
    status: message.status,
    turnError,
  };
  orderedAssistantContentCache.set(message, result);
  return result;
}

function useOrderedAssistantContent() {
  return useCoachMessage(deriveOrderedAssistantContent);
}

function UserMessageText() {
  const content = useCoachMessage((state) => state.content);
  const text = content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("");

  return (
    <div className="whitespace-pre-wrap break-words leading-6">
      {text || "…"}
    </div>
  );
}

function CoachUserMessage() {
  const saved = useCoachMessage(calendarSaveFromMessage);
  if (saved)
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%]">
          <CoachCalendarSaveMessage saved={saved} />
        </div>
      </div>
    );
  return (
    <div className="group flex justify-end gap-3 [contain-intrinsic-size:auto_72px] [content-visibility:auto]">
      <div className="ml-auto max-w-[82%] space-y-2">
        <div className="ml-auto inline-flex max-w-full flex-wrap gap-1 rounded-surface rounded-tr-xs bg-muted px-4 py-3 text-body font-normal leading-6 tracking-normal text-foreground">
          <UserMessageText />
        </div>
      </div>
    </div>
  );
}

const COPY_FEEDBACK_DURATION_MS = 2_000;

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return typeof document.execCommand === "function"
      ? document.execCommand("copy")
      : false;
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

async function copyAssistantText(text: string): Promise<boolean> {
  if (!text) return false;
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return legacyCopyText(text);
    }
  }
  return legacyCopyText(text);
}

function CoachAssistantMessageActions({
  copyText,
  canRegenerate,
  regenerateDisabled,
  onRegenerate,
}: {
  copyText: string;
  canRegenerate: boolean;
  regenerateDisabled: boolean;
  onRegenerate: () => void;
}) {
  const t = useTranslations("AiCoachPage");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [announcement, setAnnouncement] = useState("");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef("");

  useEffect(
    () => () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    },
    [],
  );

  const handleCopy = useCallback(async () => {
    const ok = await copyAssistantText(copyText);
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }
    setCopyState(ok ? "copied" : "failed");
    let nextMessage = ok ? t("actions.copied") : t("actions.copyFailed");
    if (nextMessage === lastAnnouncementRef.current) {
      nextMessage += "\u00A0";
    }
    lastAnnouncementRef.current = nextMessage;
    setAnnouncement(nextMessage);
    resetTimerRef.current = setTimeout(() => {
      resetTimerRef.current = null;
      setCopyState("idle");
      setAnnouncement("");
    }, COPY_FEEDBACK_DURATION_MS);
  }, [copyText, t]);

  const copyLabel =
    copyState === "copied"
      ? t("actions.copied")
      : copyState === "failed"
        ? t("actions.copyFailed")
        : t("actions.copy");
  const regenerateLabel = t("timeline.regenerate");

  return (
    <div
      data-coach-assistant-actions=""
      className="flex items-center gap-1 pt-1 text-muted-foreground/75 transition-opacity group-hover:text-muted-foreground group-focus-within:text-muted-foreground"
    >
      <button
        type="button"
        data-coach-message-copy=""
        data-copied={copyState === "copied" ? "" : undefined}
        data-failed={copyState === "failed" ? "" : undefined}
        aria-label={copyLabel}
        title={copyLabel}
        onClick={() => void handleCopy()}
        className={cn(
          "inline-flex min-h-7 min-w-7 items-center justify-center rounded-control px-2 text-caption transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          copyState === "copied" && "text-success hover:text-success",
          copyState === "failed" && "text-destructive hover:text-destructive",
        )}
      >
        <HugeIcon
          icon={copyState === "copied" ? Tick02Icon : Copy01Icon}
          className="size-3.5"
          aria-hidden="true"
        />
      </button>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {canRegenerate ? (
        <button
          type="button"
          data-coach-message-regenerate=""
          aria-label={regenerateLabel}
          title={regenerateLabel}
          disabled={regenerateDisabled}
          onClick={onRegenerate}
          className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-control px-2 text-caption transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
        >
          <HugeIcon icon={RefreshIcon} className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function CoachAssistantMessage({
  showTurnError = true,
  showInterruptedRecovery = true,
}: {
  showTurnError?: boolean;
  showInterruptedRecovery?: boolean;
}) {
  const timelineT = useTranslations("AiCoachPage.timeline");
  const variant = useContext(CoachConversationVariantContext);
  const schedulePreview = useContext(CoachSchedulePreviewContext);
  const isEmbedded = variant === "embedded";
  const publicDemo = usePublicDemo();
  const actions = useCoachActions();
  const retryControls = useCoachTurnRetry();
  const run = useCoachMessage((message) => runSnapshot(message.ui));
  const hasRun = Boolean(run);
  const hasRunMeta = useCoachMessage((message) =>
    isCoachRunMetadata(message.ui.metadata),
  );
  const calendars = useCoachMessage(readCoachPublishedCalendars);
  const publishedCalendars = useMemo(
    () => calendars.filter((calendar) => calendar.explicitOpen),
    [calendars],
  );
  const ordered = useOrderedAssistantContent();
  const isThreadRunning = useCoachThread((state) => state.isRunning);
  const isLastMessage = useCoachThread(
    (state) =>
      state.messages[state.messages.length - 1]?.id === ordered.messageId,
  );
  const hasPrecedingUserMessage = useCoachThread((state) => {
    const index = state.messages.findIndex(
      (message) => message.id === ordered.messageId,
    );
    if (index <= 0) return false;
    return state.messages
      .slice(0, index)
      .some((message) => message.role === "user" && message.ui.parts.length > 0);
  });
  const isStreaming =
    ordered.status?.type === "running" || (isThreadRunning && isLastMessage);
  const textBlocks = ordered.content.filter((part) => part.kind === "text");
  const cardGroups = ordered.content.filter((part) => part.kind === "tools");
  const copyText = useMemo(
    () =>
      textBlocks
        .map((part) => part.text.trim())
        .filter(Boolean)
        .join("\n\n"),
    [textBlocks],
  );
  const combinedProseLength = textBlocks.reduce(
    (sum, part) => sum + part.text.trim().length,
    0,
  );
  // When the coach already delivered complete prose guidance/conflict explanation,
  // do not show a contradictory "回复未生成完成" failure card underneath it.
  const rawTurnError = showTurnError ? ordered.turnError : null;
  const turnError =
    rawTurnError && combinedProseLength >= 24 ? null : rawTurnError;
  const showTrailingWaiting =
    !hasRun &&
    !turnError &&
    shouldShowTrailingCoachWaiting(ordered.content, isStreaming);
  const showCards =
    !isStreaming && (cardGroups.length > 0 || publishedCalendars.length > 0);
  const showMessageActions = !isStreaming && copyText.length > 0;
  const canRegenerate =
    showMessageActions &&
    isLastMessage &&
    !publicDemo.active &&
    !turnError &&
    (run
      ? hasRunMeta && run.status === "completed" && !run.retryBlocked
      : hasPrecedingUserMessage);
  const handleRegenerate = useCallback(() => {
    if (isThreadRunning || publicDemo.active) return;
    retryControls?.prepareRetry();
    void actions.retry(ordered.messageId);
  }, [actions, isThreadRunning, ordered.messageId, publicDemo.active, retryControls]);
  const showStandaloneInterruptedRecovery =
    showInterruptedRecovery &&
    !textBlocks.length &&
    !showTrailingWaiting &&
    !turnError &&
    !showCards &&
    run?.status === "interrupted";
  if (
    !textBlocks.length &&
    !showTrailingWaiting &&
    !turnError &&
    !showCards &&
    !showStandaloneInterruptedRecovery
  )
    return null;

  return (
    <div className="group flex justify-start gap-3">
      <div className="min-w-0 flex-1 space-y-3 text-foreground">
        {textBlocks.map((part, index) => (
          <AssistantMessageTextBlock
            key={part.id}
            id={part.id}
            text={part.text}
            isStreaming={isStreaming && index === textBlocks.length - 1}
          />
        ))}
        {showTrailingWaiting ? <AssistantMessageWaiting /> : null}
        {showStandaloneInterruptedRecovery ? (
          <div data-coach-interrupted-recovery-card="">
            <CoachTranscriptMetaRow
              item={{
                id: `${ordered.messageId}:interrupted`,
                type: "turn_failed",
                reason: "disconnect",
                message: timelineT("interruptedRecoveryBody"),
                retryable: isLastMessage && !run?.retryBlocked && !publicDemo.active,
              }}
              title={timelineT("interruptedRecoveryTitle")}
              retryLabel={timelineT("continueGenerating")}
              onRetry={
                isLastMessage && !run?.retryBlocked && !publicDemo.active
                  ? () => {
                      retryControls?.prepareRetry();
                      void actions.retry(ordered.messageId);
                    }
                  : undefined
              }
              retryDisabled={isThreadRunning}
            />
          </div>
        ) : null}
        {turnError ? (
          // The inline card replaces the generic stream error for this turn.
          <CoachTurnErrorCard
            turnError={turnError}
            messageId={ordered.messageId}
            isLastMessage={isLastMessage}
          />
        ) : null}
        {showCards ? (
          <div className="@container">
            <div
              className={cn(
                "grid grid-cols-1 gap-2",
                !isEmbedded && "@[460px]:grid-cols-2",
              )}
            >
              {publishedCalendars.map((calendar) => (
                <ErrorBoundary key={calendar.id}>
                  <CoachPublishedCalendarCard
                    calendar={calendar}
                    className={cn(!isEmbedded && "col-span-full")}
                    onOpen={(date) =>
                      schedulePreview?.openPublishedCalendar?.(
                        calendar.id,
                        date ?? calendar.initialDate,
                        calendar.planId,
                      )
                    }
                  />
                </ErrorBoundary>
              ))}
              {cardGroups.map((part) => (
                <ErrorBoundary key={part.id}>
                  <CoachV2AssistantCards toolsOverride={part.tools} />
                </ErrorBoundary>
              ))}
            </div>
          </div>
        ) : null}
        {showMessageActions ? (
          <CoachAssistantMessageActions
            copyText={copyText}
            canRegenerate={canRegenerate}
            regenerateDisabled={isThreadRunning}
            onRegenerate={handleRegenerate}
          />
        ) : null}
      </div>
    </div>
  );
}

export const COACH_MESSAGE_COMPONENTS = {
  UserMessage: CoachUserMessage,
  AssistantMessage: CoachAssistantMessage,
};
