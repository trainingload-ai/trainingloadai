"use client";

import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { Button } from "@/components/ui/button";
import { CalendarWorkoutInspector } from "./CalendarWorkoutInspector";

/** Pending versions use the same inspector without reading or mutating a published identity. */
export function CalendarWorkoutPreviewDetails({
  workout,
  onClose,
  onAskCoach,
}: {
  workout: PlanWorkout;
  onClose: () => void;
  onAskCoach?: (prompt: string) => void;
}) {
  const t = useTranslations("SharedUI");
  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col [&_h2]:pe-8">
      <Button
        variant="ghost"
        size="icon-compact"
        className="absolute end-2 top-2 z-10"
        aria-label={t("close")}
        onClick={onClose}
      >
        <HugeIcon icon={Cancel01Icon} aria-hidden className="size-4" />
      </Button>
      <CalendarWorkoutInspector
        workout={workout}
        readOnly
        onClose={onClose}
        onAskCoach={onAskCoach}
      />
    </div>
  );
}
