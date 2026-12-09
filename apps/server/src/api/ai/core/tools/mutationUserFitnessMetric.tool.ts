import {
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolContext,
  type AiToolDef,
} from '../tool.types';
import { resolveAthleteClock } from '../athlete-relative-day';

const METRIC_ENUM = Object.values(UserFitnessMetricType);
const SPORT_ENUM = Object.values(SportType);

type Input = {
  /** UPSERT (default — create or update) or DELETE a dated manual metric entry. */
  action?: 'UPSERT' | 'CREATE' | 'UPDATE' | 'DELETE';
  /** UserFitnessMetricType, e.g., FTP, CP, LTHR, CS, TP, VO2_MAX. */
  metricType: string;
  /** Primary canonical value (W, bpm, m/s, ml/kg/min). Required unless action is DELETE. */
  value?: number;
  /** Optional second value (e.g. CS D'). */
  value2?: number;
  /** Explicit or server-verifiable unique/dominant sport; VO2_MAX uses UNKNOWN. */
  sportType?: string;
  /** Athlete-local YYYY-MM-DD, defaults to athlete-local today. */
  effectiveDate?: string;
  rationale?: string;
};

export type MetricProposeMutationOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'metrics';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function strictDateKey(value: string): string | null {
  if (!DATE_KEY.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10) === value ? value : null;
}

async function resolveEffectiveDate(ctx: AiToolContext, requested?: string) {
  const clock = await resolveAthleteClock({
    userService: ctx.userService,
    userId: ctx.session?.user?.id,
    now: ctx.currentTurnStartedAt,
  });
  const raw = String(requested ?? '').trim();
  return {
    effectiveDate: raw ? strictDateKey(raw) : clock.athleteLocalToday,
    athleteToday: clock.athleteLocalToday,
  };
}

function isMetricType(s: string): s is UserFitnessMetricType {
  return (METRIC_ENUM as string[]).includes(s);
}

function isBlankSport(raw: string | undefined): boolean {
  return raw === undefined || String(raw).trim() === '';
}

function parseSport(raw: string | undefined): SportType | null {
  if (isBlankSport(raw)) return null;
  const s = String(raw).trim();
  if (!(SPORT_ENUM as string[]).includes(s)) return null;
  return s as SportType;
}

function requiresSport(metricType: UserFitnessMetricType): boolean {
  return metricType !== UserFitnessMetricType.VO2_MAX;
}

function normalizeAction(raw?: string): 'UPSERT' | 'DELETE' {
  return raw === 'DELETE' ? 'DELETE' : 'UPSERT';
}

function metricUnit(metricType: UserFitnessMetricType): string | null {
  switch (metricType) {
    case UserFitnessMetricType.FTP:
    case UserFitnessMetricType.CP:
    case UserFitnessMetricType.P_MAX:
      return 'W';
    case UserFitnessMetricType.W_PRIME:
      return 'J';
    case UserFitnessMetricType.LTHR:
    case UserFitnessMetricType.MAX_HR:
    case UserFitnessMetricType.RESTING_HR:
    case UserFitnessMetricType.AET_HR:
      return 'bpm';
    case UserFitnessMetricType.TP:
    case UserFitnessMetricType.CS:
    case UserFitnessMetricType.AET_PACE:
      return 'm/s';
    case UserFitnessMetricType.VO2_MAX:
      return 'ml/kg/min';
    default:
      return null;
  }
}

function metricZoneImpact(metricType: UserFitnessMetricType): string | null {
  switch (metricType) {
    case UserFitnessMetricType.FTP:
    case UserFitnessMetricType.CP:
    case UserFitnessMetricType.P_MAX:
      return 'power_zones';
    case UserFitnessMetricType.LTHR:
    case UserFitnessMetricType.MAX_HR:
    case UserFitnessMetricType.RESTING_HR:
    case UserFitnessMetricType.AET_HR:
      return 'hr_zones';
    case UserFitnessMetricType.TP:
    case UserFitnessMetricType.CS:
    case UserFitnessMetricType.AET_PACE:
      return 'pace_zones';
    case UserFitnessMetricType.VO2_MAX:
      return 'vo2max_reference';
    default:
      return null;
  }
}

const INFERABLE_SPORTS: SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
];
const SPORT_EVIDENCE_LOOKBACK_DAYS = 90;
const SPORT_EVIDENCE_MIN_ACTIVITIES = 5;
const SPORT_EVIDENCE_MIN_SHARE = 0.8;

