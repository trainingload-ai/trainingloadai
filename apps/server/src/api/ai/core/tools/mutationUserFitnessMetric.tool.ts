import {
  MetricSource,
  SportType,
  UserFitnessMetricType,
  ZoneType,
} from '@prisma/client';
import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import {
  formatFitnessMetricDisplay,
  type FitnessMetricSwimPoolUnit,
  type FitnessMetricUnitSystem,
} from '@shared/fitness-metric-display';
import {
  formatFitnessMetricValidationError,
  validateFitnessMetricCandidate,
} from '@/api/user/fitness-metric-validator';
import {
  previewZonesWithProposedMetric,
  type ProjectedZoneLevelSummary,
  type ProjectedZonePreview,
} from '@/api/user/resolved-zones.query';
import { parseStrictPaceText } from '../pace-zone-formatting';
import { collectCoachQuestionResponseEvidenceTexts } from '../coach-message.util';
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
  /** Primary canonical value (W, bpm, m/s, ml/kg/min). Required unless action is DELETE or paceText is provided for pace metrics. */
  value?: number;
  /** Optional human pace string for TP, CS, or AET_PACE (e.g., "4:40/km", "7:30/mi", "1:40/100m"). Converted server-side to avoid mental-math errors. */
  paceText?: string;
  /** Optional second value (e.g. CS D'). */
  value2?: number;
  /** Explicit or server-verifiable unique/dominant sport; VO2_MAX uses UNKNOWN. */
  sportType?: string;
  /** Athlete-local YYYY-MM-DD, defaults to athlete-local today. */
  effectiveDate?: string;
  rationale?: string;
};

export type MetricProposeProjectedZoneLevel = {
  level: number;
  name: string;
  displayRange: string;
  min?: number | null;
  max?: number | null;
  paceRangePerKm?: string;
  paceRangePerMi?: string;
  percentRange?: string;
  formulaNote?: string;
};

export type MetricProposeProjectedZones = Omit<
  ProjectedZonePreview,
  'currentZones' | 'projectedZones'
> & {
  currentZones: MetricProposeProjectedZoneLevel[];
  projectedZones: MetricProposeProjectedZoneLevel[];
};

