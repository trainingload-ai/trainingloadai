import dayjs from "dayjs";
import type { CalendarDayMarkerType } from "@/api/calendar-markers";
import type {
  CompetitionEvent,
  CompetitionEventWriteInput,
  CompetitionImportance,
} from "@/api/competition-events";

export type ScheduleDialogMarkerType = Exclude<
  CalendarDayMarkerType,
  "AVAILABILITY"
>;
export type CalendarScheduleItemType = ScheduleDialogMarkerType | "COMPETITION";
export const COMPETITION_GRADES = [
  { grade: "A", importance: "CRITICAL" },
  { grade: "B", importance: "HIGH" },
  { grade: "C", importance: "MEDIUM" },
  { grade: "D", importance: "LOW" },
] as const;

export function competitionImportanceGrade(importance: CompetitionImportance) {
  return COMPETITION_GRADES.find((option) => option.importance === importance)!
    .grade;
}

export function scheduleDateCount(startDate: string, endDate: string) {
  const valid = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    dayjs(value).isValid() &&
    dayjs(value).format("YYYY-MM-DD") === value;
  if (!valid(startDate) || !valid(endDate) || endDate < startDate) return null;
  return dayjs(endDate).diff(dayjs(startDate), "day") + 1;
}

export function scheduleDates(startDate: string, endDate: string) {
  const count = scheduleDateCount(startDate, endDate);
  if (!count || count > 60) return [];
  return Array.from({ length: count }, (_, index) =>
    dayjs(startDate).add(index, "day").format("YYYY-MM-DD"),
  );
}

export function competitionScheduleInput(
  form: {
    title: string;
    startDate: string;
    endDate: string;
    sportType: CompetitionEvent["sportType"];
    importance: CompetitionImportance;
    description: string;
  },
  event: CompetitionEvent | null,
): CompetitionEventWriteInput {
  return {
    title: form.title.trim(),
    startDate: form.startDate,
    endDate: form.endDate === form.startDate ? null : form.endDate,
    sportType: form.sportType,
    sportDefinitionCode:
      event?.sportType === form.sportType ? event.sportDefinitionCode : null,
    importance: form.importance,
    notes: form.description.trim() || null,
    // Preserve existing values for fields that are no longer exposed in this form.
    goalType: event?.goalType ?? "FINISH",
    targetTimeSeconds: event?.targetTimeSeconds ?? null,
    distanceMeters: event?.distanceMeters ?? null,
    location: event?.location ?? null,
    startTimeMinute: event?.startTimeMinute ?? null,
    timezone: event?.timezone ?? null,
  };
}

export function scheduleMarkerNote(
  title: string,
  description: string,
  defaultTitle: string,
) {
  const name = title.trim() || defaultTitle;
  const notes = description.trim();
  return notes ? `${name}\n${notes}` : name !== defaultTitle ? name : null;
}
