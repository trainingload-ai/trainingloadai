"use client";

import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import { CalendarWorkingDraftStatus } from "../calendar/components/calendar-working-draft-status";
import { CoachPreviewCard } from "./cards/coach-preview-card";

export function CoachCalendarWorkingDraftCard({
  planId,
  title,
  onOpen,
}: {
  planId: string;
  title: string;
  onOpen: () => void;
}) {
  const t = useTranslations("AiCoachPage.workspace");
  return (
    <CalendarWorkingDraftStatus
      planId={planId}
      renderCard={({ content, actions }) => (
        <CoachPreviewCard
          title={title}
          icon={Calendar03Icon}
          actionLabel={t("viewCalendar")}
          onOpen={onOpen}
          actionsClassName="w-full"
          actions={<div className="flex justify-end">{actions}</div>}
        >
          <div data-calendar-working-status>{content}</div>
        </CoachPreviewCard>
      )}
    />
  );
}
