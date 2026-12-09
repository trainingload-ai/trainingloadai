"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import React, { useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { featureAllowed, useFeatureAccess } from "@/api/feature-access";
import { Button } from "@/components/ui/button";
import type { ButtonProps } from "@/components/ui/button";
import { AccessOptionsDialog } from "@deployment/managed-ui";
import { usePlanStore } from "@/lib/plan-store";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { useLocale } from "next-intl";

export type CreatePlanMode = "template" | "ai" | "manual" | "rolling";

type PlanCreateLauncherProps = {
  children: React.ReactNode;
  className?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  mode?: CreatePlanMode;
};

/**
 * Single-primary-plan entry launcher (G11): routes directly to Coach conversation,
 * official templates, or calendar without legacy multi-mode dialogs or static intake forms.
 */
export function PlanCreateLauncher({
  children,
  className,
  variant,
  size,
  mode = "ai",
}: PlanCreateLauncherProps) {
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const router = useRouter();
  const locale = useLocale();
  const coachPanel = useCoachPanel();
  const isMobile = useIsMobile();
  const clearPlanDraft = usePlanStore((s) => s.clear);
  const access = useFeatureAccess({ enabled: !publicDemo.active });
  const [pricingDialogOpen, setPricingDialogOpen] = useState(false);

  const handleLaunch = () => {
    if (mode === "template") {
      router.push("/plans/templates");
      return;
    }
    if (mode === "manual") {
      clearPlanDraft();
      router.push("/calendar");
      return;
    }
    if (access.isLoading) return;
    if (!featureAllowed(access.data, "ai.planAdvice")) {
      setPricingDialogOpen(true);
      return;
    }
    const zh = locale.startsWith("zh");
    const prompt = zh
      ? "请帮我为我的主计划安排今天之后本周和下周的训练课程。"
      : "Please help me plan workouts for the rest of this week and next week in my primary training plan.";
    if (isMobile) {
      router.push(`/ai-coach?prompt=${encodeURIComponent(prompt)}`);
      return;
    }
    coachPanel.openWithPrompt({
      intent: "plan_builder",
      prompt,
    });
  };

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        disabled={publicDemo.active}
        title={publicDemo.active ? demoText("readOnlyAction") : undefined}
        onClick={handleLaunch}
      >
        {children}
      </Button>

      <AccessOptionsDialog
        open={pricingDialogOpen}
        onOpenChange={setPricingDialogOpen}
      />
    </>
  );
}