export type MetricProposeMutationOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'metrics';
  formattedBefore: string | null;
  formattedAfter: string | null;
  projectedZones: MetricProposeProjectedZones | null;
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
  const now = ctx.currentTurnStartedAt ?? new Date();
  const clock = await resolveAthleteClock({
    userService: ctx.userService,
    userId: ctx.session?.user?.id,
    now,
  });
  const raw = String(requested ?? '').trim();
  return {
    effectiveDate: raw ? strictDateKey(raw) : clock.athleteLocalToday,
    athleteToday: clock.athleteLocalToday,
    timezone: clock.timezone,
    now,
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

function parsePaceTextToCanonicalValue(
  metricType: UserFitnessMetricType,
  paceText: string | undefined,
): number | null {
  const parsed = parseStrictPaceText(paceText);
  if (!parsed) return null;
  if (
    metricType === UserFitnessMetricType.TP ||
    metricType === UserFitnessMetricType.CS
  ) {
    return parsed.speedMps;
  }
  if (metricType === UserFitnessMetricType.AET_PACE) {
    return Number((1000 / parsed.speedMps).toFixed(2));
  }
  return null;
}

const PROMPT_EXPLICIT_PACE_UNIT_RE =
  /(?:\/\s*(?:km|mi|mile|100m|100yd|公里|千米|英里|100米|100码)|\b(?:min(?:ute)?s?)\s+per\s+(?:km|kilometer|kilometre|mi|mile|100\s*m|100\s*yd|100\s*meters?|100\s*yards?)\b|\bper\s+(?:km|kilometer|kilometre|mi|mile|100\s*m|100\s*yd)\b|(?:分(?:钟)?)\s*(?:\/|每)\s*(?:公里|千米|英里|100\s*米|100\s*码)|每\s*(?:公里|千米|英里|100\s*米|100\s*码)\s*\d)/i;
const PROMPT_CONTEXTUAL_PACE_MMSS_RE =
  /(?:(?:\b(?:threshold\s+pace|pace)\b|配速|阈值配速|閾值配速|临界游速)\s*(?:to|is|of|=|:|为|设为|是|改为|更新为)?\s*\d{1,2}\s*:\s*\d{2}|\d{1,2}\s*:\s*\d{2}\s*(?:pace|配速))/i;
const PROMPT_PACE_WORDING_RE =
  /(?:\b(?:threshold\s+)?pace\b(?!\s*zones?\b)|(?:阈值|閾值)?配速(?!区间|區間))/i;
const PROMPT_SWIM_CS_WORDING_RE =
  /(?:\b(?:critical\s+swim\s+speed|css)\b|临界游速|臨界游速)/i;
const PROMPT_EXPLICIT_MPS_RE =
  /(?:\bm\s*\/\s*s\b|meters?\s*per\s*second|metres?\s*per\s*second|米\s*\/\s*秒|米每秒|每秒\s*\d+(?:\.\d+)?\s*米)/i;

/**
 * D-P1-15: Guard against silent min/km or min/100m -> m/s coercion when a model
 * passes raw numeric `value` for TP/CS instead of `paceText` (e.g. `4.5` for
 * `4.5 min/km` / `4.5 minutes per km` / `"把我的跑步阈值配速设为 4.5"`, or `1.5` for
 * `1.5 minutes per 100m` / `"把我的游泳临界游速设为 1.5"`), while never false-blocking
 * clock times (`08:30`), race durations (`40:00` / `25:00`), or `"pace zones"` / `"配速区间"`
 * requests when raw speed values are valid m/s.
 */
function hasAmbiguousPaceNumericValue(
  ctx: AiToolContext,
  metricType: UserFitnessMetricType,
  input: Pick<Input, 'value' | 'paceText'>,
): boolean {
  if (
    metricType !== UserFitnessMetricType.TP &&
    metricType !== UserFitnessMetricType.CS
  ) {
    return false;
  }
  if (String(input.paceText ?? '').trim()) return false;
  if (typeof input.value !== 'number' || !Number.isFinite(input.value)) {
    return false;
  }
  const evidenceTexts = [
    ctx.currentUserPrompt,
    ...collectCoachQuestionResponseEvidenceTexts(ctx.questionResponse),
  ].filter((text): text is string => Boolean(text && text.trim()));
  if (evidenceTexts.length === 0) return false;
  const combined = evidenceTexts.join(' ');
  if (PROMPT_EXPLICIT_MPS_RE.test(combined)) return false;
  return (
    PROMPT_EXPLICIT_PACE_UNIT_RE.test(combined) ||
    PROMPT_CONTEXTUAL_PACE_MMSS_RE.test(combined) ||
    PROMPT_PACE_WORDING_RE.test(combined) ||
    (metricType === UserFitnessMetricType.CS &&
      PROMPT_SWIM_CS_WORDING_RE.test(combined))
  );
}

function resolveProposedPrimaryValue(
  metricType: UserFitnessMetricType,
  input: Pick<Input, 'value' | 'paceText'>,
): { value: number | undefined; paceTextInvalid: boolean } {
  const rawPaceText = String(input?.paceText ?? '').trim();
  if (rawPaceText) {
    const parsed = parsePaceTextToCanonicalValue(metricType, rawPaceText);
    if (parsed === null) {
      return { value: undefined, paceTextInvalid: true };
    }
    return { value: parsed, paceTextInvalid: false };
  }
  return { value: input?.value, paceTextInvalid: false };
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
      return 'm/s';
    case UserFitnessMetricType.AET_PACE:
      return 'sec/km';
    case UserFitnessMetricType.VO2_MAX:
      return 'ml/kg/min';
    default:
      return null;
  }
}

