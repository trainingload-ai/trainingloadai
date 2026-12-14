"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  COACH_QUESTION_REPLY_KIND,
  COACH_QUESTION_SKIP_KIND,
  safeParseAskUserQuestionData,
} from "@shared/ai-coach-schema";
import { isRecord } from "@shared/ai-coach-run-contract";
import { useCoachThread } from "./coach-chat-provider";
import { coachInteractionIndex, runSnapshot } from "./coach-run-view-model";
import { useCoachThreadReceipts } from "./coach-thread-receipts";

type QuestionFlow = {
  activeId?: string;
  eligibleIds: ReadonlySet<string>;
  dismissed: boolean;
  submitting: boolean;
  target: HTMLDivElement | null;
  setTarget: (target: HTMLDivElement | null) => void;
  open: (id: string) => void;
  dismiss: () => void;
};
const Context = createContext<QuestionFlow | null>(null);
export const coachQuestionIdentity = (messageId: string, toolCallId: string) =>
  `${messageId}:${toolCallId}`;

/** One answering surface per thread; domain submission stays in the source card.
 * A portal preserves card state, message identity and receipt context when the
 * user closes/reopens the dock or scrolls the transcript.
 */
export function CoachQuestionFlowProvider({
  children,
}: {
  children: ReactNode;
}) {
  const views = useCoachThread((state) => state.messages);
  const isRunning = useCoachThread((state) => Boolean(state.isRunning));
  const receipts = useCoachThreadReceipts();
  const [preferredId, setPreferredId] = useState<string>();
  const [dismissedId, setDismissedId] = useState<string>();
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const { eligibleIds, submittingIds } = useMemo(() => {
    const messages = views.map((view) => view.ui);
    const interactions = coachInteractionIndex(messages);
    const latestRuns = new Map(
      messages.flatMap((message) => {
        const run = runSnapshot(message);
        return run ? [[run.runId, run] as const] : [];
      }),
    );
    const localSubmittedIds = new Set<string>();
    if (isRunning) {
      for (const message of messages) {
        if (message.role !== "user") continue;
        for (const part of message.parts) {
          if (
            part.type !== "data-coach-user-tool-result" ||
            !isRecord(part.data.content)
          )
            continue;
          const kind = part.data.content.kind;
          if (
            kind !== COACH_QUESTION_REPLY_KIND &&
            kind !== COACH_QUESTION_SKIP_KIND
          )
            continue;
          const repliesTo = part.data.content.repliesToAssistantMessageId;
          const toolUseId = part.data.content.questionToolUseId;
          if (typeof repliesTo === "string" && typeof toolUseId === "string") {
            localSubmittedIds.add(coachQuestionIdentity(repliesTo, toolUseId));
          }
        }
      }
    }
    const ids = new Set<string>();
    for (const message of messages) {
      if (message.role !== "assistant") continue;
      const run = runSnapshot(message);
      if (
        run &&
        (run.status !== "awaiting_input" ||
          latestRuns.get(run.runId)?.attemptId !== run.attemptId)
      )
        continue;
      for (const part of message.parts) {
        if (
          part.type !== "data-coach-tool" ||
          part.data.name !== "AskUserQuestion" ||
          !safeParseAskUserQuestionData(part.data.input)
        )
          continue;
        const id = coachQuestionIdentity(message.id, part.data.toolCallId);
        const interaction = [...interactions.values()].find(
          (item) =>
            item.questionMessageId === message.id &&
            item.questionToolCallId === part.data.toolCallId,
        );
        if (
          run
            ? interaction?.status !== "pending"
            : receipts.questionReplies.has(id) ||
              receipts.questionReplies.has(message.id) ||
              receipts.questionReplies.has(part.data.toolCallId)
        )
          continue;
        ids.add(id);
      }
    }
    return { eligibleIds: ids, submittingIds: localSubmittedIds };
  }, [isRunning, views, receipts.questionReplies]);
  const activeId =
    preferredId && eligibleIds.has(preferredId)
      ? preferredId
      : [...eligibleIds].at(-1);
  const submitting = Boolean(activeId && submittingIds.has(activeId));
  return (
    <Context.Provider
      value={{
        activeId,
        eligibleIds,
        dismissed: activeId === dismissedId,
        submitting,
        target,
        setTarget,
        open: (id) => {
          setPreferredId(id);
          setDismissedId(undefined);
          requestAnimationFrame(() =>
            target
              ?.querySelector<HTMLElement>("[data-coach-question] h3")
              ?.focus({ preventScroll: true }),
          );
        },
        dismiss: () => {
          setDismissedId(activeId);
          requestAnimationFrame(() =>
            target
              ?.closest("[data-coach-question-anchor]")
              ?.querySelector<HTMLTextAreaElement>(
                "[data-coach-composer-layer] textarea",
              )
              ?.focus({ preventScroll: true }),
          );
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}

/** The question overlays the composer; keep the covered composer mounted to
 * preserve its draft, while keeping any header slot (e.g. pending changes bar)
 * mounted above both the composer and the open question dock so it stays visible
 * and interactive.
 */
export function CoachQuestionDock({
  children,
  header,
  embedded,
  containerSurface = "background",
}: {
  children: ReactNode;
  header?: ReactNode;
  embedded?: boolean;
  containerSurface?: "background" | "sidebar";
}) {
  const flow = useContext(Context);
  const open = Boolean(flow?.activeId && !flow.dismissed && !flow.submitting);
  const surfaceBgClass =
    containerSurface === "sidebar"
      ? "bg-background tablet:bg-sidebar"
      : "bg-background";
  return (
    <div className="relative" data-coach-question-anchor>
      <div
        data-coach-dock-stack=""
        className={cn(
          open
            ? cn(
                "absolute inset-x-0 bottom-0 z-30 pt-2",
                surfaceBgClass,
              )
            : cn(
                "mx-auto w-full",
                embedded
                  ? "max-w-none px-3"
                  : "max-w-lg px-2 sm:max-w-[920px] sm:px-3",
              ),
        )}
      >
        <div
          className={cn(
            open &&
              cn(
                "flex flex-col gap-2",
                embedded
                  ? "px-3 pb-3"
                  : "desktop-coach-question-dock mx-auto w-full max-w-lg px-2 pb-safe-or-1 sm:max-w-[920px] sm:px-3",
              ),
          )}
        >
          {header ? (
            <div
              data-coach-pending-changes-slot=""
              className={cn(
                "empty:hidden",
                open ? "pointer-events-auto" : embedded ? "pt-1" : "pt-2",
              )}
            >
              {header}
            </div>
          ) : null}
          <div
            hidden={!open}
            data-coach-question-dock=""
            className={cn(!open && "hidden")}
          >
            <div
              ref={flow?.setTarget}
              data-coach-question-surface=""
              className={cn(
                "pointer-events-auto max-h-[55dvh] overflow-y-auto overscroll-contain rounded-md shadow-sm",
                surfaceBgClass,
              )}
            />
          </div>
        </div>
      </div>
      <div
        data-coach-composer-layer
        className={open ? "invisible" : undefined}
        inert={open}
        aria-hidden={open || undefined}
      >
        {children}
      </div>
    </div>
  );
}

export function CoachQuestionSurface({
  id,
  children,
}: {
  id: string;
  children: (dismiss?: () => void, inactive?: boolean) => ReactNode;
}) {
  const flow = useContext(Context);
  const t = useTranslations("AiCoachPage.questions");
  if (!flow) return children();
  if (!flow.eligibleIds.has(id)) return children(undefined, true);
  const active = flow.activeId === id;
  return (
    <>
      {active && !flow.submitting && flow.target
        ? createPortal(children(flow.dismiss), flow.target, id)
        : null}
      {(!active || flow.dismissed) && !flow.submitting ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => flow.open(id)}
        >
          <HugeIcon icon={HelpCircleIcon} aria-hidden className="size-4" />
          {t("resumeAnswering")}
        </Button>
      ) : null}
    </>
  );
}
