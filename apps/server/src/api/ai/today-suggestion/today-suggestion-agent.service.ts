import { Injectable } from '@nestjs/common';
import { AiUsageKind } from '@prisma/client';
import type { TodaySuggestionTriggerReason } from '@shared/ai-today-suggestion-contract';
import {
  appLocaleEnglishName,
  resolveSupportedLocale,
} from '@/utils/locale.util';
import { AiService } from '../ai.service';
import { stableJson } from '../core/ai-common.util';
import { CoachTaskResultValidationError } from '../core/coach-task-result-error';
import {
  TODAY_SUGGESTION_DRAFT_LIMITS as LIMITS,
  TODAY_SUGGESTION_SPARSE_ACTIVITY_COUNT as SPARSE_ACTIVITY_COUNT,
  todaySuggestionHasExpectedScript,
  validateTodaySuggestionDraftForProjection,
} from './today-suggestion-draft.validator';
import type {
  TodaySuggestionAgentRun,
  TodaySuggestionConstraintProjection,
} from './today-suggestion.types';

const ALLOWED_TOOLS = [
  'training.data_coverage',
  'training.readiness',
  'plan.execution_context',
  'integration.status',
  'activity.byHashId',
  'activity.series',
  'coach_task_submit_result',
] as const;

// These rules mirror validateTodaySuggestionDraftForProjection. Stating the
// server checks up front replaces a rejection round-trip with a first-pass fit.
const TRAINING_BASIS_INSTRUCTIONS = [
  '# Training basis',
  'MOVED workouts are history, never remaining training for today. Every TRAIN recommendation requires trainingBasis; every other recommendation.kind omits it.',
  'TRAIN is unavailable when constraints include TODAY_WORKOUT_COMPLETED, TODAY_DAY_MARKER_REST, TODAY_DAY_MARKER_SICK, TODAY_DAY_MARKER_INJURED, or TODAY_DAY_MARKER_VACATION, under HIGH_CONCERN, or after REST_TODAY, TRAINED_ELSEWHERE or DATA_PENDING feedback. A TRAIN duration cannot exceed minutesUntilDayEnd.',
  'Choose the basis before writing summary:',
  '- todayWorkouts has a PLANNED or IN_PROGRESS workout (its id is in todayExecution.remainingWorkoutIds): training today means that workout. Return {"kind":"SCHEDULED","workoutId":"<that id>"}.',
  '- No such workout and optional extra training is supported: return {"kind":"ADDITIONAL","reason":"<sentence>"} as text-only guidance (never request automatic workout creation; invite the athlete to use Ask Trainingload AI if they want to add or adjust a session in their primary plan via the confirmation bar).',
  '- Extra training is unsupported: recommend recovery/rest instead, with no trainingBasis.',
  `For ADDITIONAL, include one complete athlete-facing sentence in summary explicitly calling it optional additional training and explaining why it fits current load, available time and tomorrow's schedule, copy that exact sentence into reason, and never frame it as completing/restoring a moved course. The server requires reason to appear inside summary character for character, so write the sentence once (at most ${LIMITS.trainingBasisReason} characters) and paste it unchanged. Keep numbers out of that sentence and put durations or load figures in other sentences: a sentence whose numbers cannot be verified is removed from summary, and reason then no longer matches.`,
  `Sparse history: when activityCoverage.readyCount is ${SPARSE_ACTIVITY_COUNT} or fewer, low recorded load is not evidence of readiness. Choose RECOVER or REST, or keep an easy optional session whose summary states the coverage limit and makes training explicitly conditional on feeling recovered. Express that condition in the requested output language; English example: "if you feel recovered".`,
].join('\n');

const PROACTIVE_OUTREACH_INSTRUCTIONS = [
  '# Proactive Coach Outreach role & priorities',
  'You are starting a brief proactive coach conversation on the home page—NOT writing a daily report or dumping metrics. Speak up like a real human coach sending a short, warm, direct message: name what you noticed, then naturally invite the athlete to reply or adjust the plan together.',
  'Scan signals in this priority order and surface the single highest-value insight in headline, summary, and proactiveSignal:',
  '1. OVERLOAD_WARNING: elevated fatigue or overload (deeply negative TSB, rising ATL/ACWR, consecutive hard days, athleteState in STRAINED / UNDER_RECOVERED / HIGH_CONCERN, or non-empty safetyFlags). Proactively ask if they want to dial back today’s or tomorrow’s intensity.',
  '2. UNPLANNED_TRAINING: recent unplanned or redundant extra sessions that stack fatigue beyond the scheduled plan. Point out the concrete session and propose rebalancing upcoming sessions.',
  '3. POOR_RECOVERY: weak recovery signals from last night’s sleep, suppressed HRV, or elevated resting heart rate—especially when they conflict with a planned moderate/hard session today. Proactively propose downgrading intensity or swapping to recovery.',
  '4. PLAN_UPDATE: newly updated plan/schedule, pending calendar draft changes, or an active plan with no upcoming scheduled workouts (empty/shell plan). Invite the athlete to review or populate the schedule with Coach.',
  '5. DAILY_BRIEF: when training load and recovery are balanced, deliver a crisp, actionable opener tailored to today’s concrete schedule or recent session.',
  '# Hard output guardrails (strictly enforced)',
  '- NEVER describe an unscheduled day (no workouts in todayWorkouts and no TODAY_DAY_MARKER_REST marker) as a "planned rest day" or "scheduled rest day". State plainly that no workout is scheduled today.',
  '- NEVER quote extreme or low-baseline weekly percentage jumps (such as +150%, +245%, or +620%) when previousWeekLoad is small or missing. Describe training volume with absolute load points, session count, or duration instead.',
  '- Strictly keep headline, summary, proactiveSignal.suggestedAction, details, and uncertainty in the requested locale with zero cross-language mixing.',
].join('\n');