function metricSecondaryUnit(metricType: UserFitnessMetricType): string | null {
  switch (metricType) {
    case UserFitnessMetricType.CP:
      return 'J';
    case UserFitnessMetricType.CS:
      return 'm';
    default:
      return null;
  }
}

function formatSummaryMetricValue(
  metricType: UserFitnessMetricType,
  value: number,
  unit: string | null,
  value2?: number | null,
  unit2?: string | null,
  options?: {
    sportType?: SportType;
    unitSystem?: FitnessMetricUnitSystem;
    swimPoolLengthUnit?: FitnessMetricSwimPoolUnit;
  },
): string {
  return formatFitnessMetricDisplay(metricType, value, value2, {
    sportType: options?.sportType,
    unitSystem: options?.unitSystem,
    swimPoolLengthUnit: options?.swimPoolLengthUnit,
    unit,
    unit2,
  });
}

function toModelProjectedZoneLevels(
  zoneType: ZoneType,
  levels: readonly ProjectedZoneLevelSummary[],
): MetricProposeProjectedZoneLevel[] {
  return levels.map((item) => {
    const formulaFields = {
      ...(item.percentRange ? { percentRange: item.percentRange } : {}),
      ...(item.formulaNote ? { formulaNote: item.formulaNote } : {}),
    };
    if (zoneType === ZoneType.PACE) {
      return {
        level: item.level,
        name: item.name,
        displayRange: item.displayRange,
        ...(item.paceRangePerKm ? { paceRangePerKm: item.paceRangePerKm } : {}),
        ...(item.paceRangePerMi ? { paceRangePerMi: item.paceRangePerMi } : {}),
        ...formulaFields,
      };
    }
    return {
      level: item.level,
      name: item.name,
      displayRange: item.displayRange,
      min: item.min,
      max: item.max,
      ...formulaFields,
    };
  });
}

function formatProjectedZonesForToolOutput(
  preview: ProjectedZonePreview | null,
): MetricProposeProjectedZones | null {
  if (!preview) return null;
  return {
    ...preview,
    currentZones: toModelProjectedZoneLevels(
      preview.zoneType,
      preview.currentZones,
    ),
    projectedZones: toModelProjectedZoneLevels(
      preview.zoneType,
      preview.projectedZones,
    ),
  };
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
      return 'pace_zones_daniels_run';
    default:
      return null;
  }
}

const INFERABLE_SPORTS: SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
];
const ACCOUNT_WIDE_CAPABLE_METRICS: ReadonlySet<UserFitnessMetricType> =
  new Set([
    UserFitnessMetricType.MAX_HR,
    UserFitnessMetricType.RESTING_HR,
    UserFitnessMetricType.VO2_MAX,
  ]);
const SPORT_EVIDENCE_LOOKBACK_DAYS = 90;
const SPORT_EVIDENCE_MIN_ACTIVITIES = 5;
const SPORT_EVIDENCE_MIN_SHARE = 0.8;

const SPECIFIC_SPORTS: readonly SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
  SportType.STRETCHING,
  SportType.STRENGTH,
];

