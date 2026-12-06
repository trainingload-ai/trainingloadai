"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useActivityId } from "@/hooks/useActivityId";
import { useAiAnalysisStream } from "@/hooks/useAiAnalysis";
import { fetchActivityAiReview } from "@/api/activity";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { featureAllowed, useFeatureAccess } from "@/api/feature-access";
import { queryKeys } from "@/lib/query-keys";
import { aiOperationErrorCode } from "@/lib/ai-operation-errors";
import { ManagedActivityReviewAccessPrompt } from "@deployment/managed-ui";
import { AiDataConsentPrompt } from "@/components/ai-consent/AiDataConsentPrompt";
import { Button } from "@/components/ui/button";
import {
  ActivityCoachDialogBody,
  preloadActivityCoachConversation,
} from "./activity-coach-dialog-body";

function pickLocalizedMarkdown(raw: string, locale: string) {
  if (!raw) return "";
  try {
    // 缓存结果可能是 { zh, en } JSON；流式过程中解析失败时保留原文展示。
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      const zh = typeof obj.zh === "string" ? obj.zh : undefined;
      const en = typeof obj.en === "string" ? obj.en : undefined;
      return locale.toLowerCase().startsWith("zh")
        ? (zh ?? en ?? raw)
        : (en ?? zh ?? raw);
    }
  } catch {
    /* 流式过程中可能尚未构成完整 JSON，直接展示原文 */
  }
  return raw;
}

