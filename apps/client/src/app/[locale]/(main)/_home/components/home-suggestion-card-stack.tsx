"use client";

import {
  ArrowRightCircle,
  Bell,
  CalendarDays,
  Loader2,
  MessageCircle,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  confirmAndApplyCoachDecision,
  fetchCoachHomeReviewState,
  openCoachAssessmentCase,
  rejectCoachDecision,
  type PendingCoachDecision,
} from "@/api/ai-coach";
import {
  coachCycleStartHref,
  isCoachApplyNotAppliedError,
  isOpenNextCoachDecision,
} from "@shared/coach-adjustment-decision";
import { useRouter } from "@/i18n/navigation";
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import { AccessGuardedLink } from "@deployment/managed-ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ResponsiveModal,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalHeader,
  ResponsiveModalFooter,
  ResponsiveModalTitle,
} from "@/components/ui/responsive-modal";
import { queryKeys } from "@/lib/query-keys";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { HomeAccessExtension } from "@deployment/managed-ui";
import {
  createTodaySuggestionWorkout,
  recordTodaySuggestionInteraction,
  resolveTodaySuggestionContext,
  scheduleTodaySuggestionReminder,
  type AiTodaySuggestionResponse,
} from "@/api/ai-today-suggestion";
import {
  isTodaySuggestionWorkout,
  type TodaySuggestionIntent,
} from "@shared/ai-today-suggestion-contract";
import { Input } from "@/components/ui/input";
import { ApiFetchError } from "@/lib/api";
import { PlanWorkoutListRow } from "@/components/plan/plan-workout-list-row";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";

type SuggestionCard = {
  title: string;
  date: string;
  weekday: string;
  summary: string;
  tags: string[];
  weatherAttribution: V2HomeTodayAdvice["weatherAttribution"] | null;
  details?: AiTodaySuggestionResponse | null;
};

