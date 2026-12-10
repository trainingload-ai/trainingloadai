"use client";

import { useLocale, useTranslations } from "next-intl";
import {
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  RemoveCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

import { cn } from "@/lib/utils";

import type { CoachQuestionReplyToolResultPayload } from "./coach-message-meta";
import type { CoachQuestionPrompt } from "./coach-question-card";

type CoachQuestionAnsweredViewProps = {
  /** skip 时可省略 */
  prompt?: CoachQuestionPrompt | null;
  reply: CoachQuestionReplyToolResultPayload;
  className?: string;
};

export function CoachQuestionAnsweredView({
  prompt,
  reply,
  className,
}: CoachQuestionAnsweredViewProps) {
  const t = useTranslations("AiCoachPage.questions");
  const locale = useLocale();

  if (reply.kind === "coach_question_skip") {
    return (
      <div
        className={cn(
          "not-prose flex min-h-6 w-full items-center gap-2 text-caption text-muted-foreground",
          className,
        )}
      >
        <HugeIcon icon={RemoveCircleIcon} aria-hidden="true" className="size-4 shrink-0" />
        <span>{t("answeredSkipped")}</span>
      </div>
    );
  }

  const { answers, notes } = reply;
  const questions = prompt?.questions ?? [];
  if (questions.length === 0) return null;

  const countLabel = locale.startsWith("zh-hant")
    ? `${questions.length} 個問題`
    : locale.startsWith("zh")
      ? `${questions.length} 个问题`
      : `${questions.length} ${questions.length === 1 ? "question" : "questions"}`;

  return (
    <details
      className={cn(
        "group not-prose w-full rounded-control bg-muted/50 p-3",
        className,
      )}
    >
      <summary className="flex min-h-6 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-xs text-caption text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <HugeIcon
            icon={CheckmarkCircle02Icon}
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="shrink-0 text-body font-medium leading-6 text-foreground">
            {t("confirmed")}
          </span>
          <span className="truncate text-caption font-normal leading-6 tabular-nums text-muted-foreground">
            {countLabel}
          </span>
        </span>
        <HugeIcon
          icon={ArrowRight01Icon}
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none"
        />
      </summary>

      <ol className="m-0 mt-2 list-none space-y-2 p-0">
        {questions.map((question) => {
          const skipped = reply.skippedQuestionIds?.includes(question.id);
          const raw = answers[question.id];
          const picked = Array.isArray(raw) ? raw : raw ? [raw] : [];
          const note = (notes[question.id] ?? "").trim();
          const selectedLabels = question.options
            .filter((option) => picked.includes(option.value))
            .map((option) => option.label);

          return (
            <li key={question.id} className="space-y-1">
              <p className="m-0 text-body font-normal leading-5 text-foreground">
                {question.question}
              </p>
              <p className="m-0 text-caption leading-4 text-muted-foreground">
                {skipped ? t("answeredSkipped") : selectedLabels.join(" · ")}
              </p>
              {note ? (
                <p className="m-0 text-caption leading-4 text-muted-foreground">
                  {t("noteLabel")}：{note}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
