"use client";

import { useMemo } from "react";
import type { CompetitionEvent } from "@/api/competition-events";
import {
  CalendarScheduleItemDialog,
  type CalendarScheduleItemDialogState,
} from "@/components/calendar/calendar-schedule-item-dialog";

export { CompetitionEventDetails } from "./competition-event-details";

export function CompetitionEventDialog({
  defaultDate,
  event,
  initialMode = "view",
  onOpenChange,
  open,
}: {
  defaultDate: string;
  event: CompetitionEvent | null;
  initialMode?: "view" | "edit";
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const state = useMemo<CalendarScheduleItemDialogState>(
    () => ({
      open,
      mode: event ? initialMode : "create",
      type: "COMPETITION",
      startDate: event?.startDate || defaultDate,
      endDate: event?.endDate || event?.startDate || defaultDate,
      competition: event,
    }),
    [defaultDate, event, initialMode, open],
  );
  return (
    <CalendarScheduleItemDialog
      state={state}
      lockedType="COMPETITION"
      onClose={() => onOpenChange(false)}
    />
  );
}