function localDateTimeInput(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function defaultReminderLocalValue() {
  return localDateTimeInput(new Date(Date.now() + 60 * 60_000));
}

type OpenCard =
  | { kind: "suggestion" }
  | { kind: "decision"; decision: PendingCoachDecision };

function isUsableTodaySuggestionIntent(
  intent: TodaySuggestionIntent | null | undefined,
): intent is TodaySuggestionIntent {
  if (!intent) return false;
  return (
    intent.type !== "CREATE_TODAY_WORKOUT" ||
    isTodaySuggestionWorkout(intent.preview)
  );
}

export function HomeSuggestionCardStack({
  suggestion,
  suggestionLeadingActions,
  suggestionPreviewLeading,
}: {
  suggestion: SuggestionCard;
  suggestionLeadingActions?: ReactNode;
  suggestionPreviewLeading?: ReactNode;
}) {
  const t = useTranslations("V2HomePage");
  const router = useRouter();
  const queryClient = useQueryClient();
  const publicDemo = usePublicDemo();
  const region = useRef<HTMLDivElement>(null);
  const presented = useRef(new Set<string>());
  const [opened, setOpened] = useState<OpenCard>({ kind: "suggestion" });
  const [open, setOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [workoutPreviewOpen, setWorkoutPreviewOpen] = useState(false);
  const [reminderAt, setReminderAt] = useState(defaultReminderLocalValue);
  const details = suggestion.details ?? null;
  const availableIntents = [
    details?.primaryIntent,
    ...(details?.secondaryIntents ?? []),
  ].filter(isUsableTodaySuggestionIntent);
  const primaryIntent = isUsableTodaySuggestionIntent(details?.primaryIntent)
    ? details.primaryIntent
    : null;
  const secondaryIntents = (details?.secondaryIntents ?? []).filter(
    isUsableTodaySuggestionIntent,
  );
  const workoutIntent = availableIntents.find(
    (
      intent,
    ): intent is Extract<
      TodaySuggestionIntent,
      { type: "CREATE_TODAY_WORKOUT" }
    > => intent?.type === "CREATE_TODAY_WORKOUT",
  );
  const evidenceLabels =
    details?.evidence
      .map((evidence) => evidence.label.trim())
      .filter(Boolean)
      .slice(0, 3) ?? [];
  const reasoningDetails = [
    ...(details?.recommendation.details ?? []),
    ...(details?.uncertainty ? [details.uncertainty] : []),
  ]
    .map((line) => line.trim())
    .filter(Boolean);
  const quickIntent = availableIntents.find(
    (intent) => intent.type !== "ASK_COACH",
  );
  const previewTags = (details ? evidenceLabels : suggestion.tags).slice(0, 2);
  const workoutMeta = workoutIntent
    ? (() => {
        const preview = workoutIntent.preview;
        const sportKey =
          preview.sportDefinitionCode === "STRENGTH_TRAINING"
            ? "strength"
            : ["RUN", "CYCLING", "SWIM"].includes(preview.sportType)
              ? preview.sportType.toLowerCase()
              : "other";
        const durationMinutes = preview.summary.durationSeconds
          ? Math.round(preview.summary.durationSeconds / 60)
          : null;
        return [
          t(`todaySuggestionActions.sport.${sportKey}`),
          durationMinutes
            ? t("todaySuggestionActions.durationMinutes", {
                minutes: durationMinutes,
              })
            : null,
          details?.recommendation.intensity
            ? t(
                `todaySuggestionActions.intensity.${details.recommendation.intensity.toLowerCase()}`,
              )
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
      })()
    : null;
  const applyMutation = useMutation({
    mutationFn: (decision: PendingCoachDecision) =>
      confirmAndApplyCoachDecision(decision.id),
    onSuccess: async (_, decision) => {
      setOpen(false);
      toast.success(
        t(
          isOpenNextCoachDecision(decision)
            ? "decisionStack.startNextSuccess"
            : "decisionStack.applySuccess",
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        }),
        invalidateAfterPlanMutation(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() }),
      ]);
      if (isOpenNextCoachDecision(decision))
        router.push(coachCycleStartHref(decision));
    },
    onError: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        }),
        invalidateAfterPlanMutation(queryClient),
      ]);
    },
  });
  const rejectMutation = useMutation({
    mutationFn: (decisionId: string) => rejectCoachDecision(decisionId),
    onSuccess: async () => {
      setOpen(false);
      toast.success(t("decisionStack.rejectSuccess"));
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        }),
        queryClient.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
      ]);
    },
    onError: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.ai.pendingDecisions(),
      });
    },
  });
  const openInquiryMutation = useMutation({
    mutationFn: openCoachAssessmentCase,
    onSuccess: (result, caseId) => {
      setOpen(false);
      const params = new URLSearchParams({
        sid: result.sessionId,
        caseId,
        openReason: "athlete_state_assessment",
      });
      if (result.branchId) params.set("branchId", result.branchId);
      if (result.contextId) params.set("contextId", result.contextId);
      if (result.planId) params.set("planId", result.planId);
      router.push(`/ai-coach?${params.toString()}`);
    },
  });
  const workoutMutation = useMutation({
    mutationFn: (generationToken: string) =>
      createTodaySuggestionWorkout(generationToken),
    onSuccess: async (result) => {
      if (!result) {
        toast.error(t("todaySuggestionActions.workoutFailed"));
        return;
      }
      if (details) {
        await recordTodaySuggestionInteraction(details.suggestionId, {
          kind: "INTENT_SELECTED",
          intentType: "CREATE_TODAY_WORKOUT",
        }).catch(() => undefined);
      }
      setOpen(false);
      setWorkoutPreviewOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plans.active() }),
        queryClient.invalidateQueries({ queryKey: ["v2-home-today-advice"] }),
      ]);
      router.push(
        `/day/${encodeURIComponent(result.intent.scheduledDate)}?workout=${encodeURIComponent(result.workoutId)}`,
      );
    },
    onError: async (error) => {
      if (!(error instanceof ApiFetchError)) {
        toast.error(t("todaySuggestionActions.workoutFailed"));
        return;
      }
      if (
        error.errorCode === "TODAY_SUGGESTION_FACTS_CHANGED" ||
        error.errorCode === "TODAY_SUGGESTION_PROPOSAL_INVALID"
      ) {
        setOpen(false);
        setWorkoutPreviewOpen(false);
        toast.info(t("todaySuggestionActions.suggestionChanged"));
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() }),
          queryClient.invalidateQueries({
            queryKey: ["v2-home-today-advice"],
          }),
        ]);
        return;
      }
      if (error.errorCode === "TODAY_SUGGESTION_TRAINING_WINDOW_CLOSED") {
        setOpen(false);
        toast.info(t("todaySuggestionActions.trainingWindowClosed"));
        return;
      }
      if (error.errorCode === "TODAY_WORKOUT_ALREADY_EXISTS") {
        setOpen(false);
        toast.info(t("todaySuggestionActions.workoutAlreadyExists"));
        await queryClient.invalidateQueries({ queryKey: queryKeys.home.v2() });
        return;
      }
      toast.error(t("todaySuggestionActions.workoutFailed"));
    },
  });
  const reminderMutation = useMutation({
    mutationFn: async () => {
      if (!details) throw new Error("TODAY_SUGGESTION_UNAVAILABLE");
      const remindAt = new Date(reminderAt);
      if (Number.isNaN(remindAt.getTime())) {
        throw new Error("TODAY_SUGGESTION_REMINDER_TIME_INVALID");
      }
      return scheduleTodaySuggestionReminder(
        details.suggestionId,
        remindAt.toISOString(),
      );
    },
    onSuccess: async () => {
      if (details) {
        await recordTodaySuggestionInteraction(details.suggestionId, {
          kind: "INTENT_SELECTED",
          intentType: "SCHEDULE_REMINDER",
        }).catch(() => undefined);
      }
      setReminderOpen(false);
      toast.success(t("todaySuggestionActions.reminderScheduled"));
      await queryClient.invalidateQueries({
        queryKey: queryKeys.root.notifications,
      });
    },
    onError: () => toast.error(t("todaySuggestionActions.reminderFailed")),
  });
  const busy =
    applyMutation.isPending ||
    rejectMutation.isPending ||
    openInquiryMutation.isPending ||
    workoutMutation.isPending ||
    reminderMutation.isPending;
  const error =
    applyMutation.error ??
    rejectMutation.error ??
    openInquiryMutation.error ??
    workoutMutation.error ??
    reminderMutation.error;

  const recordPresented = useCallback(
    (frontId: string | null) => {
      if (
        frontId !== "suggestion" ||
        !details ||
        publicDemo.active ||
        presented.current.has(details.suggestionId)
      ) {
        return;
      }
      presented.current.add(details.suggestionId);
      void recordTodaySuggestionInteraction(details.suggestionId, {
        kind: "PRESENTED",
      }).catch(() => {
        presented.current.delete(details.suggestionId);
      });
    },
    [details, publicDemo.active],
  );
  useEffect(() => {
    recordPresented("suggestion");
  }, [recordPresented]);
  const navigateToTodaySuggestionCoach = async () => {
    if (!details || publicDemo.active) return;
    try {
      const resolved = await resolveTodaySuggestionContext(
        details.suggestionId,
      );
      if (!resolved?.sessionId || !resolved.context) {
        toast.info(t("todaySuggestionActions.suggestionChanged"));
        return;
      }
      const params = new URLSearchParams({
        sid: resolved.sessionId,
        intent: "today-suggestion",
        source: "home-today-suggestion",
        openReason: "today_suggestion",
      });
      if (!resolved.resumeExisting) {
        params.set("todaySuggestionId", details.suggestionId);
        params.set("prompt", t("todaySuggestionActions.coachPrompt"));
      }
      router.push(`/ai-coach?${params.toString()}`);
    } catch {
      toast.info(t("todaySuggestionActions.suggestionChanged"));
    }
  };
  const handleIntent = async (intent: TodaySuggestionIntent) => {
    if (!details || publicDemo.active) return;
    if (intent.type === "CREATE_TODAY_WORKOUT") {
      workoutMutation.mutate(details.suggestionId);
      return;
    }
    if (intent.type === "SCHEDULE_REMINDER") {
      setOpened({ kind: "suggestion" });
      setOpen(true);
      setReminderOpen(true);
      return;
    }
    await recordTodaySuggestionInteraction(details.suggestionId, {
      kind: "INTENT_SELECTED",
      intentType: intent.type,
    }).catch(() => undefined);
    setOpen(false);
    switch (intent.type) {
      case "OPEN_TODAY_WORKOUT":
        {
          const params = new URLSearchParams({ workout: intent.workoutId });
          if (intent.planId) params.set("planId", intent.planId);
          router.push(
            `/day/${encodeURIComponent(intent.scheduledDate)}?${params.toString()}`,
          );
        }
        return;
      case "OPEN_PLAN":
        router.push(`/plans/${encodeURIComponent(intent.planId)}`);
        return;
      case "OPEN_ASSESSMENT":
        openInquiryMutation.mutate(intent.caseId);
        return;
      case "OPEN_PROVIDER_SETTINGS":
        router.push("/account#connections");
        return;
      case "OPEN_IMPORT":
        router.push("/activities#import");
        return;
      case "OPEN_ACTIVITY_REVIEW":
        router.push(`/activities/${encodeURIComponent(intent.activityId)}`);
        return;
      case "OPEN_DECISION": {
        try {
          const current = await fetchCoachHomeReviewState();
          const matched = current.decisions.find(
            (item) => item.id === intent.decisionId,
          );
          if (!matched) {
            toast.info(t("todaySuggestionActions.suggestionChanged"));
            await queryClient.invalidateQueries({
              queryKey: ["v2-home-today-advice"],
            });
            return;
          }
          setOpened({ kind: "decision", decision: matched });
          setOpen(true);
        } catch {
          toast.info(t("todaySuggestionActions.suggestionChanged"));
        }
        return;
      }
      case "ASK_COACH": {
        await navigateToTodaySuggestionCoach();
        return;
      }
      case "VIEW_TOMORROW":
        router.push(`/day/${encodeURIComponent(intent.date)}`);
        return;
    }
  };
  const openSuggestionDetails = () => {
    applyMutation.reset();
    rejectMutation.reset();
    workoutMutation.reset();
    reminderMutation.reset();
    setOpened({ kind: "suggestion" });
    setOpen(true);
  };
  const decision = opened.kind === "decision" ? opened.decision : null;
  const openNext = decision ? isOpenNextCoachDecision(decision) : false;
  const decisionTitle = (item: PendingCoachDecision) =>
    t(
      isOpenNextCoachDecision(item)
        ? "decisionStack.startNextTitle"
        : "decisionStack.title",
    );
  const decisionSummary = (item: PendingCoachDecision) =>
    item.rationale?.trim() || t("decisionStack.confirmDescription");
  const coachHref = decision
    ? openNext
      ? coachCycleStartHref(decision)
      : `/ai-coach?branchId=${encodeURIComponent(decision.branchId)}&contextId=${encodeURIComponent(decision.contextId)}&planId=${encodeURIComponent(decision.planId)}&openReason=${encodeURIComponent(decision.openReason || "runtime_day_review")}`
    : "/ai-coach";

  return (
    <div ref={region} className="flex h-full min-w-0 flex-col gap-3 pc:gap-1.5">
      <div className="flex min-h-8 min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-mobile-caption text-muted-foreground pc:text-xs">
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">
            <span className="pc:hidden">
              {t("aiTodaySuggestion.mobileTitle")} · {suggestion.date} {suggestion.weekday}
            </span>
            <span className="hidden pc:inline">{suggestion.title}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5">
          <AccessGuardedLink
            href={
              details && !publicDemo.active
                ? `/ai-coach?todaySuggestionId=${encodeURIComponent(details.suggestionId)}&intent=today-suggestion&prompt=${encodeURIComponent(t("todaySuggestionActions.coachPrompt"))}`
                : "/ai-coach"
            }
            aria-label={t("header.askCoach")}
            className="pointer-events-auto inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-control bg-primary px-2.5 text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 pc:rounded-md pc:px-3"
          >
            <MessageCircle className="h-4 w-4" aria-hidden />
            <span className="text-xs font-semibold pc:text-[11px]">
              {t("header.askCoach")}
            </span>
          </AccessGuardedLink>
          {suggestionLeadingActions}
          <HomeAccessExtension />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-stretch gap-2">
        {suggestionPreviewLeading}
        <div className="flex min-w-0 flex-1">
          <article
            className="relative isolate flex min-h-[150px] min-w-0 flex-1 flex-col rounded-surface bg-surface-strong p-3 transition-colors hover:bg-surface-pressed pc:min-h-0 pc:bg-neutral-100 pc:px-4 pc:py-3 pc:pb-2 pc:hover:bg-neutral-200 pc:dark:bg-surface-strong pc:dark:hover:bg-muted"
            data-testid="today-advice"
          >
            <h2 className="truncate text-base font-semibold leading-[22px] pc:overflow-visible pc:whitespace-normal pc:text-sm pc:leading-5">
              {details?.headline || suggestion.title}
            </h2>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-5 text-muted-foreground pc:mt-2 pc:leading-6">
              {details?.summary || suggestion.summary}
            </p>
            <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 pt-3 pc:justify-start pc:pt-2">
              {previewTags.length > 0 ? (
                <div className="flex min-w-0 flex-1 basis-auto gap-1.5 pc:hidden">
                  {previewTags.map((tag) => (
                    <Badge key={tag} variant="outline" className="min-w-0 shrink border-transparent bg-card text-muted-foreground">
                      <span className="truncate">{tag}</span>
                    </Badge>
                  ))}
                </div>
              ) : null}
              {quickIntent ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="relative z-10 ms-auto h-auto min-h-8 min-w-0 max-w-full shrink-0 whitespace-normal break-words text-left disabled:pointer-events-auto pc:ms-0"
                  disabled={busy || publicDemo.active}
                  onClick={() => void handleIntent(quickIntent)}
                >
                  <ArrowRightCircle data-icon="inline-start" className="pc:hidden" aria-hidden />
                  {quickIntent.label}
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="absolute inset-0 h-full w-full scale-none! rounded-surface hover:bg-transparent pc:static pc:h-auto pc:min-h-8 pc:w-auto pc:max-w-full pc:whitespace-normal pc:break-words pc:text-left pc:hover:bg-muted after:absolute after:inset-0"
                aria-haspopup="dialog"
                data-front="true"
                onClick={openSuggestionDetails}
              >
                <span className="sr-only pc:not-sr-only">{t("todaySuggestionActions.viewSuggestion")}</span>
              </Button>
            </div>
          </article>
        </div>
      </div>
      <ResponsiveModal
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <ResponsiveModalContent
          desktopLayout="workspace"
          className="flex max-h-[85dvh] min-h-[50dvh] flex-col gap-0 overflow-hidden p-0 pc:right-auto pc:bottom-auto pc:min-h-0 pc:p-0"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            region.current
              ?.querySelector<HTMLButtonElement>('[data-front="true"]')
              ?.focus({ preventScroll: true });
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <ResponsiveModalHeader className="shrink-0 px-4 pt-5 pb-3 pr-16 text-left sm:text-left">
            <ResponsiveModalTitle>
              {decision
                ? decisionTitle(decision)
                : details?.headline || suggestion.title}
            </ResponsiveModalTitle>
            <ResponsiveModalDescription>
              {decision?.planTitle ||
                [suggestion.date, suggestion.weekday]
                  .map((value) => value.trim())
                  .filter(Boolean)
                  .join("  ")}
            </ResponsiveModalDescription>
          </ResponsiveModalHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pb-4">
            <p className="whitespace-pre-wrap text-base leading-6">
              {decision
                ? decisionSummary(decision)
                : details?.summary || suggestion.summary}
            </p>
            {decision ? (
              <>
                <p className="text-sm leading-5 text-muted-foreground">
                  {decisionImpact(t, decision)}
                </p>
                {openNext ? (
                  <p className="text-sm leading-5 text-muted-foreground">
                    {t("decisionStack.startNextConfirmDescription")}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                {suggestion.weatherAttribution ? (
                  <p className="text-xs text-muted-foreground">
                    {suggestion.weatherAttribution.legalPageUrl ? (
                      <a
                        href={suggestion.weatherAttribution.legalPageUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                      >
                        {t("aiTodaySuggestion.weatherAttribution", {
                          serviceName:
                            suggestion.weatherAttribution.serviceName,
                        })}
                      </a>
                    ) : (
                      t("aiTodaySuggestion.weatherAttribution", {
                        serviceName: suggestion.weatherAttribution.serviceName,
                      })
                    )}
                  </p>
                ) : null}
                {details &&
                (evidenceLabels.length > 0 || reasoningDetails.length > 0) ? (
                  <section className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t("todaySuggestionActions.reasoning")}
                    </p>
                    {evidenceLabels.length > 0 ? (
                      <CardTags tags={evidenceLabels} />
                    ) : null}
                    {reasoningDetails.length > 0 ? (
                      <div className="space-y-1.5 rounded-md bg-muted/45 px-3 py-2.5 text-sm leading-5 text-muted-foreground">
                        {reasoningDetails.map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ) : !details ? (
                  <CardTags tags={suggestion.tags} />
                ) : null}
                {details ? (
                  workoutIntent ? (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("todaySuggestionActions.workoutProposal")}
                      </p>
                      <PlanWorkoutListRow
                        displayKind="upcoming"
                        title={workoutIntent.preview.name}
                        subtitle={workoutIntent.preview.notes}
                        meta={workoutMeta}
                        onOpen={() => {
                          setOpen(false);
                          setWorkoutPreviewOpen(true);
                        }}
                      />
                      <p className="text-xs leading-5 text-muted-foreground">
                        {t("todaySuggestionActions.independentWorkoutNote")}
                      </p>
                    </div>
                  ) : null
                ) : null}
              </>
            )}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {isCoachApplyNotAppliedError(error)
                  ? t("decisionStack.applyFailed")
                  : error instanceof Error
                    ? error.message
                    : t("decisionStack.applyFailed")}
              </p>
            ) : null}
          </div>
          <ResponsiveModalFooter className="block shrink-0 space-y-2 sm:block pc:space-y-0 px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
            {decision ? (
              <Button
                type="button"
                size="dialog-action"
                className="w-full"
                disabled={busy}
                aria-busy={applyMutation.isPending}
                onClick={() => {
                  rejectMutation.reset();
                  applyMutation.mutate(decision);
                }}
              >
                {t(
                  openNext
                    ? "decisionStack.startNext"
                    : "decisionStack.confirm",
                )}
              </Button>
            ) : opened.kind === "suggestion" && primaryIntent ? (
              <Button
                type="button"
                size="dialog-action"
                className="w-full"
                disabled={busy || publicDemo.active}
                aria-busy={busy}
                onClick={() => void handleIntent(primaryIntent)}
              >
                {workoutMutation.isPending || reminderMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                {primaryIntent.label}
              </Button>
            ) : null}
            {opened.kind === "suggestion" && secondaryIntents.length ? (
              <div data-dialog-actions className="grid gap-2 sm:grid-cols-2">
                {secondaryIntents.slice(0, 2).map((intent) => (
                  <Button
                    key={intent.type}
                    type="button"
                    size="dialog-action"
                    variant="ghost"
                    disabled={busy || publicDemo.active}
                    onClick={() => void handleIntent(intent)}
                  >
                    {intent.type === "SCHEDULE_REMINDER" ? (
                      <Bell className="h-4 w-4" aria-hidden />
                    ) : null}
                    {intent.label}
                  </Button>
                ))}
              </div>
            ) : null}
            {opened.kind === "suggestion" && reminderOpen ? (
              <div className="flex items-end gap-2 rounded-md bg-muted/45 p-2">
                <label className="min-w-0 flex-1 space-y-1 text-xs font-medium">
                  <span>{t("todaySuggestionActions.remindAt")}</span>
                  <Input
                    type="datetime-local"
                    value={reminderAt}
                    min={localDateTimeInput(new Date(Date.now() + 5 * 60_000))}
                    max={
                      details?.validUntil
                        ? localDateTimeInput(new Date(details.validUntil))
                        : undefined
                    }
                    onChange={(event) => setReminderAt(event.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => reminderMutation.mutate()}
                >
                  {reminderMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : null}
                  {t("todaySuggestionActions.schedule")}
                </Button>
              </div>
            ) : null}
            <div className="flex gap-2">
              {decision ? (
                <Button
                  type="button"
                  size="dialog-action"
                  variant="ghost"
                  className="flex-1"
                  disabled={busy}
                  aria-busy={rejectMutation.isPending}
                  onClick={() => {
                    applyMutation.reset();
                    rejectMutation.mutate(decision.id);
                  }}
                >
                  {t(
                    openNext
                      ? "decisionStack.startNextDismiss"
                      : "decisionStack.dismiss",
                  )}
                </Button>
              ) : null}
              {opened.kind !== "suggestion" || !details ? (
                <AccessGuardedLink
                  href={coachHref}
                  aria-disabled={busy || undefined}
                  tabIndex={busy ? -1 : undefined}
                  onClick={(event) => {
                    if (busy) event.preventDefault();
                  }}
                  className={`${buttonVariants({ variant: decision ? "ghost" : "default", size: "dialog-action" })} flex-1`}
                >
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  {t("header.askCoach")}
                </AccessGuardedLink>
              ) : null}
            </div>
          </ResponsiveModalFooter>
        </ResponsiveModalContent>
      </ResponsiveModal>
      {workoutIntent ? (
        <ResponsiveModal
          open={workoutPreviewOpen}
          onOpenChange={(next) => {
            if (busy) return;
            setWorkoutPreviewOpen(next);
            if (!next) setOpen(true);
          }}
        >
          <ResponsiveModalContent desktopLayout="workspace" className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 pc:right-auto pc:bottom-auto pc:w-[min(92vw,520px)] pc:p-0">
            <ResponsiveModalHeader className="shrink-0 px-4 pt-5 pb-3 pr-16 text-left sm:text-left">
              <ResponsiveModalTitle>
                {workoutIntent.preview.name}
              </ResponsiveModalTitle>
              <ResponsiveModalDescription>
                {workoutMeta}
              </ResponsiveModalDescription>
            </ResponsiveModalHeader>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
              <PlanWorkoutListRow
                displayKind="upcoming"
                title={workoutIntent.preview.name}
                subtitle={workoutIntent.preview.notes}
                meta={workoutMeta}
              />
              <div className="overflow-hidden rounded-md bg-muted/35">
                <WorkoutRenderer
                  workout={workoutIntent.preview}
                  density="DETAIL"
                />
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("todaySuggestionActions.independentWorkoutNote")}
              </p>
            </div>
            <ResponsiveModalFooter className="block shrink-0 sm:block px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                size="dialog-action"
                className="w-full"
                disabled={busy || publicDemo.active}
                aria-busy={workoutMutation.isPending}
                onClick={() => {
                  if (!details) return;
                  workoutMutation.mutate(details.suggestionId);
                }}
              >
                {workoutMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : null}
                {workoutIntent.label}
              </Button>
            </ResponsiveModalFooter>
          </ResponsiveModalContent>
        </ResponsiveModal>
      ) : null}
    </div>
  );
}

function CardTags({ tags }: { tags: string[] }) {
  return (
    <span className="flex min-w-0 flex-nowrap gap-1.5 overflow-hidden">
      {tags.map((tag, index) => (
        <span
          key={`${tag}-${index}`}
          className="max-w-[9.5rem] truncate rounded-md bg-white/90 px-2 py-1 text-mobile-caption text-muted-foreground dark:bg-black/28 pc:text-[11px]"
        >
          {tag}
        </span>
      ))}
    </span>
  );
}

function decisionImpact(
  t: ReturnType<typeof useTranslations>,
  decision: PendingCoachDecision,
) {
  if (isOpenNextCoachDecision(decision)) {
    return t("decisionStack.startNextImpact", {
      name: decision.planTitle || t("decisionStack.unnamedWorkout"),
    });
  }
  const name = decision.workout.name || t("decisionStack.unnamedWorkout");
  if (decision.decisionType === "PLAN_WORKOUT_STATUS") {
    return t("decisionStack.skipImpact", { name });
  }
  if (
    decision.decisionType === "PLAN_WORKOUT_ADD" ||
    decision.decisionType === "PLAN_WORKOUT_RESCHEDULE"
  ) {
    return (
      decision.adjustment?.after?.summary ||
      decision.adjustment?.after?.name ||
      decision.rationale ||
      name
    );
  }
  if (decision.decisionType === "PLAN_WORKOUT_UPDATE") {
    const after =
      decision.adjustment?.after?.summary ||
      decision.adjustment?.after?.name ||
      name;
    const kind = decision.adjustment?.kind;
    if (kind === "reduce_volume") {
      return t("decisionStack.reduceVolumeImpact", { name, after });
    }
    if (kind === "reduce_intensity") {
      return t("decisionStack.reduceIntensityImpact", { name, after });
    }
    if (
      kind === "replace_next" ||
      kind === "increase_volume" ||
      kind === "increase_intensity"
    ) {
      return after;
    }
    return t("decisionStack.recoveryImpact", { name, after });
  }
  return t("decisionStack.postponeImpact", { name });
}