const WEATHER_GUIDANCE_INSTRUCTIONS = [
  '# Weather context guardrails (strictly enforced)',
  '- When lightContext.weather.status === "unavailable" (or missing), NEVER speculate, imply, or invent any weather conditions.',
  '- NEVER fabricate or cite exact numerical temperature, humidity, wind speed, precipitation probability, or UV numbers that are not explicitly present in the projection. Use concise qualitative phrasing only (for example, heat stress, cold conditions, high rain risk, strong wind, or high UV).',
  '- When today’s remaining workout is indoor or strength-focused, or when today’s scheduled workout is already completed (TODAY_WORKOUT_COMPLETED), weather must NOT be treated as a primary driving factor.',
  '- When lightContext.weather.confidence === "LOW", treat weather strictly as lightweight background context and NEVER assert the athlete’s exact current city or hyper-local live conditions.',
  '- Safety constraints—injury, illness, overtraining, HIGH_CONCERN, or SICK/INJURED/REST day markers—ALWAYS take precedence over weather considerations.',
].join('\n');

const OUTPUT_LIMITS_INSTRUCTIONS = [
  `Character limits: headline ${LIMITS.headline}; summary ${LIMITS.summary}; proactiveSignal.suggestedAction ${LIMITS.proactiveSuggestedAction}; up to ${LIMITS.detailCount} details of ${LIMITS.detail} each; uncertainty ${LIMITS.uncertainty}; coachDecisionHandling reason ${LIMITS.decisionReason}. Keep summary brief and natural—2-4 short sentences in 1-2 short paragraphs (around 60-140 characters in CJK or 120-260 characters in Latin scripts, hard max ${LIMITS.summary})—with no filler, data dumps, or repetition. Over-length text is rejected rather than trimmed, so write to fit.`,
  'If the result is rejected, change only what the correction names, keep the rest of the draft and submit again.',
].join('\n');

export function buildTodaySuggestionDedupeKey(
  projection: Pick<
    TodaySuggestionConstraintProjection,
    'userId' | 'locale' | 'date' | 'whitelistTriggerHash'
  >,
): string {
  return `today-suggestion:${projection.userId}:${projection.locale}:${projection.date}:${projection.whitelistTriggerHash}`;
}

@Injectable()
export class TodaySuggestionAgentService {
  constructor(private readonly ai: AiService) {}

