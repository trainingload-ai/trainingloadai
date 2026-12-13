"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { isMobileCoachViewport } from "@/components/coach-panel/coach-viewport";

export function buildRetiredPlanCreatePrompt(
  locale: string,
  params?: { sport?: string | null; distance?: string | null; goal?: string | null },
): string {
  const zh = locale.startsWith("zh");
  const details = [params?.sport, params?.distance, params?.goal]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  if (zh) {
    return details.length > 0
      ? `请帮我结合 ${details.join(" / ")} 目标，为我的主计划安排今天之后本周和下周的训练课程。`
      : "请帮我为我的主计划安排今天之后本周和下周的训练课程。";
  }
  return details.length > 0
    ? `Please help me plan workouts (${details.join(" / ")}) for the rest of this week and next week in my primary training plan.`
    : "Please help me plan workouts for the rest of this week and next week in my primary training plan.";
}

/**
 * Legacy `/plans/create` questionnaire route retired under the single-primary-plan
 * architecture (G11). Executes handoff exactly once per mount to prevent re-entry
 * loops (NV03), uses `replace` on both mobile and desktop to avoid back-button loops.
 */
export default function RetiredPlanCreateRedirectPage() {
  const router = useRouter();
  const locale = useLocale();
  const searchParams = useSearchParams();
  const { openWithPrompt } = useCoachPanel();
  const handledRef = useRef(false);
  const openWithPromptRef = useRef(openWithPrompt);
  openWithPromptRef.current = openWithPrompt;
  const routerRef = useRef(router);
  routerRef.current = router;

  const sport = searchParams?.get("sport");
  const distance = searchParams?.get("distance");
  const goal = searchParams?.get("goal");

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    const prompt = buildRetiredPlanCreatePrompt(locale, {
      sport,
      distance,
      goal,
    });
    if (isMobileCoachViewport()) {
      openWithPromptRef.current({
        intent: "plan_builder",
        prompt,
        navigationMode: "replace",
      });
      return;
    }
    openWithPromptRef.current({
      intent: "plan_builder",
      prompt,
    });
    routerRef.current.replace("/calendar");
  }, [distance, goal, locale, sport]);

  return null;
}
