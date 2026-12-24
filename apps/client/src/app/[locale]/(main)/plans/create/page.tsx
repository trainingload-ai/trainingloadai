"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { isMobileCoachViewport } from "@/components/coach-panel/coach-viewport";
import { buildRetiredPlanCreatePrompt } from "./retired-plan-create-prompt";

/**
 * Legacy `/plans/create` questionnaire route retired under the single-primary-plan
 * architecture (G11). Executes handoff exactly once per mount to prevent re-entry
 * loops (NV03), uses `replace` on both mobile and desktop to avoid back-button loops.
 */
export default function RetiredPlanCreateRedirectPage() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("AiCoachPage.retiredPlanCreate");
  const searchParams = useSearchParams();
  const { openWithPrompt } = useCoachPanel();
  const handledRef = useRef(false);
  const openWithPromptRef = useRef(openWithPrompt);
  openWithPromptRef.current = openWithPrompt;
  const routerRef = useRef(router);
  routerRef.current = router;
  const translatorRef = useRef(t);
  translatorRef.current = t;

  const sport = searchParams?.get("sport");
  const distance = searchParams?.get("distance");
  const goal = searchParams?.get("goal");

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    const prompt = buildRetiredPlanCreatePrompt(
      locale,
      {
        sport,
        distance,
        goal,
      },
      translatorRef.current,
    );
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
