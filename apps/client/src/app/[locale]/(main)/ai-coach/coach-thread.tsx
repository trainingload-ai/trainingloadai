"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";

import { useContext, useMemo } from "react";
import { useCoachActions, useCoachThread } from "./coach-chat-provider";
import {
  CalendarAdd01Icon,
  CheckmarkCircle02Icon,
  Compass01Icon,
  HealthIcon,
  Idea01Icon,
  Loading03Icon,
  PreferenceHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useIsMobile } from "@/hooks/use-mobile";
import { CoachAccessExtension, useGuestAccessText } from "@deployment/managed-ui";
import { cn } from "@/lib/utils";
import { fetchCoachActions, type CoachActionListItem } from "@/api/ai-coach";
import { MutationAppliedCard } from "./cards/MutationAppliedCard";
import {
  getCoachDisplayName,
  getCoachHeroTitle,
} from "./coach-chat-view-model";
import { CoachComposer, CoachPromptExamples } from "./coach-assistant-composer";
import { CoachPendingChangesBar } from "@/components/coach-panel/CoachPendingChangesBar";
import { CoachPendingChangesEnabledContext } from "./coach-preview-panel";
import { CoachMessageList } from "./coach-run-timeline";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { CoachThreadReceiptsProvider } from "./coach-thread-receipts";
import {
  CoachQuestionDock,
  CoachQuestionFlowProvider,
} from "./coach-question-flow";
import { CoachThinkingEnabledContext } from "./coach-thinking-context";
import { PlanCalendarMoveState } from "@shared/plan-proposal";
import { readCoachTurnError } from "./coach-turn-error-model";
import {
  CoachCalendarMoveRecoveryCard,
  isCalendarMoveRecoveryError,
  useCoachCalendarMovePreview,
} from "./coach-calendar-move-recovery-card";
import {
  CoachTurnRetryContext,
  type CoachTurnRetryControls,
} from "./coach-turn-retry-context";

export type CoachContainerSurface = "background" | "sidebar";