function promptNamesSport(
  prompt: string | undefined,
  sport: SportType,
): boolean {
  const text = String(prompt ?? '').trim();
  if (!text) return false;
  switch (sport) {
    case SportType.RUN:
      return /(?:\bruns?\b|\brunning\b|\brunner\b|\blaufen\b|\blauf\b|\bläufer\b|\bcorrer\b|\bcarrera\b|\bcourse\b|\bcourir\b|\bcorsa\b|\bcorrere\b|\bcorrida\b|跑步|跑步功率|跑步阈值|跑步閾值|ランニング|ラン|달리기|러닝)/i.test(
        text,
      );
    case SportType.CYCLING:
      return /(?:\bcycling\b|\bcyclist\b|\bbike\b|\bbiking\b|\bbicycle\b|\bpedal(?:ar)?\b|\bciclismo\b|\bciclista\b|\bbicicleta\b|\bbici\b|\bcyclisme\b|\bcycliste\b|\bv[eé]lo\b|\bbicyclette\b|\bbicicletta\b|\bradfahren\b|\bradsport\b|\bfahrrad\b|\brennrad\b|\bradeln\b|\bradtraining\b|\brad\b|\bbiken\b|\bzwift\b|骑行|自行车|单车|公路车|骑车|騎行|自行車|單車|腳踏車|公路車|騎車|サイクリング|自転車|バイク|ロードバイク|사이클링|사이클|자전거|라이딩|로드바이크)/i.test(
        text,
      );
    case SportType.SWIM:
      return /(?:\bswims?\b|\bswimming\b|\bswimmer\b|\bschwimmen\b|\bnataci[oó]n\b|\bnadar\b|\bnatation\b|\bnager\b|\bnuoto\b|\bnuotare\b|\bnata[cç][aã]o\b|游泳|水泳|スイム|수영)/i.test(
        text,
      );
    case SportType.STRETCHING:
      return /(?:\bstretch(?:ing)?\b|拉伸|ストレッチ|스트레칭)/i.test(text);
    case SportType.STRENGTH:
      return /(?:\bstrength\b|\blifting\b|\bweight\s*training\b|\bkrafttraining\b|\bfuerza\b|\bmusculation\b|\bforza\b|\bfor[cç]a\b|力量|筋トレ|근력)/i.test(
        text,
      );
    case SportType.UNKNOWN:
      return /(?:\ball[_\s-]?sports?\b|\boverall\b|\baccount[_\s-]?wide\b|\bacross\s+sports?\b|\bdefault(?:\s+profile)?\b|\bgeneral(?:\s+profile)?\b|所有运动|全部运动|全项目|全局|通用|默认档案|默认资料|預設檔案|通用檔案|所有運動|全部運動|全項目)/i.test(
        text,
      );
  }
}