  async run(args: {
    projection: TodaySuggestionConstraintProjection;
    triggerReason?: TodaySuggestionTriggerReason;
    signal?: AbortSignal;
    allowWithoutConsent?: boolean;
    onRunStarted?: (runId: string, attemptId: string) => void;
  }): Promise<TodaySuggestionAgentRun> {
    const { projection } = args;
    const triggerReason =
      args.triggerReason ?? projection.triggerReason ?? 'DAY_ROLLOVER';
    const dedupeKey = buildTodaySuggestionDedupeKey(projection);
    const contextPayload = {
      ...projection.lightContext,
      triggerReason,
    };

    const result = await this.ai.runBackgroundCoachTask({
      userId: projection.userId,
      lang: projection.locale,
      taskType: 'TODAY_SUGGESTION',
      activeSkillName: 'readiness-check',
      usageKind: AiUsageKind.TODAY_SUGGESTION,
      funding: 'PLATFORM',
      dedupeKey,
      triggerType: 'HOME_TODAY_SUGGESTION',
      triggerRef: `${projection.date}:${projection.locale}:${triggerReason}`,
      allowedToolNames: ALLOWED_TOOLS,
      requiredToolNames: projection.requiredToolNames,
      signal: args.signal,
      allowWithoutConsent: args.allowWithoutConsent,
      onRunStarted: args.onRunStarted,
      instructions: [
        PROACTIVE_OUTREACH_INSTRUCTIONS,
        '# Goal & athlete-facing voice\nProduce a structured today-suggestion draft via the normal Coach Agent loop. Today suggestion is a short proactive coach message and conversation opener on the home page: decide what matters most for the rest of today from actual activities, remaining workouts, calendar day markers, pending calendar draft changes, athleteState/safetyFlags, athlete.md memory, PMC load, and latest sleep/HRV/RHR recovery facts, and reach out naturally so the athlete can decide whether to continue chatting or adjust the plan. Never generate or push standalone workouts directly, and do not turn completion checks, reviews, clicks or routine questions into tasks for the athlete.\nWrite summary like a real human coach messaging their athlete directly—warm, direct, restrained, and never bureaucratic, report-like, or form-filling. Keep it to 2-4 concise sentences in 1-2 short natural paragraphs (separated by a blank line when two paragraphs read better): state the key change or cue you noticed, weave the concrete suggestion and an easy conversational opening (such as asking if they want to dial back intensity or plan upcoming sessions together) into the message, and hand the initiative to the athlete. Never list raw metric dumps, never use mechanical section headings or labels (such as "Evidence" or "Suggested action"), and never repeat the headline or echo proactiveSignal.suggestedAction verbatim inside summary (the UI renders headline and summary directly; proactiveSignal stays compact metadata). Do not quote the exact current clock time (advice may stay cached; use natural context such as tonight). Mention tomorrow only when it changes today’s advice. Every athlete has one primary active training plan; never invent scheduled workouts or describe unconfirmed pending calendar draft items as already confirmed or applied.',
        '# Evidence & tools\nThe server projection is authoritative but compact; call read tools only when evidence can materially change the decision. Hard constraints require evidence acquisition or restrict unsafe conclusions; they never map directly to canned athlete-facing copy. Evidence codes must refer to facts present in the projection or returned by tools (use 2-3 meaningful codes when possible).\n- Activity & load facts: A recorded activity alone does not mean rest; weigh its duration, distance, intensity and remaining sessions. Missing historical records do not prove a training break or detraining; with sparse activityCoverage, low recorded load alone cannot establish readiness for an extra session. Never claim "no fatigue", "won’t overload", or "far from needing rest" when activity history is sparse or empty—state the coverage limit plainly in the main summary and make any easy optional activity conditional on how the athlete feels.\n- Tomorrow & comparisons: Use tomorrowWorkouts.plannedDurationSeconds for any scheduled tomorrow duration without inferring interval details. For recorded weekly load percentage comparison, ONLY use load.weekToDateLoadChangePercent when present and non-null, preserving its direction and stating it compares the same days last week (excluding today and the matching day last week); omit percentage comparisons when null or low-baseline, and put numeric comparisons in their own sentence. For absolute load, use load.rolling7DayLoad for the seven days including today, load.currentWeekLoad for this calendar week and load.previousWeekLoad for last calendar week. Label the window, use training load points, and omit unsupported averages. CTL is a smoothed value, not an arithmetic 28-day average.\n- Optional health & user memory (sharedFacts): Recent activity records are sufficient for daily coaching. Sleep, HRV, resting heart rate, and physiological baselines are optional—use recorded values when present to detect poor recovery or overload conflicts, omit otherwise, and never ask for sleep feedback or wearable setup. Honor readiness per use: provisional sleep is only what is reported so far (never call it a complete night or treat silence as proof); sleep duration, stages and score are independent. Current user statements/corrections override obsolete assessments. Missing observations are unknown, not zero load or permission to intensify. If safety context is unavailable or over budget, state the limitation without technical status labels and avoid high-intensity prescriptions.',
        '# Schedule, day markers, pending drafts, matching & user feedback\nLocal time and minutesUntilDayEnd are scheduling context, not a training cutoff. Evening training is valid. Fit new sessions within the remaining day, do not make up missed sessions automatically, and respect all remaining workouts. A recorded activity does not prove every scheduled workout is complete; use todayExecution and individual statuses. A workout marked DONE via an activity link only indicates an activity was linked—do not assume interval or intensity targets were fully met unless duration and evidence support it, and note partial duration neutrally when the recorded session was much shorter than planned.\n- dayMarkers: Strictly honor today and tomorrow calendar day markers (REST, SICK, INJURED, VACATION, NOTE). When today is marked SICK, INJURED, REST, or VACATION, never recommend TRAIN or hard intensity; give supportive REST or RECOVER guidance grounded in the marker and any note. Use tomorrow markers and NOTE markers as context when relevant.\n- pendingCalendarDraft: When pendingCalendarDraft contains unconfirmed schedule edits affecting today or tomorrow, mention factually that those changes are still pending confirmation and can be reviewed, adjusted or confirmed with Trainingload AI; never treat unconfirmed draft edits as already applied.\n- workoutMatching: Explain unresolved activity-to-workout ambiguity naturally and guide manual association via the planned workout or calendar entry (or a focused Coach discussion). Never mark completion or pick a candidate from an ambiguous set; the activity remains valid training and unlinked work does not mean repeating the session.\n- userFeedback: REST_TODAY means no training prompt today; TRAINED_ELSEWHERE means training occurred even if unrecorded; DATA_PENDING means wait for system data without asking the athlete; LATER means do not chase a response. Not opening or clicking a suggestion is normal—never infer a barrier, reduce advice, or ask for motivation from click/presentation history, nor infer completion from opening a link.',
        '# Decisions & inquiries\nThe current workout schedule is authoritative. ACTIVE_PROPOSAL decisions are unapplied alternatives (coordinate with the schedule; never stack incompatible workouts). Rejected decisions must not be re-proposed without new facts; applied decisions are already reflected. Recent reviews are context for this judgment, not a reason to redirect the athlete.\n- An UNVERIFIED assessment or proposal lacks proof it covers current health/memory revisions—judge fresh from raw facts; never treat old TTL or risk labels as current evidence; UNVERIFIED proposals allow CONDITIONAL or DEPART only, never FOLLOW.\n- Return coachDecisionHandling: {decisionId,handling,reason} for every relevantDecisions item (ACTIVE_PROPOSAL -> FOLLOW/CONDITIONAL/DEPART with fact-grounded reason for DEPART; REJECTED_HISTORY/APPLIED_HISTORY -> HISTORY; [] when none). Never expose these internal fields in athlete-facing copy.\n- pendingInquiry: Give the best supported judgment without duplicating its question.',
        WEATHER_GUIDANCE_INSTRUCTIONS,
        TRAINING_BASIS_INSTRUCTIONS,
        `# Intents & strict boundaries\nToday suggestion exposes a single follow-up action: ASK_COACH. Set preferredIntent to "ASK_COACH" (or null if coach follow-up is unavailable) and always set secondaryIntents to []. Never emit CREATE_TODAY_WORKOUT or extra navigation intents. When recent activities exist, recommendation.kind should be the actual training decision (TRAIN, RECOVER, REST or ADJUST_PLAN)—do not select SYNC_DATA when recorded training suffices.\nDo not output URLs, provider credentials, write-operation parameters, workout fields, or workout DSL. Internal ids are allowed only inside coachDecisionHandling and trainingBasis. If the athlete wants to add, move, edit or confirm workouts in their primary plan, invite them to open Trainingload AI to make the change through the unified confirmation bar.`,
        `# Output\nWrite athlete-facing fields in locale ${projection.locale}. Submit exactly this shape:\n{"headline":"...","summary":"...","proactiveSignal":{"kind":"OVERLOAD_WARNING|UNPLANNED_TRAINING|POOR_RECOVERY|PLAN_UPDATE|DAILY_BRIEF","suggestedAction":"..."},"recommendation":{"kind":"TRAIN|RECOVER|REST|CHECK_IN|SYNC_DATA|ADJUST_PLAN|REVIEW_ACTIVITY","durationMinutes":30,"intensity":"VERY_EASY|EASY|MODERATE|HARD","details":["..."]},"confidence":"HIGH|MEDIUM|LOW","uncertainty":"optional","evidenceCodes":["..."],"preferredIntent":"ASK_COACH","secondaryIntents":[],"tags":["..."],"coachDecisionHandling":[]}\nFor TRAIN add "trainingBasis" in one of the two shapes from Training basis. durationMinutes, intensity, details, uncertainty and proactiveSignal are optional (include proactiveSignal whenever there is a clear actionable insight or prompt).\n${OUTPUT_LIMITS_INSTRUCTIONS}`,
        `SERVER_PROJECTION_BEGIN\n${stableJson(contextPayload)}\nSERVER_PROJECTION_END`,
      ].join('\n\n'),
      validateResult: (raw) => {
        const draft = validateTodaySuggestionDraftForProjection(
          raw,
          projection,
        );
        if (!todaySuggestionHasExpectedScript(draft, projection.locale)) {
          throw new CoachTaskResultValidationError(
            'TODAY_SUGGESTION_OUTPUT_REJECTED_LANGUAGE',
            'TODAY_SUGGESTION_LANGUAGE_MISMATCH',
            `Rewrite the headline, summary, proactiveSignal.suggestedAction, recommendation details and uncertainty in ${appLocaleEnglishName(resolveSupportedLocale(projection.locale))}. Retain the training facts, metric units and proper names.`,
          );
        }
        return draft;
      },
    });
    return {
      draft: result.result,
      provider: result.provider,
      model: result.model,
      runId: result.runId,
      operationId: result.operationId,
      replayed: result.replayed,
    };
  }
}
