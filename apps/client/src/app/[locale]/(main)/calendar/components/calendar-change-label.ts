import type { CalendarProposalMark } from "./calendar-move-model";

export function calendarChangeLabel(
  mark: CalendarProposalMark,
  t: (key: string) => string,
) {
  const key =
    mark.action === "delete"
      ? "workingDraft.pendingDelete"
      : mark.action === "skip"
        ? "workingDraft.pendingSkip"
        : mark.action === "postpone"
          ? `workingDraft.${mark.side === "before" ? "postponeBefore" : "postponeAfter"}`
          : mark.side;
  return `${t(key)} · ${mark.number}`;
}
