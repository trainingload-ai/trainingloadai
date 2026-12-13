"use client";

import dynamic from "next/dynamic";
import { memo, useCallback, useContext, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { fetchCoachActions } from "@/api/ai-coach";
import { invalidateAfterCoachActionUndo } from "@/lib/query-invalidation";
import {
  useCoachMessage,
  useCoachThread,
  useCoachActions,
} from "./coach-chat-provider";
import { CoachQuestionAnsweredView } from "./coach-question-answered-view";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plan, PlanContent } from "@/components/ai-elements/plan";
import {
  coachPlanDraftOpeningWeek,
  COACH_QUESTION_REPLY_KIND,
  COACH_QUESTION_SKIP_KIND,
  safeParseAskUserQuestionData,
  type CoachQuestionReplyToolResultPayload,
  type CoachQuestionSkipToolResultPayload,
} from "@shared/ai-coach-schema";
import {
  type CoachAssistantToolData,
  type CoachUiMessage,
  type CoachUserToolResultData,
} from "@/lib/ai-coach-ui-parts";
import {
  safeParseCoachPlanDraftToolUseInput,
} from "@/lib/coach-plan-draft";
import {
  safeParsePlanWorkoutAdjustmentDraftToolUseInput,
  type PlanWorkoutAdjustmentDraft,
} from "@/lib/plan-workout-adjustment-draft";
import { CoachPreviewCard } from "./cards/coach-preview-card";
import { COACH_READ_TOOL_CARD_NAMES } from "./coach-conversation-items";
import { CoachPlanDraftPreviewContext } from "./coach-preview-panel";
import { CoachQuestionCard } from "./coach-question-card";
import {
  CoachQuestionSurface,
  coachQuestionIdentity,
} from "./coach-question-flow";
import { CoachReadToolCard } from "./coach-read-tool-cards";
import { CoachInvalidStructuredCard } from "./coach-invalid-structured-card";
import { useCoachThreadReceipts } from "./coach-thread-receipts";
import { getSportDisplayName } from "@/api/sports";
import {
  buildQuestionAnswerMessage,
  dedupeCoachToolCards,
  getCoachToolRenderKey,
  getNormalizedToolCards,
  isMutationAppliedPayload,
  isValidDecisionPayload,
} from "./coach-assistant-card-model";

const MutationAppliedCard = dynamic(
  () =>
    import("./cards/MutationAppliedCard").then(
      (module) => module.MutationAppliedCard,
    ),
  { ssr: false },
);

const CoachVolatileDecisionCards = dynamic(
  () =>
    import("./coach-decision-cards").then(
      (module) => module.CoachVolatileDecisionCards,
    ),
  { ssr: false },
);

const PlanWorkoutAdjustmentDraftCard = dynamic(
  () =>
    import("./plan-workout-adjustment-draft-card").then(
      (module) => module.PlanWorkoutAdjustmentDraftCard,
    ),
  { ssr: false },
);

const CoachPlanDraftCalendarPreview = dynamic(
  () =>
    import("./coach-plan-draft-calendar-preview").then(
      (module) => module.CoachPlanDraftCalendarPreview,
    ),
  { ssr: false },
);

function useCurrentCoachUiMessage(): CoachUiMessage | null {
  const serializedMessage = useCoachMessage((message) =>
    JSON.stringify({
      id: message.id,
      role: message.role,
      parts: message.content
        .filter((part) => part.type === "data")
        .map((part) => ({
          type: `data-${part.name}`,
          data: part.data,
        })),
    }),
  );
  return useMemo(
    () => JSON.parse(serializedMessage) as CoachUiMessage,
    [serializedMessage],
  );
}

function appendCoachToolResult(
  thread: NonNullable<ReturnType<typeof useCoachActions>>,
  text: string,
  data: CoachUserToolResultData,
) {
  return thread.append({
    role: "user",
    content: [
      ...(text.trim() ? [{ type: "text" as const, text }] : []),
      {
        type: "data" as const,
        name: "coach-user-tool-result",
        data,
      },
    ],
  });
}