function toPreviewText(markdown: string) {
  if (!markdown) return "";
  // 卡片预览只需要纯文本摘要，完整 Markdown 作为对话里的首条助手消息。
  return markdown
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const AIAnalysis = ({ readOnly = false }: { readOnly?: boolean }) => {
  const t = useTranslations("AIAnalysis");
  const queryClient = useQueryClient();
  const activityId = useActivityId();
  const [open, setOpen] = useState(false);
  const [streamAttempt, setStreamAttempt] = useState<{
    activityId: string;
    lang: string;
    restartKey: number;
  } | null>(null);
  const locale = useLocale();
  const lang = locale;
  const access = useFeatureAccess();
  const consent = useAiDataConsent();
  const accessLoading = access.isLoading || consent.isLoading;
  const hasReviewAccess = featureAllowed(access.data, "ai.activityReview");
  const hasAiDataConsent = consent.data?.granted === true;

  const reviewQuery = useQuery({
    queryKey: queryKeys.activity.aiReview(activityId, lang),
    queryFn: () => fetchActivityAiReview(activityId!, lang),
    enabled: Boolean(activityId) && hasAiDataConsent,
    refetchInterval: (query) => {
      const d = query.state.data;
      if (!d || d.found !== true) return false;
      const st = d.status;
      if (
        !(d.markdown ?? "").trim() &&
        hasReviewAccess &&
        (st == null || ["PENDING", "RUNNING", "FAILED"].includes(st))
      )
        return 3000;
      return false;
    },
  });

  const review = reviewQuery.data;
  const hasStoredMarkdown =
    review?.found === true && Boolean((review.markdown ?? "").trim());

  const workerPending =
    review?.found === true &&
    ["PENDING", "RUNNING", "FAILED"].includes(review.status ?? "") &&
    !hasStoredMarkdown;

  const reviewSettled = !accessLoading && !reviewQuery.isLoading;
  const streamEligible =
    !!activityId &&
    hasReviewAccess &&
    hasAiDataConsent &&
    reviewSettled &&
    !reviewQuery.isError;
  const workerFailed = review?.found === true && review.status === "DEAD";
  const workerSkipped = review?.found === true && review.status === "SKIPPED";
  useEffect(() => {
    if (
      !readOnly &&
      streamEligible &&
      !hasStoredMarkdown &&
      !workerPending &&
      !workerFailed &&
      !workerSkipped
    ) {
      setStreamAttempt((previous) =>
        previous !== null &&
        previous.activityId === activityId &&
        previous.lang === lang
          ? previous
          : { activityId, lang, restartKey: 0 },
      );
    }
  }, [
    readOnly,
    streamEligible,
    hasStoredMarkdown,
    workerPending,
    workerFailed,
    workerSkipped,
    activityId,
    lang,
  ]);
  // Once started, keep this request alive while canonical status changes to RUNNING.
  const streamEnabled =
    !readOnly &&
    Boolean(activityId) &&
    hasReviewAccess &&
    hasAiDataConsent &&
    streamAttempt !== null &&
    streamAttempt.activityId === activityId &&
    streamAttempt.lang === lang;

  const {
    data: aiInfo,
    isLoading: aiInfoLoading,
    error,
    errorCode,
    isDone: streamDone,
    operation,
  } = useAiAnalysisStream(
    activityId ?? "",
    true,
    streamAttempt?.restartKey ?? 0,
    streamEnabled,
  );

  const reviewMarkdown =
    reviewQuery.data?.found === true
      ? (reviewQuery.data.markdown ?? "").trim()
      : "";

  useEffect(() => {
    if (streamEnabled && streamDone) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.activity.aiReview(activityId, lang),
      });
    }
  }, [streamEnabled, streamDone, queryClient, activityId, lang]);

  useEffect(() => {
    if (operation?.status === "COMPLETED") {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.activity.aiReview(activityId, lang),
      });
    }
  }, [activityId, lang, operation?.status, queryClient]);

  const markdownBody = useMemo(
    () => pickLocalizedMarkdown(reviewMarkdown || aiInfo, lang),
    [aiInfo, reviewMarkdown, lang],
  );

  const previewText = useMemo(
    () => toPreviewText(markdownBody),
    [markdownBody],
  );
  const hasContent = Boolean(previewText.trim());
  const loadingCombined =
    accessLoading ||
    reviewQuery.isLoading ||
    (streamEnabled && aiInfoLoading && !hasContent) ||
    Boolean(workerPending && !hasContent);
  const reviewFailed =
    !hasContent &&
    !loadingCombined &&
    (reviewQuery.isError || Boolean(error) || workerFailed);
  const accessRequiredError =
    (errorCode ?? aiOperationErrorCode(error)) === "AI_ACCESS_REQUIRED";
  const showFreeUpsell =
    !readOnly && !accessLoading && !hasReviewAccess && !hasContent && !loadingCombined;

  const startReview = () => {
    if (reviewQuery.isError) void reviewQuery.refetch();
    if (activityId) {
      setStreamAttempt((previous) => ({
        activityId,
        lang,
        restartKey: (previous?.restartKey ?? 0) + 1,
      }));
    }
  };

  const handleCardClick = () => {
    if (loadingCombined && !markdownBody) {
      toast.info(t("analyzing"));
      return;
    }
    setOpen(true);
  };

  const analyzingPulse = (
    <div className="flex min-h-[72px] w-full flex-1 items-center justify-center text-center">
      <p className="animate-pulse text-sm text-muted-foreground">
        {t("analyzing")}
      </p>
    </div>
  );

  return (
    <div className="min-h-0 min-w-0">
      {!accessLoading && !hasAiDataConsent ? (
        readOnly ? (
          <p className="text-mobile-caption text-muted-foreground pc:text-xs">{t("emptyHint")}</p>
        ) : (
          <AiDataConsentPrompt
            className="mx-auto w-full max-w-md"
            source="ACCOUNT_SETTINGS"
            variant="compact"
          />
        )
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col md:min-h-0">
          {showFreeUpsell ? (
            <ManagedActivityReviewAccessPrompt />
          ) : reviewFailed ? (
            accessRequiredError && !readOnly ? (
              <div className="flex flex-col gap-2">
                <p className="text-mobile-caption pc:text-xs text-muted-foreground">
                  {error instanceof Error ? error.message : t("analysisFailed")}
                </p>
                <ManagedActivityReviewAccessPrompt />
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <p className="text-mobile-caption pc:text-xs text-muted-foreground">
                  {error instanceof Error ? error.message : t("analysisFailed")}
                </p>
                {!readOnly ? (
                  <Button variant="ghost" size="sm" onClick={startReview}>
                    {t("regenerate")}
                  </Button>
                ) : null}
              </div>
            )
          ) : hasContent ? (
            <button
              type="button"
              onClick={handleCardClick}
              onMouseEnter={readOnly ? undefined : preloadActivityCoachConversation}
              onFocus={readOnly ? undefined : preloadActivityCoachConversation}
              className="group flex min-h-12 w-full min-w-0 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[42rem]/activity-detail:min-h-[96px]"
            >
              <div className="relative max-h-[72px] min-h-0 flex-1 overflow-hidden">
                <div className="prose prose-sm max-w-none text-foreground dark:prose-invert prose-p:my-1.5 prose-p:leading-6 prose-headings:my-1.5 prose-headings:text-sm prose-headings:font-semibold prose-ul:my-1.5 prose-li:my-0.5 prose-strong:text-foreground dark:prose-strong:text-foreground">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {markdownBody}
                  </ReactMarkdown>
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-neutral-50 via-neutral-50/90 to-transparent dark:from-visual-artwork-inset-dark dark:via-visual-artwork-inset-dark/90" />
              </div>
              <div className="mt-1.5 flex items-center justify-between pt-1.5 text-mobile-caption font-medium text-visual-review-icon pc:text-xs dark:text-visual-review-accent-dark">
                <span>{t("expand")} ›</span>
              </div>
            </button>
          ) : !loadingCombined && (readOnly || (workerSkipped && !streamEnabled)) ? (
            <div className="flex items-center gap-3">
              <p className="text-mobile-caption text-muted-foreground pc:text-xs">
                {t("emptyHint")}
              </p>
              {!readOnly && streamEligible ? (
                <Button variant="ghost" size="sm" onClick={startReview}>
                  {t("startReview")}
                </Button>
              ) : null}
            </div>
          ) : (
            analyzingPulse
          )}

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent desktopLayout="workspace" className="flex h-[92dvh] max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 pc:h-[min(86vh,780px)] pc:max-w-[800px] pc:p-0">
              <DialogHeader className="shrink-0 border-b border-border px-4 py-3 pr-14 text-left pc:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkles
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <DialogTitle className="text-sm font-semibold leading-5">
                    {t("aiDetailedAnalysis")}
                  </DialogTitle>
                  <span className="text-[10px] font-normal tracking-[0.2px] text-muted-foreground/65">
                    · {t("generated")}
                  </span>
                </div>
                <DialogDescription className="sr-only">
                  {t("description")}
                </DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {readOnly ? (
                  <div className="prose prose-sm max-w-none overflow-y-auto px-4 py-3 dark:prose-invert pc:px-4">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdownBody}</ReactMarkdown>
                  </div>
                ) : open && activityId && markdownBody ? (
                  <ActivityCoachDialogBody
                    activityId={activityId}
                    markdown={markdownBody}
                  />
                ) : null}
              </div>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
};

export function ActivityCoachReview({ readOnly = false }: { readOnly?: boolean }) {
  const t = useTranslations("ActivityDetail");
  const tAi = useTranslations("AIAnalysis");

  return (
    <section className="relative overflow-clip rounded-md bg-neutral-50 px-4 py-3.5 dark:bg-visual-artwork-inset-dark pc:py-3 @min-[42rem]/activity-detail:px-5">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--visual-review-gradient-start)_20%,transparent),transparent_46%)] dark:bg-[radial-gradient(ellipse_at_top_left,color-mix(in_srgb,var(--visual-review-gradient-start-dark)_20%,transparent),transparent_46%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-visual-review-accent/45 via-visual-review-accent/15 to-transparent" />
      <div className="pointer-events-none absolute bottom-3.5 left-0 top-3.5 w-px bg-gradient-to-b from-visual-review-accent/30 to-transparent" />
      <div className={`relative ${sectionHeaderInsetClassName}`}>
        <h2 className="text-mobile-caption font-semibold tracking-[0.2px] text-visual-review-title pc:text-xs dark:text-visual-review-title-dark">
          {t("coachReview")}
        </h2>
        <span className="text-[10px] tracking-[0.2px] text-muted-foreground/65">
          {tAi("generated")}
        </span>
      </div>
      <div className="relative">
        <AIAnalysis readOnly={readOnly} />
      </div>
    </section>
  );
}

export default AIAnalysis;
