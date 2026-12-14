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
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { HomeAccessExtension } from "@deployment/managed-ui";
import { ApiFetchError } from "@/lib/api-error";
import {
  recordTodaySuggestionInteraction,
  resolveTodaySuggestionContext,
  type AiTodaySuggestionResponse,
} from "@/api/ai-today-suggestion";

const EPHEMERAL_FALLBACK_REASONS = new Set([
  "GENERATION_IN_PROGRESS",
  "RETRY_COOLDOWN",
]);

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
  details: AiTodaySuggestionResponse | null,
  options?: { intentType?: "ASK_COACH" },
): boolean {
  if (!details?.suggestionId) return false;
  if (EPHEMERAL_FALLBACK_REASONS.has(details.delivery.reasonCode)) {
    return false;
  }
  const validUntilMs = Date.parse(details.validUntil);
  if (Number.isFinite(validUntilMs) && validUntilMs <= Date.now()) {
    return false;
  }
  if (options?.intentType) {
    const offered =
      details.primaryIntent?.type === options.intentType ||
      Boolean(
        details.secondaryIntents?.some(
          (intent) => intent.type === options.intentType,
        ),
      );
    if (!offered) return false;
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
  details?: AiTodaySuggestionResponse | null;
};

export function HomeSuggestionCardStack({
  suggestion,
  suggestionLeadingActions,
  suggestionPreviewLeading,
  isLoading = false,
  isConsentRequired = false,
  canRecordInteractions = true,
}: {
  suggestion: SuggestionCard;
  suggestionLeadingActions?: ReactNode;
  suggestionPreviewLeading?: ReactNode;
  isLoading?: boolean;
  isConsentRequired?: boolean;
  canRecordInteractions?: boolean;
}) {
  const t = useTranslations("V2HomePage");
  const tShared = useTranslations("SharedUI");
  const format = useFormatter();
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

  const details = suggestion.details ?? null;
  const headline = details?.headline || suggestion.headline || suggestion.title;
  const fullSummary = details?.summary || suggestion.summary;
  const allEvidenceLabels =
    details?.evidence
      .map((evidence) => evidence.label.trim())
      .filter(Boolean) ?? [];
  const detailTags = details ? allEvidenceLabels : suggestion.tags;
  const previewTags = detailTags.slice(0, 2);
  const canAskCoach =
    !details ||
    details.delivery.state !== "AI_UNAVAILABLE" ||
    Boolean(details.primaryIntent);

  const generatedTimeLabel = (() => {
    const raw = details?.generatedAt ?? details?.delivery.generatedAt;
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
      !details ||
      publicDemo.active ||
      viewerSessionPending ||
      !canRecordSuggestionInteraction(details)
    ) {
      return;
    }
    const dedupKey = buildTodaySuggestionPresentedKey({
      userId: viewerUserId,
      suggestionId: details.suggestionId,
      generationToken: details.generationToken,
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
    void recordTodaySuggestionInteraction(details.suggestionId, {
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
    details,
    publicDemo.active,
    queryClient,
    viewerSessionPending,
    viewerUserId,
  ]);

  useEffect(() => {
    recordPresented();
  }, [recordPresented]);

  const handleAskTrainingloadAi = async () => {
    if (openingCoach || publicDemo.active) return;
    if (isConsentRequired) {
      setConsentDialogOpen(true);
      return;
    }
    const basePrompt = t("todaySuggestionActions.coachPrompt");
    const detailedPrompt = fullSummary
      ? `${basePrompt}\n\n${headline}\n${fullSummary}`
      : basePrompt;

    if (!details) {
      coachPanel.openWithPrompt({
        prompt: detailedPrompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
      return;
    }

    const validUntilMs = Date.parse(details.validUntil);
    const isExpired =
      Number.isFinite(validUntilMs) && validUntilMs <= Date.now();
    const invalidateAdvice = () => {
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
    };

    setOpeningCoach(true);
    try {
      if (
        canRecordInteractions &&
        canRecordSuggestionInteraction(details, { intentType: "ASK_COACH" })
      ) {
        void recordTodaySuggestionInteraction(details.suggestionId, {
          kind: "INTENT_SELECTED",
          intentType: "ASK_COACH",
        }).catch((error) => {
          if (error instanceof ApiFetchError && error.status === 404) {
            invalidateAdvice();
          }
        });
      }

      let resolved: Awaited<ReturnType<typeof resolveTodaySuggestionContext>> | null = null;
      try {
        resolved = await resolveTodaySuggestionContext(details.suggestionId);
      } catch (error) {
        if (error instanceof ApiFetchError) {
          if (error.status === 403) {
            setConsentDialogOpen(true);
            void queryClient.invalidateQueries({
              queryKey: queryKeys.ai.dataConsent(),
            });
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
        if (isExpired) {
          invalidateAdvice();
          coachPanel.openWithPrompt({
            prompt: basePrompt,
            intent: "today-suggestion",
            openReason: "today_suggestion",
          });
          return;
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
          !resumeExisting && resolved.status === "CURRENT" && !isExpired;
        coachPanel.openWithPrompt({
          prompt: resumeExisting
            ? ""
            : canAttachDetails
              ? detailedPrompt
              : basePrompt,
          intent: "today-suggestion",
          sessionId: resolved.sessionId,
          resumeExisting,
          todaySuggestionId: details.suggestionId,
          openReason: "today_suggestion",
        });
        return;
      }

      coachPanel.openWithPrompt({
        prompt:
          resolved.status === "CURRENT" && !isExpired
            ? detailedPrompt
            : basePrompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
    } finally {
      setOpeningCoach(false);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col gap-2 sm:gap-3">
      <div
        data-testid="today-advice-header"
        className="flex min-w-0 items-center justify-between gap-2 max-md:min-h-7 md:px-1"
      >
        <h2 className="flex min-w-0 items-center gap-2 text-mobile-caption font-normal text-muted-foreground md:text-sm md:font-semibold md:leading-5 md:text-foreground">
          <HugeIcon icon={Calendar03Icon} className="h-3.5 w-3.5 shrink-0 md:hidden" aria-hidden />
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
        <div className="flex min-w-0 flex-1">
          {isLoading ? (
            <div className="w-full" role="status" data-testid="today-advice-skeleton">
              <span className="sr-only">{tShared("loadingEllipsis")}</span>
              <TodayAdviceCardSkeleton className="min-h-[132px] pc:min-h-[124px]" />
            </div>
          ) : (
          <article
            role="button"
            tabIndex={0}
            aria-labelledby={headlineId}
            aria-haspopup="dialog"
            data-testid="today-advice"
            onClick={() => setDetailOpen(true)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter") {
                event.preventDefault();
                setDetailOpen(true);
              } else if (event.key === " ") {
                event.preventDefault();
              }
            }}
            onKeyUp={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === " ") {
                event.preventDefault();
                setDetailOpen(true);
              }
            }}
            className="@container/today-advice relative isolate flex min-h-[132px] min-w-0 flex-1 cursor-pointer flex-col rounded-card bg-card p-3 shadow-card transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:p-4 pc:min-h-[124px] pc:px-5 pc:py-4"
          >
            <div className="flex min-w-0 flex-col items-start gap-2 @min-[420px]/today-advice:flex-row @min-[420px]/today-advice:items-start @min-[420px]/today-advice:justify-between @min-[420px]/today-advice:gap-3">
              <h3
                id={headlineId}
                className="line-clamp-2 w-full min-w-0 flex-1 break-words text-base font-semibold leading-[22px] pc:line-clamp-none pc:text-sm pc:leading-5 @min-[420px]/today-advice:w-auto"
              >
                {headline}
              </h3>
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
                    <HugeIcon icon={Loading03Icon} className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <HugeIcon icon={BubbleChatIcon} className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {t("todaySuggestionActions.askTrainingloadAi")}
                </Button>
              ) : null}
            </div>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-5 text-muted-foreground pc:mt-2 pc:leading-6">
              {fullSummary}
            </p>
            {fullSummary ? (
              <div className="mt-2 hidden items-center justify-end gap-1 text-caption font-medium text-muted-foreground transition-colors group-hover:text-foreground pc:flex">
                <span>{t("todaySuggestionActions.viewFullAdvice")}</span>
                <HugeIcon icon={ArrowRight01Icon} className="size-3.5" aria-hidden="true" />
              </div>
            ) : null}
            {suggestion.weatherAttribution ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {suggestion.weatherAttribution.legalPageUrl ? (
                  <a
                    href={suggestion.weatherAttribution.legalPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    className="relative z-10 underline underline-offset-2"
                  >
                    {t("aiTodaySuggestion.weatherAttribution", {
                      serviceName: suggestion.weatherAttribution.serviceName,
                    })}
                  </a>
                ) : (
                  t("aiTodaySuggestion.weatherAttribution", {
                    serviceName: suggestion.weatherAttribution.serviceName,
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
          )}
        </div>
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
            {suggestion.weatherAttribution ? (
              <p className="text-xs text-muted-foreground">
                {suggestion.weatherAttribution.legalPageUrl ? (
                  <a
                    href={suggestion.weatherAttribution.legalPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2"
                  >
                    {t("aiTodaySuggestion.weatherAttribution", {
                      serviceName: suggestion.weatherAttribution.serviceName,
                    })}
                  </a>
                ) : (
                  t("aiTodaySuggestion.weatherAttribution", {
                    serviceName: suggestion.weatherAttribution.serviceName,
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
                  <HugeIcon icon={Loading03Icon} className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <HugeIcon icon={BubbleChatIcon} className="h-3.5 w-3.5" aria-hidden />
                )}
                {t("todaySuggestionActions.askTrainingloadAi")}
              </Button>
            ) : null}
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>

      {consentDialogOpen ? (
        <AiDataConsentDialog
          open={consentDialogOpen}
          source="HOME_REMINDER"
          onOpenChange={setConsentDialogOpen}
        />
      ) : null}
    </div>
  );
}
