import {
  resolveActivityTitleDescriptor,
  type ActivityTitlePeriod,
  type ActivityTitleSource,
  type ActivityTitleSport,
} from "@shared/activity-title";

export type { ActivityTitleSource };

export type ActivityTitleInput = {
  title?: string | null;
  activityName?: string | null;
  titleSource?: ActivityTitleSource | string | null;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  subSportType?: string | null;
  startTime?: string | number | Date | null;
  timezone?: string | null;
};

export type ActivityTitleTranslationKey =
  | "untitled"
  | `periods.${ActivityTitlePeriod}`
  | `sports.${ActivityTitleSport}`
  | `demo.base.${DemoActivityBase}`
  | `demo.detail.${DemoActivityDetail}`
  | `demo.note.${DemoWorkoutNote}`;

export type ActivityTitleTranslator = (
  key: ActivityTitleTranslationKey,
  values?: Record<string, string | number>,
) => string;

type DemoActivityBase =
  | "recoveryWalk"
  | "recoveryRun"
  | "poolSwim"
  | "easyRun"
  | "longEasyRun"
  | "baseRun"
  | "thresholdRun"
  | "longRun"
  | "unplannedEasyRun"
  | "tempoRun"
  | "progressiveLongRun"
  | "treadmillRun"
  | "treadmillTempo"
  | "peakLongRun"
  | "fatigueRecoveryWalk"
  | "taperRun"
  | "goalRace10K";

type DemoActivityDetail =
  | "minutes"
  | "kilometers"
  | "meters"
  | "shortened"
  | "moved"
  | "skipped";

type DemoWorkoutNote = "skippedRecovery" | "postponedDay" | "shortened";

const DEMO_ACTIVITY_BASE_MAP = new Map<string, DemoActivityBase>([
  ["Recovery Walk", "recoveryWalk"],
  ["Recovery Run", "recoveryRun"],
  ["Pool Swim", "poolSwim"],
  ["Easy Run", "easyRun"],
  ["Long Easy Run", "longEasyRun"],
  ["Base Run", "baseRun"],
  ["Threshold Run", "thresholdRun"],
  ["Long Run", "longRun"],
  ["Unplanned Easy Run", "unplannedEasyRun"],
  ["Tempo Run", "tempoRun"],
  ["Progressive Long Run", "progressiveLongRun"],
  ["Treadmill Run", "treadmillRun"],
  ["Treadmill Tempo", "treadmillTempo"],
  ["Peak Long Run", "peakLongRun"],
  ["Fatigue Recovery Walk", "fatigueRecoveryWalk"],
  ["Taper Run", "taperRun"],
  ["10K Goal Race", "goalRace10K"],
]);

const DEMO_WORKOUT_NOTE_MAP = new Map<string, DemoWorkoutNote>([
  [
    "Demo scenario: skipped because recovery indicators were poor.",
    "skippedRecovery",
  ],
  ["Demo scenario: postponed by one day.", "postponedDay"],
  [
    "Demo scenario: athlete shortened the prescribed session.",
    "shortened",
  ],
]);

function localizeDemoActivityTitle(
  value: string,
  translate: ActivityTitleTranslator,
): string | null {
  const [rawBase, rawDetail, ...rest] = value.split(" · ");
  const base = DEMO_ACTIVITY_BASE_MAP.get(rawBase);
  if (!base || rest.length > 0) return null;
  if (!rawDetail) return translate(`demo.base.${base}`);

  let detail: string;
  const amount = rawDetail.match(/^([\d,.]+)\s+(min|km|m)$/);
  if (amount) {
    const key =
      amount[2] === "min"
        ? "minutes"
        : amount[2] === "km"
          ? "kilometers"
          : "meters";
    detail = translate(`demo.detail.${key}`, { value: amount[1] });
  } else if (["Shortened", "Moved", "Skipped"].includes(rawDetail)) {
    detail = translate(
      `demo.detail.${rawDetail.toLowerCase() as "shortened" | "moved" | "skipped"}`,
    );
  } else {
    return null;
  }

  return `${translate(`demo.base.${base}`)} · ${detail}`;
}

export function getLocalizedDemoWorkoutTitle(
  title: string | null | undefined,
  translate: ActivityTitleTranslator,
) {
  const value = String(title ?? "").trim();
  if (!value) return "";
  return localizeDemoActivityTitle(value, translate) ?? value;
}

export function getLocalizedDemoWorkoutNote(
  note: string | null | undefined,
  translate: ActivityTitleTranslator,
) {
  const value = String(note ?? "").trim();
  const key = DEMO_WORKOUT_NOTE_MAP.get(value);
  return key ? translate(`demo.note.${key}`) : value;
}

/**
 * Localizes activity titles via the shared `@shared/activity-title` SSOT
 * descriptor resolver. `USER_CUSTOM` and `PROVIDER_CUSTOM` titles remain
 * untouched; `AUTO` and `PROVIDER_DEFAULT` titles localize using fine-grained
 * `sportDefinitionCode` and deterministic SSR-safe local period resolution.
 */
export function getLocalizedActivityTitle(
  activity: ActivityTitleInput | null | undefined,
  translate: ActivityTitleTranslator,
  fallback = translate("untitled"),
) {
  const descriptor = resolveActivityTitleDescriptor({
    title: activity?.title,
    activityName: activity?.activityName,
    titleSource: activity?.titleSource,
    sportType: activity?.sportType,
    sportDefinitionCode:
      activity?.sportDefinitionCode ?? activity?.subSportType ?? null,
    startTime: activity?.startTime,
    timezone: activity?.timezone,
  });

  if (descriptor.kind === "untitled") {
    return fallback;
  }

  if (descriptor.kind === "literal") {
    if (
      activity?.titleSource === "USER_CUSTOM" ||
      activity?.titleSource === "PROVIDER_CUSTOM"
    ) {
      return descriptor.text;
    }
    return localizeDemoActivityTitle(descriptor.text, translate) ?? descriptor.text;
  }

  const localizedSport = translate(`sports.${descriptor.sport}`);
  if (!descriptor.period) {
    return localizedSport;
  }
  return translate(`periods.${descriptor.period}`, { sport: localizedSport });
}
