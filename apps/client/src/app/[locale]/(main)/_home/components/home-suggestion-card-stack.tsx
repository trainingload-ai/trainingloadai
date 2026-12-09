"use client";

import { CalendarDays, Loader2, MessageCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { V2HomeTodayAdvice } from "@/api/v2-home";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { HomeAccessExtension } from "@deployment/managed-ui";
import {
  recordTodaySuggestionInteraction,
  resolveTodaySuggestionContext,
  type AiTodaySuggestionResponse,
} from "@/api/ai-today-suggestion";

type SuggestionCard = {
  title: string;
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
}: {
  suggestion: SuggestionCard;
  suggestionLeadingActions?: ReactNode;
  suggestionPreviewLeading?: ReactNode;
}) {
  const t = useTranslations("V2HomePage");
  const publicDemo = usePublicDemo();
  const coachPanel = useCoachPanel();
  const presented = useRef(new Set<string>());
  const [openingCoach, setOpeningCoach] = useState(false);

  const details = suggestion.details ?? null;
  const evidenceLabels =
    details?.evidence
      .map((evidence) => evidence.label.trim())
      .filter(Boolean)
      .slice(0, 3) ?? [];
  const previewTags = (details ? evidenceLabels : suggestion.tags).slice(0, 2);
  const canAskCoach =
    !details ||
    details.delivery.state !== "AI_UNAVAILABLE" ||
    Boolean(details.primaryIntent);

  const recordPresented = useCallback(() => {
    if (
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
  }, [details, publicDemo.active]);

  useEffect(() => {
    recordPresented();
  }, [recordPresented]);

  const handleAskTrainingloadAi = async () => {
    if (openingCoach || publicDemo.active) return;
    const headline = details?.headline || suggestion.title;
    const summary = details?.summary || suggestion.summary;
    const basePrompt = t("todaySuggestionActions.coachPrompt");
    const prompt = summary
      ? `${basePrompt}\n\n${headline}\n${summary}`
      : basePrompt;

    if (!details) {
      coachPanel.openWithPrompt({
        prompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
      return;
    }

    setOpeningCoach(true);
    try {
      void recordTodaySuggestionInteraction(details.suggestionId, {
        kind: "INTENT_SELECTED",
        intentType: "ASK_COACH",
      }).catch(() => undefined);

      const resolved = await resolveTodaySuggestionContext(
        details.suggestionId,
      ).catch(() => null);

      if (resolved?.sessionId && resolved.context) {
        coachPanel.openWithPrompt({
          prompt,
          intent: "today-suggestion",
          sessionId: resolved.sessionId,
          resumeExisting: Boolean(resolved.resumeExisting),
          todaySuggestionId: details.suggestionId,
          openReason: "today_suggestion",
        });
        return;
      }

      coachPanel.openWithPrompt({
        prompt,
        intent: "today-suggestion",
        openReason: "today_suggestion",
      });
    } finally {
      setOpeningCoach(false);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col gap-3 pc:gap-2">
      <div className="flex min-h-8 min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-mobile-caption text-muted-foreground pc:text-xs">
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">
            <span className="pc:hidden">
              {t("aiTodaySuggestion.mobileTitle")} · {suggestion.date}{" "}
              {suggestion.weekday}
            </span>
            <span className="hidden pc:inline">{suggestion.title}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          {suggestionLeadingActions}
          <HomeAccessExtension />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-stretch gap-2">
        {suggestionPreviewLeading}
        <div className="flex min-w-0 flex-1">
          <article
            className="relative isolate flex min-h-[150px] min-w-0 flex-1 flex-col rounded-card bg-card p-4 shadow-card transition-colors pc:min-h-0 pc:px-5 pc:py-4"
            data-testid="today-advice"
          >
            <h2 className="truncate text-base font-semibold leading-[22px] pc:overflow-visible pc:whitespace-normal pc:text-sm pc:leading-5">
              {details?.headline || suggestion.title}
            </h2>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-5 text-muted-foreground pc:mt-2 pc:leading-6">
              {details?.summary || suggestion.summary}
            </p>
            {suggestion.weatherAttribution ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {suggestion.weatherAttribution.legalPageUrl ? (
                  <a
                    href={suggestion.weatherAttribution.legalPageUrl}
                    target="_blank"
                    rel="noreferrer"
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
            <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 pt-3 pc:justify-start pc:pt-2">
              {previewTags.length > 0 ? (
                <div className="flex min-w-0 flex-1 basis-auto gap-2 pc:hidden">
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
              {canAskCoach ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="relative z-10 ms-auto h-auto min-h-8 min-w-0 max-w-full shrink-0 gap-2 whitespace-normal break-words text-left disabled:pointer-events-auto pc:ms-0"
                  disabled={openingCoach || publicDemo.active}
                  aria-busy={openingCoach}
                  data-front="true"
                  onClick={() => void handleAskTrainingloadAi()}
                >
                  {openingCoach ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {t("todaySuggestionActions.askTrainingloadAi")}
                </Button>
              ) : null}
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
