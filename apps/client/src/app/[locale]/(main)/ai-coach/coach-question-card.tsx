"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowLeft01Icon,
  Cancel01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
  AskUserQuestionData,
  AskUserQuestionItem,
  AskUserQuestionOption,
} from "@shared/ai-coach-schema";

export type CoachQuestionOption = AskUserQuestionOption;
export type CoachQuestionItem = AskUserQuestionItem;

/** 与 `ask_user_question` 落库 JSON 一致，供 hydrate / 回复拼装使用 */
export type CoachQuestionPrompt = AskUserQuestionData;

type CoachQuestionCardProps = {
  prompt: CoachQuestionPrompt;
  disabled?: boolean;
  onSubmit: (payload: {
    answers: Record<string, string | string[]>;
    notes: Record<string, string>;
    skippedQuestionIds: string[];
  }) => void;
  onSkip: () => void;
  onDismiss?: () => void;
};

function isQuestionAnswered(
  question: CoachQuestionItem,
  selections: Record<string, string[]>,
  notes: Record<string, string>,
) {
  const picked = selections[question.id] ?? [];
  return (
    Boolean(notes[question.id]?.trim()) ||
    (question.multiSelect ? picked.length > 0 : picked.length === 1)
  );
}

export function CoachQuestionCard({
  prompt,
  disabled,
  onSubmit,
  onSkip,
  onDismiss,
}: CoachQuestionCardProps) {
  const t = useTranslations("AiCoachPage.questions");
  const instanceId = useId();
  const questions = prompt.questions ?? [];
  const multi = questions.length > 1;

  const [activeIndex, setActiveIndex] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousIndex = useRef(activeIndex);
  useEffect(() => {
    if (previousIndex.current !== activeIndex) {
      headingRef.current?.focus({ preventScroll: true });
      previousIndex.current = activeIndex;
    }
  }, [activeIndex]);
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [skippedQuestionIds, setSkippedQuestionIds] = useState<string[]>([]);

  const activeQuestion = questions[activeIndex] ?? questions[0];
  const isFirstQuestion = activeIndex === 0;
  const isLastQuestion = activeIndex === questions.length - 1;

  const completedCount = useMemo(
    () =>
      questions.reduce(
        (count, question) =>
          count +
          (isQuestionAnswered(question, selections, notes) ||
          skippedQuestionIds.includes(question.id)
            ? 1
            : 0),
        0,
      ),
    [questions, selections, notes, skippedQuestionIds],
  );

  const canAdvance = activeQuestion
    ? isQuestionAnswered(activeQuestion, selections, notes) ||
      skippedQuestionIds.includes(activeQuestion.id)
    : false;
  const canSubmit = questions.length > 0 && completedCount === questions.length;

  const toggleOption = (
    questionId: string,
    value: string,
    multiSelect: boolean,
  ) => {
    setSkippedQuestionIds((prev) => prev.filter((id) => id !== questionId));
    setSelections((prev) => {
      const current = prev[questionId] ?? [];
      if (!multiSelect) return { ...prev, [questionId]: [value] };
      const next = current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value];
      return { ...prev, [questionId]: next };
    });
  };

  const submitCompletedQuestions = (skippedIds = skippedQuestionIds) => {
    const answers: Record<string, string | string[]> = {};
    const notesOut: Record<string, string> = {};
    for (const question of questions) {
      if (skippedIds.includes(question.id)) continue;
      const picked = selections[question.id] ?? [];
      answers[question.id] = question.multiSelect ? picked : (picked[0] ?? "");
      notesOut[question.id] = notes[question.id] ?? "";
    }
    onSubmit({
      answers,
      notes: notesOut,
      skippedQuestionIds: skippedIds,
    });
  };

  const handleSubmit = () => {
    if (!canSubmit || disabled) return;
    submitCompletedQuestions();
  };

  const handleSkipCurrent = () => {
    if (disabled) return;
    const questionId = activeQuestion.id;
    const nextSkippedIds = Array.from(
      new Set([...skippedQuestionIds, questionId]),
    );
    setSkippedQuestionIds(nextSkippedIds);
    setSelections((prev) => ({ ...prev, [questionId]: [] }));
    setNotes((prev) => ({ ...prev, [questionId]: "" }));
    if (!isLastQuestion) {
      setActiveIndex((current) => current + 1);
      return;
    }
    if (nextSkippedIds.length === questions.length) {
      onSkip();
      return;
    }
    submitCompletedQuestions(nextSkippedIds);
  };

  if (!activeQuestion) return null;

  const activeSelections = selections[activeQuestion.id] ?? [];

  return (
    <section
      data-coach-question
      aria-labelledby={`${instanceId}-question-title`}
      className={cn(
        "not-prose w-full bg-surface text-foreground",
        !onDismiss && "rounded-card",
      )}
    >
      <header className="flex items-start gap-3 px-4 pb-2 pt-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <h3
            ref={headingRef}
            id={`${instanceId}-question-title`}
            tabIndex={-1}
            className="m-0 text-sm font-normal leading-6 text-foreground outline-none"
          >
            {activeQuestion.question}
          </h3>
          {activeQuestion.multiSelect ? (
            <p className="m-0 text-xs leading-5 text-muted-foreground">
              {t("multiHint")}
            </p>
          ) : null}
        </div>
        <span className="shrink-0 pt-1 text-mobile-caption pc:text-xs tabular-nums text-muted-foreground">
          {activeIndex + 1} / {questions.length}
        </span>
        {onDismiss ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("dismissAnswering")}
            title={t("dismissAnswering")}
            className="-mr-1 -mt-1 size-7 shrink-0 rounded-full"
            onClick={onDismiss}
          >
            <HugeIcon icon={Cancel01Icon} aria-hidden className="size-4" />
          </Button>
        ) : null}
      </header>

      <div className="px-4 sm:px-5">
        <ul
          aria-label={activeQuestion.question}
          className="m-0 list-none space-y-1 p-0"
        >
          {activeQuestion.options.map((option, optionIndex) => {
            const checked = activeSelections.includes(option.value);
            const id = `${instanceId}-coach-q-${activeQuestion.id}-${option.value}`;
            const inputType = activeQuestion.multiSelect ? "checkbox" : "radio";

            return (
              <li key={option.value}>
                <Label
                  htmlFor={id}
                  className={cn(
                    "group relative flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-3 py-2 text-sm font-normal transition-colors focus-within:bg-card",
                    checked
                      ? "bg-card shadow-card"
                      : "hover:bg-muted",
                    disabled && "cursor-not-allowed opacity-60",
                  )}
                >
                  <input
                    id={id}
                    type={inputType}
                    name={`${instanceId}-coach-q-${activeQuestion.id}`}
                    checked={checked}
                    disabled={disabled}
                    onChange={() =>
                      toggleOption(
                        activeQuestion.id,
                        option.value,
                        Boolean(activeQuestion.multiSelect),
                      )
                    }
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full text-xs tabular-nums transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
                      checked
                        ? "bg-foreground text-background"
                        : "bg-muted text-muted-foreground",
                      activeQuestion.multiSelect && "rounded-sm",
                    )}
                  >
                    {checked ? (
                      <HugeIcon icon={Tick02Icon} className="size-3" strokeWidth={2.5} />
                    ) : (
                      optionIndex + 1
                    )}
                  </span>
                  <span className="min-w-0 flex-1 leading-5">
                    <span className="text-sm font-normal text-foreground">
                      {option.label}
                    </span>
                    {option.description ? (
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground sm:ml-2 sm:mt-0 sm:inline">
                        {option.description}
                      </span>
                    ) : null}
                  </span>
                </Label>
              </li>
            );
          })}
        </ul>
      </div>

      <footer className="mx-4 flex flex-wrap items-end gap-x-2 gap-y-1 py-2 sm:mx-5">
        <div className="min-w-36 flex-1">
          <Label htmlFor={`${instanceId}-coach-q-${activeQuestion.id}-note`} className="sr-only">
            {t("noteLabel")}
          </Label>
          <Textarea
            id={`${instanceId}-coach-q-${activeQuestion.id}-note`}
            name={activeQuestion.id}
            value={notes[activeQuestion.id] ?? ""}
            disabled={disabled}
            rows={1}
            onChange={(event) => {
              setSkippedQuestionIds((prev) =>
                prev.filter((id) => id !== activeQuestion.id),
              );
              setNotes((prev) => ({
                ...prev,
                [activeQuestion.id]: event.target.value,
              }));
            }}
            placeholder={t("notePlaceholder")}
            className="min-h-11 max-h-32 resize-y leading-5 sm:min-h-9"
          />
        </div>
        <div className="ml-auto flex min-h-11 items-center gap-2 pc:min-h-9">
          {multi && !isFirstQuestion ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("back")}
              title={t("back")}
              className="size-11 rounded-full text-muted-foreground pc:size-8"
              disabled={disabled}
              onClick={() => setActiveIndex((current) => current - 1)}
            >
              <HugeIcon icon={ArrowLeft01Icon} aria-hidden className="size-4 pc:size-3.5" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={handleSkipCurrent}
            className="min-h-11 rounded-full bg-card px-4 text-mobile-control font-normal shadow-none pc:h-8 pc:min-h-0 pc:text-xs"
          >
            {t("skip")}
          </Button>

          {multi && !isLastQuestion ? (
            <Button
              type="button"
              size="sm"
              className="min-h-11 rounded-full px-4 text-mobile-control font-normal pc:h-8 pc:min-h-0 pc:text-xs"
              disabled={disabled || !canAdvance}
              onClick={() => setActiveIndex((current) => current + 1)}
            >
              {t("next")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="min-h-11 rounded-full px-4 text-mobile-control font-normal pc:h-8 pc:min-h-0 pc:text-xs"
              disabled={disabled || !canSubmit}
              onClick={handleSubmit}
            >
              {multi ? t("submitAll") : t("submit")}
            </Button>
          )}
        </div>
      </footer>
    </section>
  );
}
