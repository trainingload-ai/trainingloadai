"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { Button } from "@/components/ui/button";
import {
  CalendarWorkoutInspector,
  type CalendarWorkoutInspectorTab,
  type CalendarWorkoutLinkedActivityMeta,
} from "./CalendarWorkoutInspector";

/** Pending versions use the same inspector without reading or mutating a published identity. */
export function CalendarWorkoutPreviewDetails({
  workout,
  onClose,
  onAskCoach,
  onTabChange,
  onLinkedActivityChange,
  hasExternalFooter = false,
}: {
  workout: PlanWorkout;
  onClose: () => void;
  onAskCoach?: (prompt: string) => void;
  onTabChange?: (tab: CalendarWorkoutInspectorTab) => void;
  onLinkedActivityChange?: (
    linked: CalendarWorkoutLinkedActivityMeta | null,
  ) => void;
  hasExternalFooter?: boolean;
}) {
  const t = useTranslations("SharedUI");
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      <Button
        variant="ghost"
        size="icon-compact"
        className="absolute end-3 top-3 z-20"
        aria-label={t("close")}
        onClick={onClose}
      >
        <HugeIcon icon={Cancel01Icon} aria-hidden className="size-4" />
      </Button>
      <CalendarWorkoutInspector
        workout={workout}
        readOnly
        reserveCloseSpace
        hasExternalFooter={hasExternalFooter}
        onTabChange={onTabChange}
        onLinkedActivityChange={onLinkedActivityChange}
        onClose={onClose}
        onAskCoach={onAskCoach}
      />
    </div>
  );
}
