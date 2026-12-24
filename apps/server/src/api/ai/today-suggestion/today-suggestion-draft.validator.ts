import {
  isTodaySuggestionIntentType,
  isTodaySuggestionProactiveSignalKind,
  type TodaySuggestionIntensity,
  type TodaySuggestionProactiveSignal,
  type TodaySuggestionRecommendationKind,
} from '@shared/ai-today-suggestion-contract';
import { CoachTaskResultValidationError } from '../core/coach-task-result-error';
import { coachReplyHasExpectedScript } from '../core/coach-reply-script';
import { groundTodaySuggestionNumbers } from './today-suggestion-number-grounding';
import type {
  TodaySuggestionConstraintProjection,
  TodaySuggestionDraft,
} from './today-suggestion.types';
import {
  hasRecentTrainingActivity,
  isRelevantTodaySuggestionDecision,
  todaySuggestionScheduledWorkout,
} from './today-suggestion.types';

const RECOMMENDATION_KINDS = new Set<TodaySuggestionRecommendationKind>([
  'TRAIN',
  'RECOVER',
  'REST',
  'CHECK_IN',
  'SYNC_DATA',
  'ADJUST_PLAN',
  'REVIEW_ACTIVITY',
]);
const INTENSITIES = new Set<TodaySuggestionIntensity>([
  'VERY_EASY',
  'EASY',
  'MODERATE',
  'HARD',
]);

/**
 * Server-enforced draft limits. The task instructions quote these values so the
 * model writes to fit instead of learning them from a rejection.
 */
export const TODAY_SUGGESTION_DRAFT_LIMITS = {
  headline: 120,
  summary: 700,
  detailCount: 4,
  detail: 160,
  uncertainty: 240,
  trainingBasisReason: 240,
  decisionReason: 320,
  proactiveSuggestedAction: 180,
} as const;

/** At or below this many ready activities, low recorded load cannot justify extra training. */
export const TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT = 3;

const LOW_BASE_PREVIOUS_WEEK_LOAD_THRESHOLD = 50;
const ABSURD_WEEKLY_LOAD_PERCENT_THRESHOLD = 150;