function MobileCoachActionsPanel() {
  const t = useTranslations("AiCoachPage");
  const queryClient = useQueryClient();
  const actionsQuery = useQuery({
    queryKey: ["ai-coach", "actions", "mobile-recent"],
    queryFn: () => fetchCoachActions({ take: 3 }),
    staleTime: 15_000,
  });
  const actions = actionsQuery.data ?? [];

  if (!actionsQuery.isLoading && actions.length === 0) return null;

  const refreshActions = () => {
    void queryClient.invalidateQueries({
      queryKey: ["ai-coach", "actions"],
    });
  };

  return (
    <section className="mb-3 rounded-card bg-surface p-4">
      <div className={sectionHeaderInsetClassName}>
        <span className="grid size-7 place-items-center rounded-control bg-card text-success">
          <HugeIcon icon={CheckmarkCircle02Icon} className="size-4" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          {t("recentActions")}
        </h2>
        {actionsQuery.isLoading ? (
          <HugeIcon icon={Loading03Icon} className="size-4 animate-spin text-muted-foreground" />
        ) : null}
      </div>
      {actions.length > 0 ? (
        <div className="space-y-2">
          {actions.map((action: CoachActionListItem) => (
            <MutationAppliedCard
              key={action.id}
              dense
              result={{
                kind: "mutation_applied",
                ok: true,
                actionId: action.id,
                type: action.type,
                riskTier: action.riskTier,
                summary: action.summary,
                undoUntil: action.undoneAt ? null : action.undoUntil,
                payload: null,
              }}
              onUndone={refreshActions}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function MobileCoachEmptyState() {
  const t = useTranslations("AiCoachPage");

  return (
    <div className="flex h-full min-h-0 flex-col justify-between pb-2 pt-1 pc:hidden">
      <CoachAccessExtension />
      <div>
        <MobileCoachActionsPanel />
        <p className="text-sm leading-5 text-muted-foreground">
          {t("emptyChatHint")}
        </p>
        <CoachPromptExamples />
      </div>
    </div>
  );
}

function EmbeddedCoachEmptyState({
  containerSurface = "background",
}: {
  containerSurface?: CoachContainerSurface;
}) {
  const t = useTranslations("AiCoachPage");
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const { data: session } = useViewerSession();
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const actions = useCoachActions();
  const isRunning = useCoachThread((state) => state.isRunning);

  const rawName = session?.user?.name?.trim() ?? "";
  const greeting = rawName
    ? zh
      ? `你好，${rawName}`
      : `Hi, ${rawName}`
    : zh
      ? "你好，"
      : "Hi,";

  const starters = useMemo(
    () =>
      zh
        ? [
            {
              key: "weekly-review",
              icon: Idea01Icon,
              title: "上周回顾",
              description: "总结训练量、疲劳与完成度",
              prompt: "帮我回顾过去一周的训练负荷、完成情况和整体疲劳状态，并指出需要关注的点。",
            },
            {
              key: "plan-next",
              icon: CalendarAdd01Icon,
              title: "安排近期课表",
              description: "规划本周余下和下周训练",
              prompt: "结合我当前的体能和负荷状态，帮我规划本周余下几天和下周的训练课表。",
            },
            {
              key: "recovery",
              icon: HealthIcon,
              title: "恢复与状态",
              description: "评估当前体能、疲劳与恢复建议",
              prompt: "结合我最近的体能（CTL）、疲劳（ATL）、状态（TSB）和健康数据，评估我现在适合加量还是恢复。",
            },
            {
              key: "adjust-today",
              icon: PreferenceHorizontalIcon,
              title: "调整今日训练",
              description: "按今天体感或时间微调强度",
              prompt: "我今天的时间和体感有些变化，帮我看看今天的训练应该怎么调整比较合适。",
            },
            {
              key: "proactive",
              icon: Compass01Icon,
              title: "给我建议",
              description: "让 Trainingload AI 主动发现重点",
              prompt: "根据我最近的训练和状态数据，直接给我最值得优先执行的 1–2 条训练或恢复建议。",
            },
          ]
        : [
            {
              key: "weekly-review",
              icon: Idea01Icon,
              title: "Weekly review",
              description: "Summarize load, fatigue, and consistency",
              prompt: "Review my training load, workout completion, and fatigue over the past week, and highlight what matters most.",
            },
            {
              key: "plan-next",
              icon: CalendarAdd01Icon,
              title: "Plan upcoming week",
              description: "Build workouts for this & next week",
              prompt: "Based on my current fitness and load, help me schedule workouts for the rest of this week and next week.",
            },
            {
              key: "recovery",
              icon: HealthIcon,
              title: "Recovery check",
              description: "Assess CTL, ATL, TSB, and readiness",
              prompt: "Analyze my current CTL, ATL, TSB, and recovery signals to tell me whether I should push or recover.",
            },
            {
              key: "adjust-today",
              icon: PreferenceHorizontalIcon,
              title: "Adjust today",
              description: "Adapt today's session to time or feel",
              prompt: "My schedule and energy feel a bit different today—how should I adjust today's training?",
            },
            {
              key: "proactive",
              icon: Compass01Icon,
              title: "Surprise me",
              description: "Let Trainingload AI pick the top focus",
              prompt: "Look at my recent training and readiness data and give me the top 1–2 actionable recommendations right now.",
            },
          ],
    [zh],
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col justify-between px-1 pb-0 pt-2">
      <div className="flex flex-1 flex-col justify-center px-2 py-6">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          {greeting}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {zh ? "来安排你的下一阶段训练？" : t("heroDescription")}
        </p>
      </div>
      <div className="group/starters relative space-y-1 pt-1">
        <div
          aria-hidden="true"
          data-coach-starters-fade=""
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 z-10 h-11 bg-gradient-to-b to-transparent transition-opacity duration-200 group-hover/starters:opacity-15",
            containerSurface === "sidebar"
              ? "from-background/85 via-background/35 tablet:from-sidebar/85 tablet:via-sidebar/35"
              : "from-background/85 via-background/35",
          )}
        />
        {starters.map((item) => (
          <button
            key={item.key}
            type="button"
            disabled={publicDemo.active || isRunning}
            title={publicDemo.active ? demoText("readOnlyAction") : undefined}
            onClick={() => {
              if (!publicDemo.active && !isRunning) {
                void actions?.append(item.prompt);
              }
            }}
            className="group flex w-full items-center gap-3 rounded-control px-2 py-2 text-left transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <HugeIcon
              icon={item.icon}
              className="size-4 shrink-0 text-muted-foreground/80 transition-colors group-hover:text-foreground"
              aria-hidden="true"
            />
            <span className="shrink-0 text-body font-medium text-foreground">
              {item.title}
            </span>
            <span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap text-body text-muted-foreground [mask-image:linear-gradient(to_right,black_60%,transparent_100%)]">
              {item.description}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function CoachEmptyThread({
  thinkingEnabled,
  onThinkingEnabledChange,
}: {
  thinkingEnabled: boolean;
  onThinkingEnabledChange: (enabled: boolean) => void;
}) {
  const t = useTranslations("AiCoachPage");
  const isMobile = useIsMobile();
  const { data: session } = useViewerSession();
  const fallbackName = t("fallbackName");
  const displayName = getCoachDisplayName({
    fallbackName,
    rawName: session?.user?.name,
  });
  const heroTitle = getCoachHeroTitle({
    displayName,
    fallbackName,
    t,
  });

  return (
    <>
      {isMobile ? <MobileCoachEmptyState /> : null}
      <div className="hidden h-full min-h-0 flex-col justify-center px-0 py-4 pc:flex sm:py-8">
        <div className="mx-auto flex w-full min-w-0 max-w-[920px] flex-col justify-center gap-5">
          <div className="space-y-5">
            <div className="space-y-2 text-center">
              <div className="mx-auto max-w-3xl truncate text-2xl font-semibold tracking-normal text-foreground sm:text-3xl">
                {heroTitle}
              </div>
              <p className="mx-auto max-w-xl text-sm leading-6 text-muted-foreground">
                {t("heroDescription")}
              </p>
            </div>
            <CoachComposer
              variant="start"
              thinkingEnabled={thinkingEnabled}
              onThinkingEnabledChange={onThinkingEnabledChange}
            />
            <CoachPromptExamples />
          </div>
        </div>
      </div>
    </>
  );
}

export function CoachThread({
  sessionId,
  isLoading,
  turnError,
  thinkingEnabled,
  onThinkingEnabledChange,
  onPrepareTurnRetry,
  variant = "page",
  containerSurface = "background",
}: {
  sessionId?: string;
  isLoading: boolean;
  turnError: string | null;
  thinkingEnabled: boolean;
  onThinkingEnabledChange: (enabled: boolean) => void;
  onPrepareTurnRetry?: CoachTurnRetryControls["prepareRetry"];
  variant?: "page" | "embedded";
  containerSurface?: CoachContainerSurface;
}) {
  const t = useTranslations("AiCoachPage");
  const turnRetryControls = useMemo<CoachTurnRetryControls | null>(
    () =>
      onPrepareTurnRetry
        ? { sessionId, thinkingEnabled, prepareRetry: onPrepareTurnRetry }
        : null,
    [onPrepareTurnRetry, sessionId, thinkingEnabled],
  );
  const isEmpty = useCoachThread((state) => state.messages.length === 0);
  const hasCalendarRecovery = useCoachThread((state) =>
    isCalendarMoveRecoveryError(
      readCoachTurnError(state.messages.at(-1)?.content ?? []),
    ),
  );
  const running = useCoachThread((state) => state.isRunning);
  const { data: calendarMove } = useCoachCalendarMovePreview(sessionId);
  const displayCalendarMove =
    sessionId?.startsWith("calendar-move:") &&
    (hasCalendarRecovery ||
      calendarMove?.state === PlanCalendarMoveState.Expired ||
      calendarMove?.state === PlanCalendarMoveState.Invalidated ||
      calendarMove?.requiresCoachConfirmation);
  const isMobile = useIsMobile();
  const embedded = variant === "embedded";
  const publicDemo = usePublicDemo();
  const pendingChangesEnabled = useContext(CoachPendingChangesEnabledContext);

  return (
    <CoachThinkingEnabledContext.Provider value={thinkingEnabled}>
      <CoachTurnRetryContext.Provider value={turnRetryControls}>
        <CoachThreadReceiptsProvider>
          <CoachQuestionFlowProvider>
            <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
              <Conversation
                className={cn(
                  "min-h-0 flex-1 overflow-x-hidden overscroll-y-contain bg-transparent [-webkit-overflow-scrolling:touch]",
                  embedded
                    ? isEmpty
                      ? "overflow-y-auto px-3 pb-1 pt-3 sm:px-4 sm:pb-1 sm:pt-4"
                      : "overflow-y-auto px-3 py-3 sm:px-4 sm:py-4"
                    : cn(
                        "px-3 py-4 pb-safe-or-2 sm:px-5 sm:py-6",
                        isEmpty
                          ? "overflow-y-auto pc:overflow-y-hidden"
                          : "overflow-y-auto",
                      ),
                  !embedded && !isEmpty && "desktop-coach-conversation",
                )}
              >
                <ConversationContent
                  scrollClassName={
                    !embedded && !isEmpty
                      ? "desktop-coach-message-viewport tablet:[scrollbar-width:thin]"
                      : undefined
                  }
                  className={cn(
                    "mx-auto flex w-full min-w-0 flex-col p-0",
                    !isEmpty && "pb-5",
                    embedded
                      ? cn(
                          "max-w-none gap-4 sm:gap-5",
                          isEmpty && "h-full min-h-0",
                        )
                      : cn(
                          "max-w-lg gap-4 sm:max-w-[920px] sm:gap-6",
                          isEmpty && "h-full min-h-0",
                        ),
                    !embedded && !isEmpty && "desktop-coach-message-content",
                  )}
                >
                  {isLoading ? (
                    <div
                      className="flex flex-col items-center justify-center gap-3 py-20 text-sm text-muted-foreground"
                      aria-busy="true"
                      aria-live="polite"
                    >
                      <HugeIcon icon={Loading03Icon} className="h-8 w-8 animate-spin" />
                      <span>{t("loadingThread")}</span>
                    </div>
                  ) : null}
                  {!isEmpty ? null : embedded ? (
                    <EmbeddedCoachEmptyState
                      containerSurface={containerSurface}
                    />
                  ) : (
                    <CoachEmptyThread
                      thinkingEnabled={thinkingEnabled}
                      onThinkingEnabledChange={onThinkingEnabledChange}
                    />
                  )}
                  <CoachMessageList />
                  {displayCalendarMove && sessionId ? (
                    <CoachCalendarMoveRecoveryCard
                      key={sessionId}
                      sid={sessionId}
                      current={calendarMove}
                      disabled={running}
                    />
                  ) : null}
                  {turnError ? (
                    <div
                      role="alert"
                      className="rounded-control bg-destructive-soft px-3 py-2 text-sm leading-6 text-destructive"
                    >
                      {turnError}
                    </div>
                  ) : null}
                  {isMobile && !isEmpty && !embedded ? (
                    <MobileCoachActionsPanel />
                  ) : null}
                </ConversationContent>
                <ConversationScrollButton
                  className={cn(
                    !embedded && "desktop-coach-scroll-button",
                    containerSurface === "sidebar" && "tablet:dark:bg-sidebar",
                  )}
                  aria-label={t("timeline.scrollToBottom")}
                />
              </Conversation>
              <footer
                data-coach-thread-footer=""
                className={cn(
                  "relative z-20 shrink-0",
                  containerSurface === "sidebar"
                    ? "bg-background tablet:bg-sidebar"
                    : "bg-background",
                  !isEmpty &&
                    cn(
                      "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-gradient-to-t before:to-transparent before:content-['']",
                      containerSurface === "sidebar"
                        ? "before:from-background tablet:before:from-sidebar"
                        : "before:from-background",
                    ),
                  !embedded && isEmpty && "pc:hidden",
                )}
              >
                <CoachQuestionDock
                  embedded={embedded}
                  containerSurface={containerSurface}
                  header={
                    <CoachPendingChangesBar
                      enabled={pendingChangesEnabled && !publicDemo.active}
                      running={running}
                      placementVariant={embedded ? "embedded" : "footer"}
                    />
                  }
                >
                  <CoachComposer
                    variant={embedded ? "embedded" : "footer"}
                    thinkingEnabled={thinkingEnabled}
                    onThinkingEnabledChange={onThinkingEnabledChange}
                    showPendingChanges={false}
                  />
                </CoachQuestionDock>
              </footer>
            </div>
          </CoachQuestionFlowProvider>
        </CoachThreadReceiptsProvider>
      </CoachTurnRetryContext.Provider>
    </CoachThinkingEnabledContext.Provider>
  );
}

export function CoachThreadLoading({
  containerSurface = "background",
}: {
  containerSurface?: CoachContainerSurface;
} = {}) {
  const t = useTranslations("AiCoachPage");

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto bg-transparent px-3 py-4 sm:px-5 sm:py-6">
        <div className="mx-auto flex w-full max-w-lg flex-col items-center justify-center gap-3 py-20 text-sm text-muted-foreground sm:max-w-[920px]">
          <HugeIcon icon={Loading03Icon} className="h-8 w-8 animate-spin" />
          <span>{t("loadingThread")}</span>
        </div>
      </div>
      <div
        className={cn(
          "shrink-0 px-2 pb-safe-or-1 pt-2 sm:px-3",
          containerSurface === "sidebar"
            ? "bg-background/95 tablet:bg-sidebar/95"
            : "bg-background/95",
        )}
      >
        <div className="mx-auto h-12 w-full max-w-lg rounded-overlay bg-surface sm:h-[74px] sm:max-w-[920px]" />
      </div>
    </div>
  );
}