function promptNamesSport(
  prompt: string | undefined,
  sport: SportType,
): boolean {
  const text = String(prompt ?? '').trim();
  if (!text) return false;
  switch (sport) {
    case SportType.RUN:
      return /(?:\bruns?\b|\brunning\b|跑步|跑步功率|跑步阈值)/i.test(text);
    case SportType.CYCLING:
      return /(?:\bcycling\b|\bcyclist\b|\bbike\b|\bbiking\b|骑行|自行车|单车)/i.test(
        text,
      );
    case SportType.SWIM:
      return /(?:\bswims?\b|\bswimming\b|游泳)/i.test(text);
    case SportType.STRETCHING:
      return /(?:\bstretch(?:ing)?\b|拉伸)/i.test(text);
    case SportType.STRENGTH:
      return /(?:\bstrength\b|\blifting\b|\bweight\s*training\b|力量)/i.test(
        text,
      );
    case SportType.UNKNOWN:
      return /(?:\bdefault\b|\bgeneral\b|默认档案|默认资料|通用档案)/i.test(
        text,
      );
  }
}

async function hasServerVerifiedSportEvidence(
  ctx: AiToolContext,
  metricType: UserFitnessMetricType,
  sport: SportType,
): Promise<boolean> {
  if (promptNamesSport(ctx.currentUserPrompt, sport)) return true;
  if (!INFERABLE_SPORTS.includes(sport)) return false;
  const athleteId = ctx.session?.user?.id ?? '';
  if (!athleteId) return false;

  const recordedSports = await ctx.userService.listRecordedFitnessMetricSports(
    athleteId,
    metricType,
  );
  if (recordedSports.length === 1) return recordedSports[0] === sport;

  if (!ctx.activities) return false;
  const asOf = ctx.currentTurnStartedAt ?? new Date();
  const since = new Date(asOf);
  since.setUTCDate(since.getUTCDate() - SPORT_EVIDENCE_LOOKBACK_DAYS);
  const counts = await ctx.activities.countReadyActivitiesBySportSince(
    athleteId,
    since,
    INFERABLE_SPORTS,
  );
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  const matching = counts.find((item) => item.sportType === sport)?.count ?? 0;
  return (
    matching >= SPORT_EVIDENCE_MIN_ACTIVITIES &&
    total > 0 &&
    matching / total >= SPORT_EVIDENCE_MIN_SHARE
  );
}

async function lookupPreviousMetricValue(
  ctx: AiToolContext,
  userId: string,
  metricType: UserFitnessMetricType,
  sport: SportType,
): Promise<{ previousValue: number | null; previousValue2: number | null }> {
  try {
    const latest = await ctx.users?.fitnessMetrics?.()?.findFirst?.({
      where: { userId, type: metricType, sport },
      orderBy: { recordedAt: 'desc' },
      select: { value: true, value2: true },
    });
    if (latest) {
      return {
        previousValue:
          latest.value != null && Number.isFinite(Number(latest.value))
            ? Number(latest.value)
            : null,
        previousValue2:
          latest.value2 != null && Number.isFinite(Number(latest.value2))
            ? Number(latest.value2)
            : null,
      };
    }
  } catch {
    // Non-fatal preview lookup
  }
  return { previousValue: null, previousValue2: null };
}

/**
 * Tier-1 pre-commit proposal tool for core fitness threshold changes
 * (FTP, CP, LTHR, HRmax, CS, TP, VO2max, etc.).
 * Globally accessible across all skills (no METRIC_REVIEW_SKILLS restriction).
 * Never writes to the database directly — stages in the UI confirmation bar.
 */
export const metricProposeMutationTool: AiToolDef<
  Input,
  MetricProposeMutationOutput
