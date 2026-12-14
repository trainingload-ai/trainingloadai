"use client";

import { useSearchParams } from "next/navigation";
import {
  PMC_COACH_SEARCH_KEYS,
  pmcSelectionFromSearch,
} from "@/lib/pmc-coach-context";
import type { PmcProjectionSelection } from "@shared/pmc-projection";

import { useGuestAccessText } from "@deployment/managed-ui";

import { useContext, useEffect, useMemo, useState, useRef } from "react";
import { useCoachThread, useCoachActions } from "./coach-chat-provider";
import { useCoachConsentGate } from "./coach-consent-gate-context";
import {
  PromptInput,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { ArrowUp02Icon, Brain02Icon, SquareIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CoachPendingChangesBar } from "@/components/coach-panel/CoachPendingChangesBar";
import {
  CoachComposerPrefillContext,
  type CoachComposerPrefillPayload,
  CoachPendingChangesEnabledContext,
} from "./coach-preview-panel";
import { cn } from "@/lib/utils";
import { CoachContextUsage } from "./coach-context-usage";
import { readCoachStatusSnapshot } from "./coach-composer-status";
import {
  COACH_PROMPT_EXAMPLE_LIMIT,
  getCoachPromptExamples,
  sampleCoachPromptExamples,
} from "./coach-chat-view-model";
import { usePublicDemo } from "@/public-demo/public-demo-provider";

function CoachComposerContext() {
  const context = useCoachThread(
    (state) => readCoachStatusSnapshot(state.messages).contextWindow,
  );
  return <CoachContextUsage context={context} compact />;
}

export function CoachComposer({
  variant = "footer",
  thinkingEnabled = false,
  onThinkingEnabledChange,
  showPendingChanges = true,
}: {
  variant?: "footer" | "start" | "embedded";
  thinkingEnabled?: boolean;
  onThinkingEnabledChange?: (enabled: boolean) => void;
  showPendingChanges?: boolean;
}) {
  const t = useTranslations("AiCoachPage");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const demoReadOnly = publicDemo.active;
  const isRunning = useCoachThread((state) => state.isRunning);
  const actions = useCoachActions();
  const consentGate = useCoachConsentGate();
  const [draft, setDraft] = useState("");
  const [pendingCalendarDraft, setPendingCalendarDraft] = useState<
    CoachComposerPrefillPayload["calendarDraftSaved"] | null
  >(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composerPrefill = useContext(CoachComposerPrefillContext);
  const searchParams = useSearchParams();
  const forecastText = useTranslations("VdotForecast");
  const isStart = variant === "start";
  const isEmbedded = variant === "embedded";
  useEffect(() => {
    if (!composerPrefill) return;
    return composerPrefill.subscribe((payload) => {
      setDraft(payload.text);
      setPendingCalendarDraft(payload.calendarDraftSaved ?? null);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        const end = el.value.length;
        el.setSelectionRange?.(end, end);
      });
    });
  }, [composerPrefill]);
  useEffect(() => {
    if (isEmbedded) return;
    const metricInquiry =
      searchParams?.get("metricQuestion") === "vo2Max" ||
      searchParams?.get("vdotQuestion") === "1";
    if (!metricInquiry) return;
    setDraft((previous) => previous || forecastText("coachPrompt"));
    const next = new URL(window.location.href);
    next.searchParams.delete("vdotQuestion");
    next.searchParams.delete("metricQuestion");
    window.history.replaceState(
      window.history.state,
      "",
      `${next.pathname}${next.search}${next.hash}`,
    );
  }, [forecastText, isEmbedded, searchParams]);
  const pmcText = useTranslations("PmcProjection");
  const [pmcSelection, setPmcSelection] =
    useState<PmcProjectionSelection | null>(null);
  const consumedPmc = useRef(false);
  useEffect(() => {
    if (isEmbedded || consumedPmc.current || !searchParams) return;
    const selection = pmcSelectionFromSearch(searchParams);
    if (!selection) return;
    consumedPmc.current = true;
    if (!draft.trim()) {
      setDraft(
        pmcText("coachPrompt", {
          scope: pmcText(`scopes.${selection.scope}`),
          scenario: pmcText(`scenarios.${selection.scenario}`),
        }),
      );
      setPmcSelection(selection);
    }
    const next = new URL(window.location.href);
    for (const key of PMC_COACH_SEARCH_KEYS) next.searchParams.delete(key);
    window.history.replaceState(
      window.history.state,
      "",
      `${next.pathname}${next.search}${next.hash}`,
    );
  }, [draft, isEmbedded, pmcText, searchParams]);

  const pendingChangesEnabled = useContext(CoachPendingChangesEnabledContext);
  const thinkingToggleDisabled = demoReadOnly || isRunning;
  const thinkingToggleLabel = t("composer.deepThinking");
  const thinkingToggleHint = demoReadOnly
    ? demoText("readOnlyAction")
    : t("composer.modelPurposeHint");
  const thinkingToggle = (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-coach-thinking-toggle=""
          aria-pressed={thinkingEnabled}
          disabled={thinkingToggleDisabled}
          title={thinkingToggleHint}
          onClick={() => {
            if (!thinkingToggleDisabled) {
              onThinkingEnabledChange?.(!thinkingEnabled);
            }
          }}
          className={cn(
            "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-control px-2 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            thinkingEnabled
              ? "bg-brand-soft text-brand-text hover:bg-brand-soft/80"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <HugeIcon
            icon={Brain02Icon}
            className="size-3.5 shrink-0"
            aria-hidden="true"
          />
          <span>{thinkingToggleLabel}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-60">
        {thinkingToggleHint}
      </TooltipContent>
    </Tooltip>
  );
  const composerAction = isRunning ? (
    <Button
      type="button"
      size="icon-sm"
      className="relative z-10 shrink-0 rounded-full"
      aria-label={t("actions.stop")}
      title={t("actions.stop")}
      onClick={() => void actions.stop()}
    >
      <HugeIcon icon={SquareIcon} className="!size-3" fill="currentColor" aria-hidden="true" />
    </Button>
  ) : (
    <Button
      type="submit"
      size="icon-sm"
      className="relative z-10 shrink-0 rounded-full"
      disabled={demoReadOnly || !draft.trim()}
      aria-label={t("actions.send")}
      title={t("actions.send")}
    >
      <HugeIcon icon={ArrowUp02Icon} aria-hidden="true" />
    </Button>
  );

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        isStart
          ? "mx-auto w-full max-w-3xl"
          : isEmbedded
            ? "mx-auto w-full max-w-none px-3 pb-3 pt-1"
            : "mx-auto w-full max-w-lg px-2 pb-safe-or-1 pt-2 sm:max-w-[920px] sm:px-3",
        !isStart && !isEmbedded && "desktop-coach-composer",
      )}
    >
      {showPendingChanges ? (
        <CoachPendingChangesBar
          enabled={pendingChangesEnabled}
          running={isRunning}
          placementVariant={variant}
        />
      ) : null}
      <div
        data-coach-composer-surface
        className="overflow-hidden rounded-card bg-card shadow-card transition-shadow focus-within:ring-2 focus-within:ring-ring/40 dark:bg-input-surface"
      >
        <PromptInput
          onSubmit={({ text }) => {
            if (!demoReadOnly && !isRunning && text.trim()) {
              const extraParts = [
                ...(pmcSelection
                  ? [
                      {
                        type: "data" as const,
                        name: "coach-user-tool-result",
                        data: {
                          toolUseId: "client:pmc_projection_context",
                          content: pmcSelection,
                        },
                      },
                    ]
                  : []),
                ...(pendingCalendarDraft
                  ? [
                      {
                        type: "data" as const,
                        name: "coach-user-tool-result",
                        data: {
                          toolUseId: "client:calendar_draft_saved",
                          content: {
                            kind: "calendar_draft_saved",
                            ...pendingCalendarDraft,
                          },
                        },
                      },
                    ]
                  : []),
              ];
              const payload =
                extraParts.length > 0
                  ? {
                      role: "user" as const,
                      content: [{ type: "text" as const, text }, ...extraParts],
                    }
                  : text;
              const submitMessage = () => {
                setDraft("");
                void actions.append(payload);
                setPmcSelection(null);
                setPendingCalendarDraft(null);
              };
              if (consentGate?.requestConsentIfNeeded(submitMessage)) {
                return;
              }
              submitMessage();
            }
          }}
          className={cn(
            "rounded-none bg-transparent shadow-none dark:bg-transparent focus-within:ring-0",
            "px-3 py-2 sm:p-3",
          )}
        >
          {isStart ? (
            <div className="flex flex-col gap-2 sm:block">
              <PromptInputTextarea
                ref={textareaRef}
                value={draft}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setDraft(nextValue);
                  if (!nextValue.trim()) setPendingCalendarDraft(null);
                }}
                disabled={demoReadOnly}
                aria-label={t("composer.placeholder")}
                rows={1}
                placeholder={
                  demoReadOnly
                    ? demoText("aiReadOnly")
                    : t("composer.placeholder")
                }
                className="max-h-28 min-h-6 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-0 py-1 text-base leading-6 text-foreground shadow-none outline-none focus-visible:ring-0 placeholder:text-muted-foreground sm:min-h-[72px] sm:w-full sm:p-0 sm:text-sm"
              />
              <div className="flex min-w-0 items-center justify-between gap-2 sm:pt-2">
                <div className="flex min-w-0 items-center gap-2">
                  {thinkingToggle}
                  <div className="hidden truncate text-mobile-caption pc:text-xs text-muted-foreground sm:block">
                    {t("composer.hint")}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="hidden sm:block">
                    <CoachComposerContext />
                  </div>
                  {composerAction}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:gap-3">
              <PromptInputTextarea
                ref={textareaRef}
                value={draft}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setDraft(nextValue);
                  if (!nextValue.trim()) setPendingCalendarDraft(null);
                }}
                disabled={demoReadOnly}
                aria-label={t("composer.placeholder")}
                rows={1}
                placeholder={
                  demoReadOnly ? demoText("aiReadOnly") : t("chatPlaceholder")
                }
                className="max-h-28 min-h-6 min-w-0 w-full resize-none overflow-y-auto bg-transparent px-0 py-1 text-base leading-6 text-foreground shadow-none outline-none focus-visible:ring-0 placeholder:text-muted-foreground sm:max-h-[200px] sm:p-1 sm:text-sm"
              />
              <div className="flex min-w-0 w-full items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  {thinkingToggle}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <CoachComposerContext />
                  {composerAction}
                </div>
              </div>
            </div>
          )}
        </PromptInput>
      </div>
    </div>
  );
}

