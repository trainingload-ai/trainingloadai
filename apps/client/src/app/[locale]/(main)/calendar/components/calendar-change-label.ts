import type { CalendarProposalMark } from "./calendar-move-model";

export function calendarChangeLabel(
  mark: CalendarProposalMark,
  t: (key: string) => string,
) {
  const key =
    mark.action === "add"
      ? "workingDraft.pendingAdd"
      : mark.action === "delete"
      ? "workingDraft.pendingDelete"
      : mark.action === "skip"
        ? "workingDraft.pendingSkip"
        : mark.action === "postpone"
          ? `workingDraft.${mark.side === "before" ? "postponeBefore" : "postponeAfter"}`
          : mark.side;
  return mark.action === "delete" || mark.action === "add" ? t(key) : `${t(key)} · ${mark.number}`;
}
