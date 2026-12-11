"use client";

import { useContext, useMemo } from "react";
import { useCoachMessage, useCoachThread } from "./coach-chat-provider";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { CoachAssistantToolData } from "@/lib/ai-coach-ui-parts";
import {
  CoachConversationVariantContext,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import { readCoachPublishedCalendars } from "./coach-calendar-artifact";
import { CoachPublishedCalendarCard } from "./coach-published-calendar-card";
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
import { coachActivityResults } from "./coach-run-view-model";
import {
  calendarSaveFromMessage,
  CoachCalendarSaveMessage,
} from "./coach-calendar-save-message";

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

function useOrderedAssistantContent() {
  const serialized = useCoachMessage((message) => {
    const parts: Array<
      | { kind: "text"; id: string; text: string }
      | {
          kind: "tool";
          id: string;
          tool: CoachAssistantToolData;
        }
    > = [];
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
    message.content.forEach((part) => {
      if (part.type === "text") {
        const ordinal = textOrdinal++;
        if (activityText.has(ordinal)) return;
        if (isCoachTurnErrorEchoText(part.text, turnError)) return;
        parts.push({
          kind: "text",
          // Text parts are append-only during a response, while tool parts can
          // appear between them. An ordinal scoped only to text keeps the
          // component (and its typewriter buffer) mounted when that happens.
          id: `${message.id}:text:${ordinal}`,
          text: part.text,
        });
        return;
      }
      if (part.type !== "data" || part.name !== "coach-tool") return;
      const data = part.data as CoachAssistantToolData;
      const name = normalizeCoachRenderableToolName(data?.name);
      if (!name || !data?.toolCallId) return;
      if (hasRun && name === "AskUserQuestion") return;
      if (ownedResults.has(data.toolCallId)) return;
      parts.push({
        kind: "tool",
        id: `${message.id}:tool:${data.toolCallId}`,
        tool: { ...data, name },
      });
    });
    return JSON.stringify({
      id: message.id,
      status: message.status,
      parts,
      turnError,
    });
  });
  return useMemo(() => {
    const parsed = JSON.parse(serialized) as {
      id: string;
      status?: { type?: string };
      parts: Array<
        | { kind: "text"; id: string; text: string }
        | { kind: "tool"; id: string; tool: CoachAssistantToolData }
      >;
      turnError: ReturnType<typeof readCoachTurnError>;
    };
    const content: OrderedAssistantContent[] = [];
    for (const part of parsed.parts) {
      if (part.kind === "text") {
        if (part.text.trim()) content.push(part);
        continue;
      }
      const last = content.at(-1);
      if (last?.kind === "tools") {
        last.tools.push(part.tool);
      } else {
        content.push({ kind: "tools", id: part.id, tools: [part.tool] });
      }
    }
    return {
      content,
      messageId: parsed.id,
      status: parsed.status,
      turnError: parsed.turnError,
    };
  }, [serialized]);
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

function CoachAssistantMessage({
  showTurnError = true,
}: {
  showTurnError?: boolean;
}) {
  const variant = useContext(CoachConversationVariantContext);
  const schedulePreview = useContext(CoachSchedulePreviewContext);
  const isEmbedded = variant === "embedded";
  const hasRun = useCoachMessage((message) =>
    message.ui.parts.some((part) => part.type === "data-coach-run"),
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
  const isStreaming =
    ordered.status?.type === "running" || (isThreadRunning && isLastMessage);
  const textBlocks = ordered.content.filter((part) => part.kind === "text");
  const cardGroups = ordered.content.filter((part) => part.kind === "tools");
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
  if (!textBlocks.length && !showTrailingWaiting && !turnError && !showCards)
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
                <CoachPublishedCalendarCard
                  key={calendar.id}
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
              ))}
              {cardGroups.map((part) => (
                <CoachV2AssistantCards
                  key={part.id}
                  toolsOverride={part.tools}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const COACH_MESSAGE_COMPONENTS = {
  UserMessage: CoachUserMessage,
  AssistantMessage: CoachAssistantMessage,
};