> = buildAiTool({
  name: 'metric.propose_mutation',
  aliases: [
    'mutation_user_fitness_metric',
    'user.threshold_set',
    'user.fitness_metric',
  ],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  description:
    'Propose creating, updating, or deleting one dated manual core fitness threshold (FTP, CP, LTHR, HRmax, CS, TP, VO2_MAX, etc.) while preserving other historical dates. Globally available across any conversation. Does NOT write to the database directly — stages a pending proposal in the "Fitness metrics" group of the UI confirmation bar showing before/after values and zone recalculation impact. Takes effect ONLY when the athlete clicks "Confirm changes". sportType must be explicit or server-verifiable (unique/dominant sport); VO2_MAX uses UNKNOWN.',
  searchHint: 'FTP CP threshold LTHR CS TP VO2max propose metric update delete',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metricType'],
    properties: {
      action: {
        type: 'string',
        enum: ['UPSERT', 'CREATE', 'UPDATE', 'DELETE'],
        description:
          'UPSERT/CREATE/UPDATE (default) to set or replace a threshold on effectiveDate; DELETE to remove the manual entry on effectiveDate.',
      },
      metricType: {
        type: 'string',
        enum: [...METRIC_ENUM],
      },
      value: {
        type: 'number',
        description:
          'Metric value in canonical units (FTP/CP/P_MAX in watts, W_PRIME in joules, HR in bpm, TP/CS in m/s, VO2_MAX in ml/kg/min). Required unless action is DELETE.',
      },
      value2: {
        type: 'number',
        description: "Optional second value (e.g. CS D')",
      },
      sportType: {
        type: 'string',
        enum: [...SPORT_ENUM],
        description:
          'Required for all metrics except VO2_MAX. May be explicit or based on a server-verifiable unique/dominant sport; do not guess from generic context.',
      },
      effectiveDate: {
        type: 'string',
        description: 'YYYY-MM-DD (athlete-local calendar day; defaults to today)',
      },
      rationale: {
        type: 'string',
        maxLength: 500,
      },
    },
  },
  cost: 'medium',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  validateInput: async (ctx, input) => {
    const metricType = String(input?.metricType ?? '').trim();
    if (!metricType || !isMetricType(metricType)) {
      return aiToolError(
        `metricType must be one of: ${METRIC_ENUM.join(', ')}`,
        'INVALID_INPUT',
      );
    }
    const action = normalizeAction(input?.action);
    if (action !== 'DELETE') {
      const v = input?.value;
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        return aiToolError('value must be a finite number', 'INVALID_INPUT');
      }
    }
    const sportType = input?.sportType;
    const sport = parseSport(sportType);
    if (
      requiresSport(metricType as UserFitnessMetricType) &&
      isBlankSport(sportType)
    ) {
      return aiToolError(
        ctx.i18n.t(
          'common.aiCoach.mutation.userFitnessMetric.errors.missingSportType',
          { lang: ctx.lang },
        ) || 'Missing sportType',
        'MISSING_SPORT_TYPE',
      );
    }
    if (!isBlankSport(sportType) && sport === null) {
      return aiToolError(
        `sportType must be one of: ${SPORT_ENUM.join(', ')}`,
        'INVALID_INPUT',
      );
    }
    if (
      requiresSport(metricType as UserFitnessMetricType) &&
      sport !== null &&
      !(await hasServerVerifiedSportEvidence(
        ctx,
        metricType as UserFitnessMetricType,
        sport,
      ))
    ) {
      return aiToolError(
        ctx.i18n.t(
          'common.aiCoach.mutation.userFitnessMetric.errors.missingSportType',
          { lang: ctx.lang },
        ) || 'Missing sportType evidence',
        'MISSING_SPORT_EVIDENCE',
      );
    }
    const resolved = await resolveEffectiveDate(ctx, input.effectiveDate);
    if (!resolved.effectiveDate) {
      return aiToolError(
        'effectiveDate must be a real YYYY-MM-DD calendar date',
        'INVALID_INPUT',
      );
    }
    if (resolved.effectiveDate > resolved.athleteToday) {
      return aiToolError(
        'effectiveDate cannot be in the future',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) =>
    ctx.fitnessAssessmentActive ||
    ctx.activeSkillName === 'fitness-assessment' ||
    ctx.fitnessConfirmation
      ? aiToolError(
          'Use the displayed calculation and mutation_apply_fitness_calculation',
          'CONFIRMATION_REQUIRED',
        )
      : requireSignedInUser(ctx),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const metricType = String(input.metricType).trim() as UserFitnessMetricType;
    const parsedSport = parseSport(input.sportType);
    const sport =
      metricType === UserFitnessMetricType.VO2_MAX
        ? SportType.UNKNOWN
        : (parsedSport ?? SportType.UNKNOWN);
    const action = normalizeAction(input.action);

    const resolvedDate = await resolveEffectiveDate(ctx, input.effectiveDate);
    if (!resolvedDate.effectiveDate) {
      throw new Error('Invalid effectiveDate');
    }
    const effectiveDate = resolvedDate.effectiveDate;
    const { previousValue, previousValue2 } = await lookupPreviousMetricValue(
      ctx,
      userId,
      metricType,
      sport,
    );
    const unit = metricUnit(metricType);
    const zoneImpact = metricZoneImpact(metricType);

    const valueDisplay =
      action === 'DELETE'
        ? `Delete ${metricType} (${sport}) on ${effectiveDate}`
        : `${sport} ${metricType}: ${
            previousValue != null ? `${previousValue}${unit ?? ''} → ` : ''
          }${input.value}${unit ?? ''} (${effectiveDate})`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'metrics',
      summary: valueDisplay,
      rationale: input.rationale ?? null,
      dedupeKey: `metric:${metricType}:${sport}:${effectiveDate}`,
      payload: {
        kind: 'fitness_metric_mutation',
        action,
        metricType,
        sportType: sport,
        effectiveDate,
        ...(action === 'DELETE'
          ? {}
          : {
              value: input.value,
              ...(input.value2 !== undefined && Number.isFinite(input.value2)
                ? { value2: input.value2 }
                : {}),
            }),
        previousValue,
        previousValue2,
        unit,
        zoneImpact,
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'metrics',
      proposal,
      instruction:
        'Fitness threshold change is staged in the confirmation bar under Fitness metrics. The database has NOT been modified yet. Explain the before/after value and zone impact concisely, and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

export const userFitnessMetricMutationTool = metricProposeMutationTool;