export function CoachPromptExamples() {
  const t = useTranslations("AiCoachPage");
  const demoText = useGuestAccessText();
  const publicDemo = usePublicDemo();
  const thread = useCoachActions()!;
  const isRunning = useCoachThread((state) => state.isRunning);
  const prompts = useMemo(() => getCoachPromptExamples(t), [t]);
  const [visiblePrompts, setVisiblePrompts] = useState(() =>
    prompts.slice(0, COACH_PROMPT_EXAMPLE_LIMIT),
  );

  useEffect(() => {
    setVisiblePrompts(sampleCoachPromptExamples(prompts));
  }, [prompts]);

  return (
    <>
      <div className="mt-3 space-y-2 pc:hidden">
        {visiblePrompts.slice(0, 3).map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="w-full rounded-card bg-surface px-4 py-3 text-left text-sm leading-5 text-foreground transition-colors hover:bg-muted active:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            disabled={publicDemo.active || isRunning}
            title={publicDemo.active ? demoText("readOnlyAction") : undefined}
            onClick={() => {
              if (!publicDemo.active && !isRunning) void thread.append(prompt);
            }}
          >
            {prompt}
          </button>
        ))}
      </div>
      <div className="hidden space-y-3 bg-transparent p-0 pt-2 shadow-none pc:block">
        <div className="text-center text-sm font-medium text-foreground">
          {t("examplesTitle")}
        </div>
        <div className="flex flex-wrap justify-center gap-2 bg-transparent p-0 shadow-none">
          {visiblePrompts.map((prompt) => (
            <Button
              key={prompt}
              type="button"
              size="compact"
              variant="secondary"
              className="whitespace-nowrap bg-surface px-3 shadow-none transition-colors hover:bg-muted"
              disabled={publicDemo.active || isRunning}
              title={publicDemo.active ? demoText("readOnlyAction") : undefined}
              onClick={() => {
                if (!publicDemo.active && !isRunning) void thread.append(prompt);
              }}
            >
              {prompt}
            </Button>
          ))}
        </div>
      </div>
    </>
  );
}