export function todaySuggestionHasExpectedScript(
  draft: Pick<
    TodaySuggestionDraft,
    | 'headline'
    | 'summary'
    | 'recommendation'
    | 'uncertainty'
    | 'proactiveSignal'
  >,
  locale: string,
) {
  const details = draft.recommendation?.details;
  if (details !== undefined && !Array.isArray(details)) return false;
  return [
    draft.headline,
    draft.summary,
    ...(details ?? []),
    draft.uncertainty ?? '',
    draft.proactiveSignal?.suggestedAction ?? '',
  ].every(
    (text) =>
      typeof text === 'string' &&
      coachReplyHasExpectedScript(
        text.replace(/^ {0,3}(?:`{3,}|~{3,})[^\n]*$/gm, ''),
        locale,
        4,
      ),
  );
}

const LOW_RECORDED_LOAD =
  /\b(?:low|light|minimal)\b.{0,28}\bload\b|\bload\s+(?:is|was|remains)\s+(?:low|light|minimal)\b|\b(?:niedrige|geringe)\w*\s+(?:Trainings)?(?:last|belastung)\b|(?:负荷|負荷).{0,6}(?:低|不高|不大|较少|較少)|(?:低|很少).{0,4}(?:负荷|負荷)/iu;
const CONDITIONAL_READINESS =
  /\bif you feel (?:well|recovered|fresh|rested)\b|\bwenn du dich .{0,24}(?:erholt|fit) fühlst\b|(?:如果|若|假如).{0,28}(?:感觉|感覺|体感|體感|自觉|自覺).{0,16}(?:良好|不错|不錯|恢复|恢復|轻松|輕鬆)/iu;

const PLANNED_REST_DAY_PATTERN =
  /(?:\b(?:planned|scheduled)\s+rest\s*day\b|计划(?:[中里]的?|的)?休息日|計劃(?:[中裡]的?|的)?休息日|安排(?:的)?休息日|排定(?:的)?休息日|\bgeplante[rn]?\s+Ruhetag\b|\b(?:jour|journée)\s+de\s+repos\s+(?:prévu|planifié|prévue|planifiée)\b|\bdía\s+de\s+descanso\s+(?:programado|planificado)\b|\bgiorno\s+di\s+riposo\s+(?:programmato|pianificato)\b|\bdia\s+de\s+descanso\s+(?:planejado|programado)\b|計画(?:された|の)?(?:休息日|休養日)|予定(?:された|の)?(?:休息日|休養日)|(?:계획된|예정된)\s*휴식일)/iu;

const PLANNED_REST_DAY_NEGATION_PATTERN =
  /(?:\b(?:not|isn['’]t|aren['’]t|no)\s+(?:a\s+)?(?:planned|scheduled)\s+rest\s*day\b|(?:并不|並不是|并不是|不是|并非|並非)(?:一个|一個)?(?:计划|計劃|安排|排定)(?:[中里裡]的?|的)?休息日|\bkein\s+geplante[rn]?\s+Ruhetag\b|\bpas\s+(?:un\s+jour|une\s+journée)\s+de\s+repos\s+(?:prévu|planifié|prévue|planifiée)\b|\bno\s+es\s+un\s+día\s+de\s+descanso\s+(?:programado|planificado)\b|\bnon\s+è\s+un\s+giorno\s+di\s+riposo\s+(?:programmato|pianificato)\b|\bnão\s+é\s+um\s+dia\s+de\s+descanso\s+(?:planejado|programado)\b|(?:計画|予定)(?:された|の)?(?:休息日|休養日)では(?:ない|ありません)|(?:계획된|예정된)\s*휴식일이\s*아니)/iu;

const TOMORROW_REFERENCE_PATTERN =
  /(?:\btomorrow\b|\bmorgen\b|\bdemain\b|\bmañana\b|\bdomani\b|\bamanhã\b|明天|明日|내일)/iu;

const TODAY_REFERENCE_PATTERN =
  /(?:\btoday\b|\bheute\b|\baujourd['’]hui\b|\bhoy\b|\boggi\b|\bhoje\b|今天|今日|오늘)/iu;

const WEEKLY_LOAD_CONTEXT_PATTERN =
  /(?:\b(?:week\w*|load\w*|volume\w*|wochen\w*|belastung\w*|hebdomadaire\w*|semaine\w*|charge\w*|semanal?\w*|carga\w*|settimanal\w*|settimana\w*|carico\w*)|[周週]|负荷|負荷|训练量|訓練量|週間|주간|부하)/iu;

const POSITIVE_SURGE_OR_COMPARISON_PATTERN =
  /(?:\b(?:up|increase\w*|jump\w*|spike\w*|surge\w*|higher|above|over|vs\.?|versus|compared|week-over-week|w\/w|plus|gestiegen|anstieg|höher|hausse|augment\w*|subid\w*|aumento|aument\w*|acima)\b|上升|上涨|上漲|增长|增長|增加|暴涨|暴漲|飙升|飆升|高出|高于|高於|较上周|較上週|比上周|比上週|同比|环比|環比|増加|上昇|急増|증가|상승|급증)/iu;

const NEGATIVE_DROP_CONTEXT_PATTERN =
  /(?:\b(?:down|drop\w*|fell|fall\w*|decrease\w*|lower|below|less|declin\w*|reduc\w*|gesunken|rückgang|baisse|diminu\w*|bajad\w*|disminu\w*|diminuzione|calo|queda|reduz\w*)\b|下降|降低|减少|減少|下跌|回落|低于|低於|減少|低下|감소|하락)/iu;

const NON_LOAD_METRIC_PERCENT_PATTERN =
  /(?:\b(?:hrmax|hr\s*max|max\s*hr|lthr|ftp|vo2\w*|spo2|humidity|sleep|battery|body\s*battery|completion|compliance|adherence|efficiency|heart\s*rate|zone\s*\d|rpe|schlaf|herzfrequenz|feuchtigkeit|sommeil|humidité|fréquence\s*cardiaque|sueño|humedad|sonno|umidità|sono|umidade)\b|最大心率|阈值心率|閾值心率|心率|湿度|濕度|血氧|睡眠|电量|電量|身体电量|身體電量|完成率|完成度|达成率|達成率|配速|功率|心拍|睡眠スコア|수면|심박|습도)/iu;

const PERCENT_PATTERN =
  /([+\-−]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|[+\-−]?\d+(?:[.,]\d+)?)\s*(?:%|(?:percent|prozent|pour\s*cent|por\s*ciento|por\s*cento|per\s*cento)\b|百分之|퍼센트|パーセント)/giu;

const TODAY_BLOCKING_DAY_MARKER_CONSTRAINTS = new Set([
  'TODAY_DAY_MARKER_REST',
  'TODAY_DAY_MARKER_SICK',
  'TODAY_DAY_MARKER_INJURED',
  'TODAY_DAY_MARKER_VACATION',
]);

const TRAINING_BASIS_CORRECTIONS = {
  TRAINING_BASIS_REQUIRED:
    'Provide trainingBasis for the scheduled workout or optional additional training, or reassess whether TRAIN is supported.',
  TRAINING_BASIS_WORKOUT_UNAVAILABLE:
    'Select a PLANNED or IN_PROGRESS workout for the projected date, or revise the recommendation using the current schedule.',
  TRAINING_BASIS_REASON_NOT_IN_SUMMARY:
    'Include the reason for optional additional training in summary and use the same wording in trainingBasis.reason.',
  TRAINING_BASIS_SPARSE_LOAD:
    'Sparse activity history cannot establish readiness for extra training. In summary state the coverage limitation; make any easy extra session optional and conditional on how the athlete feels, or choose a non-training recommendation.',
  TRAINING_BASIS_UNEXPECTED:
    'Omit trainingBasis when recommendation.kind is not TRAIN.',
} as const;

function rejectTrainingBasis(
  code: keyof typeof TRAINING_BASIS_CORRECTIONS,
): never {
  throw new CoachTaskResultValidationError(
    'TODAY_SUGGESTION_OUTPUT_REJECTED_TRAINING_BASIS',
    code,
    TRAINING_BASIS_CORRECTIONS[code],
  );
}

function rejectDraftField(code: string, correction: string): never {
  throw new CoachTaskResultValidationError(
    'TODAY_SUGGESTION_OUTPUT_REJECTED_DRAFT',
    code,
    correction,
  );
}

function rejectUnsupportedRecommendation(
  code: string,
  correction: string,
): never {
  throw new CoachTaskResultValidationError(
    `TODAY_SUGGESTION_OUTPUT_REJECTED_${code}`,
    code,
    correction,
  );
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function fieldTooLongCode(field: string) {
  return `${field
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase()}_TOO_LONG`;
}

function requiredText(
  value: unknown,
  max: number,
  code: string,
  field: string,
) {
  const text = String(value ?? '').trim();
  if (!text) rejectDraftField(code, `Provide a non-empty ${field} field.`);
  if (/\b(?:https?:\/\/|www\.)/i.test(text)) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (text.length > max) {
    rejectDraftField(
      fieldTooLongCode(field),
      `Shorten ${field} to at most ${max} characters using complete sentences without dropping key limitations or next steps (received ${text.length}).`,
    );
  }
  return text;
}

function optionalText(value: unknown, max: number, field: string) {
  const text = String(value ?? '').trim();
  if (/\b(?:https?:\/\/|www\.)/i.test(text)) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (!text) return undefined;
  if (text.length > max) {
    rejectDraftField(
      fieldTooLongCode(field),
      `Shorten ${field} to at most ${max} characters using complete sentences without dropping key limitations (received ${text.length}).`,
    );
  }
  return text;
}

function stringList(
  value: unknown,
  maxItems: number,
  maxLength: number,
  rejectOverlongField?: string,
) {
  const items = Array.isArray(value)
    ? [
        ...new Set(
          value.map((item) => String(item ?? '').trim()).filter(Boolean),
        ),
      ].slice(0, maxItems)
    : [];
  if (items.some((item) => /\b(?:https?:\/\/|www\.)/i.test(item))) {
    rejectDraftField(
      'URL_NOT_ALLOWED',
      'Remove URLs from athlete-facing text.',
    );
  }
  if (rejectOverlongField) {
    const tooLong = items.find((item) => item.length > maxLength);
    if (tooLong) {
      rejectDraftField(
        fieldTooLongCode(rejectOverlongField),
        `Shorten each entry in ${rejectOverlongField} to at most ${maxLength} characters using complete sentences (received ${tooLong.length}).`,
      );
    }
    return items;
  }
  return items.map((item) => item.slice(0, maxLength));
}

function parseProactiveSignal(
  value: unknown,
): TodaySuggestionProactiveSignal | undefined {
  if (value == null) return undefined;
  const signal = record(value);
  if (!signal) {
    rejectDraftField(
      'INVALID_PROACTIVE_SIGNAL',
      'Provide proactiveSignal as an object with kind and suggestedAction, or omit it.',
    );
  }
  const kind = String(signal.kind ?? '').toUpperCase();
  if (!isTodaySuggestionProactiveSignalKind(kind)) {
    rejectDraftField(
      'INVALID_PROACTIVE_SIGNAL_KIND',
      'Use OVERLOAD_WARNING, UNPLANNED_TRAINING, POOR_RECOVERY, PLAN_UPDATE, or DAILY_BRIEF for proactiveSignal.kind.',
    );
  }
  const suggestedAction = requiredText(
    signal.suggestedAction,
    TODAY_SUGGESTION_DRAFT_LIMITS.proactiveSuggestedAction,
    'PROACTIVE_SIGNAL_ACTION_REQUIRED',
    'proactiveSignal.suggestedAction',
  );
  return { kind, suggestedAction };
}

function trainingBasis(value: unknown): TodaySuggestionDraft['trainingBasis'] {
  if (value == null) return undefined;
  const basis = record(value);
  if (basis?.kind === 'SCHEDULED')
    return {
      kind: 'SCHEDULED',
      workoutId: requiredText(
        basis.workoutId,
        160,
        'TRAINING_BASIS_WORKOUT_REQUIRED',
        'trainingBasis.workoutId',
      ),
    };
  if (basis?.kind === 'ADDITIONAL')
    return {
      kind: 'ADDITIONAL',
      reason: requiredText(
        typeof basis.reason === 'string' ? basis.reason : undefined,
        TODAY_SUGGESTION_DRAFT_LIMITS.trainingBasisReason,
        'TRAINING_BASIS_REASON_REQUIRED',
        'trainingBasis.reason',
      ),
    };
  rejectDraftField(
    'INVALID_TRAINING_BASIS',
    'Use SCHEDULED or ADDITIONAL for trainingBasis.kind, or omit trainingBasis for non-TRAIN recommendations.',
  );
}

function splitSentences(text: string): string[] {
  return text
    .normalize('NFKC')
    .split(/(?:[.!?\n。！？；;]|(?<=\D),(?=\s))/u)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function parsePercentNumber(raw: string): number {
  const cleaned = raw.trim().replace(/−/g, '-');
  if (/^[+\-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(cleaned)) {
    return Number(cleaned.replace(/,/g, ''));
  }
  return Number(cleaned.replace(',', '.'));
}

function hasFalsePlannedRestDayClaim(
  texts: string[],
  tomorrowHasRestMarker: boolean,
): boolean {
  for (const text of texts) {
    if (!text) continue;
    for (const sentence of splitSentences(text)) {
      if (!PLANNED_REST_DAY_PATTERN.test(sentence)) continue;
      if (PLANNED_REST_DAY_NEGATION_PATTERN.test(sentence)) continue;
      if (
        tomorrowHasRestMarker &&
        TOMORROW_REFERENCE_PATTERN.test(sentence) &&
        !TODAY_REFERENCE_PATTERN.test(sentence)
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

function hasAbsurdWeeklyPercent(
  texts: string[],
  lowBaseUser: boolean,
): boolean {
  for (const text of texts) {
    if (!text) continue;
    for (const sentence of splitSentences(text)) {
      if (!WEEKLY_LOAD_CONTEXT_PATTERN.test(sentence)) continue;
      for (const match of sentence.matchAll(PERCENT_PATTERN)) {
        const raw = (match[1] ?? '').trim().replace(/−/g, '-');
        const value = parsePercentNumber(raw);
        if (!Number.isFinite(value) || value <= 0 || raw.startsWith('-')) {
          continue;
        }
        const matchIndex = match.index ?? 0;
        const matchEnd = matchIndex + match[0].length;
        const prefixWindow = sentence.slice(
          Math.max(0, matchIndex - 28),
          matchIndex,
        );
        const localWindow = sentence.slice(
          Math.max(0, matchIndex - 28),
          Math.min(sentence.length, matchEnd + 28),
        );
        if (NON_LOAD_METRIC_PERCENT_PATTERN.test(localWindow)) {
          continue;
        }
        const hasExplicitPlus = raw.startsWith('+');
        if (
          !hasExplicitPlus &&
          NEGATIVE_DROP_CONTEXT_PATTERN.test(prefixWindow)
        ) {
          continue;
        }
        const hasPositiveContext =
          hasExplicitPlus ||
          POSITIVE_SURGE_OR_COMPARISON_PATTERN.test(sentence);
        if (!hasPositiveContext) {
          continue;
        }
        if (value >= ABSURD_WEEKLY_LOAD_PERCENT_THRESHOLD) return true;
        if (lowBaseUser && value >= 80) return true;
      }
    }
  }
  return false;
}

export function validateTodaySuggestionDraft(
  raw: unknown,
): TodaySuggestionDraft {
  const row = record(raw);
  const recommendation = record(row?.recommendation);
  if (!row || !recommendation) {
    rejectDraftField(
      'INVALID_DRAFT',
      'Submit a draft object with a recommendation object.',
    );
  }
  const kind = String(recommendation.kind ?? '').toUpperCase();
  const preferredIntent =
    row.preferredIntent == null
      ? null
      : String(row.preferredIntent).toUpperCase();
  if (!RECOMMENDATION_KINDS.has(kind as TodaySuggestionRecommendationKind)) {
    rejectDraftField(
      'INVALID_RECOMMENDATION',
      'Use a supported recommendation.kind from the task contract.',
    );
  }
  if (
    preferredIntent !== null &&
    !isTodaySuggestionIntentType(preferredIntent)
  ) {
    rejectDraftField(
      'INVALID_INTENT',
      'Use an allowed preferredIntent or set it to null.',
    );
  }
  const rawIntensity = String(recommendation.intensity ?? '').toUpperCase();
  const intensity = rawIntensity
    ? (rawIntensity as TodaySuggestionIntensity)
    : undefined;
  if (intensity && !INTENSITIES.has(intensity)) {
    rejectDraftField(
      'INVALID_INTENSITY',
      'Use VERY_EASY, EASY, MODERATE or HARD, or omit intensity.',
    );
  }
  const rawDuration = Number(recommendation.durationMinutes);
  const durationMinutes = Number.isInteger(rawDuration)
    ? Math.min(240, Math.max(5, rawDuration))
    : undefined;
  const secondaryIntents = stringList(row.secondaryIntents, 4, 48).filter(
    isTodaySuggestionIntentType,
  );
  const basis = trainingBasis(row.trainingBasis);
  const proactiveSignal = parseProactiveSignal(row.proactiveSignal);
  const details = stringList(
    recommendation.details,
    TODAY_SUGGESTION_DRAFT_LIMITS.detailCount,
    TODAY_SUGGESTION_DRAFT_LIMITS.detail,
    'recommendation.details',
  );
  const uncertainty = optionalText(
    row.uncertainty,
    TODAY_SUGGESTION_DRAFT_LIMITS.uncertainty,
    'uncertainty',
  );
  return {
    headline: requiredText(
      row.headline,
      TODAY_SUGGESTION_DRAFT_LIMITS.headline,
      'HEADLINE_REQUIRED',
      'headline',
    ),
    summary: requiredText(
      row.summary,
      TODAY_SUGGESTION_DRAFT_LIMITS.summary,
      'SUMMARY_REQUIRED',
      'summary',
    ),
    ...(proactiveSignal ? { proactiveSignal } : {}),
    recommendation: {
      kind: kind as TodaySuggestionRecommendationKind,
      ...(durationMinutes ? { durationMinutes } : {}),
      ...(intensity ? { intensity } : {}),
      ...(details.length ? { details } : {}),
    },
    confidence: ['HIGH', 'MEDIUM', 'LOW'].includes(
      String(row.confidence ?? '').toUpperCase(),
    )
      ? (String(
          row.confidence,
        ).toUpperCase() as TodaySuggestionDraft['confidence'])
      : 'LOW',
    ...(uncertainty ? { uncertainty } : {}),
    evidenceCodes: stringList(row.evidenceCodes, 6, 64),
    preferredIntent: isTodaySuggestionIntentType(preferredIntent)
      ? preferredIntent
      : null,
    secondaryIntents,
    tags: stringList(row.tags, 5, 32),
    ...(basis ? { trainingBasis: basis } : {}),
    ...(Array.isArray(row.coachDecisionHandling)
      ? {
          coachDecisionHandling: row.coachDecisionHandling.map((item) => {
            const handling = record(item);
            return {
              decisionId: String(handling?.decisionId ?? ''),
              handling: String(
                handling?.handling ?? '',
              ).toUpperCase() as NonNullable<
                TodaySuggestionDraft['coachDecisionHandling']
              >[number]['handling'],
              reason:
                optionalText(
                  handling?.reason,
                  TODAY_SUGGESTION_DRAFT_LIMITS.decisionReason,
                  'coachDecisionHandling.reason',
                ) ?? null,
            };
          }),
        }
      : {}),
  };
}

/**
 * Keep factual grounding inside the background Agent result validator so a
 * rejected draft is retained in the CoachRun tool audit instead of being
 * discarded after the run has already been marked completed.
 */
export function validateTodaySuggestionDraftForProjection(
  raw: unknown,
  projection: TodaySuggestionConstraintProjection,
): TodaySuggestionDraft {
  const draft = validateTodaySuggestionDraft(raw);

  // Hard Guardrail 1: Never mislabel an unscheduled day as a "planned rest day".
  const hasExplicitRestMarker = (projection.constraints ?? []).includes(
    'TODAY_DAY_MARKER_REST',
  );
  const scheduledTodayCount = (projection.todayWorkouts ?? []).filter(
    (workout) => workout.status !== 'MOVED',
  ).length;
  const athleteTexts = [
    draft.headline,
    draft.summary,
    draft.proactiveSignal?.suggestedAction ?? '',
    ...(draft.recommendation.details ?? []),
    draft.uncertainty ?? '',
  ];
  const tomorrowHasRestMarker = (projection.dayMarkers ?? []).some(
    (marker) => marker.date !== projection.date && marker.type === 'REST',
  );
  if (
    scheduledTodayCount === 0 &&
    !hasExplicitRestMarker &&
    hasFalsePlannedRestDayClaim(athleteTexts, tomorrowHasRestMarker)
  ) {
    rejectUnsupportedRecommendation(
      'FALSE_REST_DAY',
      'Today has no scheduled workout and no REST day marker. Do not call it a planned or scheduled rest day; state plainly that no session is scheduled today.',
    );
  }

  // Hard Guardrail 2: Never quote absurd weekly percentage spikes (e.g. +245% / +620%)
  // or percentage jumps for low-baseline athletes.
  const load = record(projection.lightContext?.load);
  const previousWeekLoad =
    typeof load?.previousWeekLoad === 'number' &&
    Number.isFinite(load.previousWeekLoad)
      ? load.previousWeekLoad
      : null;
  const readyCount = record(
    projection.lightContext?.activityCoverage,
  )?.readyCount;
  const lowBaseUser =
    (typeof readyCount === 'number' &&
      readyCount <= TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT) ||
    previousWeekLoad === null ||
    previousWeekLoad < LOW_BASE_PREVIOUS_WEEK_LOAD_THRESHOLD;
  if (hasAbsurdWeeklyPercent(athleteTexts, lowBaseUser)) {
    rejectUnsupportedRecommendation(
      'LOW_BASE_PERCENT',
      'Do not report extreme or low-baseline weekly percentage spikes (such as +150% or higher). Express recent volume using absolute training load points, session count, or duration instead.',
    );
  }

  groundTodaySuggestionNumbers(draft, projection);
  const scheduledWorkout = todaySuggestionScheduledWorkout(projection, draft);
  if (draft.recommendation.kind === 'TRAIN') {
    const basis = draft.trainingBasis;
    if (!basis) {
      rejectTrainingBasis('TRAINING_BASIS_REQUIRED');
    }
    if (basis?.kind === 'SCHEDULED' && !scheduledWorkout) {
      rejectTrainingBasis('TRAINING_BASIS_WORKOUT_UNAVAILABLE');
    }
    if (basis?.kind === 'ADDITIONAL') {
      if (
        typeof readyCount === 'number' &&
        readyCount <= TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT &&
        LOW_RECORDED_LOAD.test(basis.reason) &&
        !CONDITIONAL_READINESS.test(draft.summary)
      ) {
        rejectTrainingBasis('TRAINING_BASIS_SPARSE_LOAD');
      }
      if (!draft.summary.includes(basis.reason)) {
        rejectTrainingBasis('TRAINING_BASIS_REASON_NOT_IN_SUMMARY');
      }
    }
  }
  if (
    draft.preferredIntent === 'CREATE_TODAY_WORKOUT' ||
    draft.secondaryIntents.includes('CREATE_TODAY_WORKOUT')
  ) {
    rejectUnsupportedRecommendation(
      'WORKOUT_CREATION_DISABLED',
      'Today suggestion provides guidance only and does not create workouts directly. Use ASK_COACH as preferredIntent and leave secondaryIntents empty.',
    );
  }
  const hasBlockingDayMarker = (projection.constraints ?? []).some((code) =>
    TODAY_BLOCKING_DAY_MARKER_CONSTRAINTS.has(code),
  );
  if (hasBlockingDayMarker) {
    if (
      draft.recommendation.kind === 'TRAIN' ||
      draft.recommendation.intensity === 'HARD'
    ) {
      rejectUnsupportedRecommendation(
        'DAY_MARKER_CONFLICT',
        'Today is marked as a rest, sick, injured, or vacation day. Recommend REST, RECOVER, or ADJUST_PLAN without prescribing training or hard intensity.',
      );
    }
    if (
      draft.recommendation.kind === 'ADJUST_PLAN' ||
      draft.recommendation.kind === 'REST'
    ) {
      delete draft.recommendation.intensity;
      delete draft.recommendation.durationMinutes;
    }
  }
  if (
    draft.recommendation.kind === 'TRAIN' &&
    (projection.constraints ?? []).includes('TODAY_WORKOUT_COMPLETED')
  ) {
    rejectUnsupportedRecommendation(
      'UNREQUESTED_EXTRA_TRAINING',
      'The workout is complete. Revise the recommendation without prescribing more training today.',
    );
  }
  if (
    hasRecentTrainingActivity(projection) &&
    (draft.recommendation.kind === 'SYNC_DATA' ||
      ['OPEN_IMPORT', 'OPEN_PROVIDER_SETTINGS'].includes(draft.preferredIntent))
  ) {
    rejectUnsupportedRecommendation(
      'UNNECESSARY_DATA_TASK',
      'Use the recorded activities to advise the athlete without asking them to import data or connect a provider.',
    );
  }
  if (
    hasRecentTrainingActivity(projection) &&
    !projection.highConcern &&
    (['CHECK_IN', 'REVIEW_ACTIVITY'].includes(draft.recommendation.kind) ||
      draft.preferredIntent === 'OPEN_ASSESSMENT')
  ) {
    rejectUnsupportedRecommendation(
      'UNNECESSARY_CHECK_IN',
      'Give a recommendation based on recorded activities without requiring a check-in or activity review.',
    );
  }
  if (
    ['REST_TODAY', 'TRAINED_ELSEWHERE', 'DATA_PENDING'].includes(
      projection.userFeedback?.feedback ?? '',
    ) &&
    (draft.recommendation.kind === 'TRAIN' ||
      ['OPEN_TODAY_WORKOUT', 'SCHEDULE_REMINDER'].includes(
        draft.preferredIntent ?? '',
      ))
  ) {
    rejectUnsupportedRecommendation(
      'EXPLICIT_FEEDBACK',
      'Honor the athlete’s feedback and remove training recommendations and training actions for today.',
    );
  }
  if (
    projection.highConcern &&
    (draft.recommendation.kind === 'TRAIN' ||
      draft.recommendation.intensity === 'HARD')
  ) {
    rejectUnsupportedRecommendation(
      'HIGH_CONCERN',
      'Account for the high-concern evidence without recommending training or hard intensity.',
    );
  }
  if (
    projection.todayWorkouts.some((workout) =>
      ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
    ) &&
    draft.trainingBasis?.kind === 'ADDITIONAL'
  ) {
    rejectUnsupportedRecommendation(
      'DUPLICATE_WORKOUT',
      'Use the existing scheduled workout as trainingBasis instead of proposing additional training beside it.',
    );
  }
  if (
    draft.recommendation.kind === 'TRAIN' &&
    scheduledWorkout?.status !== 'IN_PROGRESS' &&
    Number.isFinite(projection.minutesUntilDayEnd) &&
    (draft.recommendation.durationMinutes ??
      (scheduledWorkout?.plannedDurationSeconds ?? 1_800) / 60) >
      projection.minutesUntilDayEnd
  ) {
    rejectUnsupportedRecommendation(
      'INSUFFICIENT_TIME',
      'Choose a recommendation that fits the remaining time today.',
    );
  }
  for (const decision of projection.coachState?.decisions ?? []) {
    if (!isRelevantTodaySuggestionDecision(decision)) continue;
    const handling = draft.coachDecisionHandling?.find(
      (item) => item.decisionId === decision.id,
    );
    const active = decision.stateRole === 'ACTIVE_PROPOSAL';
    const unverified = active && decision.basisCoverage === 'UNVERIFIED';
    const allowed = active ? ['CONDITIONAL', 'DEPART'] : ['HISTORY'];
    if (active && !unverified) allowed.unshift('FOLLOW');
    const decisionId = JSON.stringify(decision.id);
    const expected = allowed.join(' or ');
    if (!handling) {
      throw new CoachTaskResultValidationError(
        'TODAY_SUGGESTION_OUTPUT_REJECTED_COACH_DECISION',
        'COACH_DECISION_HANDLING_REQUIRED',
        `Add a coachDecisionHandling entry for decisionId ${decisionId} with handling set to ${expected}.`,
      );
    }
    if (!allowed.includes(handling.handling)) {
      const unverifiedFollow = unverified && handling.handling === 'FOLLOW';
      throw new CoachTaskResultValidationError(
        unverifiedFollow
          ? 'TODAY_SUGGESTION_OUTPUT_REJECTED_UNVERIFIED_BASIS'
          : 'TODAY_SUGGESTION_OUTPUT_REJECTED_COACH_DECISION',
        unverifiedFollow
          ? 'COACH_DECISION_UNVERIFIED_FOLLOW'
          : 'COACH_DECISION_INVALID_HANDLING',
        `Set handling for decisionId ${decisionId} to ${expected}.`,
      );
    }
    if (handling.handling === 'DEPART' && !handling.reason) {
      throw new CoachTaskResultValidationError(
        'TODAY_SUGGESTION_OUTPUT_REJECTED_COACH_DECISION',
        'COACH_DECISION_DEPART_REASON_REQUIRED',
        `Provide a fact-grounded reason for DEPART on decisionId ${decisionId}, or change handling to a supported alternative.`,
      );
    }
  }
  if (draft.recommendation.kind !== 'TRAIN' && draft.trainingBasis) {
    rejectTrainingBasis('TRAINING_BASIS_UNEXPECTED');
  }

  const factualEvidence = new Set<string>(projection.constraints ?? []);
  if (hasRecentTrainingActivity(projection))
    factualEvidence.add('RECENT_ACTIVITY');
  if (projection.activePlan) factualEvidence.add('PLAN_CONTEXT');
  if (projection.pendingCalendarDraft?.affectingTodayOrTomorrow.length) {
    factualEvidence.add('PENDING_CALENDAR_DRAFT');
  }
  if (load && Object.values(load).some((value) => typeof value === 'number'))
    factualEvidence.add('RECENT_LOAD');
  const competition = record(projection.lightContext?.competition);
  if (
    Array.isArray(competition?.activeInfluences) &&
    competition.activeInfluences.length
  )
    factualEvidence.add('COMPETITION_CONTEXT');
  draft.evidenceCodes = draft.evidenceCodes.filter((code) =>
    factualEvidence.has(code),
  );
  return draft;
}
