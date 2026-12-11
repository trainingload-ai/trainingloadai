"use client";

import { Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  readCalendarDraftSaved,
  type CalendarDraftSaved,
} from "@shared/plan-calendar-draft";
import {
  useCoachMessage,
  useCoachThread,
  type CoachMessageView,
} from "./coach-chat-provider";
import { readCoachTurnError } from "./coach-turn-error-model";

export function calendarSaveFromMessage(message: CoachMessageView) {
  for (const part of message.ui.parts) {
    if (
      part.type !== "data-coach-user-tool-result" ||
      part.data.toolUseId !== "client:calendar_draft_saved"
    )
      continue;
    const saved = readCalendarDraftSaved(part.data.content);
    if (saved) return saved;
  }
  return null;
}

export function calendarSaveAssessment(
  saved: CalendarDraftSaved,
  replies: readonly CoachMessageView[],
  running: boolean,
) {
  const latest = replies.at(-1);
  const latestRun = latest?.ui.parts.find(
    (part) => part.type === "data-coach-run",
  );
  const currentReplies =
    latestRun?.type === "data-coach-run"
      ? replies.filter((message) =>
          message.ui.parts.some(
            (part) =>
              part.type === "data-coach-run" &&
              part.data.attemptId === latestRun.data.attemptId,
          ),
        )
      : latest
        ? [latest]
        : [];
  const hasCalendarActivity = currentReplies.some((message) =>
    message.ui.parts.some(
      (part) =>
        part.type === "data-coach-activity" &&
        part.data.status === "completed" &&
        (part.data.calendarEdit?.planId === saved.planId ||
          part.data.toolName === "plan.calendar_edit"),
    ),
  );
  const hasAnswerText = currentReplies.some((message) =>
    message.ui.parts.some(
      (part) => part.type === "text" && part.text.trim().length > 0,
    ),
  );
  if (running) return "evaluating";
  if (currentReplies.some((message) => readCoachTurnError(message.content)))
    return "reviewIncomplete";
  if (
    latestRun?.type === "data-coach-run" &&
    latestRun.data.status !== "completed"
  )
    return "reviewIncomplete";
  if (
    hasCalendarActivity ||
    (latestRun?.type === "data-coach-run" &&
      latestRun.data.status === "completed") ||
    hasAnswerText
  )
    return "evaluated";
  if (currentReplies.length) return "reviewIncomplete";
  return "waitingForCoach";
}

export function CoachCalendarSaveMessage({
  saved,
}: {
  saved: CalendarDraftSaved;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  const id = useCoachMessage((message) => message.id);
  const state = useCoachThread((thread) => {
    const index = thread.messages.findIndex((message) => message.id === id);
    const after = thread.messages.slice(index + 1);
    const nextUser = after.findIndex((message) => message.role === "user");
    const replies = (nextUser < 0 ? after : after.slice(0, nextUser)).filter(
      (message) => message.role === "assistant",
    );
    if (nextUser < 0 && thread.status === "submitted") return "waitingForCoach";
    return calendarSaveAssessment(
      saved,
      replies,
      nextUser < 0 && thread.isRunning,
    );
  });
  return (
    <div
      className="flex items-start gap-2 rounded-control bg-muted px-3 py-2 text-sm"
      data-calendar-save-receipt
    >
      {state === "evaluating" ? (
        <HugeIcon
          icon={Loading03Icon}
          aria-hidden
          className="mt-1 size-4 shrink-0 motion-safe:animate-spin"
        />
      ) : (
        <HugeIcon icon={Tick02Icon} aria-hidden className="mt-1 size-4 shrink-0" />
      )}
      <div className="min-w-0">
        <p className="truncate font-medium">{saved.title}</p>
        <p className="text-muted-foreground">{t(state)}</p>
      </div>
    </div>
  );
}
