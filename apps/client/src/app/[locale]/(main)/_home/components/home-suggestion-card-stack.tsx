"use client";

import {
  ArrowRight01Icon,
  BubbleChatIcon,
  Calendar03Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { queryKeys } from "@/lib/query-keys";
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TodayAdviceCardSkeleton } from "@/components/charts/ChartSkeleton";
import { AiDataConsentDialog } from "@/components/ai-consent/AiDataConsentDialog";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import { Link, useRouter } from "@/i18n/navigation";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import {
  AccessOptionsDialog,
  HomeAccessExtension,
} from "@deployment/managed-ui";
import { ApiFetchError } from "@/lib/api-error";
import {
  recordTodaySuggestionInteraction,
  resolveTodaySuggestionContext,
  type TodaySuggestionAccessState,
  type TodaySuggestionPayloadV3,
  type TodaySuggestionRefreshState,
} from "@/api/ai-today-suggestion";

export const TODAY_SUGGESTION_PRESENTED_STORAGE_PREFIX =
  "tl:today-suggestion-presented:";

export function buildTodaySuggestionPresentedKey(args: {
  userId?: string | null;
  suggestionId: string;
  generationToken?: string | null;
}): string {
  const userPart = args.userId?.trim() || "anonymous";
  const suggestionPart = args.suggestionId.trim();
  const tokenPart = args.generationToken?.trim();
  const suffix = tokenPart
    ? `${userPart}:${suggestionPart}:${tokenPart}`
    : `${userPart}:${suggestionPart}`;
  return `${TODAY_SUGGESTION_PRESENTED_STORAGE_PREFIX}${suffix}`;
}

function hasRecordedPresentedInSession(storageKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

function markRecordedPresentedInSession(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey, "1");
  } catch {
    // Ignore storage quota/privacy-mode errors and rely on in-memory dedup.
  }
}

function unmarkRecordedPresentedInSession(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors when sessionStorage is unavailable.
  }
}

function canRecordSuggestionInteraction(
  suggestion: TodaySuggestionPayloadV3 | null,
  options?: { intentType?: "ASK_COACH" },
): boolean {
  if (!suggestion?.generationToken) return false;
  if (suggestion.validUntil) {
    const validUntilMs = Date.parse(suggestion.validUntil);
    if (Number.isFinite(validUntilMs) && validUntilMs <= Date.now()) {
      return false;
    }
  }
  if (options?.intentType) {
    return suggestion.primaryIntent?.type === options.intentType;
  }
  return true;
}

type SuggestionCard = {
  title: string;
  headline?: string;
  date: string;
  weekday: string;
  summary: string;
  tags: string[];
  weatherAttribution: V2HomeTodayAdvice["weatherAttribution"] | null;
  payload?: TodaySuggestionPayloadV3 | null;
};

