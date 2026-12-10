"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { isMobileCoachViewport } from "@/components/coach-panel/coach-viewport";

/**
 * Legacy `/plans/create` questionnaire route retired under the single-primary-plan
 * architecture (G11). Desktop redirects to `/calendar` and opens the AI Coach side panel;
 * mobile routes directly into the `/ai-coach` conversation flow.
 */
export default function RetiredPlanCreateRedirectPage() {
  const router = useRouter();
  const locale = useLocale();
  const coachPanel = useCoachPanel();

  useEffect(() => {
    const zh = locale.startsWith("zh");
    const prompt = zh
      ? "请帮我为我的主计划安排今天之后本周和下周的训练课程。"
      : "Please help me plan workouts for the rest of this week and next week in my primary training plan.";
    if (isMobileCoachViewport()) {
      coachPanel.openWithPrompt({
        intent: "plan_builder",
        prompt,
      });
      return;
    }
    coachPanel.openWithPrompt({
      intent: "plan_builder",
      prompt,
    });
    router.replace("/calendar");
  }, [coachPanel, locale, router]);

  return null;
}