async function hasServerVerifiedSportEvidence(
  ctx: AiToolContext,
  metricType: UserFitnessMetricType,
  sport: SportType,
): Promise<boolean> {
  if (
    sport === SportType.UNKNOWN &&
    !ACCOUNT_WIDE_CAPABLE_METRICS.has(metricType)
  ) {
    return false;
  }

  const evidenceTexts = [
    ctx.currentUserPrompt,
    ...collectCoachQuestionResponseEvidenceTexts(ctx.questionResponse),
  ].filter((text): text is string => Boolean(text && text.trim()));

  if (sport === SportType.UNKNOWN) {
    const mentionsSpecificSport = evidenceTexts.some((text) =>
      SPECIFIC_SPORTS.some((specific) => promptNamesSport(text, specific)),
    );
    if (mentionsSpecificSport) {
      return false;
    }
  }

  if (evidenceTexts.some((text) => promptNamesSport(text, sport))) {
    return true;
  }

  const athleteId = ctx.session?.user?.id ?? '';
  if (!athleteId) return false;

  if (sport === SportType.UNKNOWN) {
    const recordedSports =
      await ctx.userService.listRecordedFitnessMetricSports(
        athleteId,
        metricType,
        { includeUnknown: true },
      );
    return (
      recordedSports.length === 1 && recordedSports[0] === SportType.UNKNOWN
    );
  }

  if (!INFERABLE_SPORTS.includes(sport)) return false;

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

type TargetDateMetricSnapshot = {
  previousValue: number | null;
  previousValue2: number | null;
  previousValueSource: 'TARGET_DATE_MANUAL' | 'EFFECTIVE_ON_DATE' | 'NONE';
  targetDateManualRecordId: string | null;
  targetDateManualValue: number | null;
  targetDateManualValue2: number | null;
  targetDateEffectiveValue: number | null;
  targetDateEffectiveValue2: number | null;
};

function finiteNum(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

async function lookupTargetDateMetricSnapshot(
  ctx: AiToolContext,
  userId: string,
  metricType: UserFitnessMetricType,
  sport: SportType,
  effectiveDate: string,
  options?: { athleteToday?: string; now?: Date },
): Promise<TargetDateMetricSnapshot> {
  const empty: TargetDateMetricSnapshot = {
    previousValue: null,
    previousValue2: null,
    previousValueSource: 'NONE',
    targetDateManualRecordId: null,
    targetDateManualValue: null,
    targetDateManualValue2: null,
    targetDateEffectiveValue: null,
    targetDateEffectiveValue2: null,
  };
  const metricRepo = ctx.users?.fitnessMetrics?.();
  if (!metricRepo?.findFirst) return empty;
  try {
    const targetDay = new Date(`${effectiveDate}T00:00:00.000Z`);
    const effectiveUpperBound =
      options?.athleteToday && effectiveDate === options.athleteToday
        ? new Date(
            Math.max(
              (options.now ?? new Date()).getTime(),
              targetDay.getTime(),
            ),
          )
        : targetDay;
    const manualOnDate = await metricRepo.findFirst({
      where: {
        userId,
        type: metricType,
        sport,
        source: MetricSource.MANUAL,
        recordedAt: targetDay,
      },
      select: { id: true, value: true, value2: true },
    });
    const effectiveOnDate = await metricRepo.findFirst({
      where: {
        userId,
        type: metricType,
        sport,
        recordedAt: { lte: effectiveUpperBound },
      },
      orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      select: { value: true, value2: true },
    });
    const manualVal = finiteNum(manualOnDate?.value);
    const manualVal2 = finiteNum(manualOnDate?.value2);
    const effVal = finiteNum(effectiveOnDate?.value);
    const effVal2 = finiteNum(effectiveOnDate?.value2);
    if (manualOnDate && manualVal !== null) {
      return {
        previousValue: manualVal,
        previousValue2: manualVal2,
        previousValueSource: 'TARGET_DATE_MANUAL',
        targetDateManualRecordId: manualOnDate.id ?? null,
        targetDateManualValue: manualVal,
        targetDateManualValue2: manualVal2,
        targetDateEffectiveValue: effVal ?? manualVal,
        targetDateEffectiveValue2: effVal2 ?? manualVal2,
      };
    }
    if (effVal !== null) {
      return {
        previousValue: effVal,
        previousValue2: effVal2,
        previousValueSource: 'EFFECTIVE_ON_DATE',
        targetDateManualRecordId: null,
        targetDateManualValue: null,
        targetDateManualValue2: null,
        targetDateEffectiveValue: effVal,
        targetDateEffectiveValue2: effVal2,
      };
    }
  } catch {
    // Non-fatal preview lookup
  }
  return empty;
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
          'Metric value in canonical storage units: FTP/CP/P_MAX in W, W_PRIME in J, LTHR/MAX_HR/RESTING_HR/AET_HR in bpm, TP/CS in m/s (RUN: 1000 / sec_per_km, e.g. 4:40/km = 280 s/km -> 3.5714 m/s; SWIM: 100 / sec_per_100m), AET_PACE in sec/km (e.g. 300 for 5:00/km — NEVER m/s), VO2_MAX in ml/kg/min. Required unless action is DELETE or paceText is provided.',
      },
      paceText: {
        type: 'string',
        description:
          'PREFERRED for pace metrics (TP, CS, AET_PACE): pass human pace directly such as "4:40/km", "7:30/mi", or "1:40/100m" so the server computes the exact canonical value with zero conversion error.',
      },
      value2: {
        type: 'number',
        description:
          "Optional second value in canonical units: CP W' in J (joules), CS D' in m (meters).",
      },
      sportType: {
        type: 'string',
        enum: [...SPORT_ENUM],
        description:
          'Required for all metrics except VO2_MAX. Use UNKNOWN for account-wide/default profile (e.g. MAX_HR/RESTING_HR across all sports). May be explicit or based on a server-verifiable unique/dominant sport; do not guess from generic context.',
      },
      effectiveDate: {
        type: 'string',
        description:
          'YYYY-MM-DD (athlete-local calendar day; defaults to today)',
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
    const resolvedVal = resolveProposedPrimaryValue(
      metricType as UserFitnessMetricType,
      input,
    );
    if (action !== 'DELETE') {
      if (resolvedVal.paceTextInvalid) {
        return aiToolError(
          'paceText must be formatted like "4:40/km", "7:30/mi", "1:40/100m", or "1:35/100yd" with valid seconds 00-59 for TP/CS/AET_PACE',
          'INVALID_INPUT',
        );
      }
      const v = resolvedVal.value;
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
    if (action !== 'DELETE' && typeof resolvedVal.value === 'number') {
      if (
        hasAmbiguousPaceNumericValue(
          ctx,
          metricType as UserFitnessMetricType,
          input,
        )
      ) {
        return aiToolError(
          'For TP/CS pace metrics expressed in human pace (e.g. min/km, mm:ss/km, min/100m), pass `paceText` (such as "4:40/km", "7:30/mi", "1:40/100m") instead of raw numeric `value` so the server converts to m/s deterministically without unit confusion.',
          'INVALID_INPUT',
        );
      }
      const effectiveSport =
        (metricType as UserFitnessMetricType) === UserFitnessMetricType.VO2_MAX
          ? SportType.UNKNOWN
          : (sport ?? SportType.UNKNOWN);
      const validationContext =
        ctx.session?.user?.id &&
        typeof ctx.userService?.getFitnessMetricValidationContext === 'function'
          ? await ctx.userService.getFitnessMetricValidationContext(
              ctx.session.user.id,
              effectiveSport,
            )
          : {};
      const validation = validateFitnessMetricCandidate(
        {
          type: metricType as UserFitnessMetricType,
          value: resolvedVal.value,
          value2:
            input.value2 !== undefined && Number.isFinite(input.value2)
              ? input.value2
              : undefined,
          sport: effectiveSport,
          source: MetricSource.MANUAL,
        },
        validationContext,
      );
      if (validation.valid === false) {
        const isIntrinsicReason =
          validation.reason === 'value_not_finite' ||
          validation.reason === 'value2_not_finite' ||
          validation.reason.startsWith('outside_intrinsic_range:') ||
          validation.reason.startsWith('value2_outside_intrinsic_range:');
        return aiToolError(
          formatFitnessMetricValidationError({
            type: metricType as UserFitnessMetricType,
            value: resolvedVal.value,
            reason: validation.reason,
            context: validationContext,
          }),
          isIntrinsicReason ? 'INVALID_INPUT' : 'METRIC_VALIDATION_CONFLICT',
        );
      }
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) =>
    ctx.fitnessAssessmentActive ||
    ctx.activeSkillName === 'fitness-assessment' ||
    ctx.fitnessConfirmation
      ? aiToolError(
          'Use the bottom confirmation bar to adopt the displayed fitness assessment',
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
    const resolvedPrimaryValue = resolveProposedPrimaryValue(
      metricType,
      input,
    ).value;

    const resolvedDate = await resolveEffectiveDate(ctx, input.effectiveDate);
    if (!resolvedDate.effectiveDate) {
      throw new Error('Invalid effectiveDate');
    }
    const effectiveDate = resolvedDate.effectiveDate;
    const [snapshot, unitSystem, swimPool] = await Promise.all([
      lookupTargetDateMetricSnapshot(
        ctx,
        userId,
        metricType,
        sport,
        effectiveDate,
        {
          athleteToday: resolvedDate.athleteToday,
          now: resolvedDate.now,
        },
      ),
      typeof ctx.userService?.getUnitSystem === 'function'
        ? ctx.userService
            .getUnitSystem(userId)
            .catch((): FitnessMetricUnitSystem => 'METRIC')
        : Promise.resolve<FitnessMetricUnitSystem>('METRIC'),
      sport === SportType.SWIM &&
      typeof ctx.userService?.getDefaultSwimPool === 'function'
        ? ctx.userService.getDefaultSwimPool(userId).catch(() => null)
        : Promise.resolve(null),
    ]);
    const swimPoolLengthUnit: FitnessMetricSwimPoolUnit | undefined =
      swimPool?.poolLengthUnit === 'YARD' ||
      swimPool?.poolLengthUnit === 'METER'
        ? swimPool.poolLengthUnit
        : undefined;
    const unit = metricUnit(metricType);
    const unit2 = metricSecondaryUnit(metricType);
    const zoneImpact = metricZoneImpact(metricType);
    const displayOptions = {
      sportType: sport,
      unitSystem,
      swimPoolLengthUnit,
    };

    const formattedBefore =
      snapshot.previousValue != null
        ? formatSummaryMetricValue(
            metricType,
            snapshot.previousValue,
            unit,
            snapshot.previousValue2,
            unit2,
            displayOptions,
          )
        : null;
    const formattedAfter =
      action === 'DELETE'
        ? null
        : formatSummaryMetricValue(
            metricType,
            resolvedPrimaryValue!,
            unit,
            input.value2,
            unit2,
            displayOptions,
          );
    const prevText = formattedBefore != null ? `${formattedBefore} → ` : '';
    const nextText = formattedAfter ?? '';
    const isAccountWideVo2Max = metricType === UserFitnessMetricType.VO2_MAX;
    const sportPrefix = sport === SportType.UNKNOWN ? '' : `${sport} `;
    const sportSuffix = sport === SportType.UNKNOWN ? '' : ` (${sport})`;
    const valueDisplay = isAccountWideVo2Max
      ? action === 'DELETE'
        ? `Delete account-wide VO2_MAX (Daniels RUN pace zones) on ${effectiveDate}`
        : `Account-wide VO2_MAX (Daniels RUN pace zones): ${prevText}${nextText} (${effectiveDate})`
      : action === 'DELETE'
        ? `Delete ${metricType}${sportSuffix} on ${effectiveDate}`
        : `${sportPrefix}${metricType}: ${prevText}${nextText} (${effectiveDate})`;

    let rawProjectedZones: ProjectedZonePreview | null = null;
    if (
      ctx.prisma &&
      typeof (ctx.prisma as { userProfile?: { findUnique?: unknown } })
        .userProfile?.findUnique === 'function'
    ) {
      try {
        rawProjectedZones = await previewZonesWithProposedMetric(
          ctx.prisma,
          userId,
          {
            metricType,
            sportType: sport,
            action,
            value: action === 'DELETE' ? undefined : resolvedPrimaryValue,
            value2:
              action === 'DELETE'
                ? undefined
                : input.value2 !== undefined && Number.isFinite(input.value2)
                  ? input.value2
                  : null,
            effectiveDate,
            athleteToday: resolvedDate.athleteToday,
            timezone: resolvedDate.timezone,
            now: resolvedDate.now,
          },
        );
      } catch {
        // Non-fatal preview lookup
      }
    }
    const projectedZones = formatProjectedZonesForToolOutput(rawProjectedZones);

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
              value: resolvedPrimaryValue,
              ...(input.value2 !== undefined && Number.isFinite(input.value2)
                ? { value2: input.value2 }
                : {}),
            }),
        previousValue: snapshot.previousValue,
        previousValue2: snapshot.previousValue2,
        previousValueSource: snapshot.previousValueSource,
        targetDateManualRecordId: snapshot.targetDateManualRecordId,
        targetDateManualValue: snapshot.targetDateManualValue,
        targetDateManualValue2: snapshot.targetDateManualValue2,
        targetDateEffectiveValue: snapshot.targetDateEffectiveValue,
        targetDateEffectiveValue2: snapshot.targetDateEffectiveValue2,
        unit,
        unit2,
        unitSystem,
        ...(swimPoolLengthUnit ? { swimPoolLengthUnit } : {}),
        zoneImpact,
      },
    });

    const zoneInstruction = (() => {
      if (!projectedZones) {
        return 'Do NOT mentally calculate or estimate training zone ranges when projectedZones is unavailable.';
      }
      const customSportsNote = projectedZones.hasProtectedCustomSportZones
        ? ` Note: sport-specific CUSTOM heart-rate zones (${(
            projectedZones.affectedSports ?? []
          )
            .filter((item) => item.reason === 'EXPLICIT_FIXED_ZONES')
            .map((item) => item.sportType)
            .join(
              ', ',
            )}) are fixed and will NOT auto-recalculate from this account-wide metric change.`
        : '';
      if (projectedZones.willRecalculate) {
        return `NEVER mentally calculate, estimate, or invert pace/HR/power zones. Quote zone names and displayRange values verbatim from projectedZones.projectedZones.${customSportsNote}`;
      }
      if (projectedZones.reason === 'EXPLICIT_FIXED_ZONES') {
        return `Active training zones use explicit fixed custom bounds (willRecalculate=false) and will NOT auto-recalculate from this metric change. State this truthfully and advise manual zone editing if desired; never claim zones will auto-recalculate or invent new ranges.${customSportsNote}`;
      }
      if (projectedZones.unchangedReason === 'SHADOWED_BY_NEWER_METRIC') {
        const shadowing = projectedZones.shadowingMetric;
        const shadowDesc = shadowing
          ? `${shadowing.source} ${shadowing.value} recorded ${shadowing.recordedAt}`
          : 'a newer metric record';
        return `This historical ${metricType} entry on ${effectiveDate} is shadowed by ${shadowDesc}, so active training zones will NOT recalculate (willRecalculate=false, unchangedReason=SHADOWED_BY_NEWER_METRIC). State this truthfully without presenting current zones as newly recalculated ranges, and if referencing current zones quote verbatim from projectedZones.currentZones.${customSportsNote}`;
      }
      if (projectedZones.unchangedReason === 'SAME_EFFECTIVE_ANCHOR') {
        return `Active training zones will NOT change (willRecalculate=false, unchangedReason=SAME_EFFECTIVE_ANCHOR) because the effective benchmark anchor is unchanged. State this truthfully without claiming zones will recalculate, and if referencing current zones quote verbatim from projectedZones.currentZones.${customSportsNote}`;
      }
      return `Active training zones are not driven by ${metricType} (willRecalculate=false, benchmark=${projectedZones.benchmark ?? 'none'}, model=${projectedZones.model ?? 'none'}). State this truthfully without claiming auto-recalculation, and if referencing current zones quote verbatim from projectedZones.currentZones.${customSportsNote}`;
    })();

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'metrics',
      formattedBefore,
      formattedAfter,
      projectedZones,
      proposal,
      instruction: isAccountWideVo2Max
        ? `Account-wide VO2_MAX change is staged in the confirmation bar under Fitness metrics (stored account-wide and recalculates Daniels running pace zones once confirmed). The database has NOT been modified yet. Use formattedBefore/formattedAfter directly (never raw long decimals) without mentioning "UNKNOWN" or "default profile". ${zoneInstruction} Guide the athlete to click confirm in the confirmation bar below.`
        : `Fitness threshold change is staged in the confirmation bar under Fitness metrics. The database has NOT been modified yet. Use formattedBefore/formattedAfter directly (never raw long decimals). ${zoneInstruction} Guide the athlete to click confirm in the confirmation bar below.`,
    };
  },
});

export const userFitnessMetricMutationTool = metricProposeMutationTool;