export function HomeSuggestionCardStack({
  suggestion,
  accessState = "ENABLED",
  refreshState = "IDLE",
  suggestionLeadingActions,
  suggestionPreviewLeading,
  isLoading = false,
  isConsentRequired = false,
  isAiNotConfigured = false,
  isAccessDenied = false,
  canRecordInteractions = true,
  onMarkOpened,
  onRetry,
}: {
  suggestion: SuggestionCard;
  accessState?: TodaySuggestionAccessState;
  refreshState?: TodaySuggestionRefreshState;
  suggestionLeadingActions?: ReactNode;
  suggestionPreviewLeading?: ReactNode;
  isLoading?: boolean;
  isConsentRequired?: boolean;
  isAiNotConfigured?: boolean;
  isAccessDenied?: boolean;
  canRecordInteractions?: boolean;
  onMarkOpened?: (generationToken: string) => void;
  onRetry?: () => void;
}) {
  const t = useTranslations("V2HomePage");
  const tShared = useTranslations("SharedUI");
  const format = useFormatter();
  const router = useRouter();
  const consentRequired = useIsAiDataConsentRequired();
  const publicDemo = usePublicDemo();
  const viewerSession = useViewerSession();
  const viewerSessionPending = Boolean(viewerSession.isPending);
  const viewerUserId = viewerSession.data?.user?.id ?? null;
  const coachPanel = useCoachPanel();
  const queryClient = useQueryClient();
  const presented = useRef(new Set<string>());
  const headlineId = useId();
  const [openingCoach, setOpeningCoach] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [accessDialogOpen, setAccessDialogOpen] = useState(false);

  const effectiveAccessState: TodaySuggestionAccessState = isConsentRequired
    ? "AI_DISABLED"
    : isAiNotConfigured
      ? "AI_NOT_CONFIGURED"
      : isAccessDenied
        ? "ACCESS_DENIED"
        : accessState;

  const payload =
    effectiveAccessState === "ENABLED" ? (suggestion.payload ?? null) : null;
  const hasPayload = Boolean(payload?.summary?.trim());
  const hasUnreadUpdate = Boolean(payload?.hasUnreadUpdate);
  const proactiveSignal = payload?.proactiveSignal ?? null;

  const headline =
    payload?.headline || suggestion.headline || suggestion.title;
  const fullSummary = payload?.summary || suggestion.summary;
  const allEvidenceLabels =
    payload?.evidence
      .map((evidence) => evidence.label.trim())
      .filter(Boolean) ?? [];
  const detailTags = payload ? allEvidenceLabels : suggestion.tags;
  const previewTags = detailTags.slice(0, 2);
  const canAskCoach =
    effectiveAccessState === "ENABLED" &&
    hasPayload &&
    Boolean(payload?.primaryIntent);
  const weatherAttribution =
    payload?.weatherAttribution ?? suggestion.weatherAttribution ?? null;

  const generatedTimeLabel = (() => {
    const raw = payload?.generatedAt;
    if (!raw) return null;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    return format.dateTime(parsed, { hour: "2-digit", minute: "2-digit" });
  })();

  const detailSubtitle = [
    `${suggestion.date} ${suggestion.weekday}`.trim(),
    generatedTimeLabel,
  ]
    .filter(Boolean)
    .join(" · ");

  const recordPresented = useCallback(() => {
    if (
      !canRecordInteractions ||
      !payload ||
      publicDemo.active ||
      viewerSessionPending ||
      !canRecordSuggestionInteraction(payload)
    ) {
      return;
    }
    const dedupKey = buildTodaySuggestionPresentedKey({
      userId: viewerUserId,
      suggestionId: payload.generationToken,
      generationToken: payload.generationToken,
    });
    if (
      presented.current.has(dedupKey) ||
      hasRecordedPresentedInSession(dedupKey)
    ) {
      presented.current.add(dedupKey);
      return;
    }
    presented.current.add(dedupKey);
    markRecordedPresentedInSession(dedupKey);
    void recordTodaySuggestionInteraction(payload.generationToken, {
      kind: "PRESENTED",
    }).catch((error) => {
      if (error instanceof ApiFetchError && error.status === 404) {
        void queryClient.invalidateQueries({
          queryKey: ["v2-home-today-advice"],
        });
        return;
      }
      presented.current.delete(dedupKey);
      unmarkRecordedPresentedInSession(dedupKey);
    });
  }, [
    canRecordInteractions,
    payload,
    publicDemo.active,
    queryClient,
    viewerSessionPending,
    viewerUserId,
  ]);

  useEffect(() => {
    recordPresented();
  }, [recordPresented]);

  const markOpened = useCallback(() => {
    if (
      payload?.generationToken &&
      payload.hasUnreadUpdate &&
      !publicDemo.active
    ) {
      onMarkOpened?.(payload.generationToken);
    }
  }, [
    onMarkOpened,
    payload?.generationToken,
    payload?.hasUnreadUpdate,
    publicDemo.active,
  ]);

  const handleOpenDetail = useCallback(() => {
    markOpened();
    setDetailOpen(true);
  }, [markOpened]);

  const handleAskTrainingloadAi = async () => {
    if (openingCoach || publicDemo.active) return;
    if (effectiveAccessState === "AI_NOT_CONFIGURED") {
      router.push("/settings#self-host-ai");
      return;
    }
    if (effectiveAccessState === "AI_DISABLED") {
      if (consentRequired) {
        setConsentDialogOpen(true);
      }
      return;
    }
    if (effectiveAccessState === "ACCESS_DENIED") {
      setAccessDialogOpen(true);
      return;
    }
    markOpened();

    const basePrompt =
      (payload?.primaryIntent?.type === "ASK_COACH" &&
        payload.primaryIntent.prompt?.trim()) ||
      t("todaySuggestionActions.coachPrompt");
    const detailedPrompt = fullSummary
      ? `${basePrompt}\n\n${headline}\n${fullSummary}`
      : basePrompt;

    if (!payload) {
      coachPanel.openWithPrompt({
        prompt: detailedPrompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
      return;
    }

    const invalidateAdvice = () => {
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
    };

    setOpeningCoach(true);
    try {
      if (
        canRecordInteractions &&
        canRecordSuggestionInteraction(payload, { intentType: "ASK_COACH" })
      ) {
        void recordTodaySuggestionInteraction(payload.generationToken, {
          kind: "INTENT_SELECTED",
          intentType: "ASK_COACH",
        }).catch((error) => {
          if (error instanceof ApiFetchError && error.status === 404) {
            invalidateAdvice();
          }
        });
      }

      let resolved: Awaited<
        ReturnType<typeof resolveTodaySuggestionContext>
      > | null = null;
      try {
        resolved = await resolveTodaySuggestionContext(payload.generationToken);
      } catch (error) {
        if (error instanceof ApiFetchError) {
          if (error.status === 403) {
            if (consentRequired) {
              setConsentDialogOpen(true);
              void queryClient.invalidateQueries({
                queryKey: queryKeys.ai.dataConsent(),
              });
            }
            invalidateAdvice();
            void queryClient.invalidateQueries({
              queryKey: queryKeys.home.v2(),
            });
            return;
          }
          if (error.status === 401) {
            return;
          }
          if (error.status === 404) {
            invalidateAdvice();
            coachPanel.openWithPrompt({
              prompt: basePrompt,
              intent: "today-suggestion",
              openReason: "today_suggestion",
            });
            return;
          }
        }
        coachPanel.openWithPrompt({
          prompt: detailedPrompt,
          intent: "today-suggestion",
          openReason: "today_suggestion",
        });
        return;
      }

      if (!resolved || resolved.status === "UNAVAILABLE") {
        invalidateAdvice();
        coachPanel.openWithPrompt({
          prompt: basePrompt,
          intent: "today-suggestion",
          openReason: "today_suggestion",
        });
        return;
      }

      if (resolved.status === "UPDATED") {
        invalidateAdvice();
      }

      if (resolved.sessionId && resolved.context) {
        const resumeExisting = Boolean(resolved.resumeExisting);
        if (!resumeExisting) {
          void queryClient.removeQueries({
            queryKey: queryKeys.aiCoach.messages(resolved.sessionId),
          });
        }
        const canAttachDetails =
          !resumeExisting && resolved.status === "CURRENT";
        coachPanel.openWithPrompt({
          prompt: resumeExisting
            ? ""
            : canAttachDetails
              ? detailedPrompt
              : basePrompt,
          intent: "today-suggestion",
          sessionId: resolved.sessionId,
          resumeExisting,
          todaySuggestionId: payload.generationToken,
          openReason: "today_suggestion",
        });
        return;
      }

      coachPanel.openWithPrompt({
        prompt: resolved.status === "CURRENT" ? detailedPrompt : basePrompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
    } finally {
      setOpeningCoach(false);
    }
  };

  const renderCardBody = () => {
    if (isLoading) {
      return (
        <div
          className="w-full"
          role="status"
          data-testid="today-advice-skeleton"
        >
          <span className="sr-only">{tShared("loadingEllipsis")}</span>
          <TodayAdviceCardSkeleton className="min-h-[132px] pc:min-h-[124px]" />
        </div>
      );
    }

    // State C: AI provider not configured (Self-host / Desktop BYOK key missing)
    if (effectiveAccessState === "AI_NOT_CONFIGURED") {
      return (
        <article
          data-testid="today-advice"
          data-access-state="AI_NOT_CONFIGURED"
          className="relative isolate flex min-h-[132px] min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
        >
          <div className="space-y-1">
            <h3
              id={headlineId}
              className="text-base font-semibold leading-[22px] text-foreground pc:text-sm pc:leading-5"
            >
              {t("aiTodaySuggestion.aiNotConfiguredHeadline")}
            </h3>
            <p className="text-sm leading-5 text-muted-foreground pc:leading-6">
              {t("aiTodaySuggestion.aiNotConfiguredSummary")}
            </p>
          </div>
          <div className="flex items-center justify-end">
            <Button asChild size="sm" variant="outline">
              <Link href="/settings#self-host-ai">
                {t("aiTodaySuggestion.configureAiProvider")}
              </Link>
            </Button>
          </div>
        </article>
      );
    }

    // State D: AI data consent disabled (Cloud only)
    if (effectiveAccessState === "AI_DISABLED") {
      return (
        <article
          data-testid="today-advice"
          data-access-state="AI_DISABLED"
          className="relative isolate flex min-h-[132px] min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
        >
          <div className="space-y-1">
            <h3
              id={headlineId}
              className="text-base font-semibold leading-[22px] text-foreground pc:text-sm pc:leading-5"
            >
              {t("aiTodaySuggestion.aiDisabledHeadline")}
            </h3>
            <p className="text-sm leading-5 text-muted-foreground pc:leading-6">
              {t("aiTodaySuggestion.aiDisabledSummary")}
            </p>
          </div>
          {consentRequired ? (
            <div className="flex items-center justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConsentDialogOpen(true)}
              >
                {t("aiTodaySuggestion.enableAiConsent")}
              </Button>
            </div>
          ) : null}
        </article>
      );
    }

    // State D: Membership / feature access denied
    if (effectiveAccessState === "ACCESS_DENIED") {
      return (
        <article
          data-testid="today-advice"
          data-access-state="ACCESS_DENIED"
          className="relative isolate flex min-h-[132px] min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
        >
          <div className="space-y-1">
            <h3
              id={headlineId}
              className="text-base font-semibold leading-[22px] text-foreground pc:text-sm pc:leading-5"
            >
              {t("aiTodaySuggestion.accessDeniedHeadline")}
            </h3>
            <p className="text-sm leading-5 text-muted-foreground pc:leading-6">
              {t("aiTodaySuggestion.accessDeniedSummary")}
            </p>
          </div>
          <div className="flex items-center justify-end">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => setAccessDialogOpen(true)}
            >
              {t("aiTodaySuggestion.unlockMembership")}
            </Button>
          </div>
        </article>
      );
    }

    // State E: ENABLED with no historical generated AI suggestion yet
    if (!hasPayload) {
      const isSyncing = refreshState === "SYNCING";
      const isGenerating = refreshState === "GENERATING";
      const statusHeadline = isSyncing
        ? t("aiTodaySuggestion.syncingHeadline")
        : isGenerating
          ? t("aiTodaySuggestion.generatingHeadline")
          : t("aiTodaySuggestion.errorHeadline");
      const statusSummary = isSyncing
        ? t("aiTodaySuggestion.syncingSummary")
        : isGenerating
          ? t("aiTodaySuggestion.generatingSummary")
          : t("aiTodaySuggestion.loadFailed");

      return (
        <article
          data-testid="today-advice"
          data-access-state="ENABLED"
          data-refresh-state={refreshState}
          className="relative isolate flex min-h-[132px] min-w-0 flex-1 flex-col justify-between gap-3 rounded-card bg-card p-3 shadow-card sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {isSyncing || isGenerating ? (
                <HugeIcon
                  icon={Loading03Icon}
                  className="h-4 w-4 shrink-0 animate-spin text-muted-foreground"
                  aria-hidden
                />
              ) : null}
              <h3
                id={headlineId}
                className="text-base font-semibold leading-[22px] text-foreground pc:text-sm pc:leading-5"
              >
                {statusHeadline}
              </h3>
            </div>
            <p className="text-sm leading-5 text-muted-foreground pc:leading-6">
              {statusSummary}
            </p>
          </div>
          {!isSyncing && !isGenerating && onRetry ? (
            <div className="flex items-center justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRetry}
              >
                {t("aiTodaySuggestion.retryAction")}
              </Button>
            </div>
          ) : null}
        </article>
      );
    }

    // State A / B: ENABLED + genuine AI suggestion (SWR preserved during SYNCING/GENERATING/ERROR)
    const refreshBadgeLabel =
      refreshState === "SYNCING"
        ? t("aiTodaySuggestion.syncingBadge")
        : refreshState === "GENERATING"
          ? t("aiTodaySuggestion.generatingBadge")
          : null;

    return (
      <article
        role="button"
        tabIndex={0}
        aria-labelledby={headlineId}
        aria-haspopup="dialog"
        data-testid="today-advice"
        data-access-state="ENABLED"
        data-refresh-state={refreshState}
        data-unread={hasUnreadUpdate ? "true" : "false"}
        onClick={handleOpenDetail}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter") {
            event.preventDefault();
            handleOpenDetail();
          } else if (event.key === " ") {
            event.preventDefault();
          }
        }}
        onKeyUp={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === " ") {
            event.preventDefault();
            handleOpenDetail();
          }
        }}
        className={`@container/today-advice relative isolate flex min-h-[132px] min-w-0 flex-1 cursor-pointer flex-col rounded-card bg-card p-3 shadow-card transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4 ${
          hasUnreadUpdate ? "ring-1 ring-primary/40" : ""
        }`}
      >
        <div className="flex min-w-0 flex-col items-start gap-2 @min-[420px]/today-advice:flex-row @min-[420px]/today-advice:items-start @min-[420px]/today-advice:justify-between @min-[420px]/today-advice:gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            {hasUnreadUpdate ? (
              <span
                data-testid="today-advice-unread-indicator"
                aria-label={t("aiTodaySuggestion.newInsightBadge")}
                className="mt-2 inline-block size-2 shrink-0 rounded-full bg-primary"
              />
            ) : null}
            <h3
              id={headlineId}
              className="line-clamp-2 w-full min-w-0 flex-1 break-words text-base font-semibold leading-[22px] pc:line-clamp-none pc:text-sm pc:leading-5 @min-[420px]/today-advice:w-auto"
            >
              {headline}
            </h3>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {refreshBadgeLabel ? (
              <Badge
                variant="outline"
                data-testid="today-advice-refresh-badge"
                className="gap-1 bg-muted text-muted-foreground"
              >
                <HugeIcon
                  icon={Loading03Icon}
                  className="h-3 w-3 animate-spin"
                  aria-hidden
                />
                <span>{refreshBadgeLabel}</span>
              </Badge>
            ) : null}
            {canAskCoach ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="relative z-10 -ml-2 hidden h-auto min-h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-left text-muted-foreground hover:text-foreground disabled:pointer-events-auto md:inline-flex @min-[420px]/today-advice:ml-0 @min-[420px]/today-advice:-mr-1 @min-[420px]/today-advice:-mt-1"
                disabled={openingCoach || publicDemo.active}
                aria-busy={openingCoach}
                data-front="true"
                onClick={(event) => {
                  event.stopPropagation();
                  void handleAskTrainingloadAi();
                }}
                onKeyDown={(event) => event.stopPropagation()}
                onKeyUp={(event) => event.stopPropagation()}
              >
                {openingCoach ? (
                  <HugeIcon
                    icon={Loading03Icon}
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden
                  />
                ) : (
                  <HugeIcon
                    icon={BubbleChatIcon}
                    className="h-3.5 w-3.5"
                    aria-hidden
                  />
                )}
                {t("todaySuggestionActions.askTrainingloadAi")}
              </Button>
            ) : null}
          </div>
        </div>
        <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-5 text-muted-foreground pc:mt-2 pc:leading-6">
          {fullSummary}
        </p>
        {proactiveSignal?.suggestedAction ? (
          <p
            data-testid="today-advice-proactive-action"
            className="mt-2 line-clamp-2 text-xs font-medium text-foreground"
          >
            {proactiveSignal.suggestedAction}
          </p>
        ) : null}
        {fullSummary ? (
          <div className="mt-2 hidden items-center justify-end gap-1 text-caption font-medium text-muted-foreground transition-colors group-hover:text-foreground pc:flex">
            <span>{t("todaySuggestionActions.viewFullAdvice")}</span>
            <HugeIcon
              icon={ArrowRight01Icon}
              className="size-3.5"
              aria-hidden="true"
            />
          </div>
        ) : null}
        {weatherAttribution ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {weatherAttribution.legalPageUrl ? (
              <a
                href={weatherAttribution.legalPageUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
                className="relative z-10 underline underline-offset-2"
              >
                {t("aiTodaySuggestion.weatherAttribution", {
                  serviceName: weatherAttribution.serviceName,
                })}
              </a>
            ) : (
              t("aiTodaySuggestion.weatherAttribution", {
                serviceName: weatherAttribution.serviceName,
              })
            )}
          </p>
        ) : null}
        {previewTags.length > 0 ? (
          <div className="mt-auto flex min-w-0 flex-wrap items-center gap-2 pt-2 sm:pt-3 pc:hidden">
            {previewTags.map((tag) => (
              <Badge
                key={tag}
                variant="outline"
                className="min-w-0 shrink bg-muted text-muted-foreground"
              >
                <span className="truncate">{tag}</span>
              </Badge>
            ))}
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <div className="flex h-full min-w-0 flex-col gap-2 sm:gap-3">
      <div
        data-testid="today-advice-header"
        className="flex min-w-0 items-center justify-between gap-2 max-md:min-h-7 md:px-1"
      >
        <h2 className="flex min-w-0 items-center gap-2 text-mobile-caption font-normal text-muted-foreground md:text-sm md:font-semibold md:leading-5 md:text-foreground">
          <HugeIcon
            icon={Calendar03Icon}
            className="h-3.5 w-3.5 shrink-0 md:hidden"
            aria-hidden
          />
          <span className="min-w-0 truncate">
            <span className="md:hidden">
              {t("aiTodaySuggestion.mobileTitle")} · {suggestion.date}{" "}
              {suggestion.weekday}
            </span>
            <span className="hidden md:inline">{suggestion.title}</span>
          </span>
        </h2>
        <div
          data-testid="today-advice-header-actions"
          className="flex shrink-0 items-center justify-end gap-2 empty:hidden"
        >
          {suggestionLeadingActions}
          <HomeAccessExtension />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-stretch gap-2">
        {suggestionPreviewLeading}
        <div className="flex min-w-0 flex-1">{renderCardBody()}</div>
      </div>

      <AdaptiveDialog open={detailOpen} onOpenChange={setDetailOpen}>
        <AdaptiveDialogContent
          desktopLayout="workspace"
          desktopClassName="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl pc:p-0"
          mobileClassName="max-h-[88dvh] p-0"
        >
          <AdaptiveDialogHeader className="shrink-0 space-y-1 px-5 pb-3 pt-5 text-left">
            <AdaptiveDialogTitle className="pr-8 text-base font-semibold leading-snug">
              {headline}
            </AdaptiveDialogTitle>
            {detailSubtitle ? (
              <AdaptiveDialogDescription className="text-xs text-muted-foreground">
                {detailSubtitle}
              </AdaptiveDialogDescription>
            ) : (
              <AdaptiveDialogDescription className="sr-only">
                {t("todaySuggestionActions.viewSuggestion")}
              </AdaptiveDialogDescription>
            )}
          </AdaptiveDialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-5">
            <p
              data-testid="today-advice-full-summary"
              className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground"
            >
              {fullSummary}
            </p>
            {proactiveSignal?.suggestedAction ? (
              <div className="space-y-1 rounded-control bg-surface p-3">
                <div className="text-caption font-medium text-muted-foreground">
                  {t("aiTodaySuggestion.suggestedActionLabel")}
                </div>
                <p className="text-sm leading-5 text-foreground">
                  {proactiveSignal.suggestedAction}
                </p>
              </div>
            ) : null}
            {detailTags.length > 0 ? (
              <div className="space-y-2 rounded-control bg-surface p-3">
                <div className="text-caption font-medium text-muted-foreground">
                  {t("todaySuggestionActions.reasoning")}
                </div>
                <div className="flex flex-wrap gap-2">
                  {detailTags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="bg-card text-foreground"
                    >
                      {tag}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
            {weatherAttribution ? (
              <p className="text-xs text-muted-foreground">
                {weatherAttribution.legalPageUrl ? (
                  <a
                    href={weatherAttribution.legalPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    {t("aiTodaySuggestion.weatherAttribution", {
                      serviceName: weatherAttribution.serviceName,
                    })}
                  </a>
                ) : (
                  t("aiTodaySuggestion.weatherAttribution", {
                    serviceName: weatherAttribution.serviceName,
                  })
                )}
              </p>
            ) : null}
          </div>
          <AdaptiveDialogFooter className="shrink-0 flex-row items-center justify-end gap-2 bg-surface px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDetailOpen(false)}
            >
              {tShared("close")}
            </Button>
            {canAskCoach ? (
              <Button
                type="button"
                size="sm"
                className="gap-2"
                disabled={openingCoach || publicDemo.active}
                aria-busy={openingCoach}
                onClick={() => {
                  setDetailOpen(false);
                  void handleAskTrainingloadAi();
                }}
              >
                {openingCoach ? (
                  <HugeIcon
                    icon={Loading03Icon}
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden
                  />
                ) : (
                  <HugeIcon
                    icon={BubbleChatIcon}
                    className="h-3.5 w-3.5"
                    aria-hidden
                  />
                )}
                {t("todaySuggestionActions.askTrainingloadAi")}
              </Button>
            ) : null}
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>

      {consentRequired && consentDialogOpen ? (
        <AiDataConsentDialog
          open={consentDialogOpen}
          source="HOME_REMINDER"
          onOpenChange={setConsentDialogOpen}
        />
      ) : null}

      {accessDialogOpen ? (
        <AccessOptionsDialog
          open={accessDialogOpen}
          onOpenChange={setAccessDialogOpen}
        />
      ) : null}
    </div>
  );
}