function CoachV2AssistantCardsInner({
  toolsOverride,
  questionDisabled = false,
}: {
  toolsOverride?: CoachAssistantToolData[];
  questionDisabled?: boolean;
}) {
  const message = useCurrentCoachUiMessage();
  const messageTools = useMemo(
    () => dedupeCoachToolCards(getNormalizedToolCards(message)),
    [message],
  );
  const tools = useMemo(
    () => (toolsOverride ? dedupeCoachToolCards(toolsOverride) : messageTools),
    [messageTools, toolsOverride],
  );
  const thread = useCoachActions()!;
  const isRunning = useCoachThread((state) => state.isRunning);
  const receipts = useCoachThreadReceipts();
  const queryClient = useQueryClient();
  const tq = useTranslations("AiCoachPage.questions");
  const tpd = useTranslations("AiCoachPage.planDraft");
  const tPreview = useTranslations("AiCoachPage.workspace");
  const sports = useTranslations("SportCatalog");
  const openDraftPreview = useContext(CoachPlanDraftPreviewContext);

  const assistantMessageId = message?.id ?? "";

  const questionTool = useMemo(
    () => tools.find((item) => item.name === "AskUserQuestion") ?? null,
    [tools],
  );

  const question = useMemo(() => {
    const prompt = questionTool
      ? safeParseAskUserQuestionData(questionTool.input)
      : null;
    return prompt && questionTool ? { prompt, tool: questionTool } : null;
  }, [questionTool]);

  const questionReply =
    receipts.questionReplies.get(
      `${assistantMessageId}:${question?.tool.toolCallId ?? ""}`,
    ) ??
    (message?.parts.some((part) => part.type === "data-coach-interaction")
      ? null
      : (receipts.questionReplies.get(question?.tool.toolCallId ?? "") ??
        receipts.questionReplies.get(assistantMessageId) ??
        null));
  const planDraftTool = useMemo(
    () => tools.find((item) => item.name === "PresentCoachPlanDraft") ?? null,
    [tools],
  );

  const planDraft = useMemo(
    () =>
      planDraftTool
        ? safeParseCoachPlanDraftToolUseInput(planDraftTool.input)
        : null,
    [planDraftTool],
  );
  const openingWeek = planDraft ? coachPlanDraftOpeningWeek(planDraft) : null;

  const workoutAdjustmentDraft = useMemo(() => {
    const tool = tools.find(
      (item) => item.name === "PresentPlanWorkoutAdjustmentDraft",
    );
    return tool
      ? safeParsePlanWorkoutAdjustmentDraftToolUseInput(tool.input)
      : null;
  }, [tools]);

  const invalidStructuredCardCount = useMemo(
    () =>
      tools.filter((tool) => {
        if (tool.name === "AskUserQuestion") {
          return safeParseAskUserQuestionData(tool.input) == null;
        }
        if (tool.name === "PresentCoachPlanDraft") {
          return safeParseCoachPlanDraftToolUseInput(tool.input) == null;
        }
        if (tool.name === "PresentPlanWorkoutAdjustmentDraft") {
          return (
            safeParsePlanWorkoutAdjustmentDraftToolUseInput(tool.input) == null
          );
        }
        if (tool.name === "MutationApplied") {
          return !isMutationAppliedPayload(tool.input);
        }
        if (
          tool.name === "CoachDecisionDraft" ||
          tool.name === "CoachDecisionApplied"
        ) {
          return !isValidDecisionPayload(tool.name, tool.input);
        }
        return false;
      }).length,
    [tools],
  );

  const readCards = useMemo(
    () => tools.filter((item) => COACH_READ_TOOL_CARD_NAMES.has(item.name)),
    [tools],
  );

  const mutationCards = useMemo(
    () =>
      tools
        .filter((item) => item.name === "MutationApplied")
        .map((item) => item.input)
        .filter(isMutationAppliedPayload),
    [tools],
  );
  const hasActiveUndoWindow = useMemo(
    () =>
      mutationCards.some(
        (card) =>
          card.riskTier !== "HIGH" &&
          !card.undoneAt &&
          typeof card.undoUntil === "string" &&
          Date.parse(card.undoUntil) > Date.now(),
      ),
    [mutationCards],
  );
  const recentActionsQuery = useQuery({
    queryKey: ["ai-coach", "actions", "undo-state"],
    queryFn: () => fetchCoachActions({ take: 20 }),
    enabled: hasActiveUndoWindow,
    staleTime: 5_000,
    retry: false,
  });
  const undoneActionIds = useMemo(
    () =>
      new Set(
        (recentActionsQuery.data ?? [])
          .filter((action) => Boolean(action.undoneAt))
          .map((action) => action.id),
      ),
    [recentActionsQuery.data],
  );

  const decisionCards = useMemo(
    () =>
      tools
        .filter(
          (item) =>
            item.name === "CoachDecisionDraft" ||
            item.name === "CoachDecisionApplied",
        )
        .map((item) => ({ name: item.name, input: item.input })),
    [tools],
  );

  const submitQuestionAnswers = useCallback(
    (payload: {
      answers: Record<string, string | string[]>;
      notes: Record<string, string>;
      skippedQuestionIds: string[];
    }) => {
      if (!question || !assistantMessageId) return;
      if (isRunning) {
        toast.error(tq("submitWhileStreaming"));
        return;
      }
      const body = buildQuestionAnswerMessage(question.prompt, payload, {
        title: tq("answeredBadge"),
        note: tq("noteLabel"),
        skipped: tq("answeredSkipped"),
      });
      const toolResult: CoachQuestionReplyToolResultPayload = {
        kind: COACH_QUESTION_REPLY_KIND,
        repliesToAssistantMessageId: assistantMessageId,
        questionToolUseId: question.tool.toolCallId,
        answers: payload.answers,
        notes: payload.notes,
        ...(payload.skippedQuestionIds.length
          ? { skippedQuestionIds: payload.skippedQuestionIds }
          : {}),
      };
      appendCoachToolResult(thread, body, {
        toolUseId: assistantMessageId,
        content: toolResult,
      });
    },
    [assistantMessageId, isRunning, question, thread, tq],
  );

  const skipQuestion = useCallback(() => {
    if (!question || !assistantMessageId) return;
    if (isRunning) {
      toast.error(tq("submitWhileStreaming"));
      return;
    }
    const toolResult: CoachQuestionSkipToolResultPayload = {
      kind: COACH_QUESTION_SKIP_KIND,
      repliesToAssistantMessageId: assistantMessageId,
      questionToolUseId: question.tool.toolCallId,
    };
    appendCoachToolResult(thread, tq("skip"), {
      toolUseId: assistantMessageId,
      content: toolResult,
    });
  }, [assistantMessageId, isRunning, question, thread, tq]);


  if (!tools.length) return null;

  return (
    <div className="contents">
      {question && questionReply ? (
        <div className="col-span-full">
          <CoachQuestionAnsweredView
            prompt={question.prompt}
            reply={questionReply}
          />
        </div>
      ) : question ? (
        <div className="col-span-full">
          <CoachQuestionSurface
            id={coachQuestionIdentity(
              assistantMessageId,
              question.tool.toolCallId,
            )}
          >
            {(dismiss, inactive) => (
              <CoachQuestionCard
                onDismiss={dismiss}
                prompt={question.prompt}
                disabled={isRunning || questionDisabled || inactive}
                onSubmit={submitQuestionAnswers}
                onSkip={skipQuestion}
              />
            )}
          </CoachQuestionSurface>
        </div>
      ) : null}

      {readCards.length > 0 ? (
        <div className="contents">
          {readCards.map((tool, index) => (
            <CoachReadToolCard
              key={getCoachToolRenderKey(
                assistantMessageId,
                "read",
                tool,
                index,
              )}
              name={tool.name}
              input={tool.input}
              chartRef={{
                messageId: assistantMessageId,
                deliveryId: tool.toolCallId,
              }}
              disabled={isRunning}
              onAction={(text, content) =>
                appendCoachToolResult(thread, text, {
                  toolUseId: tool.toolCallId,
                  content,
                })
              }
            />
          ))}
        </div>
      ) : null}

      {mutationCards.length > 0 ? (
        <div className="col-span-full space-y-2">
          {mutationCards.map((result, index) => (
            <MutationAppliedCard
              key={`${assistantMessageId || "assistant-message"}:mutation:${result.actionId}:${index}`}
              result={result}
              undone={Boolean(result.undoneAt) || undoneActionIds.has(result.actionId)}
              onUndone={() => {
                void invalidateAfterCoachActionUndo(queryClient, result.type);
                void queryClient.invalidateQueries({
                  queryKey: ["ai-coach", "messages"],
                });
                void queryClient.invalidateQueries({
                  queryKey: ["ai-coach", "actions"],
                });
              }}
              dense
            />
          ))}
        </div>
      ) : null}

      {decisionCards.length > 0 ? (
        <div className="col-span-full space-y-2">
          <CoachVolatileDecisionCards
            cards={decisionCards}
            appliedDecisionIds={receipts.appliedDecisions}
          />
        </div>
      ) : null}

      {planDraft ? (
        <Plan open className="col-span-full">
          <PlanContent className="p-0">
            {openDraftPreview && planDraftTool ? (
              <CoachPreviewCard
                title={planDraft.title}
                subtitle={tpd("summary", {
                  weeks: planDraft.periodWeeks,
                  sessions: planDraft.workouts.length,
                })}
                icon={Calendar03Icon}
                actionLabel={tPreview("openCalendar")}
                onOpen={() =>
                  openDraftPreview(
                    `${assistantMessageId}:tool:${planDraftTool.toolCallId}`,
                  )
                }
              >
                {planDraft.description ? (
                  <p className="line-clamp-2 text-sm leading-5 text-muted-foreground">
                    {planDraft.description}
                  </p>
                ) : null}
                {openingWeek?.workouts.length ? (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs text-muted-foreground">
                      {tpd("weekLabel", { week: openingWeek.week })}
                    </p>
                    <ul className="flex flex-wrap gap-2">
                      {openingWeek.workouts.map((workout, index) => (
                        <li
                          key={index}
                          className="max-w-full rounded-control bg-surface px-2 py-1 text-xs [overflow-wrap:anywhere]"
                        >
                          {workout.name?.trim() ||
                            getSportDisplayName(
                              [],
                              {
                                sportType: workout.sportType,
                                sportDefinitionCode:
                                  workout.sportDefinitionCode,
                              },
                              sports,
                            )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CoachPreviewCard>
            ) : (
              <CoachPlanDraftCalendarPreview
                draft={planDraft}
                startDate={planDraft.qualityContract?.startDate}
                calendarTimeZone={
                  planDraft.scheduleConstraints?.calendarTimeZone ?? "UTC"
                }
                scheduleConstraints={planDraft.scheduleConstraints}
                className="rounded-none bg-transparent dark:bg-transparent"
              />
            )}
          </PlanContent>
          {receipts.savedPlanDrafts.has(assistantMessageId) ? (
            <p className="text-caption text-muted-foreground">{tpd("planAlreadySavedShort")}</p>
          ) : null}
        </Plan>
      ) : null}

      {workoutAdjustmentDraft &&
      (!workoutAdjustmentDraft.decisionId ||
        receipts.appliedDecisions.has(workoutAdjustmentDraft.decisionId)) ? (
        <div className="col-span-full">
          <PlanWorkoutAdjustmentDraftCard
            draft={workoutAdjustmentDraft as PlanWorkoutAdjustmentDraft}
            alreadyApplied={
              receipts.appliedWorkoutAdjustments.has(assistantMessageId) ||
              Boolean(
                workoutAdjustmentDraft.decisionId &&
                receipts.appliedDecisions.has(workoutAdjustmentDraft.decisionId),
              )
            }
          />
        </div>
      ) : null}

      {Array.from({ length: invalidStructuredCardCount }, (_, index) => (
        <div
          key={`${assistantMessageId}:invalid-structured-card:${index}`}
          className="col-span-full"
        >
          <CoachInvalidStructuredCard />
        </div>
      ))}
    </div>
  );
}

export const CoachV2AssistantCards = memo(
  CoachV2AssistantCardsInner,
  (previous, next) =>
    previous.questionDisabled === next.questionDisabled &&
    JSON.stringify(previous.toolsOverride ?? null) ===
      JSON.stringify(next.toolsOverride ?? null),
);
