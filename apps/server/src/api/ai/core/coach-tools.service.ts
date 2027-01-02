import { setVolumeKg } from '@/api/activity/strength-volume';
import {
  readActivityActualLoad,
  resolveReviewPeriod,
  reviewActivityTotals,
} from '@/api/plan/application/training-review.query';
import { Injectable, Optional } from '@nestjs/common';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import { CompetitionImpactService } from '@/api/competition/competition-impact.service';
import {
  applyCompetitionCreateNormalization,
  applyCompetitionUpdateNormalization,
  type CompetitionEventProposalSnapshot,
  type CompetitionProposeMutationInput,
  type PreparedCompetitionProposal,
} from './tools/mutationCompetitionEvent.tool';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import type { AiToolContext } from './tool.types';
import type { UnifiedActivityAnalysisInput } from '../dto/ai.type';
import {
  BodyMetricType,
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  CompetitionStatus,
  AiUsageKind,
  MetricSource,
  SportType,
  UserFitnessMetricType,
  ZoneBase,
  ZoneType,
  type PMCData,
  type Prisma,
} from '@prisma/client';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');
import isoWeek = require('dayjs/plugin/isoWeek');
import { round } from 'lodash';
import { isCalendarDate } from '@shared/plan-calendar';
import { calendarWeekContext, calendarWeekRange } from '@shared/calendar-week';
import { computeReliableAcRatio } from '@shared/fitness-thresholds';
import {
  computeActivityStreakSummary,
  dayOfWeekLabel,
  resolveActivityLocalYmd,
} from './calendar-facts.util';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  classifyActivityEnvironmentFromRow,
  formatActivityTemporalFacts,
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
  resolveActivityLocalDateFromRow,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import {
  buildAiSportTypePrismaFilter,
  buildAiSportTypesPrismaFilter,
  extractProviderSportTypeFromSources,
  resolveEffectiveAiSportType,
} from './ai-activity-sport.util';
import { formatPaceSeconds } from '@shared/vdot';
import { vVo2MaxFromVDOT } from '@/algorithm/vo2max';
import {
  PACE_ZONE_CONVERSION_RULE,
  PACE_ZONE_SEMANTICS,
  enrichPaceZoneItem,
  formatDurationHms,
  formatPaceFromBaseSeconds,
  formatPaceFromSpeedMps,
  type PaceUnitSystem,
  type PaceZoneItem,
} from './pace-zone-formatting';
import {
  canReadEffectiveZoneInputs,
  describeZoneLevelFormula,
  resolveZonesWithAnchorEnvelope,
  validateZoneOverrideInput,
  type HypotheticalZonePreview,
  type PreloadedZoneProfile,
  type ResolvedZoneAnchorEnvelopeItem,
  type ResolvedZoneGroup,
  type ZoneOverrideInput,
} from '@/api/user/resolved-zones.query';
import { isResolvedPaceZonesPhysiologicallyValid } from '@shared/zone-validation';
import { isActivityTitleSource } from '@shared/activity-title';
import { resolveLocalizedActivityTitleOrNull } from '@/utils/activity-title-copy';
import {
  resolveUserDefaultSwimPool,
  type SwimPoolLengthUnit,
} from '@shared/swim-pool';
import { ActivityService } from '@/api/activity/activity.service';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { resolveActivityCalendarDayStr } from '@/api/plan/plan-link-calendar.util';
import { UserQueryService } from '@/api/user/user-query.service';
import {
  DEFAULT_ZONE_MODELS,
  detectRunPaceBenchmarkConflict,
  type RunPaceBenchmarkConflict,
} from '@/api/user/composed-user-profile';
import type { UserProfileResponse } from '@/api/user/user.interface';
import { validateFitnessMetricCandidate } from '@/api/user/fitness-metric-validator';
import type { UserZoneSetting } from '@/utils/zones';
import {
  describeCoachZoneBasis,
  type CoachZoneBasis,
} from './coach-zone-basis';
import type { UpdateCompetitionEventDto } from '@/api/competition/dto/update-competition-event.dto';
import { PaceService } from '@/api/pace/pace.service';
import {
  buildDocsServiceUnavailableResult,
  DocsServiceUnavailableError,
  getCoachDocByRef,
  searchCoachDocs,
} from './docs-index';
import { resolveEffectiveActivityVo2Max } from '@/analyze/vo2max/vo2max-source';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  buildUnifiedActivityAnalysisInput,
  type ActivityForCoachUnifiedInput,
} from '../activity-coach-unified-input';
import { localDateYmd } from './ai-common.util';
import type { TrainingAnalysisQuery } from '@shared/training-visualization';
import { readTrainingMetricHistory } from './training-metric-history';
import {
  MAX_TRAINING_ANALYSIS_ACTIVITIES,
  MAX_TRAINING_ANALYSIS_QUERY_DAYS,
  assertTrainingAnalysisQuery,
  buildActivityTrainingDataset,
  buildPmcTrainingDataset,
} from './training-analytics';
import {
  MAX_SERVER_QUERY_DAYS,
  aggregatePmcRecords,
  resolveMetricHorizon,
} from './metric-card-policy';
import type { StrengthSummaryData } from './coach-metric-card-projector';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(isoWeek['default'] || isoWeek);

type BodyMetricSpec = {
  metric: 'weight';
  category: 'body';
  bodyType: BodyMetricType;
  source: 'body';
  unit: string;
  decimals: number;
  requiresSportType: false;
};

type FitnessMetricSpec = {
  metric:
    | 'vo2Max'
    | 'ftp'
    | 'eftp'
    | 'cp'
    | 'ecp'
    | 'lthr'
    | 'maxHr'
    | 'restingHr'
    | 'pMax'
    | 'tp'
    | 'cs';
  category: 'fitness';
  fitnessType: UserFitnessMetricType;
  source: 'manual' | 'auto';
  sourceLocked: boolean;
  unit: string;
  decimals: number;
  requiresSportType: boolean;
};

type MetricHistorySpec = BodyMetricSpec | FitnessMetricSpec;
type CurrentMetricSpec =
  | BodyMetricSpec
  | (FitnessMetricSpec & {
      compareKey:
        | 'vo2Max'
        | 'ftp'
        | 'cp'
        | 'lthr'
        | 'maxHr'
        | 'restingHr'
        | 'pMax'
        | 'tp'
        | 'cs';
    });
type ZoneFocusMetric = 'pace' | 'heartRate' | 'power';
type ZonePriority = [ZoneFocusMetric, ZoneFocusMetric, ZoneFocusMetric];
type WorkoutIntensityExpression = 'zone' | 'fixed' | 'duration_only';
type WorkoutIntensityCoverageStatus = 'none' | 'sparse' | 'usable' | 'strong';
type WorkoutIntensityGoal =
  | 'recovery'
  | 'endurance'
  | 'tempo'
  | 'threshold'
  | 'vo2'
  | 'anaerobic'
  | 'race'
  | 'mixed'
  | 'unknown';

type PmcLoadField =
  | 'runningValue'
  | 'cyclingValue'
  | 'swimmingValue'
  | 'dailyValue';

type IntensityActivityRow = {
  startTime?: Date | string | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  distance?: number | null;
  avgSpeed?: number | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  avgPower?: number | null;
  maxPower?: number | null;
  minPower?: number | null;
  work?: number | null;
  NGP?: number | null;
  xPace?: number | null;
  xGap?: number | null;
};

type ActivityDurationRow = {
  hashId: string;
  sportType?: string | null;
  sportDefinitionCode?: string | null;
  activitySources?: ActivityTemporalRow['activitySources'];
  activityName?: string | null;
  titleSource?: string | null;
  timezone?: string | null;
  startTime?: Date | string | null;
  timerTime?: number | null;
  elapsedTime?: number | null;
  distance?: number | null;
  avgHeartRate?: number | null;
  avgPower?: number | null;
  coggan?: { bikeStress?: number | null } | null;
  trimp?: { trimp100?: number | null } | null;
};

type ZoneTotals = {
  name: string;
  duration_s: number;
  durationMin?: number;
  displayTime?: string;
  percent: number;
};

type WorkoutIntensityMetricCoverage = {
  activityCount: number;
  ratio: number;
  status: WorkoutIntensityCoverageStatus;
  lastObservedAt?: string;
};

type WorkoutIntensityCandidate = {
  metric: ZoneFocusMetric;
  dslToken: 'pace' | 'hr' | 'power';
  sportPriorityIndex: number;
  hasZones: boolean;
  zoneCount: number;
  benchmark?: string | null;
  hasFixedAnchor: boolean;
  fixedAnchorSource?: string | null;
  recentCoverage: WorkoutIntensityMetricCoverage;
  expressionOptions: WorkoutIntensityExpression[];
  reliabilityScore: number;
  recommendationHint: 'prefer_zone' | 'prefer_fixed' | 'fallback_only';
  reasons: string[];
  cautions: string[];
  exampleZoneTargets: string[];
};

type WorkoutIntensityStrategyOutput = {
  kind: 'workout_intensity_strategy';
  sportType: string;
  workoutGoal: WorkoutIntensityGoal;
  unitSystem: 'METRIC' | 'IMPERIAL';
  preferredPaceUnit:
    | 'sec/km'
    | 'sec/mi'
    | 'sec/100m'
    | 'sec/100yd'
    | 'km/h'
    | 'mph';
  defaultSwimPoolLength: number;
  defaultSwimPoolLengthUnit: SwimPoolLengthUnit;
  swimPoolConfigured: boolean;
  anchorDate: string;
  range: {
    from: string;
    to: string;
    weeks: number;
  };
  recentData: {
    activityCount: number;
    metrics: Record<ZoneFocusMetric, WorkoutIntensityMetricCoverage>;
  };
  thresholds: {
    pace: {
      tp?: number | null;
      tpUnit: 'm/s';
      tpDisplayPace?: string | null;
      cs?: number | null;
      csUnit: 'm/s';
      csDisplayPace?: string | null;
      vo2max?: number | null;
    };
    heartRate: {
      lthr?: number | null;
      maxHeartRate?: number | null;
      restingHeartRate?: number | null;
    };
    power: {
      ftp?: number | null;
      cp?: number | null;
    };
  };
  zoneHintsByGoal: {
    easy: string[];
    moderate: string[];
    hard: string[];
  };
  selectedZoneRanges: {
    metric: ZoneFocusMetric;
    benchmark?: string | null;
    unit: 'sec_per_meter' | 'bpm' | 'watt';
    paceSemantics?: typeof PACE_ZONE_SEMANTICS;
    preferredUnitSystem?: PaceUnitSystem;
    conversionRule?: typeof PACE_ZONE_CONVERSION_RULE;
    zones: Array<
      PaceZoneItem & {
        order: number;
        name?: string;
        min?: number;
        max?: number;
      }
    >;
  } | null;
  candidates: WorkoutIntensityCandidate[];
  recommendation: {
    primaryMetric: ZoneFocusMetric | null;
    expression: WorkoutIntensityExpression;
    fallbackOrder: ZoneFocusMetric[];
    dslExamples: string[];
    reasons: string[];
    notesGuidance: string[];
  };
  decisionRubric: string[];
};

/**
 * AI Coach 工具实现层（业务逻辑集中在这里）
 *
 * 设计目标：
 * - tool 文件只负责暴露 name/parameters 给模型（类似“接口定义”）
 * - 具体 DB 查询、聚合、校验、异常统一放到该 Service，方便复用/测试/打日志
 */
@Injectable()
export class CoachToolsService {
  constructor(
    private readonly activityService: ActivityService,
    private readonly activityQuery: ActivityQueryService,
    private readonly userQuery: UserQueryService,
    private readonly activityRead: ActivityReadService,
    private readonly paceService: PaceService,
    private readonly competitionEventService: CompetitionEventService,
    private readonly competitionImpactService: CompetitionImpactService,
    @Optional()
    private readonly trainingInsights?: TrainingInsightQueryService,
  ) {}

  private activities(ctx: AiToolContext) {
    return ctx.activities ?? this.activityRead;
  }

  private users(ctx: AiToolContext) {
    return ctx.users ?? this.userQuery;
  }

  async competitionEventPreview(
    ctx: AiToolContext,
    eventId: string,
  ): Promise<CompetitionEventProposalSnapshot | null> {
    const userId = ctx.session?.user?.id;
    if (!userId || !eventId) return null;
    try {
      const event = await this.competitionEventService.getById(userId, eventId);
      return {
        title: event.title,
        startDate: event.startDate,
        endDate: event.endDate ?? null,
        sportType: String(event.sportType),
        sportDefinitionCode: event.sportDefinitionCode ?? null,
        distanceMeters:
          typeof event.distanceMeters === 'number'
            ? event.distanceMeters
            : null,
        startTimeMinute:
          typeof event.startTimeMinute === 'number'
            ? event.startTimeMinute
            : null,
        timezone: event.timezone ?? null,
        importance: String(event.importance),
        goalType: String(event.goalType),
        targetTimeSeconds:
          typeof event.targetTimeSeconds === 'number'
            ? event.targetTimeSeconds
            : null,
        location: event.location ?? null,
        notes: event.notes ?? null,
        version: event.version,
        status: String(event.status),
      };
    } catch {
      return null;
    }
  }

  async prepareCompetitionProposal(
    ctx: AiToolContext,
    input: CompetitionProposeMutationInput,
  ): Promise<PreparedCompetitionProposal> {
    const userId = ctx.session?.user?.id;
    if (!userId) throw new Error('UNAUTHORIZED');

    if (input.action === 'CREATE') {
      const { normalizedInput, autoFilledTimezone } =
        await applyCompetitionCreateNormalization({ ctx, userId, input });
      await this.competitionEventService.validateProposedMutation({
        userId,
        action: 'CREATE',
        input: {
          title: normalizedInput.title!,
          sportType: normalizedInput.sportType as SportType,
          sportDefinitionCode: normalizedInput.sportDefinitionCode,
          distanceMeters: normalizedInput.distanceMeters,
          startDate: normalizedInput.startDate!,
          endDate: normalizedInput.endDate,
          startTimeMinute: normalizedInput.startTimeMinute,
          timezone: normalizedInput.timezone,
          importance: normalizedInput.importance as CompetitionImportance,
          goalType: normalizedInput.goalType as CompetitionGoalType,
          targetTimeSeconds: normalizedInput.targetTimeSeconds,
          location: normalizedInput.location,
          notes: normalizedInput.notes,
        },
      });
      return { existing: null, normalizedInput, autoFilledTimezone };
    }

    if (input.action === 'UPDATE') {
      let normalizedInput: CompetitionProposeMutationInput = { ...input };
      let autoFilledTimezone: string | null = null;

      const validated =
        await this.competitionEventService.validateProposedMutation({
          userId,
          action: 'UPDATE',
          eventId: input.eventId!,
          input: {
            expectedVersion: input.expectedVersion!,
            title: input.title,
            sportType: input.sportType as SportType | undefined,
            sportDefinitionCode: input.sportDefinitionCode,
            distanceMeters: input.distanceMeters,
            startDate: input.startDate,
            endDate: input.endDate,
            startTimeMinute: input.startTimeMinute,
            timezone: input.timezone,
            importance: input.importance as CompetitionImportance | undefined,
            goalType: input.goalType as CompetitionGoalType | undefined,
            targetTimeSeconds: input.targetTimeSeconds,
            location: input.location,
            notes: input.notes,
          } satisfies UpdateCompetitionEventDto,
          normalizePatch: async (existing) => {
            const result = await applyCompetitionUpdateNormalization({
              ctx,
              userId,
              input,
              existing: {
                title: existing.title,
                startDate: existing.startDate,
                endDate: existing.endDate,
                sportType: String(existing.sportType),
                sportDefinitionCode: existing.sportDefinitionCode,
                distanceMeters: existing.distanceMeters,
                startTimeMinute: existing.startTimeMinute,
                timezone: existing.timezone,
                importance: String(existing.importance),
                goalType: String(existing.goalType),
                targetTimeSeconds: existing.targetTimeSeconds,
                location: existing.location,
                notes: existing.notes,
                version: existing.version,
                status: String(existing.status),
              },
            });
            normalizedInput = result.normalizedInput;
            autoFilledTimezone = result.autoFilledTimezone;
            return {
              expectedVersion: normalizedInput.expectedVersion!,
              title: normalizedInput.title,
              sportType: normalizedInput.sportType as SportType | undefined,
              sportDefinitionCode: normalizedInput.sportDefinitionCode,
              distanceMeters: normalizedInput.distanceMeters,
              startDate: normalizedInput.startDate,
              endDate: normalizedInput.endDate,
              startTimeMinute: normalizedInput.startTimeMinute,
              timezone: normalizedInput.timezone,
              importance: normalizedInput.importance as
                | CompetitionImportance
                | undefined,
              goalType: normalizedInput.goalType as
                | CompetitionGoalType
                | undefined,
              targetTimeSeconds: normalizedInput.targetTimeSeconds,
              location: normalizedInput.location,
              notes: normalizedInput.notes,
            } satisfies UpdateCompetitionEventDto;
          },
        });

      return {
        existing: {
          title: validated.existing.title,
          startDate: validated.existing.startDate,
          endDate: validated.existing.endDate,
          sportType: String(validated.existing.sportType),
          sportDefinitionCode: validated.existing.sportDefinitionCode,
          distanceMeters: validated.existing.distanceMeters,
          startTimeMinute: validated.existing.startTimeMinute,
          timezone: validated.existing.timezone,
          importance: String(validated.existing.importance),
          goalType: String(validated.existing.goalType),
          targetTimeSeconds: validated.existing.targetTimeSeconds,
          location: validated.existing.location,
          notes: validated.existing.notes,
          version: validated.existing.version,
          status: String(validated.existing.status),
        },
        normalizedInput,
        autoFilledTimezone,
      };
    }

    const validated =
      await this.competitionEventService.validateProposedMutation({
        userId,
        action: input.action,
        eventId: input.eventId!,
        expectedVersion: input.expectedVersion!,
      });

    return {
      existing: {
        title: validated.existing.title,
        startDate: validated.existing.startDate,
        endDate: validated.existing.endDate,
        sportType: String(validated.existing.sportType),
        sportDefinitionCode: validated.existing.sportDefinitionCode,
        distanceMeters: validated.existing.distanceMeters,
        startTimeMinute: validated.existing.startTimeMinute,
        timezone: validated.existing.timezone,
        importance: String(validated.existing.importance),
        goalType: String(validated.existing.goalType),
        targetTimeSeconds: validated.existing.targetTimeSeconds,
        location: validated.existing.location,
        notes: validated.existing.notes,
        version: validated.existing.version,
        status: String(validated.existing.status),
      },
      normalizedInput: { ...input },
      autoFilledTimezone: null,
    };
  }

  async competitionEventsList(
    ctx: AiToolContext,
    input: {
      startDate: string;
      endDate: string;
      status?: 'PLANNED' | 'COMPLETED' | 'CANCELLED';
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) throw new Error('UNAUTHORIZED');
    return this.competitionEventService.list({
      userId,
      startDate: input.startDate,
      endDate: input.endDate,
      status: input.status as CompetitionStatus | undefined,
    });
  }

  async competitionImpactResolve(
    ctx: AiToolContext,
    input: {
      scopeType:
        | 'PLAN_DRAFT'
        | 'PLAN_EXECUTION'
        | 'CALENDAR_RANGE'
        | 'DAY_DECISION'
        | 'WORKOUT_DECISION'
        | 'COACH_CONVERSATION';
      scopeStartDate: string;
      scopeEndDate: string;
      anchorDate: string;
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) throw new Error('UNAUTHORIZED');
    const aiUsageKind =
      input.scopeType === 'PLAN_DRAFT'
        ? AiUsageKind.PLAN_GENERATION
        : input.scopeType === 'PLAN_EXECUTION' ||
            input.scopeType === 'DAY_DECISION' ||
            input.scopeType === 'WORKOUT_DECISION'
          ? AiUsageKind.PLAN_ADJUSTMENT
          : (ctx.aiUsageKind ?? AiUsageKind.COACH_CHAT);
    return this.competitionImpactService.resolve({
      userId,
      ...input,
      aiOperationId: ctx.aiOperationId,
      aiUsageKind,
    });
  }

  async competitionEventMutate(
    ctx: AiToolContext,
    input: {
      action: 'CREATE' | 'UPDATE' | 'CANCEL' | 'RESTORE' | 'DELETE';
      eventId?: string;
      expectedVersion?: number;
      title?: string;
      sportType?: SportType;
      sportDefinitionCode?: string | null;
      distanceMeters?: number | null;
      startDate?: string;
      endDate?: string | null;
      startTimeMinute?: number | null;
      timezone?: string | null;
      importance?: CompetitionImportance;
      goalType?: CompetitionGoalType;
      targetTimeSeconds?: number | null;
      location?: string | null;
      notes?: string | null;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) throw new Error('UNAUTHORIZED');
    if (input.action === 'CREATE') {
      return this.competitionEventService.create(
        userId,
        {
          input: {
            title: input.title!,
            sportType: input.sportType!,
            sportDefinitionCode: input.sportDefinitionCode,
            distanceMeters: input.distanceMeters,
            startDate: input.startDate!,
            endDate: input.endDate,
            startTimeMinute: input.startTimeMinute,
            timezone: input.timezone,
            importance: input.importance!,
            goalType: input.goalType!,
            targetTimeSeconds: input.targetTimeSeconds,
            location: input.location,
            notes: input.notes,
          },
          source: CompetitionEventSource.AI,
          actorType: 'AI_CONFIRMED',
          idempotencyKey: ctx.currentToolCallId
            ? `ai:${ctx.currentToolCallId}`
            : null,
          requestId: ctx.currentToolCallId,
        },
        tx,
      );
    }
    if (!input.eventId || !input.expectedVersion) {
      throw new Error('COMPETITION_EVENT_ID_AND_VERSION_REQUIRED');
    }
    if (input.action === 'UPDATE') {
      const { action: _action, eventId, ...update } = input;
      return this.competitionEventService.update({
        userId,
        eventId,
        input: {
          expectedVersion: input.expectedVersion,
          title: update.title,
          sportType: update.sportType,
          sportDefinitionCode: update.sportDefinitionCode,
          distanceMeters: update.distanceMeters,
          startDate: update.startDate,
          endDate: update.endDate,
          startTimeMinute: update.startTimeMinute,
          timezone: update.timezone,
          importance: update.importance,
          goalType: update.goalType,
          targetTimeSeconds: update.targetTimeSeconds,
          location: update.location,
          notes: update.notes,
        } satisfies UpdateCompetitionEventDto,
        actorType: 'AI_CONFIRMED',
        requestId: ctx.currentToolCallId,
        tx,
      });
    }
    if (input.action === 'DELETE') {
      return this.competitionEventService.softDelete({
        userId,
        eventId: input.eventId,
        expectedVersion: input.expectedVersion,
        actorType: 'AI_CONFIRMED',
        requestId: ctx.currentToolCallId,
        tx,
      });
    }
    return this.competitionEventService.cancelOrRestore({
      userId,
      eventId: input.eventId,
      expectedVersion: input.expectedVersion,
      restore: input.action === 'RESTORE',
      actorType: 'AI_CONFIRMED',
      requestId: ctx.currentToolCallId,
      tx,
    });
  }

  private readonly metricHistoryDefaults = {
    defaultLimit: 24,
    maxLimit: 120,
    maxRangeDays: 365 * 5,
  } as const;

  private formatMetricCalendarDate(
    date: Date | string | null | undefined,
    athleteTimezone?: string | null,
  ): string | null {
    if (!date) return null;
    const d = date instanceof Date ? date : new Date(date);
    if (!Number.isFinite(d.getTime())) return null;
    if (
      d.getUTCHours() === 0 &&
      d.getUTCMinutes() === 0 &&
      d.getUTCSeconds() === 0 &&
      d.getUTCMilliseconds() === 0
    ) {
      return d.toISOString().slice(0, 10);
    }
    const tz = athleteTimezone?.trim() || 'UTC';
    try {
      return dayjs(d).tz(tz).format('YYYY-MM-DD');
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  private normalizeSportType(input?: string): SportType | undefined {
    const value = String(input ?? '')
      .trim()
      .toUpperCase();
    if (!value) return undefined;
    if (value === 'RUN' || value === 'RUNNING') return SportType.RUN;
    if (value === 'CYCLING' || value === 'CYCLE' || value === 'BIKE')
      return SportType.CYCLING;
    if (value === 'SWIM' || value === 'SWIMMING') return SportType.SWIM;
    return undefined;
  }

  private normalizeActivityFilterSportType(input?: string): string | undefined {
    const value = String(input ?? '')
      .trim()
      .toUpperCase();
    if (!value) return undefined;
    const base = this.normalizeSportType(value);
    if (base) return base;
    if (
      value === 'STRENGTH' ||
      value === 'STRENGTH_TRAINING' ||
      value === 'WEIGHT_TRAINING'
    ) {
      return 'STRENGTH';
    }
    if (
      value === 'STRETCHING' ||
      value === 'FLEXIBILITY_TRAINING' ||
      value === 'MOBILITY'
    ) {
      return 'STRETCHING';
    }
    if (value === 'WALKING' || value === 'WALK' || value === 'INDOOR_WALKING') {
      return 'WALKING';
    }
    if (value === 'HIKING' || value === 'HIKE') {
      return 'HIKING';
    }
    return undefined;
  }

  private getPmcLoadField(sportType?: SportType): PmcLoadField {
    if (sportType === SportType.RUN) return 'runningValue' as const;
    if (sportType === SportType.CYCLING) return 'cyclingValue' as const;
    if (sportType === SportType.SWIM) return 'swimmingValue' as const;
    return 'dailyValue' as const;
  }

  private getZonePriorityForSport(sportType: SportType): ZonePriority {
    if (sportType === SportType.CYCLING) {
      return ['power', 'heartRate', 'pace'];
    }
    if (sportType === SportType.SWIM) {
      return ['pace', 'heartRate', 'power'];
    }
    return ['pace', 'heartRate', 'power'];
  }

  private normalizeWorkoutIntensityGoal(input?: string): WorkoutIntensityGoal {
    const value = String(input ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
    if (!value) return 'unknown';

    if (
      [
        'recovery',
        'restoration',
        'easy',
        'activeRecovery',
        'activerecovery',
        'easyday',
        '恢复',
        '轻松',
      ].includes(value)
    ) {
      return 'recovery';
    }
    if (
      [
        'base',
        'endurance',
        'aerobic',
        'long',
        'longrun',
        'longride',
        '耐力',
        '有氧',
        '长距离',
      ].includes(value)
    ) {
      return 'endurance';
    }
    if (['tempo', 'steady', 'marathonpace', '节奏', '稳态'].includes(value)) {
      return 'tempo';
    }
    if (
      ['threshold', 'lactatethreshold', 'lt', 'ftp', 'cp', '阈值'].includes(
        value,
      )
    ) {
      return 'threshold';
    }
    if (['vo2', 'vo2max', 'interval', 'intervals', '间歇'].includes(value)) {
      return 'vo2';
    }
    if (
      [
        'anaerobic',
        'sprint',
        'neuromuscular',
        'speed',
        '冲刺',
        '无氧',
      ].includes(value)
    ) {
      return 'anaerobic';
    }
    if (
      ['race', 'racepace', 'simulation', '比赛', '比赛配速'].includes(value)
    ) {
      return 'race';
    }
    if (['mixed', 'blend', 'varied', '综合', '混合'].includes(value)) {
      return 'mixed';
    }
    return 'unknown';
  }

  private getIntensityDslToken(
    metric: ZoneFocusMetric,
  ): 'pace' | 'hr' | 'power' {
    if (metric === 'heartRate') return 'hr';
    return metric;
  }

  private getZoneHintsByGoal(goal: WorkoutIntensityGoal) {
    switch (goal) {
      case 'recovery':
        return { easy: ['z1'], moderate: ['z2'], hard: [] };
      case 'endurance':
        return { easy: ['z1', 'z2'], moderate: ['z2'], hard: ['z3'] };
      case 'tempo':
        return { easy: ['z2'], moderate: ['z3'], hard: ['z4'] };
      case 'threshold':
        return { easy: ['z2'], moderate: ['z3'], hard: ['z4'] };
      case 'vo2':
        return { easy: ['z1', 'z2'], moderate: ['z3'], hard: ['z5'] };
      case 'anaerobic':
        return { easy: ['z1', 'z2'], moderate: ['z4'], hard: ['z5', 'z6'] };
      case 'race':
        return { easy: ['z1', 'z2'], moderate: ['z3'], hard: ['z4'] };
      case 'mixed':
      case 'unknown':
      default:
        return { easy: ['z1', 'z2'], moderate: ['z3'], hard: ['z4', 'z5'] };
    }
  }

  private getMetricCoverageStatus(
    metricCount: number,
    activityCount: number,
  ): WorkoutIntensityCoverageStatus {
    if (metricCount <= 0 || activityCount <= 0) return 'none';
    const ratio = metricCount / activityCount;
    if (metricCount >= 4 && ratio >= 0.6) return 'strong';
    if (metricCount >= 2 && ratio >= 0.25) return 'usable';
    return 'sparse';
  }

  private getWorkoutIntensityCoverage(
    activities: IntensityActivityRow[],
    metric: ZoneFocusMetric,
    athleteTimezone = 'UTC',
  ): WorkoutIntensityMetricCoverage {
    const hasMetric = (row: IntensityActivityRow) => {
      if (metric === 'pace') {
        const hasDistanceAndTime =
          Number(row?.distance ?? 0) > 0 &&
          (Number(row?.timerTime ?? 0) > 0 ||
            Number(row?.elapsedTime ?? 0) > 0);
        return (
          hasDistanceAndTime ||
          Number(row?.avgSpeed ?? 0) > 0 ||
          Number(row?.NGP ?? 0) > 0 ||
          Number(row?.xPace ?? 0) > 0 ||
          Number(row?.xGap ?? 0) > 0
        );
      }
      if (metric === 'heartRate') {
        return (
          Number(row?.avgHeartRate ?? 0) > 0 ||
          Number(row?.maxHeartRate ?? 0) > 0
        );
      }
      return (
        Number(row?.avgPower ?? 0) > 0 ||
        Number(row?.maxPower ?? 0) > 0 ||
        Number(row?.minPower ?? 0) > 0 ||
        Number(row?.work ?? 0) > 0
      );
    };

    const observed = activities.filter(hasMetric);
    return {
      activityCount: observed.length,
      ratio:
        activities.length > 0
          ? round(observed.length / activities.length, 2)
          : 0,
      status: this.getMetricCoverageStatus(observed.length, activities.length),
      lastObservedAt: observed[0]?.startTime
        ? (formatActivityTemporalFacts({
            startTime: observed[0].startTime,
            athleteTimezone,
          })?.localDate ??
          dayjs.utc(observed[0].startTime).format('YYYY-MM-DD'))
        : undefined,
    };
  }

  private getFixedAnchorSource(
    profile: UserProfileResponse | null | undefined,
    metric: ZoneFocusMetric,
  ): string | null {
    if (metric === 'pace') {
      if (typeof profile?.tp === 'number') return 'profile.tp';
      if (typeof profile?.cs === 'number') return 'profile.cs';
      if (typeof profile?.vo2max === 'number') return 'profile.vo2max';
      return null;
    }
    if (metric === 'heartRate') {
      if (typeof profile?.lthr === 'number') return 'profile.lthr';
      if (typeof profile?.maxHeartRate === 'number') {
        return 'profile.maxHeartRate';
      }
      return null;
    }
    if (typeof profile?.ftp === 'number') return 'profile.ftp';
    if (typeof profile?.cp === 'number') return 'profile.cp';
    return null;
  }

  private getCoverageScore(status: WorkoutIntensityCoverageStatus) {
    if (status === 'strong') return 30;
    if (status === 'usable') return 22;
    if (status === 'sparse') return 8;
    return 0;
  }

  private async getActivityThumbUrlMap(
    userId: string,
    rows: Array<{ id: number }>,
  ) {
    return this.activityService.getMapThumbnailUrlsForAi({
      userId,
      activityIds: rows.map((row) => row.id),
    });
  }

  private mapActivityListItem(
    a: {
      id?: number;
      hashId: string;
      sportType?: string | null;
      sportDefinitionCode?: string | null;
      subSport?: number | null;
      startLat?: number | { toNumber(): number } | null;
      startLng?: number | { toNumber(): number } | null;
      activitySources?: ActivityTemporalRow['activitySources'];
      environment?: string | null;
      activityName?: string | null;
      titleSource?: string | null;
      description?: string | null;
      startTime?: Date | string | null;
      timezone?: string | null;
      planWorkoutLinks?: Array<{
        planWorkout: { id: string; planId: string | null; name: string | null };
      }>;
      timerTime?: number | null;
      elapsedTime?: number | null;
      distance?: number | null;
      ascent?: number | null;
      avgHeartRate?: number | null;
      avgPower?: number | null;
      pwHr?: number | null;
      paHr?: number | null;
      aiLoad?: number | null;
      aiLoadSource?: string | null;
      coggan?: {
        bikeStress?: number | null;
        isopower?: number | null;
        intensityFactor?: number | null;
        efficiencyFactor?: number | null;
      } | null;
      fitnessMetricsSnapshot?: { ftpValue?: number | null } | null;
      trimp?: { trimp100?: number | null } | null;
      vo2max?: unknown;
      aiVo2max?: number | null;
      aiVo2maxSource?: string | null;
    },
    extras?: {
      mapThumbnailUrl?: string;
      variant?: 'summary' | 'search';
      calendarTimezone?: string;
      locale?: string | null;
      vo2MaxPreference?: string | null;
      vo2MaxCorrectionFactor?: number | null;
    },
  ) {
    const durationMin =
      typeof a.timerTime === 'number'
        ? round(a.timerTime / 60, 1)
        : typeof a.elapsedTime === 'number'
          ? round(a.elapsedTime / 60, 1)
          : undefined;
    const distanceKm =
      typeof a.distance === 'number' ? round(a.distance / 1000, 2) : undefined;
    const avgHr =
      typeof a.avgHeartRate === 'number' && a.avgHeartRate > 0
        ? round(a.avgHeartRate)
        : undefined;
    const avgPower =
      typeof a.avgPower === 'number' ? round(a.avgPower) : undefined;
    const envClassification = classifyActivityEnvironmentFromRow(a);
    const effectiveTimezone = resolveActivityEffectiveTimezoneFromRow(
      a,
      extras?.calendarTimezone,
    );
    const displayTitle =
      resolveLocalizedActivityTitleOrNull(
        {
          activityName: a.activityName,
          titleSource: a.titleSource,
          sportType: a.sportType ? String(a.sportType) : null,
          sportDefinitionCode: a.sportDefinitionCode ?? null,
          startTime: a.startTime,
          timezone: effectiveTimezone,
        },
        extras?.locale,
      ) ?? undefined;
    const titleSource = isActivityTitleSource(a.titleSource)
      ? a.titleSource
      : null;
    const resolvedActivityDate =
      extras?.calendarTimezone && a.startTime
        ? resolveActivityCalendarDayStr(
            a.startTime,
            effectiveTimezone,
            null,
            extras.calendarTimezone,
          )
        : null;
    const temporal = a.startTime
      ? formatActivityTemporalFactsFromRow(a, {
          athleteTimezone: extras?.calendarTimezone,
        })
      : null;
    const effectiveLocalDate =
      resolvedActivityDate ?? temporal?.localDate ?? null;
    const calendar: {
      activityDate?: string;
      localDate?: string;
      dayOfWeek?: string;
      localTime?: string;
      localDateTime?: string;
      localTimeOfDay?: string;
      timezone?: string;
      linkedWorkout?: {
        id: string;
        planId: string | null;
        name: string | null;
      } | null;
    } = effectiveLocalDate
      ? {
          activityDate: effectiveLocalDate,
          localDate: effectiveLocalDate,
          dayOfWeek:
            temporal?.dayOfWeek ?? dayOfWeekLabel(effectiveLocalDate).dayOfWeek,
          ...(temporal
            ? {
                localTime: temporal.localTime,
                localDateTime: temporal.localDateTime,
                localTimeOfDay: temporal.localTimeOfDay,
                timezone: temporal.timezone,
              }
            : {}),
          linkedWorkout: a.planWorkoutLinks?.[0]?.planWorkout ?? null,
        }
      : {};
    const effectiveSportType =
      a.sportType || a.sportDefinitionCode
        ? resolveEffectiveAiSportType(
            a.sportType ? String(a.sportType) : null,
            a.sportDefinitionCode ?? null,
            extractProviderSportTypeFromSources(a.activitySources),
          )
        : undefined;
    if (extras?.variant === 'search') {
      const ascentM =
        typeof a.ascent === 'number' && Number.isFinite(a.ascent)
          ? round(a.ascent, 0)
          : undefined;
      const pwHr =
        typeof a.pwHr === 'number' && Number.isFinite(a.pwHr)
          ? round(a.pwHr, 1)
          : undefined;
      const paHr =
        typeof a.paHr === 'number' && Number.isFinite(a.paHr)
          ? round(a.paHr, 1)
          : undefined;
      const np =
        typeof a.coggan?.isopower === 'number' &&
        Number.isFinite(a.coggan.isopower)
          ? round(a.coggan.isopower, 0)
          : undefined;
      const intensityFactor =
        typeof a.coggan?.intensityFactor === 'number' &&
        Number.isFinite(a.coggan.intensityFactor)
          ? round(a.coggan.intensityFactor, 2)
          : undefined;
      const ef =
        typeof a.coggan?.efficiencyFactor === 'number' &&
        Number.isFinite(a.coggan.efficiencyFactor)
          ? round(a.coggan.efficiencyFactor, 2)
          : undefined;
      const snapshotFtp =
        typeof a.fitnessMetricsSnapshot?.ftpValue === 'number' &&
        Number.isFinite(a.fitnessMetricsSnapshot.ftpValue)
          ? round(a.fitnessMetricsSnapshot.ftpValue, 0)
          : undefined;
      return {
        hashId: a.hashId,
        activityName: a.activityName ?? undefined,
        displayTitle,
        titleSource,
        description: a.description ?? undefined,
        sportType: effectiveSportType,
        sportDefinitionCode: a.sportDefinitionCode ?? undefined,
        ...(envClassification.isIndoorOrVirtual
          ? { environment: envClassification.environment }
          : {}),
        startTime: a.startTime ? dayjs(a.startTime).toISOString() : undefined,
        ...calendar,
        durationMin,
        distanceKm,
        ...(ascentM != null ? { ascentM } : {}),
        avgHr,
        avgPower,
        ...(pwHr != null ? { pwHr } : {}),
        ...(paHr != null ? { paHr } : {}),
        ...(np != null ? { np } : {}),
        ...(intensityFactor != null ? { if: intensityFactor } : {}),
        ...(ef != null ? { ef } : {}),
        ...(snapshotFtp != null ? { snapshotFtp } : {}),
        load: typeof a.aiLoad === 'number' ? round(a.aiLoad, 1) : null,
        loadSource: a.aiLoadSource ?? null,
        heartRateAvailable:
          typeof a.avgHeartRate === 'number' && a.avgHeartRate > 0,
        averagePaceSecPerKm:
          effectiveSportType === 'RUN' &&
          typeof a.distance === 'number' &&
          a.distance > 0 &&
          (a.timerTime ?? a.elapsedTime ?? 0) > 0
            ? round(((a.timerTime ?? a.elapsedTime)! * 1000) / a.distance, 1)
            : null,
      };
    }
    const vo2 =
      typeof a.aiVo2max === 'number'
        ? a.aiVo2max
        : resolveEffectiveActivityVo2Max(
            a.vo2max as never,
            extras?.vo2MaxPreference,
            extras?.vo2MaxCorrectionFactor,
          )?.value;
    return {
      hashId: a.hashId,
      title: displayTitle ?? a.activityName ?? undefined,
      displayTitle,
      activityName: a.activityName ?? undefined,
      titleSource,
      sportType: effectiveSportType ?? String(a.sportType),
      sportDefinitionCode: a.sportDefinitionCode ?? undefined,
      ...(envClassification.isIndoorOrVirtual
        ? { environment: envClassification.environment }
        : {}),
      timezone: temporal?.timezone ?? effectiveTimezone ?? undefined,
      mapThumbnailUrl: extras?.mapThumbnailUrl,
      startTime: a.startTime ? dayjs(a.startTime).toISOString() : undefined,
      ...calendar,
      durationMin,
      distanceKm,
      avgHr,
      avgPower,
      load: typeof a.aiLoad === 'number' ? round(a.aiLoad) : undefined,
      loadSource: a.aiLoadSource ?? undefined,
      tss:
        typeof a.coggan?.bikeStress === 'number'
          ? round(a.coggan.bikeStress)
          : undefined,
      trimp:
        typeof a.trimp?.trimp100 === 'number'
          ? round(a.trimp.trimp100)
          : undefined,
      vo2max: vo2 == null ? undefined : round(vo2, 1),
    };
  }

  private async getResolvedZoneStatus(
    ctx: AiToolContext,
    userId: string,
    sportType: SportType,
    profile: Awaited<ReturnType<typeof ctx.userService.getComposedUserProfile>>,
  ) {
    return ctx.userService.getZoneSourceStatus(
      userId,
      sportType,
      profile ?? undefined,
    );
  }

  private parseHistoryRange(
    ctx: AiToolContext,
    input: { from?: string; to?: string },
    timezone?: string,
  ) {
    const parseBound = (raw: string, bound: 'start' | 'end') => {
      const parsed = timezone ? dayjs.tz(raw, timezone) : dayjs.utc(raw);
      return bound === 'start' ? parsed.startOf('day') : parsed.endOf('day');
    };
    const from = input?.from ? parseBound(input.from, 'start') : undefined;
    const to = input?.to ? parseBound(input.to, 'end') : undefined;

    if (
      (from && !from.isValid()) ||
      (to && !to.isValid()) ||
      (from && to && to.isBefore(from))
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    if (from && to) {
      const days = to.diff(from.startOf('day'), 'day') + 1;
      if (days > this.metricHistoryDefaults.maxRangeDays) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message:
            ctx.i18n.t('common.error.date_range_too_large') ??
            `Date range too large (max ${this.metricHistoryDefaults.maxRangeDays} days)`,
        });
      }
    }

    return { from, to };
  }

  private clampHistoryLimit(limit?: number) {
    const raw =
      typeof limit === 'number'
        ? limit
        : this.metricHistoryDefaults.defaultLimit;
    return Math.max(
      1,
      Math.min(this.metricHistoryDefaults.maxLimit, Math.floor(raw)),
    );
  }

  private resolveMetricHistorySpec(
    metricRaw?: string,
  ): MetricHistorySpec | null {
    const normalized = String(metricRaw ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');

    switch (normalized) {
      case 'weight':
      case 'bodyweight':
      case 'mass':
        return {
          metric: 'weight',
          category: 'body' as const,
          bodyType: BodyMetricType.WEIGHT,
          source: 'body' as const,
          unit: 'kg',
          decimals: 1,
          requiresSportType: false,
        };
      case 'vo2max':
      case 'vdot':
        return {
          metric: 'vo2Max',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.VO2_MAX,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'ml/kg/min',
          decimals: 1,
          requiresSportType: false,
        };
      case 'ftp':
        return {
          metric: 'ftp',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.FTP,
          source: 'manual' as const,
          sourceLocked: false,
          unit: 'W',
          decimals: 0,
          requiresSportType: true,
        };
      case 'eftp':
      case 'estimatedftp':
        return {
          metric: 'eftp',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.FTP,
          source: 'auto' as const,
          sourceLocked: true,
          unit: 'W',
          decimals: 0,
          requiresSportType: true,
        };
      case 'cp':
      case 'criticalpower':
        return {
          metric: 'cp',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.CP,
          source: 'manual' as const,
          sourceLocked: false,
          unit: 'W',
          decimals: 0,
          requiresSportType: true,
        };
      case 'ecp':
      case 'estimatedcp':
        return {
          metric: 'ecp',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.CP,
          source: 'auto' as const,
          sourceLocked: true,
          unit: 'W',
          decimals: 0,
          requiresSportType: true,
        };
      case 'lthr':
        return {
          metric: 'lthr',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.LTHR,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'bpm',
          decimals: 0,
          requiresSportType: true,
        };
      case 'maxhr':
      case 'mhr':
        return {
          metric: 'maxHr',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.MAX_HR,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'bpm',
          decimals: 0,
          requiresSportType: true,
        };
      case 'restinghr':
      case 'resthr':
      case 'rhr':
        return {
          metric: 'restingHr',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.RESTING_HR,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'bpm',
          decimals: 0,
          requiresSportType: true,
        };
      case 'pmax':
      case 'maxpower':
        return {
          metric: 'pMax',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.P_MAX,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'W',
          decimals: 0,
          requiresSportType: true,
        };
      case 'tp':
      case 'thresholdpace':
        return {
          metric: 'tp',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.TP,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'm/s',
          decimals: 2,
          requiresSportType: true,
        };
      case 'cs':
      case 'criticalspeed':
        return {
          metric: 'cs',
          category: 'fitness' as const,
          fitnessType: UserFitnessMetricType.CS,
          source: 'auto' as const,
          sourceLocked: false,
          unit: 'm/s',
          decimals: 2,
          requiresSportType: true,
        };
      default:
        return null;
    }
  }

  private resolveCurrentMetricSpec(
    metricRaw?: string,
  ): CurrentMetricSpec | null {
    const spec = this.resolveMetricHistorySpec(metricRaw);
    if (!spec) return null;
    if (spec.category === 'body') return spec;

    const compareKey =
      spec.metric === 'eftp'
        ? 'ftp'
        : spec.metric === 'ecp'
          ? 'cp'
          : spec.metric;

    return {
      ...spec,
      compareKey,
    };
  }

  private buildSeriesSummary(
    points: Array<{ date: string; value: number; displayPace?: string }>,
    decimals: number,
    formatDisplayPace?: (value: number) => string | undefined,
  ) {
    if (!points.length) {
      return { count: 0 } as {
        count: number;
        start?: { date: string; value: number; displayPace?: string };
        latest?: { date: string; value: number; displayPace?: string };
        previous?: { date: string; value: number; displayPace?: string };
        deltaFromStart?: number;
        deltaFromStartPct?: number;
        deltaFromPrevious?: number;
        deltaFromPreviousPct?: number;
        min?: number;
        max?: number;
        avg?: number;
        minDisplayPace?: string;
        maxDisplayPace?: string;
        avgDisplayPace?: string;
      };
    }

    const withDisplay = (
      pt: { date: string; value: number; displayPace?: string } | undefined,
    ) => {
      if (!pt) return undefined;
      const dp = pt.displayPace ?? formatDisplayPace?.(pt.value);
      return dp ? { ...pt, displayPace: dp } : pt;
    };

    const start = withDisplay(points[0])!;
    const latest = withDisplay(points.at(-1));
    const previous = points.length > 1 ? withDisplay(points.at(-2)) : undefined;
    const values = points.map((point) => point.value);
    const minVal = round(Math.min(...values), decimals);
    const maxVal = round(Math.max(...values), decimals);
    const avgVal = round(
      values.reduce((sum, value) => sum + value, 0) / values.length,
      decimals,
    );
    const deltaFromStart =
      latest && start ? round(latest.value - start.value, decimals) : undefined;
    const deltaFromPrevious =
      latest && previous
        ? round(latest.value - previous.value, decimals)
        : undefined;
    const minDisplayPace = formatDisplayPace?.(minVal);
    const maxDisplayPace = formatDisplayPace?.(maxVal);
    const avgDisplayPace = formatDisplayPace?.(avgVal);

    return {
      count: points.length,
      start,
      latest,
      previous,
      deltaFromStart,
      deltaFromStartPct:
        deltaFromStart !== undefined && start.value !== 0
          ? round((deltaFromStart / start.value) * 100, 1)
          : undefined,
      deltaFromPrevious,
      deltaFromPreviousPct:
        deltaFromPrevious !== undefined && previous && previous.value !== 0
          ? round((deltaFromPrevious / previous.value) * 100, 1)
          : undefined,
      min: minVal,
      max: maxVal,
      avg: avgVal,
      ...(minDisplayPace ? { minDisplayPace } : {}),
      ...(maxDisplayPace ? { maxDisplayPace } : {}),
      ...(avgDisplayPace ? { avgDisplayPace } : {}),
    };
  }

  /**
   * time.current
   * 获取服务器当前时间，并在可用时附带用户时区对应的当前时间
   */
  async currentTime(ctx: AiToolContext) {
    const serverTimezone =
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      process.env.TZ ||
      'UTC';
    const instant = ctx.currentTurnStartedAt ?? new Date();
    const now = dayjs(instant);
    const userId = ctx.session?.user?.id;
    let userTimezone: string | undefined;
    if (userId) {
      try {
        userTimezone =
          (await ctx.userService.getPreferredTimezone(userId)) ?? undefined;
      } catch {
        userTimezone = undefined;
      }
    }
    const athleteTimezone =
      userTimezone || ctx.currentTurnCalendar?.timezone || 'UTC';
    const athleteLocalToday =
      localDateYmd(instant, athleteTimezone) ??
      localDateYmd(instant, 'UTC') ??
      instant.toISOString().slice(0, 10);
    const userNow = now.tz(athleteTimezone);

    return {
      unixMs: instant.getTime(),
      ...calendarWeekContext(
        athleteLocalToday,
        ctx.calendarWeekStart ??
          (userId
            ? ((await ctx.userService.getPreferredCalendarWeekStart?.(
                userId,
              )) ?? 'monday')
            : 'monday'),
      ),
      athleteTimezone,
      athleteLocalToday,
      serverTimezone,
      server: {
        iso: instant.toISOString(),
        date: now.utc().format('YYYY-MM-DD'),
        time: now.utc().format('HH:mm:ss'),
        weekday: now.utc().format('dddd'),
        offset: '+00:00',
      },
      userTimezone: userTimezone ?? null,
      user: {
        iso: userNow.toISOString(),
        date: athleteLocalToday,
        time: userNow.format('HH:mm:ss'),
        weekday: userNow.format('dddd'),
        offset: userNow.format('Z'),
      },
    };
  }

  /**
   * profile.current
   * 获取当前用户画像与训练基线
   */
  async profileCurrent(ctx: AiToolContext, input: { sportType?: string }) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const sportType =
      this.normalizeSportType(input?.sportType) ?? SportType.RUN;
    const [profile, unitSystem, defaultSwimPool] = await Promise.all([
      ctx.userService.getComposedUserProfile(userId, sportType),
      typeof ctx.userService?.getUnitSystem === 'function'
        ? ctx.userService.getUnitSystem(userId)
        : Promise.resolve<PaceUnitSystem>('METRIC'),
      typeof ctx.userService?.getDefaultSwimPool === 'function'
        ? ctx.userService.getDefaultSwimPool(userId)
        : typeof ctx.userService?.getUnitSystem === 'function'
          ? ctx.userService
              .getUnitSystem(userId)
              .then((resolvedUnit) =>
                resolveUserDefaultSwimPool({ unitSystem: resolvedUnit }),
              )
          : Promise.resolve(resolveUserDefaultSwimPool({})),
    ]);
    const zoneStatus = await this.getResolvedZoneStatus(
      ctx,
      userId,
      sportType,
      profile,
    );
    const aerobicThresholdPaceSec =
      typeof profile?.aerobicThresholdPaceSec === 'number'
        ? round(profile.aerobicThresholdPaceSec, 1)
        : null;
    const aerobicThresholdDisplayPace =
      aerobicThresholdPaceSec != null
        ? (formatPaceFromBaseSeconds(
            aerobicThresholdPaceSec,
            1000,
            SportType.RUN,
            unitSystem,
          ) ?? null)
        : null;

    return {
      sportType,
      timezone: profile?.timezone ?? null,
      unitSystem,
      demographics: {
        age: typeof profile?.age === 'number' ? profile.age : null,
        gender: profile?.gender ?? null,
      },
      body: {
        heightCm:
          typeof profile?.height === 'number' ? round(profile.height, 1) : null,
        weightKg:
          typeof profile?.weight === 'number' ? round(profile.weight, 1) : null,
      },
      zones: {
        heartRateModel:
          zoneStatus.heartRate.source === 'custom'
            ? 'CUSTOM'
            : (profile?.heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate),
        paceModel:
          zoneStatus.pace.source === 'custom'
            ? 'CUSTOM'
            : (profile?.paceZoneModel ?? DEFAULT_ZONE_MODELS.pace),
        powerModel:
          zoneStatus.power.source === 'custom'
            ? 'CUSTOM'
            : (profile?.powerZoneModel ?? DEFAULT_ZONE_MODELS.power),
      },
      zoneAvailability: {
        hasHeartRateZones: zoneStatus.heartRate.configured,
        hasPaceZones: zoneStatus.pace.configured,
        hasPowerZones: zoneStatus.power.configured,
      },
      zoneStatus,
      loadSources: profile?.loadSources ?? [],
      altitude: {
        model: profile?.altitudeOptimizationModel ?? null,
        threshold:
          typeof profile?.altitudeThreshold === 'number'
            ? round(profile.altitudeThreshold, 0)
            : null,
      },
      runSpecific:
        sportType === SportType.RUN
          ? {
              aerobicThresholdPaceSec,
              aerobicThresholdDisplayPace,
              defaultVdotSource: profile?.defaultVdotSource ?? null,
              vo2maxCorrectionFactor:
                typeof profile?.vo2maxCorrectionFactor === 'number'
                  ? round(profile.vo2maxCorrectionFactor, 2)
                  : null,
            }
          : null,
      defaultSwimPool,
    };
  }

  /**
   * metric.current
   * 获取用户当前关键指标快照
   */
  async metricCurrent(
    ctx: AiToolContext,
    input: {
      sportType?: string;
      metrics?: string[];
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const sportType =
      this.normalizeSportType(input?.sportType) ?? SportType.RUN;
    const [profile, pairs, autoUpdateConfigs, unitSystem, rawDefaultSwimPool] =
      await Promise.all([
        ctx.userService.getComposedUserProfile(userId, sportType),
        ctx.userService.getFitnessMetricPairs({
          userId,
          sportType,
          paceRepresentation: 'speed',
        }),
        ctx.userService.listAutoUpdateConfigs(userId),
        typeof ctx.userService?.getUnitSystem === 'function'
          ? ctx.userService.getUnitSystem(userId)
          : Promise.resolve<PaceUnitSystem>('METRIC'),
        sportType === SportType.SWIM &&
        typeof ctx.userService?.getDefaultSwimPool === 'function'
          ? ctx.userService.getDefaultSwimPool(userId)
          : Promise.resolve(null),
      ]);
    const swimPoolLengthUnit =
      sportType === SportType.SWIM
        ? (rawDefaultSwimPool?.poolLengthUnit ??
          resolveUserDefaultSwimPool({ unitSystem }).poolLengthUnit)
        : undefined;
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ?? profile?.timezone ?? 'UTC';
    const autoUpdateEnabled = new Map(
      autoUpdateConfigs.map((config) => [config.metric, config.enabled]),
    );

    const metricNames = (
      input?.metrics?.length
        ? input.metrics
        : [
            'weight',
            'ftp',
            'eftp',
            'cp',
            'ecp',
            'vo2Max',
            'lthr',
            'maxHr',
            'restingHr',
          ]
    )
      .map((item) => String(item ?? '').trim())
      .filter(Boolean);

    const uniqueMetricNames = [...new Set(metricNames)];

    const items = uniqueMetricNames
      .map((metricName) => {
        const spec = this.resolveCurrentMetricSpec(metricName);
        if (!spec) return null;

        if (spec.category === 'body') {
          return {
            metric: spec.metric,
            source: 'body' as const,
            unit: spec.unit,
            value:
              spec.metric === 'weight'
                ? round(profile?.weight ?? 0, spec.decimals) || null
                : null,
          };
        }

        const type = spec.fitnessType;
        const manual = pairs.manual?.[type] ?? null;
        const estimated = pairs.estimated?.[type] ?? null;
        const automatic = pairs.automatic?.[type] ?? null;
        const selected = pairs.effectiveDetails?.[type] ?? null;
        const estimatedOnly =
          spec.sourceLocked === true && spec.source === 'auto';
        const effective = estimatedOnly
          ? estimated
          : (pairs.effective?.[type] ?? null);
        const effectiveSource = estimatedOnly
          ? estimated !== null
            ? MetricSource.ESTIMATED
            : null
          : selected?.source === MetricSource.MANUAL ||
              selected?.source === MetricSource.AUTO
            ? selected.source
            : null;

        const isSpeed =
          type === UserFitnessMetricType.TP ||
          type === UserFitnessMetricType.CS;
        const readValue = (value: number | null) => {
          if (typeof value !== 'number' || !Number.isFinite(value)) return null;
          if (
            isSpeed &&
            !validateFitnessMetricCandidate({ type, value, sport: sportType })
              .valid
          )
            return null;
          return round(value, spec.decimals);
        };
        const effectiveValue = readValue(effective);
        const supportsAutoUpdate =
          ctx.userService.isAutoUpdateMetricSupported(type);

        return {
          metric: spec.metric,
          compareKey: spec.compareKey,
          unit: spec.unit,
          manual: readValue(manual),
          estimated: readValue(estimated),
          automatic: readValue(automatic),
          effectiveCurrent: effectiveValue,
          effectiveSource: effectiveValue !== null ? effectiveSource : null,
          ...(isSpeed &&
          effectiveValue !== null &&
          (sportType === SportType.RUN || sportType === SportType.SWIM)
            ? {
                displayPace:
                  sportType === SportType.RUN && unitSystem === 'METRIC'
                    ? formatPaceSeconds(1_000 / effectiveValue)
                    : formatPaceFromSpeedMps(
                        effectiveValue,
                        sportType,
                        unitSystem,
                        swimPoolLengthUnit,
                      ),
              }
            : {}),
          ...(isSpeed && effective !== null && effectiveValue === null
            ? { dataIssue: 'SPEED_OUT_OF_RANGE' as const }
            : {}),
          effectiveRecordedAt:
            effectiveValue !== null && !estimatedOnly && selected?.recordedAt
              ? this.formatMetricCalendarDate(
                  selected.recordedAt,
                  athleteTimezone,
                )
              : null,
          autoUpdateSupported: supportsAutoUpdate,
          autoUpdateEnabled: supportsAutoUpdate
            ? (autoUpdateEnabled.get(type) ?? true)
            : null,
          estimatedOnly,
        };
      })
      .filter(Boolean);

    const rawEffectiveTp = pairs.effective?.[UserFitnessMetricType.TP] ?? null;
    const validEffectiveTp =
      typeof rawEffectiveTp === 'number' &&
      Number.isFinite(rawEffectiveTp) &&
      validateFitnessMetricCandidate({
        type: UserFitnessMetricType.TP,
        value: rawEffectiveTp,
        sport: sportType,
      }).valid
        ? rawEffectiveTp
        : null;
    const rawEffectiveVo2max =
      pairs.effective?.[UserFitnessMetricType.VO2_MAX] ?? null;
    const validEffectiveVo2max =
      typeof rawEffectiveVo2max === 'number' &&
      Number.isFinite(rawEffectiveVo2max) &&
      rawEffectiveVo2max > 0
        ? rawEffectiveVo2max
        : null;
    const benchmarkConflict =
      sportType === SportType.RUN
        ? detectRunPaceBenchmarkConflict({
            tpSpeedMps: validEffectiveTp,
            tpSource:
              pairs.effectiveDetails?.[UserFitnessMetricType.TP]?.source ??
              null,
            vo2max: validEffectiveVo2max,
            vo2maxSource:
              pairs.effectiveDetails?.[UserFitnessMetricType.VO2_MAX]?.source ??
              null,
            activePaceZoneBenchmark:
              profile?.paceZoneBenchmarkFallback?.fallbackBenchmark ??
              (profile?.paceZoneModel === 'FRIEL' ? 'TP' : 'VO2MAX'),
          })
        : null;

    return {
      sportType,
      timezone: profile?.timezone ?? null,
      asOf: (ctx.currentTurnStartedAt ?? new Date()).toISOString(),
      selectionPolicy: {
        effectiveSources: [MetricSource.MANUAL, MetricSource.AUTO],
        precedence: 'NEWEST_RECORDED_AT' as const,
        tieBreaker: MetricSource.MANUAL,
        estimatedBehavior:
          'ESTIMATED is advisory; when auto-update is off it never overrides MANUAL. When auto-update is enabled, newer valid estimates are written to AUTO and become effective only if dated later than MANUAL (same-timestamp ties favor MANUAL, and historical AUTO observations predating an initial manual baseline do not override it).',
      },
      items,
      ...(benchmarkConflict ? { benchmarkConflict } : {}),
    };
  }

  /**
   * metric.compare
   * 对比手动设定值与估算值的当前差异
   */
  async metricCompare(
    ctx: AiToolContext,
    input: {
      metric: string;
      sportType?: string;
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const spec = this.resolveCurrentMetricSpec(input?.metric);
    if (!spec || spec.category !== 'fitness') {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: `Unsupported compare metric: ${String(input?.metric ?? '').trim() || 'unknown'}`,
      });
    }

    const sportType =
      spec.fitnessType === UserFitnessMetricType.VO2_MAX
        ? SportType.UNKNOWN
        : this.normalizeSportType(input?.sportType);

    if (spec.requiresSportType && !sportType) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.query_condition_error') ??
          'Missing sport type',
      });
    }

    const autoUpdateSupported = ctx.userService.isAutoUpdateMetricSupported(
      spec.fitnessType,
    );
    const [
      manualMetric,
      estimatedMetric,
      automaticMetric,
      effectiveMetric,
      autoUpdateEnabled,
      unitSystem,
      preferredTimezone,
      defaultSwimPool,
    ] = await Promise.all([
      ctx.userService.getUserFitnessMetric(
        userId,
        spec.fitnessType,
        undefined,
        sportType,
        MetricSource.MANUAL,
      ),
      ctx.userService.getUserFitnessMetric(
        userId,
        spec.fitnessType,
        undefined,
        sportType,
        MetricSource.ESTIMATED,
      ),
      ctx.userService.getUserFitnessMetric(
        userId,
        spec.fitnessType,
        undefined,
        sportType,
        MetricSource.AUTO,
      ),
      ctx.userService.getEffectiveUserFitnessMetric(
        userId,
        spec.fitnessType,
        undefined,
        sportType,
      ),
      autoUpdateSupported
        ? ctx.userService.checkAutoUpdatePermission(userId, spec.fitnessType)
        : Promise.resolve(null),
      typeof ctx.userService?.getUnitSystem === 'function'
        ? ctx.userService.getUnitSystem(userId)
        : Promise.resolve<PaceUnitSystem>('METRIC'),
      ctx.currentTurnCalendar?.timezone
        ? Promise.resolve(ctx.currentTurnCalendar.timezone)
        : typeof ctx.userService?.getPreferredTimezone === 'function'
          ? ctx.userService.getPreferredTimezone(userId)
          : Promise.resolve('UTC'),
      sportType === SportType.SWIM &&
      typeof ctx.userService?.getDefaultSwimPool === 'function'
        ? ctx.userService.getDefaultSwimPool(userId).catch(() => null)
        : Promise.resolve(null),
    ]);
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ?? preferredTimezone ?? 'UTC';
    const swimPoolLengthUnit =
      defaultSwimPool?.poolLengthUnit === 'YARD' ||
      defaultSwimPool?.poolLengthUnit === 'METER'
        ? defaultSwimPool.poolLengthUnit
        : undefined;

    const manualValue =
      typeof manualMetric?.value === 'number'
        ? round(manualMetric.value, spec.decimals)
        : null;
    const estimatedValue =
      typeof estimatedMetric?.value === 'number'
        ? round(estimatedMetric.value, spec.decimals)
        : null;
    const automaticValue =
      typeof automaticMetric?.value === 'number'
        ? round(automaticMetric.value, spec.decimals)
        : null;
    const estimatedOnly = spec.sourceLocked === true && spec.source === 'auto';
    const effectiveValue = estimatedOnly
      ? estimatedValue
      : typeof effectiveMetric?.value === 'number'
        ? round(effectiveMetric.value, spec.decimals)
        : null;
    const isSpeedMetric =
      spec.fitnessType === UserFitnessMetricType.TP ||
      spec.fitnessType === UserFitnessMetricType.CS;
    const formatCompareDisplayPace = (value: number | null) =>
      isSpeedMetric &&
      value !== null &&
      value > 0 &&
      (sportType === SportType.RUN || sportType === SportType.SWIM) &&
      validateFitnessMetricCandidate({
        type: spec.fitnessType,
        value,
        sport: sportType,
      }).valid
        ? formatPaceFromSpeedMps(
            value,
            sportType,
            unitSystem,
            swimPoolLengthUnit,
          )
        : undefined;
    const effectiveDisplayPace = formatCompareDisplayPace(effectiveValue);

    const delta =
      manualValue !== null && estimatedValue !== null
        ? round(estimatedValue - manualValue, spec.decimals)
        : null;

    return {
      metric: spec.metric,
      compareKey: spec.compareKey,
      unit: spec.unit,
      sportType: sportType === SportType.UNKNOWN ? null : sportType,
      estimatedOnly,
      manualCurrent:
        manualValue !== null
          ? {
              value: manualValue,
              ...(formatCompareDisplayPace(manualValue)
                ? { displayPace: formatCompareDisplayPace(manualValue) }
                : {}),
              recordedAt: manualMetric?.recordedAt
                ? this.formatMetricCalendarDate(
                    manualMetric.recordedAt,
                    athleteTimezone,
                  )
                : null,
            }
          : null,
      estimatedCurrent:
        estimatedValue !== null
          ? {
              value: estimatedValue,
              ...(formatCompareDisplayPace(estimatedValue)
                ? { displayPace: formatCompareDisplayPace(estimatedValue) }
                : {}),
              recordedAt: estimatedMetric?.recordedAt
                ? this.formatMetricCalendarDate(
                    estimatedMetric.recordedAt,
                    athleteTimezone,
                  )
                : null,
            }
          : null,
      automaticCurrent:
        automaticValue !== null
          ? {
              value: automaticValue,
              ...(formatCompareDisplayPace(automaticValue)
                ? { displayPace: formatCompareDisplayPace(automaticValue) }
                : {}),
              recordedAt: automaticMetric?.recordedAt
                ? this.formatMetricCalendarDate(
                    automaticMetric.recordedAt,
                    athleteTimezone,
                  )
                : null,
            }
          : null,
      delta,
      deltaPct:
        delta !== null && manualValue !== null && manualValue !== 0
          ? round((delta / manualValue) * 100, 1)
          : null,
      effectiveCurrent: effectiveValue,
      ...(effectiveDisplayPace ? { displayPace: effectiveDisplayPace } : {}),
      effectiveSource: estimatedOnly
        ? estimatedValue !== null
          ? MetricSource.ESTIMATED
          : null
        : effectiveMetric?.source === MetricSource.MANUAL ||
            effectiveMetric?.source === MetricSource.AUTO
          ? effectiveMetric.source
          : null,
      effectiveRecordedAt: estimatedOnly
        ? estimatedMetric?.recordedAt
          ? this.formatMetricCalendarDate(
              estimatedMetric.recordedAt,
              athleteTimezone,
            )
          : null
        : effectiveMetric?.recordedAt
          ? this.formatMetricCalendarDate(
              effectiveMetric.recordedAt,
              athleteTimezone,
            )
          : null,
      autoUpdate: {
        supported: autoUpdateSupported,
        enabled: autoUpdateEnabled,
        behavior: autoUpdateSupported
          ? 'When auto-update is off, estimates stay advisory and never override MANUAL. When enabled, a valid estimate is copied to AUTO and becomes effective only when dated later than MANUAL; MANUAL wins same-timestamp ties and historical observations older than an initial manual baseline do not overwrite it.'
          : 'This metric does not support automatic updates.',
      },
    };
  }

  /**
   * activity.byHashId
   * 获取“已处理”的活动摘要（包含分区、负荷、关键指标等），供模型回答时引用
   */
  async activityByHashId(
    ctx: AiToolContext,
    input: { hashId: string },
  ): Promise<UnifiedActivityAnalysisInput> {
    const activityHashId = String(input?.hashId ?? '').trim();
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    if (!activityHashId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: ctx.i18n.t('common.error.missing_activity_id'),
      });
    }

    // 统一走 ActivityService，复用权限与 include 约定，避免 AI 模块散落 Prisma 查询细节
    const activity = await this.activityQuery.getActivityByHashIdForAi(
      activityHashId,
      userId,
    );

    const profile = await ctx.userService.getComposedUserProfile(
      userId,
      activity.sportType,
    );

    const { activitySeries } = ctx;
    return buildUnifiedActivityAnalysisInput(
      activity as ActivityForCoachUnifiedInput,
      userId,
      profile,
      ctx.pmc,
      activitySeries
        ? () => activitySeries.readCadenceStats(activity.id)
        : undefined,
    );
  }

  /**
   * profile.zones
   * 获取用户画像中的“区间/阈值基础信息”（时区、心率区间模型、阈值与体重等）
   */
  async zonesProfile(ctx: AiToolContext, input: { sportType?: string } = {}) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    const sportType = Object.values(SportType).includes(
      input.sportType as SportType,
    )
      ? (input.sportType as SportType)
      : SportType.RUN;
    const [profile, unitSystem, rawDefaultSwimPool] = await Promise.all([
      ctx.userService.getComposedUserProfile(userId, sportType),
      typeof ctx.userService?.getUnitSystem === 'function'
        ? ctx.userService.getUnitSystem(userId)
        : Promise.resolve<PaceUnitSystem>('METRIC'),
      sportType === SportType.SWIM &&
      typeof ctx.userService?.getDefaultSwimPool === 'function'
        ? ctx.userService.getDefaultSwimPool(userId)
        : Promise.resolve(null),
    ]);
    const swimPoolLengthUnit =
      sportType === SportType.SWIM
        ? (rawDefaultSwimPool?.poolLengthUnit ??
          resolveUserDefaultSwimPool({ unitSystem }).poolLengthUnit)
        : undefined;
    const zoneStatus = await this.getResolvedZoneStatus(
      ctx,
      userId,
      sportType,
      profile,
    );
    const tpDisplayPace =
      typeof profile?.tp === 'number' && profile.tp > 0
        ? (formatPaceFromSpeedMps(
            profile.tp,
            sportType,
            unitSystem,
            swimPoolLengthUnit,
          ) ?? null)
        : null;
    const csDisplayPace =
      typeof profile?.cs === 'number' && profile.cs > 0
        ? (formatPaceFromSpeedMps(
            profile.cs,
            sportType,
            unitSystem,
            swimPoolLengthUnit,
          ) ?? null)
        : null;
    return {
      sportType,
      timezone: profile?.timezone ?? null,
      unitSystem,
      heartRateZoneModel:
        zoneStatus.heartRate.source === 'custom'
          ? 'CUSTOM'
          : (profile?.heartRateZoneModel ?? DEFAULT_ZONE_MODELS.heartRate),
      paceZoneModel:
        zoneStatus.pace.source === 'custom'
          ? 'CUSTOM'
          : (profile?.paceZoneModel ?? DEFAULT_ZONE_MODELS.pace),
      powerZoneModel:
        zoneStatus.power.source === 'custom'
          ? 'CUSTOM'
          : (profile?.powerZoneModel ?? DEFAULT_ZONE_MODELS.power),
      maxHeartRate: profile?.maxHeartRate ?? null,
      restingHeartRate: profile?.restingHeartRate ?? null,
      lthr: profile?.lthr ?? null,
      ftp: profile?.ftp ?? null,
      cp: profile?.cp ?? null,
      vo2max: profile?.vo2max ?? null,
      tp: profile?.tp ?? null,
      tpDisplayPace,
      cs: profile?.cs ?? null,
      csDisplayPace,
      weight: profile?.weight ?? null,
      zoneAvailability: {
        hasHeartRateZones: zoneStatus.heartRate.configured,
        hasPaceZones: zoneStatus.pace.configured,
        hasPowerZones: zoneStatus.power.configured,
      },
      zoneStatus,
      basisLookup:
        'Use profile.zone_ranges with this sportType for actual boundaries, benchmark value/source and auto-update state. Never infer a model from zone count.',
    };
  }

  async zoneRangesProfile(
    ctx: AiToolContext,
    input: { sportType?: string; override?: ZoneOverrideInput },
  ): Promise<{
    sportType: string;
    isOverridePreview?: boolean;
    anchors?: {
      pace: ResolvedZoneAnchorEnvelopeItem | null;
      heartRate: ResolvedZoneAnchorEnvelopeItem | null;
      power: ResolvedZoneAnchorEnvelopeItem | null;
    };
    hypotheticalPreviews?: HypotheticalZonePreview[];
    pace: {
      basis?: CoachZoneBasis;
      configured: boolean;
      benchmark?: string | null;
      benchmarkConflict?: RunPaceBenchmarkConflict;
      paceSemantics: typeof PACE_ZONE_SEMANTICS;
      preferredUnitSystem: PaceUnitSystem;
      swimPoolLengthUnit?: 'METER' | 'YARD';
      conversionRule: typeof PACE_ZONE_CONVERSION_RULE;
      zones: PaceZoneItem[];
    };
    heartRate: {
      basis?: CoachZoneBasis;
      configured: boolean;
      benchmark?: string | null;
      zones: Array<{
        order: number;
        name?: string;
        min?: number;
        max?: number;
        color?: string;
        displayRange?: string;
        percentRange?: string;
        formulaNote?: string;
      }>;
    };
    power: {
      basis?: CoachZoneBasis;
      configured: boolean;
      benchmark?: string | null;
      zones: Array<{
        order: number;
        name?: string;
        min?: number;
        max?: number;
        color?: string;
        displayRange?: string;
        percentRange?: string;
        formulaNote?: string;
      }>;
    };
    priority: ZonePriority;
    availablePriority: ZoneFocusMetric[];
    recommendedMetric?: ZoneFocusMetric | null;
    unitHints: {
      pace: 'sec_per_meter';
      heartRate: 'bpm';
      power: 'watt';
    };
  }> {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    const sportType =
      this.normalizeSportType(input?.sportType) ?? SportType.RUN;

    let validatedOverride: ReturnType<typeof validateZoneOverrideInput> | null =
      null;
    if (input?.override !== undefined) {
      validatedOverride = validateZoneOverrideInput(sportType, input.override);
      if (validatedOverride.ok === false) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: validatedOverride.error,
        });
      }
    }

    const asOf = ctx.currentTurnStartedAt ?? new Date();
    const canUseSsotPrisma = canReadEffectiveZoneInputs(ctx.prisma);

    const [profile, metricSnapshot, unitSystem, rawDefaultSwimPool] =
      await Promise.all([
        typeof ctx.userService?.getComposedUserProfile === 'function'
          ? ctx.userService.getComposedUserProfile(userId, sportType)
          : Promise.resolve(null),
        typeof ctx.userService?.getFitnessMetricPairs === 'function'
          ? this.metricCurrent(ctx, {
              sportType,
              metrics: [
                'ftp',
                'cp',
                'tp',
                'cs',
                'vo2Max',
                'lthr',
                'maxHr',
                'restingHr',
              ],
            })
          : Promise.resolve({ items: [] as Array<Record<string, unknown>> }),
        typeof ctx.userService?.getUnitSystem === 'function'
          ? ctx.userService.getUnitSystem(userId)
          : Promise.resolve<PaceUnitSystem>('METRIC'),
        sportType === SportType.SWIM &&
        typeof ctx.userService?.getDefaultSwimPool === 'function'
          ? ctx.userService.getDefaultSwimPool(userId)
          : Promise.resolve(null),
      ]);

    const swimPoolLengthUnit: 'METER' | 'YARD' | undefined =
      sportType === SportType.SWIM
        ? (rawDefaultSwimPool?.poolLengthUnit ??
          resolveUserDefaultSwimPool({ unitSystem }).poolLengthUnit)
        : undefined;

    const formatNumericDisplay = (
      min: number | undefined,
      max: number | undefined,
      unit: 'bpm' | 'W',
    ): string | undefined => {
      const minText =
        typeof min === 'number' && Number.isFinite(min)
          ? String(Math.round(min))
          : null;
      const maxText =
        typeof max === 'number' && Number.isFinite(max)
          ? String(Math.round(max))
          : null;
      if (minText && maxText) return `${minText}–${maxText} ${unit}`;
      if (minText) return `≥ ${minText} ${unit}`;
      if (maxText) return `≤ ${maxText} ${unit}`;
      return undefined;
    };

    if (canUseSsotPrisma || validatedOverride) {
      let preloadedProfile: PreloadedZoneProfile | undefined;
      if (!canUseSsotPrisma) {
        const syntheticMetrics: NonNullable<
          PreloadedZoneProfile['fitnessMetrics']
        > = [];
        const addSynthetic = (
          type: UserFitnessMetricType,
          metricSport: SportType,
          val: number | null | undefined,
        ) => {
          if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
            syntheticMetrics.push({
              sport: metricSport,
              type,
              source: MetricSource.MANUAL,
              value: val,
              value2: null,
              recordedAt: asOf,
              createdAt: asOf,
            });
          }
        };
        addSynthetic(UserFitnessMetricType.FTP, sportType, profile?.ftp);
        addSynthetic(UserFitnessMetricType.CP, sportType, profile?.cp);
        addSynthetic(UserFitnessMetricType.TP, sportType, profile?.tp);
        addSynthetic(UserFitnessMetricType.CS, sportType, profile?.cs);
        addSynthetic(
          UserFitnessMetricType.VO2_MAX,
          SportType.UNKNOWN,
          profile?.vo2max,
        );
        addSynthetic(UserFitnessMetricType.LTHR, sportType, profile?.lthr);
        addSynthetic(
          UserFitnessMetricType.MAX_HR,
          SportType.UNKNOWN,
          profile?.maxHeartRate,
        );
        addSynthetic(
          UserFitnessMetricType.RESTING_HR,
          SportType.UNKNOWN,
          profile?.restingHeartRate,
        );
        preloadedProfile = {
          base: {
            heartRateZoneModel: profile?.heartRateZoneModel ?? null,
            paceZoneModel: profile?.paceZoneModel ?? null,
            powerZoneModel: profile?.powerZoneModel ?? null,
          },
          fitnessMetrics: syntheticMetrics,
          savedSettings: [],
          unitSystem,
          swimPoolLengthUnit,
        };
      }

      const envelope = await resolveZonesWithAnchorEnvelope(
        (ctx.prisma ?? {}) as never,
        userId,
        sportType,
        {
          asOf,
          preloadedProfile,
          override: validatedOverride?.ok
            ? validatedOverride.override
            : undefined,
        },
      );

      const resolvedUnitSystem = envelope.unitSystem;
      const resolvedSwimPoolUnit =
        envelope.swimPoolLengthUnit ?? swimPoolLengthUnit;

      const toUserSettingFromGroup = (
        group: ResolvedZoneGroup | undefined,
      ): UserZoneSetting | null => {
        if (!group) return null;
        return {
          benchmark: group.benchmark ?? undefined,
          model: group.model ?? undefined,
          configurationSource:
            group.source === 'explicit' ? 'saved' : 'generated',
          zones: group.zones.map((z) => ({
            order: z.order,
            name: z.name ?? undefined,
            min: z.min ?? undefined,
            max: z.max ?? undefined,
          })),
        };
      };

      const paceGroup = envelope.groups.find(
        (g) => g.zoneType === ZoneType.PACE,
      );
      const hrGroup = envelope.groups.find(
        (g) => g.zoneType === ZoneType.HEART_RATE,
      );
      const powerGroup = envelope.groups.find(
        (g) => g.zoneType === ZoneType.POWER,
      );

      const effectiveBasisProfile = {
        ...(profile ?? {}),
        ...(validatedOverride?.ok && validatedOverride.override.ftpWatts != null
          ? { ftp: validatedOverride.override.ftpWatts }
          : {}),
        ...(validatedOverride?.ok && validatedOverride.override.cpWatts != null
          ? { cp: validatedOverride.override.cpWatts }
          : {}),
        ...(validatedOverride?.ok && validatedOverride.override.maxHrBpm != null
          ? { maxHeartRate: validatedOverride.override.maxHrBpm }
          : {}),
        ...(validatedOverride?.ok &&
        validatedOverride.override.restingHrBpm != null
          ? { restingHeartRate: validatedOverride.override.restingHrBpm }
          : {}),
        ...(validatedOverride?.ok && validatedOverride.override.lthrBpm != null
          ? { lthr: validatedOverride.override.lthrBpm }
          : {}),
        ...(validatedOverride?.ok &&
        validatedOverride.override.vo2maxMlKgMin != null
          ? { vo2max: validatedOverride.override.vo2maxMlKgMin }
          : {}),
        ...(validatedOverride?.ok &&
        validatedOverride.override.thresholdSpeedMps != null
          ? paceGroup?.benchmark === ZoneBase.CS
            ? { cs: validatedOverride.override.thresholdSpeedMps }
            : { tp: validatedOverride.override.thresholdSpeedMps }
          : {}),
      };

      const anchorByZoneType = new Map<
        ZoneType,
        ResolvedZoneAnchorEnvelopeItem | null
      >([
        [ZoneType.PACE, envelope.pace],
        [ZoneType.HEART_RATE, envelope.heartRate],
        [ZoneType.POWER, envelope.power],
      ]);

      const buildBasis = (group: ResolvedZoneGroup | undefined) => {
        const setting = toUserSettingFromGroup(group);
        const baseBasis = describeCoachZoneBasis(
          setting,
          effectiveBasisProfile,
          metricSnapshot.items as Array<{
            metric: string;
            effectiveCurrent?: number | null;
            effectiveSource?: string | null;
            effectiveRecordedAt?: string | null;
            autoUpdateEnabled?: boolean | null;
          }>,
        );
        if (!group) return baseBasis;
        const anchorItem = anchorByZoneType.get(group.zoneType);
        return {
          ...baseBasis,
          benchmarkValue: group.benchmarkValue ?? baseBasis.benchmarkValue,
          benchmarkUnit: group.benchmarkUnit ?? baseBasis.benchmarkUnit,
          benchmarkSource:
            anchorItem?.benchmarkSource ??
            group.benchmarkSource ??
            baseBasis.benchmarkSource,
        };
      };

      const paceZones: PaceZoneItem[] = (paceGroup?.zones ?? []).map((z) => {
        const formula = paceGroup
          ? describeZoneLevelFormula(paceGroup, z.order)
          : {};
        return {
          ...enrichPaceZoneItem(
            {
              order: z.order,
              name: z.name ?? undefined,
              min: z.min ?? undefined,
              max: z.max ?? undefined,
            },
            {
              sportType,
              unitSystem: resolvedUnitSystem,
              swimPoolLengthUnit: resolvedSwimPoolUnit,
            },
          ),
          ...(formula.percentRange
            ? { percentRange: formula.percentRange }
            : {}),
          ...(formula.formulaNote ? { formulaNote: formula.formulaNote } : {}),
        };
      });

      const mapNumericZones = (
        group: ResolvedZoneGroup | undefined,
        unit: 'bpm' | 'W',
      ) =>
        (group?.zones ?? []).map((z) => {
          const min = z.min ?? undefined;
          const max = z.max ?? undefined;
          const displayRange = formatNumericDisplay(min, max, unit);
          const formula = group ? describeZoneLevelFormula(group, z.order) : {};
          return {
            order: z.order,
            name: z.name ?? undefined,
            min,
            max,
            ...(displayRange ? { displayRange } : {}),
            ...(formula.percentRange
              ? { percentRange: formula.percentRange }
              : {}),
            ...(formula.formulaNote
              ? { formulaNote: formula.formulaNote }
              : {}),
          };
        });

      const tpSnapshotItem = metricSnapshot.items.find(
        (item) => item?.metric === 'tp',
      );
      const vo2maxSnapshotItem = metricSnapshot.items.find(
        (item) => item?.metric === 'vo2Max',
      );
      const paceBenchmarkConflict =
        !validatedOverride && sportType === SportType.RUN
          ? detectRunPaceBenchmarkConflict({
              tpSpeedMps:
                tpSnapshotItem && 'effectiveCurrent' in tpSnapshotItem
                  ? (tpSnapshotItem.effectiveCurrent as number | null)
                  : null,
              tpSource:
                tpSnapshotItem && 'effectiveSource' in tpSnapshotItem
                  ? (tpSnapshotItem.effectiveSource as string | null)
                  : null,
              vo2max:
                vo2maxSnapshotItem && 'effectiveCurrent' in vo2maxSnapshotItem
                  ? (vo2maxSnapshotItem.effectiveCurrent as number | null)
                  : null,
              vo2maxSource:
                vo2maxSnapshotItem && 'effectiveSource' in vo2maxSnapshotItem
                  ? (vo2maxSnapshotItem.effectiveSource as string | null)
                  : null,
              activePaceZoneBenchmark: paceGroup?.benchmark ?? null,
            })
          : null;

      const normalized = {
        pace: {
          configured: paceZones.length > 0,
          basis: buildBasis(paceGroup),
          benchmark: paceGroup?.benchmark ?? undefined,
          ...(paceBenchmarkConflict
            ? { benchmarkConflict: paceBenchmarkConflict }
            : {}),
          ...(!validatedOverride && profile?.paceZoneBenchmarkFallback
            ? {
                staleReferenceOnly: true as const,
                vo2maxReferenceOnly: {
                  value: round(
                    profile.paceZoneBenchmarkFallback.excludedVo2max,
                    2,
                  ),
                  recordedAt:
                    profile.paceZoneBenchmarkFallback.excludedRecordedAt,
                  code: profile.paceZoneBenchmarkFallback.code,
                  fallbackBenchmark:
                    profile.paceZoneBenchmarkFallback.fallbackBenchmark,
                },
              }
            : {}),
          paceSemantics: PACE_ZONE_SEMANTICS,
          preferredUnitSystem: resolvedUnitSystem,
          ...(resolvedSwimPoolUnit
            ? { swimPoolLengthUnit: resolvedSwimPoolUnit }
            : {}),
          conversionRule: PACE_ZONE_CONVERSION_RULE,
          zones: paceZones,
        },
        heartRate: {
          configured: (hrGroup?.zones.length ?? 0) > 0,
          basis: buildBasis(hrGroup),
          benchmark: hrGroup?.benchmark ?? undefined,
          zones: mapNumericZones(hrGroup, 'bpm'),
        },
        power: {
          configured: (powerGroup?.zones.length ?? 0) > 0,
          basis: buildBasis(powerGroup),
          benchmark: powerGroup?.benchmark ?? undefined,
          zones: mapNumericZones(powerGroup, 'W'),
        },
      };

      const priority = this.getZonePriorityForSport(sportType);
      const availablePriority = priority.filter(
        (metric) => normalized[metric].configured,
      );

      return {
        sportType,
        ...(validatedOverride ? { isOverridePreview: true } : {}),
        anchors: {
          pace: envelope.pace,
          heartRate: envelope.heartRate,
          power: envelope.power,
        },
        ...(envelope.hypotheticalPreviews
          ? { hypotheticalPreviews: envelope.hypotheticalPreviews }
          : {}),
        ...normalized,
        priority,
        availablePriority,
        recommendedMetric: availablePriority[0] ?? null,
        unitHints: {
          pace: 'sec_per_meter',
          heartRate: 'bpm',
          power: 'watt',
        },
      };
    }

    const [pace, heartRate, power] = await Promise.all([
      ctx.userService.getPaceZoneSettingResolved(userId, sportType, {
        vo2max: profile?.vo2max,
        tp: profile?.tp,
        cs: profile?.cs,
        paceZoneModel: profile?.paceZoneModel,
        paceZoneBenchmarkFallback: profile?.paceZoneBenchmarkFallback,
      }),
      ctx.userService.getHeartRateZoneSetting(userId, sportType, {
        maxHeartRate: profile?.maxHeartRate,
        restingHeartRate: profile?.restingHeartRate,
        lthr: profile?.lthr,
        heartRateZoneModel: profile?.heartRateZoneModel,
      }),
      ctx.userService.getPowerZoneSettingResolved(userId, sportType, {
        FTP: profile?.ftp,
        CP: profile?.cp,
        powerZoneModel: profile?.powerZoneModel,
      }),
    ]);

    const normalize = (
      setting?: UserZoneSetting | null,
      numericUnit?: 'bpm' | 'W',
    ) => {
      const zones = Array.isArray(setting?.zones)
        ? setting!.zones.map((z, idx) => {
            const min =
              z?.min != null && Number.isFinite(Number(z.min))
                ? Number(z.min)
                : undefined;
            const max =
              z?.max != null && Number.isFinite(Number(z.max))
                ? Number(z.max)
                : undefined;
            const displayRange = numericUnit
              ? formatNumericDisplay(min, max, numericUnit)
              : undefined;
            return {
              order:
                Number.isFinite(z?.order) && Number(z.order) > 0
                  ? Number(z.order)
                  : idx + 1,
              name: z?.name != null ? String(z.name) : undefined,
              min,
              max,
              color: z?.color != null ? String(z.color) : undefined,
              ...(displayRange ? { displayRange } : {}),
            };
          })
        : [];
      return {
        configured: zones.length > 0,
        basis: describeCoachZoneBasis(
          setting,
          profile ?? {},
          metricSnapshot.items as Array<{
            metric: string;
            effectiveCurrent?: number | null;
            effectiveSource?: string | null;
            effectiveRecordedAt?: string | null;
            autoUpdateEnabled?: boolean | null;
          }>,
        ),
        benchmark:
          setting?.benchmark != null ? String(setting.benchmark) : undefined,
        zones,
      };
    };

    const normalizedPaceBase = normalize(pace);
    const tpSnapshotItem = metricSnapshot.items.find(
      (item) => item?.metric === 'tp',
    );
    const vo2maxSnapshotItem = metricSnapshot.items.find(
      (item) => item?.metric === 'vo2Max',
    );
    const paceBenchmarkConflict =
      sportType === SportType.RUN
        ? detectRunPaceBenchmarkConflict({
            tpSpeedMps:
              tpSnapshotItem && 'effectiveCurrent' in tpSnapshotItem
                ? (tpSnapshotItem.effectiveCurrent as number | null)
                : null,
            tpSource:
              tpSnapshotItem && 'effectiveSource' in tpSnapshotItem
                ? (tpSnapshotItem.effectiveSource as string | null)
                : null,
            vo2max:
              vo2maxSnapshotItem && 'effectiveCurrent' in vo2maxSnapshotItem
                ? (vo2maxSnapshotItem.effectiveCurrent as number | null)
                : null,
            vo2maxSource:
              vo2maxSnapshotItem && 'effectiveSource' in vo2maxSnapshotItem
                ? (vo2maxSnapshotItem.effectiveSource as string | null)
                : null,
            activePaceZoneBenchmark: normalizedPaceBase.benchmark ?? null,
          })
        : null;
    const normalized = {
      pace: {
        ...normalizedPaceBase,
        ...(paceBenchmarkConflict
          ? { benchmarkConflict: paceBenchmarkConflict }
          : {}),
        ...(profile?.paceZoneBenchmarkFallback
          ? {
              staleReferenceOnly: true as const,
              vo2maxReferenceOnly: {
                value: round(
                  profile.paceZoneBenchmarkFallback.excludedVo2max,
                  2,
                ),
                recordedAt:
                  profile.paceZoneBenchmarkFallback.excludedRecordedAt,
                code: profile.paceZoneBenchmarkFallback.code,
                fallbackBenchmark:
                  profile.paceZoneBenchmarkFallback.fallbackBenchmark,
              },
            }
          : {}),
        paceSemantics: PACE_ZONE_SEMANTICS,
        preferredUnitSystem: unitSystem,
        ...(swimPoolLengthUnit ? { swimPoolLengthUnit } : {}),
        conversionRule: PACE_ZONE_CONVERSION_RULE,
        zones: normalizedPaceBase.zones.map((zone) =>
          enrichPaceZoneItem(zone, {
            sportType,
            unitSystem,
            swimPoolLengthUnit,
          }),
        ),
      },
      heartRate: normalize(heartRate, 'bpm'),
      power: normalize(power, 'W'),
    };
    const priority = this.getZonePriorityForSport(sportType);
    const availablePriority = priority.filter(
      (metric) => normalized[metric].configured,
    );

    return {
      sportType,
      ...normalized,
      priority,
      availablePriority,
      recommendedMetric: availablePriority[0] ?? null,
      unitHints: {
        pace: 'sec_per_meter',
        heartRate: 'bpm',
        power: 'watt',
      },
    };
  }

  /**
   * workout.intensity_strategy
   * Give the model the evidence it needs to choose zone vs fixed targets and
   * pace vs HR vs power for generated workout DSL.
   */
  async workoutIntensityStrategy(
    ctx: AiToolContext,
    input: {
      sportType?: string;
      workoutGoal?: string;
      asOf?: string;
      weeks?: number;
    },
  ): Promise<WorkoutIntensityStrategyOutput> {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const sportType =
      this.normalizeSportType(input?.sportType) ?? SportType.RUN;
    const workoutGoal = this.normalizeWorkoutIntensityGoal(input?.workoutGoal);
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (typeof ctx.userService?.getPreferredTimezone === 'function'
        ? await ctx.userService.getPreferredTimezone(userId)
        : null) ??
      'UTC';
    const anchorYmd =
      input?.asOf ??
      ctx.currentTurnCalendar?.date ??
      dayjs(ctx.currentTurnStartedAt).tz(athleteTimezone).format('YYYY-MM-DD');
    const anchor = dayjs.tz(anchorYmd, athleteTimezone).startOf('day');
    if (!anchor.isValid() || (input?.asOf && !isCalendarDate(input.asOf))) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const weeks = Math.max(
      2,
      Math.min(12, Math.floor(Number(input?.weeks ?? 8) || 8)),
    );
    const rangeStart = anchor.subtract(weeks, 'week').startOf('day');
    const rangeEnd = anchor.endOf('day');
    const strategySportFilter = buildAiSportTypePrismaFilter(sportType);

    const [profile, zoneRanges, activities, unitSystem, rawDefaultSwimPool] =
      await Promise.all([
        ctx.userService.getComposedUserProfile(userId, sportType),
        this.zoneRangesProfile(ctx, { sportType }),
        this.activities(ctx).findMany({
          where: readyActivityWhere({
            userId,
            ...(strategySportFilter ? { AND: [strategySportFilter] } : {}),
            startTime: {
              gte: rangeStart.toDate(),
              lte: rangeEnd.toDate(),
            },
          }),
          orderBy: { startTime: 'desc' },
          select: {
            startTime: true,
            timerTime: true,
            elapsedTime: true,
            distance: true,
            avgSpeed: true,
            avgHeartRate: true,
            maxHeartRate: true,
            minHeartRate: true,
            avgPower: true,
            maxPower: true,
            minPower: true,
            work: true,
            NGP: true,
            xPace: true,
            xGap: true,
          },
        }),
        typeof ctx.userService?.getUnitSystem === 'function'
          ? ctx.userService.getUnitSystem(userId)
          : Promise.resolve<'METRIC' | 'IMPERIAL'>('METRIC'),
        typeof ctx.userService?.getDefaultSwimPool === 'function'
          ? ctx.userService.getDefaultSwimPool(userId)
          : Promise.resolve(null),
      ]);

    const defaultSwimPool =
      rawDefaultSwimPool ?? resolveUserDefaultSwimPool({ unitSystem });

    const preferredPaceUnit: WorkoutIntensityStrategyOutput['preferredPaceUnit'] =
      sportType === SportType.SWIM
        ? defaultSwimPool.poolLengthUnit === 'YARD'
          ? 'sec/100yd'
          : 'sec/100m'
        : sportType === SportType.CYCLING
          ? unitSystem === 'IMPERIAL'
            ? 'mph'
            : 'km/h'
          : unitSystem === 'IMPERIAL'
            ? 'sec/mi'
            : 'sec/km';

    const dirtyPaceZones =
      zoneRanges.pace.configured &&
      !isResolvedPaceZonesPhysiologicallyValid(
        zoneRanges.pace.zones,
        sportType,
      );
    if (dirtyPaceZones) {
      zoneRanges.pace = {
        ...zoneRanges.pace,
        configured: false,
        zones: [],
      };
    }

    // Detect cross-metric drift or staleness when RUN pace zones rely on
    // VO2MAX (Daniels) while current TP/CS or recent observed running pace
    // disagrees significantly (e.g. legacy VO2_MAX=65.63 vs TP=6:15/km).
    let vo2maxBenchmarkMismatchCaution: string | null = null;
    let staleVo2maxCaution: string | null = null;
    if (sportType === SportType.RUN && profile?.paceZoneBenchmarkFallback) {
      const fb = profile.paceZoneBenchmarkFallback;
      const recordedDate = fb.excludedRecordedAt.slice(0, 10);
      const fallbackLabel = fb.fallbackBenchmark ?? 'recent pace/heart-rate';
      if (fb.code === 'CONTRADICTORY_AUTO_VO2MAX') {
        vo2maxBenchmarkMismatchCaution = `BENCHMARK_MISMATCH: Legacy AUTO VO2MAX (${round(fb.excludedVo2max, 1)}, ${recordedDate}) contradicted newer running thresholds and was automatically excluded; pace zones now use ${fallbackLabel}. Gently suggest the athlete verify VO2max/HR settings if needed.`;
      } else {
        staleVo2maxCaution = `STALE_VO2MAX: Legacy AUTO VO2MAX (${round(fb.excludedVo2max, 1)}, ${recordedDate}) expired beyond the active VO2max window and was automatically excluded; pace zones fell back to ${fallbackLabel}.`;
      }
    }
    const paceBenchmark = String(
      zoneRanges.pace.benchmark ?? zoneRanges.pace.basis?.benchmarkMetric ?? '',
    ).toUpperCase();
    if (
      sportType === SportType.RUN &&
      zoneRanges.pace.configured &&
      paceBenchmark === 'VO2MAX' &&
      typeof profile?.vo2max === 'number' &&
      profile.vo2max > 0
    ) {
      const vVo2Mps = vVo2MaxFromVDOT(profile.vo2max) / 60;
      const danielsTPaceSecPerKm = vVo2Mps > 0 ? 1000 / (vVo2Mps * 0.9) : null;
      const danielsZ1SlowSecPerKm =
        vVo2Mps > 0 ? 1000 / (vVo2Mps * 0.59) : null;
      const hasTp = typeof profile.tp === 'number' && profile.tp > 0;
      const hasCs = typeof profile.cs === 'number' && profile.cs > 0;
      const anchorSpeedMps = hasTp ? profile.tp! : hasCs ? profile.cs! : null;
      const anchorLabel = hasTp ? 'TP' : hasCs ? 'CS' : null;
      const anchorPaceSecPerKm = anchorSpeedMps ? 1000 / anchorSpeedMps : null;
      const tpDeviation =
        danielsTPaceSecPerKm && anchorPaceSecPerKm
          ? Math.abs(anchorPaceSecPerKm - danielsTPaceSecPerKm) /
            Math.min(anchorPaceSecPerKm, danielsTPaceSecPerKm)
          : null;

      const observedSpeeds = activities
        .map((a) => (typeof a.avgSpeed === 'number' ? a.avgSpeed : null))
        .filter((v): v is number => v !== null && v > 0)
        .sort((a, b) => a - b);
      const observedMedianPaceSecPerKm = observedSpeeds.length
        ? 1000 / observedSpeeds[Math.floor(observedSpeeds.length / 2)]
        : null;
      const observedSlowerThanZ1Ratio =
        danielsZ1SlowSecPerKm && observedMedianPaceSecPerKm
          ? (observedMedianPaceSecPerKm - danielsZ1SlowSecPerKm) /
            danielsZ1SlowSecPerKm
          : null;

      let vo2RecordedAt: Date | null = zoneRanges.pace.basis
        ?.effectiveRecordedAt
        ? new Date(zoneRanges.pace.basis.effectiveRecordedAt)
        : null;
      if (vo2RecordedAt && Number.isNaN(vo2RecordedAt.getTime())) {
        vo2RecordedAt = null;
      }
      let anchorRecordedAt: Date | null = null;
      if (
        typeof ctx.userService?.getEffectiveUserFitnessMetric === 'function'
      ) {
        const [vo2Metric, anchorMetric] = await Promise.all([
          !vo2RecordedAt
            ? ctx.userService
                .getEffectiveUserFitnessMetric(
                  userId,
                  UserFitnessMetricType.VO2_MAX,
                  undefined,
                  SportType.UNKNOWN,
                )
                .catch(() => null)
            : Promise.resolve(null),
          anchorLabel
            ? ctx.userService
                .getEffectiveUserFitnessMetric(
                  userId,
                  anchorLabel === 'TP'
                    ? UserFitnessMetricType.TP
                    : UserFitnessMetricType.CS,
                  undefined,
                  SportType.RUN,
                )
                .catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!vo2RecordedAt && vo2Metric?.recordedAt) {
          vo2RecordedAt = new Date(vo2Metric.recordedAt);
        }
        if (anchorMetric?.recordedAt) {
          anchorRecordedAt = new Date(anchorMetric.recordedAt);
        }
      }
      const refDate = anchorRecordedAt ?? anchor.toDate();
      const vo2AgeGapDays =
        vo2RecordedAt && !Number.isNaN(vo2RecordedAt.getTime())
          ? Math.floor(
              (refDate.getTime() - vo2RecordedAt.getTime()) /
                (24 * 60 * 60 * 1000),
            )
          : null;

      const significantTpDrift = tpDeviation != null && tpDeviation > 0.25;
      const significantObservedDrift =
        observedSlowerThanZ1Ratio != null && observedSlowerThanZ1Ratio > 0.25;
      const isStaleAndDivergent =
        vo2AgeGapDays != null &&
        vo2AgeGapDays > 365 &&
        ((tpDeviation != null && tpDeviation > 0.15) ||
          (observedSlowerThanZ1Ratio != null &&
            observedSlowerThanZ1Ratio > 0.15));

      if (significantTpDrift || significantObservedDrift) {
        const formatRunPaceSec = (secPerKm: number | null) =>
          secPerKm && secPerKm > 0
            ? (formatPaceFromBaseSeconds(
                secPerKm,
                1000,
                SportType.RUN,
                unitSystem,
              ) ?? `${formatPaceSeconds(secPerKm)}/km`)
            : 'unknown';
        const impliedStr = formatRunPaceSec(danielsTPaceSecPerKm);
        const refStr =
          significantTpDrift && anchorPaceSecPerKm && anchorLabel
            ? `${anchorLabel} ${formatRunPaceSec(anchorPaceSecPerKm)} (${Math.round(tpDeviation! * 100)}% gap)`
            : observedMedianPaceSecPerKm
              ? `recent observed median pace ${formatRunPaceSec(observedMedianPaceSecPerKm)}`
              : 'recent pace evidence';
        vo2maxBenchmarkMismatchCaution = `BENCHMARK_MISMATCH: VO2MAX (${round(profile.vo2max, 1)}) implies a Daniels threshold pace of ${impliedStr}, which conflicts with ${refStr}. VO2MAX pace zones were excluded; prescribe targets from ${anchorLabel ?? 'recent observed pace'} or heart rate instead, and suggest reviewing VO2max or switching the pace zone benchmark.`;
      }
      if (isStaleAndDivergent) {
        staleVo2maxCaution = `STALE_VO2MAX: Effective VO2MAX (${round(profile.vo2max, 1)}) is ${vo2AgeGapDays} days older than newer running benchmarks and diverges from current pace; do not use VO2MAX pace zones until the athlete updates VO2max or switches to TP/CS pace zones.`;
      }
      if (vo2maxBenchmarkMismatchCaution || staleVo2maxCaution) {
        zoneRanges.pace = {
          ...zoneRanges.pace,
          configured: false,
          zones: [],
        };
      }
    }
    const vo2maxPaceExcluded = Boolean(
      vo2maxBenchmarkMismatchCaution || staleVo2maxCaution,
    );

    const coverageTimezone =
      ctx.currentTurnCalendar?.timezone ?? profile?.timezone ?? 'UTC';
    const coverage = {
      pace: this.getWorkoutIntensityCoverage(
        activities,
        'pace',
        coverageTimezone,
      ),
      heartRate: this.getWorkoutIntensityCoverage(
        activities,
        'heartRate',
        coverageTimezone,
      ),
      power: this.getWorkoutIntensityCoverage(
        activities,
        'power',
        coverageTimezone,
      ),
    };
    const priority = this.getZonePriorityForSport(sportType);
    const zoneHintsByGoal = this.getZoneHintsByGoal(workoutGoal);
    const zoneHintPool = [
      ...zoneHintsByGoal.easy,
      ...zoneHintsByGoal.moderate,
      ...zoneHintsByGoal.hard,
    ].filter((item, index, arr) => arr.indexOf(item) === index);

    const paceDisplayUnitSystem: PaceUnitSystem =
      sportType === SportType.SWIM
        ? defaultSwimPool.poolLengthUnit === 'YARD'
          ? 'IMPERIAL'
          : 'METRIC'
        : unitSystem;
    const thresholds = {
      pace: {
        tp: typeof profile?.tp === 'number' ? profile.tp : null,
        tpUnit: 'm/s' as const,
        tpDisplayPace:
          typeof profile?.tp === 'number' && profile.tp > 0
            ? (formatPaceFromSpeedMps(
                profile.tp,
                sportType,
                paceDisplayUnitSystem,
              ) ?? null)
            : null,
        cs: typeof profile?.cs === 'number' ? profile.cs : null,
        csUnit: 'm/s' as const,
        csDisplayPace:
          typeof profile?.cs === 'number' && profile.cs > 0
            ? (formatPaceFromSpeedMps(
                profile.cs,
                sportType,
                paceDisplayUnitSystem,
              ) ?? null)
            : null,
        vo2max: typeof profile?.vo2max === 'number' ? profile.vo2max : null,
        ...(profile?.paceZoneBenchmarkFallback
          ? {
              vo2maxStaleReferenceOnly: true as const,
              vo2maxReferenceValue: round(
                profile.paceZoneBenchmarkFallback.excludedVo2max,
                2,
              ),
              vo2maxReferenceRecordedAt:
                profile.paceZoneBenchmarkFallback.excludedRecordedAt,
            }
          : {}),
      },
      heartRate: {
        lthr: typeof profile?.lthr === 'number' ? profile.lthr : null,
        maxHeartRate:
          typeof profile?.maxHeartRate === 'number'
            ? profile.maxHeartRate
            : null,
        restingHeartRate:
          typeof profile?.restingHeartRate === 'number'
            ? profile.restingHeartRate
            : null,
      },
      power: {
        ftp: typeof profile?.ftp === 'number' ? profile.ftp : null,
        cp: typeof profile?.cp === 'number' ? profile.cp : null,
      },
    };

    const candidates = priority.map(
      (metric, index): WorkoutIntensityCandidate => {
        const zones = zoneRanges[metric].zones;
        const hasZones = zoneRanges[metric].configured;
        const metricCoverage = coverage[metric];
        const rawFixedAnchorSource = this.getFixedAnchorSource(profile, metric);
        const fixedAnchorSource =
          metric === 'pace' &&
          vo2maxPaceExcluded &&
          rawFixedAnchorSource === 'profile.vo2max'
            ? null
            : rawFixedAnchorSource;
        const hasFixedAnchor = Boolean(fixedAnchorSource);
        const canPreferZone =
          hasZones &&
          (activities.length === 0 ||
            metricCoverage.status === 'usable' ||
            metricCoverage.status === 'strong');
        const canPreferFixed =
          !hasZones &&
          hasFixedAnchor &&
          (metricCoverage.status === 'usable' ||
            metricCoverage.status === 'strong');
        const recommendationHint = canPreferZone
          ? 'prefer_zone'
          : canPreferFixed
            ? 'prefer_fixed'
            : 'fallback_only';
        const expressionOptions: WorkoutIntensityExpression[] = [];
        if (hasZones) expressionOptions.push('zone');
        if (hasFixedAnchor) expressionOptions.push('fixed');
        if (expressionOptions.length === 0)
          expressionOptions.push('duration_only');

        const sportPriorityBonus = (priority.length - index - 1) * 3;
        const reliabilityScore =
          (hasZones ? 40 : 0) +
          (canPreferFixed ? 28 : hasFixedAnchor ? 10 : 0) +
          this.getCoverageScore(metricCoverage.status) +
          sportPriorityBonus -
          (hasZones && activities.length > 0 && metricCoverage.status === 'none'
            ? 24
            : 0);

        const dslToken = this.getIntensityDslToken(metric);
        const exampleZoneTargets = hasZones
          ? zoneHintPool
              .filter((hint) => {
                const order = Number(hint.replace(/^z/i, ''));
                return Number.isFinite(order) && order <= zones.length;
              })
              .slice(0, 4)
              .map((hint) => `${dslToken} ${hint}`)
          : [];
        const reasons = [
          hasZones
            ? `${metric} zones configured (${zones.length})`
            : `${metric} zones not configured`,
          `recent ${metric} coverage ${metricCoverage.activityCount}/${activities.length} (${metricCoverage.status})`,
        ];
        if (fixedAnchorSource)
          reasons.push(`fixed anchor available: ${fixedAnchorSource}`);

        const cautions: string[] = [];
        if (metric === 'pace' && dirtyPaceZones) {
          cautions.push(
            `DIRTY_ZONE_CONFIG: Configured pace zones failed physiological sanity checks and were excluded. Prescribe concrete fixed pace in ${preferredPaceUnit} and gently suggest the athlete review their pace zone settings.`,
          );
        }
        if (metric === 'pace' && vo2maxBenchmarkMismatchCaution) {
          cautions.push(vo2maxBenchmarkMismatchCaution);
        }
        if (metric === 'pace' && staleVo2maxCaution) {
          cautions.push(staleVo2maxCaution);
        }
        if (
          hasZones &&
          activities.length > 0 &&
          metricCoverage.status === 'none'
        ) {
          cautions.push(
            `Zones exist, but no recent ${metric} data was observed; prefer another executable metric if available.`,
          );
        }
        if (!hasZones && hasFixedAnchor) {
          cautions.push(
            `No zones for ${metric}; fixed targets must be conservative and derived from ${fixedAnchorSource}.`,
          );
        }
        if (!hasZones && !hasFixedAnchor) {
          cautions.push(
            `No zones or threshold anchor for ${metric}; do not invent ${metric} targets.`,
          );
        }

        return {
          metric,
          dslToken,
          sportPriorityIndex: index,
          hasZones,
          zoneCount: zones.length,
          benchmark: zoneRanges[metric].benchmark ?? null,
          hasFixedAnchor,
          fixedAnchorSource,
          recentCoverage: metricCoverage,
          expressionOptions,
          reliabilityScore,
          recommendationHint,
          reasons,
          cautions,
          exampleZoneTargets,
        };
      },
    );

    const rankedCandidates = [...candidates].sort((a, b) => {
      const scoreDelta = b.reliabilityScore - a.reliabilityScore;
      if (scoreDelta !== 0) return scoreDelta;
      return a.sportPriorityIndex - b.sportPriorityIndex;
    });
    const preferred =
      rankedCandidates.find(
        (item) =>
          item.recommendationHint === 'prefer_zone' ||
          item.recommendationHint === 'prefer_fixed',
      ) ??
      rankedCandidates.find((item) => item.hasZones) ??
      rankedCandidates.find(
        (item) => item.hasFixedAnchor && item.recentCoverage.status !== 'none',
      ) ??
      null;

    const expression: WorkoutIntensityExpression = preferred?.hasZones
      ? 'zone'
      : preferred?.hasFixedAnchor && preferred.recentCoverage.status !== 'none'
        ? 'fixed'
        : 'duration_only';
    const primaryMetric =
      expression === 'duration_only' ? null : (preferred?.metric ?? null);
    const dslExamples =
      primaryMetric && expression === 'zone'
        ? [
            `work 30m ${this.getIntensityDslToken(primaryMetric)} ${
              zoneHintsByGoal.easy[zoneHintsByGoal.easy.length - 1] ?? 'z2'
            }`,
            `work 6m ${this.getIntensityDslToken(primaryMetric)} ${
              zoneHintsByGoal.hard[0] ?? 'z4'
            }`,
          ]
        : expression === 'duration_only'
          ? ['work 30m', 'recovery 5m']
          : [
              `Use profile.current / metric.current / bests.summary to derive conservative fixed ${this.getIntensityDslToken(
                primaryMetric ?? 'pace',
              )} values before writing DSL.`,
            ];

    const recommendationReasons =
      preferred && expression !== 'duration_only'
        ? [
            ...preferred.reasons,
            `selected expression: ${expression}`,
            `fallback order: ${rankedCandidates
              .map((item) => item.metric)
              .join(' -> ')}`,
          ]
        : [
            'No metric has both a reliable zone/fixed anchor and executable recent evidence.',
            'Keep machine DSL duration-only and put effort/RPE cues in notes.',
          ];

    const selectedZoneRanges =
      preferred?.hasZones && primaryMetric
        ? {
            metric: primaryMetric,
            benchmark: zoneRanges[primaryMetric].benchmark ?? null,
            unit:
              primaryMetric === 'pace'
                ? ('sec_per_meter' as const)
                : primaryMetric === 'heartRate'
                  ? ('bpm' as const)
                  : ('watt' as const),
            ...(primaryMetric === 'pace'
              ? {
                  paceSemantics: PACE_ZONE_SEMANTICS,
                  preferredUnitSystem: unitSystem,
                  conversionRule: PACE_ZONE_CONVERSION_RULE,
                }
              : {}),
            zones: zoneRanges[primaryMetric].zones.map((zone) => {
              const baseZone = {
                order: zone.order,
                ...(zone.name ? { name: zone.name } : {}),
                ...(zone.min != null ? { min: zone.min } : {}),
                ...(zone.max != null ? { max: zone.max } : {}),
              };
              return primaryMetric === 'pace'
                ? enrichPaceZoneItem(baseZone, {
                    sportType,
                    unitSystem,
                    swimPoolLengthUnit:
                      sportType === SportType.SWIM
                        ? defaultSwimPool.poolLengthUnit
                        : undefined,
                  })
                : baseZone;
            }),
          }
        : null;

    return {
      kind: 'workout_intensity_strategy',
      sportType,
      workoutGoal,
      unitSystem,
      preferredPaceUnit,
      defaultSwimPoolLength: defaultSwimPool.poolLength,
      defaultSwimPoolLengthUnit: defaultSwimPool.poolLengthUnit,
      swimPoolConfigured: defaultSwimPool.isCustomConfigured,
      anchorDate: anchor.format('YYYY-MM-DD'),
      range: {
        from: rangeStart.format('YYYY-MM-DD'),
        to: rangeEnd.format('YYYY-MM-DD'),
        weeks,
      },
      recentData: {
        activityCount: activities.length,
        metrics: coverage,
      },
      thresholds,
      zoneHintsByGoal,
      selectedZoneRanges,
      candidates,
      recommendation: {
        primaryMetric,
        expression,
        fallbackOrder: rankedCandidates.map((item) => item.metric),
        dslExamples,
        reasons: recommendationReasons,
        notesGuidance: [
          ...(dirtyPaceZones
            ? [
                `DIRTY_ZONE_CONFIG: Gently suggest the athlete verify their pace zone settings; use realistic fixed pace (${preferredPaceUnit}) instead of pace zones.`,
              ]
            : []),
          ...(vo2maxBenchmarkMismatchCaution
            ? [vo2maxBenchmarkMismatchCaution]
            : []),
          ...(staleVo2maxCaution ? [staleVo2maxCaution] : []),
          ...(expression === 'duration_only'
            ? [
                'Use RPE, talk-test, breathing, or relaxed/controlled effort cues in notes.',
                'Tell the athlete personalization improves after syncing data or setting zones.',
              ]
            : [
                'Keep human execution cues in notes; keep workouts[].text parseable DSL only.',
                'For easy/recovery work, prefer the low zone hints; for quality intervals, use the hard zone hints only for work reps.',
              ]),
        ],
      },
      decisionRubric: [
        'Choose the metric the athlete can execute, not only the sport default.',
        'Prefer zone DSL when the chosen metric has configured zones and recent coverage is usable/strong, or when no recent activities exist but zones are explicitly configured.',
        'If a sport-default metric has zones but no recent data while another metric has usable data, choose the usable metric.',
        'Use fixed bpm/W/pace only when zones are missing but a concrete threshold/best/current metric exists; derive values conservatively from profile.current, metric.current, or bests.summary.',
        'If no reliable HR/power/pace anchor exists, keep workout text duration-only and put RPE/talk-test guidance in notes.',
      ],
    };
  }

  /**
   * activity.recent
   * 获取最近活动的简要摘要列表（供模型快速了解近期训练概况）
   */
  async recentActivities(
    ctx: AiToolContext,
    input: { limit?: number; sportType?: string },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    const limitRaw = typeof input?.limit === 'number' ? input.limit : 10;
    const limit = Math.max(1, Math.min(20, Math.floor(limitRaw)));
    const sportType = String(input?.sportType ?? '').trim() || undefined;

    const [activities, profile, athleteTimezone] = await Promise.all([
      this.activityQuery.getRecentActivitiesForAi({
        userId,
        limit,
        sportType,
      }),
      ctx.userService.getComposedUserProfile(userId, SportType.RUN),
      ctx.currentTurnCalendar?.timezone
        ? Promise.resolve(ctx.currentTurnCalendar.timezone)
        : typeof ctx.userService?.getPreferredTimezone === 'function'
          ? ctx.userService.getPreferredTimezone(userId).catch(() => null)
          : Promise.resolve(null),
    ]);
    const thumbUrlMap = await this.getActivityThumbUrlMap(userId, activities);

    const items = activities.map((a) =>
      this.mapActivityListItem(a, {
        calendarTimezone: athleteTimezone ?? undefined,
        mapThumbnailUrl: thumbUrlMap.get(a.id) ?? undefined,
        locale: ctx.lang,
        vo2MaxPreference: profile?.defaultVdotSource,
        vo2MaxCorrectionFactor: profile?.vo2maxCorrectionFactor,
      }),
    );
    const asOfYmd =
      ctx.currentTurnCalendar?.date ??
      dayjs(ctx.currentTurnStartedAt)
        .tz(athleteTimezone ?? 'UTC')
        .format('YYYY-MM-DD');
    const summary = computeActivityStreakSummary(
      items.map((item) => ({
        sportType: item.sportType,
        activityDate:
          'activityDate' in item ? (item.activityDate ?? null) : null,
        startTime: item.startTime ?? null,
        timezone:
          ('timezone' in item ? item.timezone : null) ??
          athleteTimezone ??
          null,
      })),
      asOfYmd,
      athleteTimezone ?? 'UTC',
    );

    return {
      summary,
      items,
    };
  }

  /**
   * activity.day_view — 单日已完成活动摘要（与 activity.recent 字段对齐）
   */
  async activitiesDayView(
    ctx: AiToolContext,
    input: { date: string; sportType?: string },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    const dateStr = input.date;
    if (!isCalendarDate(dateStr)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date',
      });
    }
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (await ctx.userService.getPreferredTimezone(userId)) ??
      'UTC';
    const sportType = this.normalizeSportType(input.sportType);
    if (input.sportType && !sportType) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Select a supported sport.',
      });
    }

    const [rows, profile] = await Promise.all([
      this.activityQuery.searchActivitiesForAi({
        userId,
        limit: 20,
        sportType,
        calendar: { from: dateStr, to: dateStr, timezone: athleteTimezone },
        sortBy: 'startTime',
        order: 'asc',
      }),
      ctx.userService.getComposedUserProfile(userId, SportType.RUN),
    ]);
    const thumbUrlMap = await this.getActivityThumbUrlMap(userId, rows);

    const items = rows.map((a) =>
      this.mapActivityListItem(a, {
        calendarTimezone: athleteTimezone,
        locale: ctx.lang,
        mapThumbnailUrl: thumbUrlMap.get(a.id) ?? undefined,
        vo2MaxPreference: profile?.defaultVdotSource,
        vo2MaxCorrectionFactor: profile?.vo2maxCorrectionFactor,
      }),
    );

    return {
      kind: 'activity_day_view' as const,
      date: dateStr,
      items,
    };
  }

  /**
   * activity.search
   * 根据用户口语里的时间/关键词先定位训练，再交给 activity.byHashId 深挖
   */
  async activitySearch(
    ctx: AiToolContext,
    input: {
      text?: string;
      sportType?: string;
      from?: string;
      to?: string;
      weekdays?: ReadonlyArray<string | number>;
      minDurationMin?: number;
      limit?: number;
      sortBy?: 'startTime' | 'distance' | 'duration' | 'load';
      order?: 'asc' | 'desc';
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const { from, to } = input;
    if (
      (from && !isCalendarDate(from)) ||
      (to && !isCalendarDate(to)) ||
      (from && to && to < from)
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const limit = Math.max(1, Math.min(20, Math.floor(input?.limit ?? 8)));
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (await ctx.userService.getPreferredTimezone(userId)) ??
      'UTC';
    const rows = await this.activityQuery.searchActivitiesForAi({
      userId,
      limit,
      sportType: input?.sportType,
      search: input?.text,
      calendar:
        from || to ? { from, to, timezone: athleteTimezone } : undefined,
      timezone: athleteTimezone,
      weekdays: input?.weekdays,
      minDurationMin: input?.minDurationMin,
      sortBy: input?.sortBy,
      order: input?.order,
    });

    return {
      items: rows.map((a) =>
        this.mapActivityListItem(a, {
          variant: 'search',
          calendarTimezone: athleteTimezone,
          locale: ctx.lang,
        }),
      ),
    };
  }

  /**
   * metric.history
   * 查询用户 body / fitness 指标的历史变化，如体重、VO2max、FTP、CP 等
   */
  async metricHistory(
    ctx: AiToolContext,
    input: {
      metric: string;
      source?: 'auto' | 'manual';
      sportType?: string;
      from?: string;
      to?: string;
      limit?: number;
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const spec = this.resolveMetricHistorySpec(input?.metric);
    if (!spec) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: `Unsupported metric: ${String(input?.metric ?? '').trim() || 'unknown'}`,
      });
    }

    const { from, to } = this.parseHistoryRange(ctx, input);
    const limit = this.clampHistoryLimit(input?.limit);

    if (spec.category === 'body') {
      const rows = await this.users(ctx)
        .bodyMetrics()
        .findMany({
          where: {
            userId,
            type: spec.bodyType,
            ...(from || to
              ? {
                  effectiveDate: {
                    ...(from ? { gte: from.toDate() } : {}),
                    ...(to ? { lte: to.toDate() } : {}),
                  },
                }
              : {}),
          },
          orderBy: { effectiveDate: 'desc' },
          take: limit + 1,
          select: { id: true, effectiveDate: true, value: true },
        });

      const athleteTimezone =
        ctx.currentTurnCalendar?.timezone ??
        (typeof ctx.userService?.getPreferredTimezone === 'function'
          ? await ctx.userService.getPreferredTimezone(userId)
          : null) ??
        'UTC';
      const truncated = rows.length > limit;
      const points = rows
        .slice(0, limit)
        .reverse()
        .map((row) => {
          const value = Number(row.value);
          return Number.isFinite(value)
            ? {
                id: row.id,
                date:
                  this.formatMetricCalendarDate(
                    row.effectiveDate,
                    athleteTimezone,
                  ) ?? dayjs.utc(row.effectiveDate).format('YYYY-MM-DD'),
                value: round(value, spec.decimals),
              }
            : null;
        })
        .filter(Boolean) as Array<{ id: string; date: string; value: number }>;

      return {
        metric: spec.metric,
        category: spec.category,
        resolvedMetricType: spec.bodyType,
        source: spec.source,
        unit: spec.unit,
        range: {
          from: from?.format('YYYY-MM-DD'),
          to: to?.format('YYYY-MM-DD'),
        },
        truncated,
        summary: this.buildSeriesSummary(points, spec.decimals),
        points,
      };
    }

    const sportType =
      spec.fitnessType === UserFitnessMetricType.VO2_MAX
        ? SportType.UNKNOWN
        : this.normalizeSportType(input?.sportType);

    if (spec.requiresSportType && !sportType) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.query_condition_error') ??
          'Missing sport type',
      });
    }

    const desiredSource = spec.sourceLocked
      ? spec.source
      : input?.source === 'auto' || input?.source === 'manual'
        ? input.source
        : spec.source;
    const source =
      desiredSource === 'manual' ? MetricSource.MANUAL : MetricSource.ESTIMATED;

    const [rows, unitSystem, rawDefaultSwimPool, preferredTimezone] =
      await Promise.all([
        this.users(ctx)
          .fitnessMetrics()
          .findMany({
            where: {
              userId,
              type: spec.fitnessType,
              source,
              sport: sportType,
              ...(from || to
                ? {
                    recordedAt: {
                      ...(from ? { gte: from.toDate() } : {}),
                      ...(to ? { lte: to.toDate() } : {}),
                    },
                  }
                : {}),
            },
            orderBy: { recordedAt: 'desc' },
            take: limit + 1,
            select: { id: true, recordedAt: true, value: true },
          }),
        typeof ctx.userService?.getUnitSystem === 'function'
          ? ctx.userService.getUnitSystem(userId)
          : Promise.resolve<PaceUnitSystem>('METRIC'),
        sportType === SportType.SWIM &&
        typeof ctx.userService?.getDefaultSwimPool === 'function'
          ? ctx.userService.getDefaultSwimPool(userId)
          : Promise.resolve(null),
        ctx.currentTurnCalendar?.timezone
          ? Promise.resolve(ctx.currentTurnCalendar.timezone)
          : typeof ctx.userService?.getPreferredTimezone === 'function'
            ? ctx.userService.getPreferredTimezone(userId)
            : Promise.resolve('UTC'),
      ]);
    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ?? preferredTimezone ?? 'UTC';
    const swimPoolLengthUnit =
      sportType === SportType.SWIM
        ? (rawDefaultSwimPool?.poolLengthUnit ??
          resolveUserDefaultSwimPool({ unitSystem }).poolLengthUnit)
        : undefined;

    const isSpeedMetric =
      spec.fitnessType === UserFitnessMetricType.TP ||
      spec.fitnessType === UserFitnessMetricType.CS;
    const isPaceSecMetric = spec.fitnessType === UserFitnessMetricType.AET_PACE;
    const formatHistoryDisplayPace = (value: number) => {
      if (isPaceSecMetric && value > 0) {
        return formatPaceFromBaseSeconds(
          value,
          1000,
          SportType.RUN,
          unitSystem,
        );
      }
      if (
        isSpeedMetric &&
        (sportType === SportType.RUN || sportType === SportType.SWIM) &&
        validateFitnessMetricCandidate({
          type: spec.fitnessType,
          value,
          sport: sportType,
        }).valid
      ) {
        return formatPaceFromSpeedMps(
          value,
          sportType,
          unitSystem,
          swimPoolLengthUnit,
        );
      }
      return undefined;
    };

    const truncated = rows.length > limit;
    const points = rows
      .slice(0, limit)
      .reverse()
      .map((row) => {
        const rounded = round(row.value, spec.decimals);
        const displayPace = formatHistoryDisplayPace(rounded);
        return {
          id: row.id,
          date:
            this.formatMetricCalendarDate(row.recordedAt, athleteTimezone) ??
            dayjs.utc(row.recordedAt).format('YYYY-MM-DD'),
          value: rounded,
          ...(displayPace ? { displayPace } : {}),
        };
      });

    const normalizedSource: 'auto' | 'manual' =
      source === MetricSource.MANUAL ? 'manual' : 'auto';

    return {
      metric: spec.metric,
      category: spec.category,
      resolvedMetricType: spec.fitnessType,
      source: normalizedSource,
      sportType: sportType === SportType.UNKNOWN ? undefined : sportType,
      unit: spec.unit,
      range: {
        from: from?.format('YYYY-MM-DD'),
        to: to?.format('YYYY-MM-DD'),
      },
      truncated,
      summary: this.buildSeriesSummary(
        points,
        spec.decimals,
        formatHistoryDisplayPace,
      ),
      points,
    };
  }

  /**
   * docs.search
   * 检索官方文档，用于指标解释/方法说明/FAQ
   */
  async docsSearch(
    ctx: AiToolContext,
    input: {
      query: string;
      locale?: 'zh' | 'en';
      topK?: number;
      section?: string;
    },
  ) {
    const query = String(input?.query ?? '').trim();
    if (!query) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: ctx.i18n.t('common.error.missing_prompt') ?? 'Missing query',
      });
    }

    const locale: 'zh' | 'en' =
      input?.locale === 'en' || ctx.lang === 'en' ? 'en' : 'zh';
    const topK = Math.max(1, Math.min(8, Math.floor(input?.topK ?? 5)));
    try {
      return {
        query,
        locale,
        items: await searchCoachDocs({
          query,
          locale,
          topK,
          section: input?.section,
        }),
      };
    } catch (error) {
      if (error instanceof DocsServiceUnavailableError) {
        return buildDocsServiceUnavailableResult();
      }
      throw error;
    }
  }

  /**
   * docs.get
   * 获取单篇官方文档正文（纯文本）
   */
  async docsGet(
    ctx: AiToolContext,
    input: {
      ref: string;
      locale?: 'zh' | 'en';
      maxChars?: number;
      section?: string;
      query?: string;
    },
  ) {
    const ref = String(input?.ref ?? '').trim();
    if (!ref) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.missing_prompt') ?? 'Missing docs ref',
      });
    }

    const locale: 'zh' | 'en' =
      input?.locale === 'en' || ctx.lang === 'en' ? 'en' : 'zh';
    try {
      return await getCoachDocByRef({
        ref,
        locale,
        maxChars: input?.maxChars,
        section: input?.section,
        query: input?.query,
      });
    } catch (error) {
      if (error instanceof DocsServiceUnavailableError) {
        return buildDocsServiceUnavailableResult();
      }
      throw error;
    }
  }

  /**
   * training.readiness
   * 聚合当前训练新鲜度/疲劳判断最常用的“事实快照”
   */
  async trainingReadiness(
    ctx: AiToolContext,
    input: { asOf?: string; sportType?: string },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    if (this.trainingInsights) {
      return this.trainingInsights.getSnapshot({
        userId,
        ...input,
        asOf: input?.asOf ?? ctx.currentTurnCalendar?.date,
        calendarWeekStart: ctx.calendarWeekStart,
      });
    }

    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (await ctx.userService?.getPreferredTimezone?.(userId)) ??
      'UTC';
    const asOf = dayjs.utc(
      input?.asOf ??
        ctx.currentTurnCalendar?.date ??
        dayjs(ctx.currentTurnStartedAt)
          .tz(athleteTimezone)
          .format('YYYY-MM-DD'),
    );
    if (!asOf.isValid()) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const sportType = this.normalizeSportType(input?.sportType);
    const loadField = this.getPmcLoadField(sportType);
    const fetchFrom = asOf.subtract(55, 'day').startOf('day');

    const pmcRecords = await ctx.pmc.listRange(
      userId,
      fetchFrom.toDate(),
      asOf.endOf('day').toDate(),
      { orderBy: 'asc' },
    );

    const records = pmcRecords.map((r) => {
      const load = Number(r[loadField] ?? 0);
      return {
        date: dayjs.utc(r.date).startOf('day'),
        load: Number.isFinite(load) ? load : 0,
        ATL: typeof r.ATL === 'number' ? r.ATL : undefined,
        CTL: typeof r.CTL === 'number' ? r.CTL : undefined,
        TSB: typeof r.TSB === 'number' ? r.TSB : undefined,
      };
    });

    const sumWindow = (days: number, offsetDays = 0) => {
      const end = asOf.subtract(offsetDays, 'day').startOf('day');
      const start = end.subtract(days - 1, 'day').startOf('day');
      const items = records.filter(
        (r) => !r.date.isBefore(start) && !r.date.isAfter(end),
      );
      const totalLoad = items.reduce((sum, item) => sum + item.load, 0);
      const activeDays = items.filter((item) => item.load >= 10).length;
      return {
        totalLoad: round(totalLoad, 1),
        avgDailyLoad: round(totalLoad / Math.max(days, 1), 1),
        activeDays,
      };
    };

    const lastRecord = records.at(-1);
    const currentWeekStart = dayjs.utc(
      calendarWeekRange(asOf.format('YYYY-MM-DD'), ctx.calendarWeekStart).from,
    );
    const elapsedDays = Math.max(
      1,
      Math.min(7, asOf.startOf('day').diff(currentWeekStart, 'day') + 1),
    );
    const previousWeekStart = currentWeekStart.subtract(1, 'week');
    const previousWeekSameElapsedEnd = previousWeekStart
      .add(elapsedDays - 1, 'day')
      .endOf('day');
    const previousWeekEnd = currentWeekStart.subtract(1, 'day').endOf('day');
    const currentWeekLoad = round(
      records
        .filter(
          (r) =>
            !r.date.isBefore(currentWeekStart) &&
            !r.date.isAfter(asOf.endOf('day')),
        )
        .reduce((sum, r) => sum + r.load, 0),
      1,
    );
    const previousWeekLoad = round(
      records
        .filter(
          (r) =>
            !r.date.isBefore(previousWeekStart) &&
            !r.date.isAfter(previousWeekSameElapsedEnd),
        )
        .reduce((sum, r) => sum + r.load, 0),
      1,
    );
    const previousFullWeekLoad = round(
      records
        .filter(
          (r) =>
            !r.date.isBefore(previousWeekStart) &&
            !r.date.isAfter(previousWeekEnd),
        )
        .reduce((sum, r) => sum + r.load, 0),
      1,
    );

    const recentActivities = await this.activityQuery.getRecentActivitiesForAi({
      userId,
      limit: 20,
      sportType,
      to: dayjs
        .tz(asOf.format('YYYY-MM-DD'), athleteTimezone)
        .endOf('day')
        .toDate(),
    });
    const asOfStr = asOf.format('YYYY-MM-DD');
    const scoredDays = records.filter((r) => r.load > 0).length;
    const acwrReadout = computeReliableAcRatio({
      atl: lastRecord?.ATL,
      ctl: lastRecord?.CTL,
      scoredDays,
    });
    const rawWeekDeltaPct =
      previousWeekLoad > 0
        ? round(
            ((currentWeekLoad - previousWeekLoad) / previousWeekLoad) * 100,
            1,
          )
        : undefined;
    const suppressLowBaseDeltaPct =
      acwrReadout.dataMaturity !== 'ESTABLISHED' ||
      previousWeekLoad < 50 ||
      (rawWeekDeltaPct != null && Math.abs(rawWeekDeltaPct) >= 150);
    const activityStreak = computeActivityStreakSummary(
      recentActivities.map((a) => ({
        sportType: resolveEffectiveAiSportType(
          String(a.sportType),
          (a as { sportDefinitionCode?: string | null }).sportDefinitionCode ??
            null,
        ),
        startTime: a.startTime,
        timezone: resolveActivityEffectiveTimezoneFromRow(
          a as ActivityTemporalRow,
          athleteTimezone,
        ),
      })),
      asOfStr,
      athleteTimezone,
    );

    return {
      asOf: asOfStr,
      dayOfWeek: dayOfWeekLabel(asOfStr).dayOfWeek,
      sportType,
      loadField,
      latestAvailableDate: lastRecord?.date?.format('YYYY-MM-DD'),
      dataMaturity: acwrReadout.dataMaturity,
      ...(acwrReadout.suppressedReason
        ? { acRatioSuppressedReason: acwrReadout.suppressedReason }
        : {}),
      current: {
        ATL:
          typeof lastRecord?.ATL === 'number'
            ? round(lastRecord.ATL, 1)
            : undefined,
        CTL:
          typeof lastRecord?.CTL === 'number'
            ? round(lastRecord.CTL, 1)
            : undefined,
        TSB:
          typeof lastRecord?.TSB === 'number'
            ? round(lastRecord.TSB, 1)
            : undefined,
        AC_ratio: acwrReadout.acRatio ?? undefined,
      },
      activityStreak,
      windows: {
        last7: sumWindow(7),
        last14: sumWindow(14),
        last28: sumWindow(28),
      },
      deltas: {
        load7VsPrev7: round(
          sumWindow(7).totalLoad - sumWindow(7, 7).totalLoad,
          1,
        ),
        load14VsPrev14: round(
          sumWindow(14).totalLoad - sumWindow(14, 14).totalLoad,
          1,
        ),
        load28VsPrev28: round(
          sumWindow(28).totalLoad - sumWindow(28, 28).totalLoad,
          1,
        ),
      },
      week: {
        currentLoad: currentWeekLoad,
        previousLoad: previousWeekLoad,
        previousFullWeekLoad,
        elapsedDays,
        comparisonWindow:
          elapsedDays < 7
            ? ('SAME_ELAPSED_DAYS' as const)
            : ('FULL_WEEK' as const),
        delta: round(currentWeekLoad - previousWeekLoad, 1),
        deltaPct: suppressLowBaseDeltaPct ? undefined : rawWeekDeltaPct,
      },
      recentActivities: recentActivities.slice(0, 7).map((a) => {
        const effectiveTz = resolveActivityEffectiveTimezoneFromRow(
          a as ActivityTemporalRow,
          athleteTimezone,
        );
        const localDate = resolveActivityLocalYmd(
          {
            startTime: a.startTime,
            timezone: effectiveTz,
          },
          athleteTimezone,
        );
        return {
          hashId: a.hashId,
          sportType: resolveEffectiveAiSportType(
            String(a.sportType),
            (a as { sportDefinitionCode?: string | null })
              .sportDefinitionCode ?? null,
          ),
          ...((a as { sportDefinitionCode?: string | null }).sportDefinitionCode
            ? {
                sportDefinitionCode: (
                  a as { sportDefinitionCode?: string | null }
                ).sportDefinitionCode,
              }
            : {}),
          startTime: a.startTime ? dayjs(a.startTime).toISOString() : undefined,
          ...(localDate
            ? {
                activityDate: localDate,
                dayOfWeek: dayOfWeekLabel(localDate).dayOfWeek,
              }
            : {}),
          durationMin:
            typeof a.timerTime === 'number'
              ? round(a.timerTime / 60, 1)
              : typeof a.elapsedTime === 'number'
                ? round(a.elapsedTime / 60, 1)
                : undefined,
          distanceKm:
            typeof a.distance === 'number'
              ? round(a.distance / 1000, 2)
              : undefined,
          avgHr:
            typeof a.avgHeartRate === 'number'
              ? round(a.avgHeartRate)
              : undefined,
          avgPower:
            typeof a.avgPower === 'number' ? round(a.avgPower) : undefined,
          load: typeof a.aiLoad === 'number' ? round(a.aiLoad, 1) : undefined,
        };
      }),
    };
  }

  /**
   * training.baseline
   * 给计划生成使用的最近多周训练基线，默认排除当前未完成 ISO 周。
   */
  async trainingBaseline(
    ctx: AiToolContext,
    input: {
      asOf?: string;
      sportType?: string;
      weeks?: number;
      excludeCurrentWeek?: boolean;
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (await ctx.userService.getPreferredTimezone(userId)) ??
      'UTC';
    const anchor = dayjs.utc(
      input?.asOf ??
        ctx.currentTurnCalendar?.date ??
        dayjs().tz(athleteTimezone).format('YYYY-MM-DD'),
    );
    if (!anchor.isValid()) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const weeks = Math.max(
      2,
      Math.min(8, Math.floor(Number(input?.weeks ?? 4) || 4)),
    );
    const excludedCurrentWeek = input?.excludeCurrentWeek !== false;
    const sportType = this.normalizeSportType(input?.sportType);
    const loadField = this.getPmcLoadField(sportType);
    const lastWeekStart = dayjs.utc(
      calendarWeekRange(
        anchor.format('YYYY-MM-DD'),
        ctx.calendarWeekStart,
        excludedCurrentWeek ? -1 : 0,
      ).from,
    );
    const rangeStart = lastWeekStart.subtract(weeks - 1, 'week');
    const rangeEnd = lastWeekStart.add(6, 'day').endOf('day');
    const weekRanges = Array.from({ length: weeks }, (_, index) => {
      const start = rangeStart.add(index, 'week');
      return {
        start,
        end: start.add(6, 'day').endOf('day'),
      };
    });

    const baselineSportFilter = buildAiSportTypePrismaFilter(sportType);
    const [pmcRows, activities] = await Promise.all([
      ctx.pmc.listRange(userId, rangeStart.toDate(), rangeEnd.toDate(), {
        orderBy: 'asc',
      }),
      this.activities(ctx).findMany({
        where: readyActivityWhere({
          userId,
          startTime: {
            gte: dayjs
              .tz(rangeStart.format('YYYY-MM-DD'), athleteTimezone)
              .toDate(),
            lte: dayjs
              .tz(rangeEnd.format('YYYY-MM-DD'), athleteTimezone)
              .endOf('day')
              .toDate(),
          },
          ...(baselineSportFilter ? { AND: [baselineSportFilter] } : {}),
        }),
        orderBy: { startTime: 'desc' },
        include: {
          trimp: true,
          coggan: true,
          activitySources:
            ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT.activitySources,
        },
      }),
    ]);

    const activityDurationMin = (row: ActivityDurationRow) => {
      const seconds =
        typeof row?.timerTime === 'number'
          ? row.timerTime
          : typeof row?.elapsedTime === 'number'
            ? row.elapsedTime
            : 0;
      return seconds / 60;
    };
    const activityDistanceKm = (row: ActivityDurationRow) =>
      Number(row?.distance ?? 0) / 1000;

    const summarizeWeek = (range: { start: dayjs.Dayjs; end: dayjs.Dayjs }) => {
      const startMs = range.start.valueOf();
      const endMs = range.end.valueOf();
      const weekPmcRows = pmcRows.filter((row) => {
        const time = dayjs(row?.date).valueOf();
        return time >= startMs && time <= endMs;
      });
      const weekActivities = activities.filter((row) => {
        const date =
          resolveActivityLocalDateFromRow(row, athleteTimezone) ??
          dayjs(row?.startTime).tz(athleteTimezone).format('YYYY-MM-DD');
        return (
          date >= range.start.format('YYYY-MM-DD') &&
          date <= range.end.format('YYYY-MM-DD')
        );
      });
      const totalLoad = weekPmcRows.reduce(
        (sum, row) => sum + Number(row[loadField] ?? row.dailyValue ?? 0),
        0,
      );
      const activeDays = weekPmcRows.filter(
        (row) => Number(row[loadField] ?? row.dailyValue ?? 0) >= 10,
      ).length;
      const totalDurationMin = weekActivities.reduce(
        (sum, row) => sum + activityDurationMin(row),
        0,
      );
      const totalDistanceKm = weekActivities.reduce(
        (sum, row) => sum + activityDistanceKm(row),
        0,
      );

      return {
        from: range.start.format('YYYY-MM-DD'),
        to: range.end.format('YYYY-MM-DD'),
        isoWeek: range.start.isoWeek(),
        isoWeekYear: range.start.isoWeekYear(),
        totalLoad: round(totalLoad, 1),
        activeDays,
        activityCount: weekActivities.length,
        totalDurationMin: round(totalDurationMin, 1),
        totalDistanceKm: round(totalDistanceKm, 2),
        longestSessionMin: round(
          weekActivities.reduce(
            (max, row) => Math.max(max, activityDurationMin(row)),
            0,
          ),
          1,
        ),
        longestDistanceKm: round(
          weekActivities.reduce(
            (max, row) => Math.max(max, activityDistanceKm(row)),
            0,
          ),
          2,
        ),
      };
    };

    const weekSummaries = weekRanges.map(summarizeWeek);
    const activeWeeks = weekSummaries.filter(
      (week) => week.activityCount > 0 || week.totalLoad > 0,
    );
    const weeksWithLoad = weekSummaries.filter(
      (week) => week.totalLoad > 0,
    ).length;
    const weeksWithActivities = weekSummaries.filter(
      (week) => week.activityCount > 0,
    ).length;

    const averageWeeks = (items: typeof weekSummaries) => {
      const divisor = Math.max(items.length, 1);
      return {
        totalLoad: round(
          items.reduce((sum, week) => sum + week.totalLoad, 0) / divisor,
          1,
        ),
        activeDays: round(
          items.reduce((sum, week) => sum + week.activeDays, 0) / divisor,
          1,
        ),
        activityCount: round(
          items.reduce((sum, week) => sum + week.activityCount, 0) / divisor,
          1,
        ),
        totalDurationMin: round(
          items.reduce((sum, week) => sum + week.totalDurationMin, 0) / divisor,
          1,
        ),
        totalDistanceKm: round(
          items.reduce((sum, week) => sum + week.totalDistanceKm, 0) / divisor,
          2,
        ),
      };
    };

    const peakWeek = weekSummaries.reduce<
      (typeof weekSummaries)[number] | null
    >((best, week) => {
      if (!best) return week;
      return week.totalLoad > best.totalLoad ? week : best;
    }, null);
    const longestActivity = activities.reduce<ActivityDurationRow | null>(
      (best, row) => {
        if (!best) return row;
        return activityDurationMin(row) > activityDurationMin(best)
          ? row
          : best;
      },
      null,
    );
    const midpoint = Math.floor(weekSummaries.length / 2);
    const firstHalf = weekSummaries.slice(0, midpoint);
    const secondHalf = weekSummaries.slice(midpoint);
    const avgLoad = (items: typeof weekSummaries) =>
      items.length > 0
        ? round(
            items.reduce((sum, week) => sum + week.totalLoad, 0) / items.length,
            1,
          )
        : 0;
    const firstHalfAvgLoad = avgLoad(firstHalf);
    const secondHalfAvgLoad = avgLoad(secondHalf);
    const loadDelta = round(secondHalfAvgLoad - firstHalfAvgLoad, 1);

    const personalizationReadiness: 'none' | 'sparse' | 'adequate' =
      activities.length === 0 || weeksWithActivities === 0
        ? 'none'
        : weeksWithActivities <= 1
          ? 'sparse'
          : 'adequate';

    return {
      sportType,
      loadField,
      anchorDate: anchor.format('YYYY-MM-DD'),
      range: {
        from: rangeStart.format('YYYY-MM-DD'),
        to: rangeEnd.format('YYYY-MM-DD'),
        weeks,
        excludedCurrentWeek,
      },
      coverage: {
        pmcDays: pmcRows.length,
        activityCount: activities.length,
        weeksWithLoad,
        weeksWithActivities,
      },
      personalizationReadiness,
      averageWeek: averageWeeks(weekSummaries),
      activeWeekAverage:
        activeWeeks.length > 0 ? averageWeeks(activeWeeks) : null,
      peakWeek:
        peakWeek && (peakWeek.totalLoad > 0 || peakWeek.activityCount > 0)
          ? peakWeek
          : null,
      longestSession: longestActivity
        ? (() => {
            const longestTemporal = formatActivityTemporalFactsFromRow(
              longestActivity,
              { athleteTimezone },
            );
            return {
              sportType: resolveEffectiveAiSportType(
                longestActivity.sportType
                  ? String(longestActivity.sportType)
                  : null,
                longestActivity.sportDefinitionCode ?? null,
                extractProviderSportTypeFromSources(
                  longestActivity.activitySources,
                ),
              ),
              ...(longestActivity.sportDefinitionCode
                ? { sportDefinitionCode: longestActivity.sportDefinitionCode }
                : {}),
              durationMin: round(activityDurationMin(longestActivity), 1),
              distanceKm: round(activityDistanceKm(longestActivity), 2),
              date: longestTemporal?.localDate,
              ...(longestTemporal
                ? {
                    localDate: longestTemporal.localDate,
                    dayOfWeek: longestTemporal.dayOfWeek,
                    localTime: longestTemporal.localTime,
                    localDateTime: longestTemporal.localDateTime,
                    localTimeOfDay: longestTemporal.localTimeOfDay,
                    timezone: longestTemporal.timezone,
                  }
                : {}),
              activityName: longestActivity.activityName ?? undefined,
              displayTitle:
                resolveLocalizedActivityTitleOrNull(
                  {
                    activityName: longestActivity.activityName,
                    titleSource: longestActivity.titleSource,
                    sportType: longestActivity.sportType
                      ? String(longestActivity.sportType)
                      : null,
                    sportDefinitionCode:
                      longestActivity.sportDefinitionCode ?? null,
                    startTime: longestActivity.startTime,
                    timezone: longestTemporal?.timezone ?? athleteTimezone,
                  },
                  ctx.lang,
                ) ?? undefined,
              titleSource: isActivityTitleSource(longestActivity.titleSource)
                ? longestActivity.titleSource
                : null,
            };
          })()
        : null,
      trend:
        firstHalf.length > 0 && secondHalf.length > 0
          ? {
              firstHalfAvgLoad,
              secondHalfAvgLoad,
              loadDelta,
              loadDeltaPct:
                firstHalfAvgLoad > 0
                  ? round((loadDelta / firstHalfAvgLoad) * 100, 1)
                  : undefined,
            }
          : null,
      weeks: weekSummaries,
    };
  }

  /**
   * training.weekSummary
   * 给出某一周的训练摘要，方便回答“这周练得怎么样”
   */
  async trainingWeekSummary(
    ctx: AiToolContext,
    input: { asOf?: string; sportType?: string; weekOffset?: number },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const athleteTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (await ctx.userService.getPreferredTimezone(userId)) ??
      'UTC';
    const anchorDate =
      input?.asOf ??
      ctx.currentTurnCalendar?.date ??
      dayjs().tz(athleteTimezone).format('YYYY-MM-DD');
    if (!isCalendarDate(anchorDate)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }
    const weekOffset = Math.max(
      0,
      Math.floor(Number(input?.weekOffset ?? 0) || 0),
    );
    const sportType = this.normalizeSportType(input?.sportType);
    const loadField = this.getPmcLoadField(sportType);
    const weekStart = dayjs.utc(
      calendarWeekRange(anchorDate, ctx.calendarWeekStart, -weekOffset).from,
    );
    const weekEnd = weekStart.add(6, 'day').endOf('day');
    const previousWeekStart = weekStart.subtract(1, 'week');
    const previousWeekEnd = weekStart.subtract(1, 'day').endOf('day');
    const period = resolveReviewPeriod(
      { weekOf: weekStart.format('YYYY-MM-DD') },
      athleteTimezone,
      ctx.calendarWeekStart,
      ctx.currentTurnStartedAt ?? new Date(),
    );

    const weekFromStr = weekStart.format('YYYY-MM-DD');
    const weekToStr = weekEnd.format('YYYY-MM-DD');
    const prevFromStr = previousWeekStart.format('YYYY-MM-DD');
    const prevToStr = previousWeekEnd.format('YYYY-MM-DD');

    const weekSportFilter = buildAiSportTypePrismaFilter(sportType);
    const [
      pmcRows,
      rawActivities,
      previousPmcRows,
      rawPreviousActivities,
      plan,
    ] = await Promise.all([
      ctx.pmc.listRange(userId, weekStart.toDate(), weekEnd.toDate(), {
        orderBy: 'asc',
      }),
      this.activities(ctx).findMany({
        where: readyActivityWhere({
          userId,
          startTime: period.current,
          ...(weekSportFilter ? { AND: [weekSportFilter] } : {}),
        }),
        orderBy: { startTime: 'desc' },
        select: {
          ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
          hashId: true,
          titleSource: true,
          timerTime: true,
          elapsedTime: true,
          distance: true,
          avgHeartRate: true,
          avgPower: true,
          planWorkoutLinks: {
            where: { unlinkedAt: null, role: 'PRIMARY' },
            orderBy: { linkedAt: 'desc' },
            take: 1,
            select: {
              planWorkout: { select: { id: true, planId: true, name: true } },
            },
          },
          trimp: { select: { trimp100: true } },
          coggan: { select: { bikeStress: true } },
          fitnessMetricsSnapshot: {
            select: { actualLoad: true, actualLoadSource: true },
          },
        },
      }),
      ctx.pmc.listRange(
        userId,
        previousWeekStart.toDate(),
        previousWeekEnd.toDate(),
        { orderBy: 'asc' },
      ),
      this.activities(ctx).findMany({
        where: readyActivityWhere({
          userId,
          startTime: period.previous,
          ...(weekSportFilter ? { AND: [weekSportFilter] } : {}),
        }),
        orderBy: { startTime: 'desc' },
        select: {
          ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
          hashId: true,
          titleSource: true,
          timerTime: true,
          elapsedTime: true,
          distance: true,
          avgHeartRate: true,
          avgPower: true,
          trimp: { select: { trimp100: true } },
          coggan: { select: { bikeStress: true } },
          fitnessMetricsSnapshot: {
            select: { actualLoad: true, actualLoadSource: true },
          },
        },
      }),
      ctx.planQuery.reviewPlan(userId, period, sportType),
    ]);
    const activities = rawActivities.filter((row) => {
      if (!row.startTime) return false;
      const localDate = resolveActivityLocalDateFromRow(row, athleteTimezone);
      return Boolean(
        localDate && localDate >= weekFromStr && localDate <= weekToStr,
      );
    });
    const previousActivities = rawPreviousActivities.filter((row) => {
      if (!row.startTime) return false;
      const localDate = resolveActivityLocalDateFromRow(row, athleteTimezone);
      return Boolean(
        localDate && localDate >= prevFromStr && localDate <= prevToStr,
      );
    });

    const summarizePmcRows = (rows: PMCData[], days = 7) => {
      const totalLoad = rows.reduce(
        (sum, row) => sum + Number(row[loadField] ?? row.dailyValue ?? 0),
        0,
      );
      const activeDays = rows.filter(
        (row) => Number(row[loadField] ?? row.dailyValue ?? 0) >= 10,
      ).length;
      const last = rows.at(-1);
      const scoredDays = rows.filter(
        (row) => Number(row[loadField] ?? row.dailyValue ?? 0) > 0,
      ).length;
      const acwrReadout = computeReliableAcRatio({
        atl: last?.ATL,
        ctl: last?.CTL,
        scoredDays,
      });
      return {
        pmcTotalLoad: round(totalLoad, 1),
        activeDays,
        restDays: Math.max(days - activeDays, 0),
        ATL: typeof last?.ATL === 'number' ? round(last.ATL, 1) : undefined,
        CTL: typeof last?.CTL === 'number' ? round(last.CTL, 1) : undefined,
        TSB: typeof last?.TSB === 'number' ? round(last.TSB, 1) : undefined,
        AC_ratio: acwrReadout.acRatio ?? undefined,
      };
    };

    const summarizeActivities = (
      rows: Array<
        ActivityDurationRow & {
          fitnessMetricsSnapshot?: {
            actualLoad?: number | null;
            actualLoadSource?: string | null;
          } | null;
          coggan?: { bikeStress?: number | null } | null;
          trimp?: { trimp100?: number | null } | null;
        }
      >,
    ) => {
      const totals = reviewActivityTotals(rows);
      const totalDurationMin = totals.durationMinutes;
      const loadSamples = totals.covered;
      const missingLoadCount = rows.length - loadSamples;
      const recordedLoad = totals.total;
      const totalDistanceKm = rows.reduce(
        (sum, row) => sum + Number(row?.distance ?? 0) / 1000,
        0,
      );
      return {
        activityCount: rows.length,
        totalLoad: recordedLoad,
        loadSamples,
        missingLoadCount,
        loadComplete: missingLoadCount === 0,
        avgDailyLoad: recordedLoad !== null ? round(recordedLoad / 7, 1) : null,
        totalDurationMin: round(totalDurationMin, 1),
        totalDistanceKm: round(totalDistanceKm, 2),
        avgSessionDurationMin:
          rows.length > 0 ? round(totalDurationMin / rows.length, 1) : 0,
        longestSessionMin: round(
          rows.reduce((max, row) => {
            const seconds =
              typeof row?.timerTime === 'number'
                ? row.timerTime
                : typeof row?.elapsedTime === 'number'
                  ? row.elapsedTime
                  : 0;
            return Math.max(max, seconds / 60);
          }, 0),
          1,
        ),
        longestDistanceKm: round(
          rows.reduce(
            (max, row) => Math.max(max, Number(row?.distance ?? 0) / 1000),
            0,
          ),
          2,
        ),
      };
    };

    const weekPmc = summarizePmcRows(pmcRows, 7);
    const previousWeekPmc = summarizePmcRows(previousPmcRows, 7);
    const weekActivities = summarizeActivities(activities);
    const previousWeekActivities = summarizeActivities(previousActivities);
    const comparableLoad =
      weekActivities.loadComplete &&
      previousWeekActivities.loadComplete &&
      weekActivities.totalLoad !== null &&
      previousWeekActivities.totalLoad !== null;

    return {
      sportType,
      loadField,
      anchorDate,
      plan,
      week: {
        from: weekStart.format('YYYY-MM-DD'),
        to: weekEnd.format('YYYY-MM-DD'),
        isoWeek: weekStart.isoWeek(),
        isoWeekYear: weekStart.isoWeekYear(),
      },
      summary: {
        ...weekPmc,
        ...weekActivities,
        loadPerActiveDay:
          weekActivities.totalLoad !== null && weekPmc.activeDays > 0
            ? round(weekActivities.totalLoad / weekPmc.activeDays, 1)
            : null,
      },
      comparison: {
        previousWeek: {
          from: previousWeekStart.format('YYYY-MM-DD'),
          to: previousWeekEnd.format('YYYY-MM-DD'),
          totalLoad: previousWeekActivities.totalLoad,
          pmcTotalLoad: previousWeekPmc.pmcTotalLoad,
          loadSamples: previousWeekActivities.loadSamples,
          missingLoadCount: previousWeekActivities.missingLoadCount,
          loadComplete: previousWeekActivities.loadComplete,
          activityCount: previousWeekActivities.activityCount,
          totalDurationMin: previousWeekActivities.totalDurationMin,
          totalDistanceKm: previousWeekActivities.totalDistanceKm,
        },
        loadDelta: comparableLoad
          ? round(
              weekActivities.totalLoad! - previousWeekActivities.totalLoad!,
              1,
            )
          : null,
        loadDeltaPct:
          comparableLoad && previousWeekActivities.totalLoad! > 0
            ? round(
                ((weekActivities.totalLoad! -
                  previousWeekActivities.totalLoad!) /
                  previousWeekActivities.totalLoad!) *
                  100,
                1,
              )
            : undefined,
        activityDelta:
          weekActivities.activityCount - previousWeekActivities.activityCount,
        durationDeltaMin: round(
          weekActivities.totalDurationMin -
            previousWeekActivities.totalDurationMin,
          1,
        ),
        distanceDeltaKm: round(
          weekActivities.totalDistanceKm -
            previousWeekActivities.totalDistanceKm,
          2,
        ),
      },
      activities: activities.slice(0, 12).map((a) => {
        const actualLoad = readActivityActualLoad(a);
        const temporal = formatActivityTemporalFactsFromRow(a, {
          athleteTimezone,
          anchorLocalDate: anchorDate,
        });
        const displayTitle =
          resolveLocalizedActivityTitleOrNull(
            {
              activityName: a.activityName,
              titleSource: a.titleSource,
              sportType: a.sportType ? String(a.sportType) : null,
              sportDefinitionCode: a.sportDefinitionCode ?? null,
              startTime: a.startTime,
              timezone: temporal?.timezone ?? athleteTimezone,
            },
            ctx.lang,
          ) ?? undefined;
        return {
          hashId: a.hashId,
          activityName: a.activityName ?? undefined,
          displayTitle,
          titleSource: isActivityTitleSource(a.titleSource)
            ? a.titleSource
            : null,
          linkedWorkout:
            (
              a as {
                planWorkoutLinks?: Array<{
                  planWorkout: {
                    id: string;
                    planId: string | null;
                    name: string | null;
                  };
                }>;
              }
            ).planWorkoutLinks?.[0]?.planWorkout ?? null,
          sportType: resolveEffectiveAiSportType(
            String(a.sportType),
            a.sportDefinitionCode ?? null,
            extractProviderSportTypeFromSources(a.activitySources),
          ),
          ...(a.sportDefinitionCode
            ? { sportDefinitionCode: a.sportDefinitionCode }
            : {}),
          startTime: a.startTime ? dayjs(a.startTime).toISOString() : undefined,
          ...(temporal
            ? {
                activityDate: temporal.localDate,
                localDate: temporal.localDate,
                dayOfWeek: temporal.dayOfWeek,
                localTime: temporal.localTime,
                localDateTime: temporal.localDateTime,
                localTimeOfDay: temporal.localTimeOfDay,
                timezone: temporal.timezone,
                ...(temporal.relativeDay
                  ? { relativeDay: temporal.relativeDay }
                  : {}),
              }
            : { timezone: a.timezone ?? athleteTimezone }),
          durationMin:
            typeof a.timerTime === 'number'
              ? round(a.timerTime / 60, 1)
              : typeof a.elapsedTime === 'number'
                ? round(a.elapsedTime / 60, 1)
                : undefined,
          distanceKm:
            typeof a.distance === 'number'
              ? round(a.distance / 1000, 2)
              : undefined,
          avgHr:
            typeof a.avgHeartRate === 'number' && a.avgHeartRate > 0
              ? round(a.avgHeartRate)
              : undefined,
          avgPower:
            typeof a.avgPower === 'number' ? round(a.avgPower) : undefined,
          load: actualLoad !== null ? round(actualLoad, 2) : null,
        };
      }),
    };
  }

  /**
   * bests.summary
   * 获取最佳距离 / 最佳固定时长表现摘要
   */
  async bestsSummary(
    ctx: AiToolContext,
    input: {
      sportType?: string;
      from?: string;
      to?: string;
      mode?: 'distance' | 'time';
      targets?: number[];
      limitPerTarget?: number;
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const sportType =
      this.normalizeSportType(input?.sportType) ?? SportType.RUN;
    const mode: 'distance' | 'time' =
      input?.mode === 'time' ? 'time' : 'distance';
    const limitPerTarget = Math.max(
      1,
      Math.min(5, Math.floor(Number(input?.limitPerTarget ?? 1) || 1)),
    );

    const { from, to } = this.parseHistoryRange(ctx, {
      from: input?.from,
      to: input?.to,
    });

    const [result, unitSystem, rawDefaultSwimPool] = await Promise.all([
      this.paceService.getDistancePerformanceByRanges(
        userId,
        sportType,
        [
          {
            start: from?.format('YYYY-MM-DD'),
            end: to?.format('YYYY-MM-DD'),
          },
        ],
        input?.targets?.length ? input.targets : undefined,
        mode,
        limitPerTarget,
      ),
      typeof ctx.userService?.getUnitSystem === 'function'
        ? ctx.userService.getUnitSystem(userId)
        : Promise.resolve<PaceUnitSystem>('METRIC'),
      sportType === SportType.SWIM &&
      typeof ctx.userService?.getDefaultSwimPool === 'function'
        ? ctx.userService.getDefaultSwimPool(userId)
        : Promise.resolve(null),
    ]);
    const swimPoolLengthUnit =
      sportType === SportType.SWIM
        ? (rawDefaultSwimPool?.poolLengthUnit ??
          resolveUserDefaultSwimPool({ unitSystem }).poolLengthUnit)
        : undefined;

    const firstRange = result[0];
    const entries = Object.entries(firstRange?.values ?? {})
      .map(([key, value]) => {
        if (!value) return null;
        const paceBaseM =
          value.paceBaseM ?? (sportType === SportType.SWIM ? 100 : 1000);
        const paceSec = round(value.paceSec, 1);
        const timeSec = round(value.timeSec, 1);
        const displayPace = formatPaceFromBaseSeconds(
          paceSec,
          paceBaseM,
          sportType,
          unitSystem,
          swimPoolLengthUnit,
        );
        const displayTime = formatDurationHms(timeSec);
        return {
          key,
          paceSec,
          timeSec,
          ...(displayTime ? { displayTime } : {}),
          paceBaseM,
          ...(displayPace ? { displayPace } : {}),
          activityId: value.activityId ?? undefined,
          activityTime: value.activityTime ?? undefined,
          topResults: (firstRange?.topValues?.[key] ?? []).map((item) => {
            const topPaceBaseM =
              item.paceBaseM ?? (sportType === SportType.SWIM ? 100 : 1000);
            const topPaceSec = round(item.paceSec, 1);
            const topTimeSec = round(item.timeSec, 1);
            const topDisplayPace = formatPaceFromBaseSeconds(
              topPaceSec,
              topPaceBaseM,
              sportType,
              unitSystem,
              swimPoolLengthUnit,
            );
            const topDisplayTime = formatDurationHms(topTimeSec);
            return {
              paceSec: topPaceSec,
              timeSec: topTimeSec,
              ...(topDisplayTime ? { displayTime: topDisplayTime } : {}),
              paceBaseM: topPaceBaseM,
              ...(topDisplayPace ? { displayPace: topDisplayPace } : {}),
              activityId: item.activityId ?? undefined,
              activityTime: item.activityTime ?? undefined,
            };
          }),
        };
      })
      .filter(Boolean);

    return {
      sportType,
      mode,
      unitSystem,
      range: {
        from: from?.format('YYYY-MM-DD'),
        to: to?.format('YYYY-MM-DD'),
      },
      itemCount: entries.length,
      items: entries,
    };
  }

  /**
   * pmc.range
   * 查询指定日期范围内的 PMC（ATL/CTL/TSB 与 dailyValue），并按日/周聚合输出
   */
  async pmcRange(
    ctx: AiToolContext,
    input: { from: string; to: string; granularity?: 'day' | 'week' },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const from = dayjs.utc(input?.from).startOf('day');
    const to = dayjs.utc(input?.to).startOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const days = to.diff(from, 'day') + 1;
    if (days > MAX_SERVER_QUERY_DAYS) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.date_range_too_large') ??
          `Date range too large (max ${MAX_SERVER_QUERY_DAYS} days)`,
      });
    }

    const fromStr = from.format('YYYY-MM-DD');
    const toStr = to.format('YYYY-MM-DD');
    const horizon = resolveMetricHorizon({
      archetype: 'dual_panel_pmc',
      metricKey: 'pmcCombined',
      from: fromStr,
      to: toStr,
      lang: ctx.lang,
      requestedGranularity:
        input?.granularity === 'week'
          ? 'WEEK'
          : input?.granularity === 'day'
            ? 'DAY'
            : undefined,
    });

    const records = await ctx.pmc.listRange(
      userId,
      from.toDate(),
      to.endOf('day').toDate(),
      { orderBy: 'asc' },
    );

    const aggregated = aggregatePmcRecords({
      records,
      from: fromStr,
      to: toStr,
      granularity: horizon.suppressed
        ? 'YEAR'
        : horizon.granularity === 'WEEK'
          ? 'WEEK'
          : 'DAY',
      calendarWeekStart: ctx.calendarWeekStart,
    });

    const legacyGranularity: 'day' | 'week' =
      horizon.granularity === 'DAY' ? 'day' : 'week';

    const points = horizon.suppressed
      ? []
      : aggregated.points.map((p) => ({
          date: p.key,
          ...(p.load !== null ? { dailyValue: p.load } : {}),
          ...(p.atl !== null ? { ATL: p.atl } : {}),
          ...(p.ctl !== null ? { CTL: p.ctl } : {}),
          ...(p.tsb !== null ? { TSB: p.tsb } : {}),
        }));

    return {
      from: fromStr,
      to: toStr,
      granularity: legacyGranularity,
      resolvedGranularity: horizon.granularity,
      aggregationMethod: horizon.aggregationMethod,
      downsampled: horizon.downsampled,
      ...(horizon.truncationNote
        ? { truncationNote: horizon.truncationNote }
        : {}),
      ...(horizon.suppressionReason
        ? { cardSuppressedReason: horizon.suppressionReason }
        : {}),
      points,
      yearlySummary: aggregated.yearlySummary,
      horizon,
      aggregated,
      summary: {
        activeDays: aggregated.activeDays,
        restDays: aggregated.restDays,
        totalLoad: aggregated.totalLoad,
        avgDailyLoad: aggregated.avgDailyLoad,
        ...(aggregated.latest ? { latest: aggregated.latest } : {}),
        ...(aggregated.earliest ? { earliest: aggregated.earliest } : {}),
        ...(aggregated.peakCtl ? { peakCtl: aggregated.peakCtl } : {}),
      },
    };
  }

  /**
   * training.aggregate
   *
   * 通用训练统计读取端口。模型只提交语义查询；聚合、单位、时区、覆盖率和
   * 完整性均由服务端确定。可视化工具也复用这里，避免模型自行拼数字。
   */
  async trainingAggregate(
    ctx: AiToolContext,
    input: TrainingAnalysisQuery,
    resolvedTimezone?: string,
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const normalizedSportTypes: string[] = [];
    if (Array.isArray(input?.sportTypes)) {
      for (const rawSport of input.sportTypes) {
        const normalized =
          input.source === 'ACTIVITIES'
            ? this.normalizeActivityFilterSportType(rawSport)
            : this.normalizeSportType(rawSport);
        if (!normalized) {
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.COMMON,
            message: `Unsupported sportType filter "${rawSport}" for ${input.source}`,
          });
        }
        if (!normalizedSportTypes.includes(normalized)) {
          normalizedSportTypes.push(normalized);
        }
      }
    }

    const inputToValidate: TrainingAnalysisQuery = Array.isArray(
      input?.sportTypes,
    )
      ? { ...input, sportTypes: normalizedSportTypes }
      : input;

    try {
      assertTrainingAnalysisQuery(inputToValidate);
    } catch (error) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          error instanceof Error
            ? error.message
            : 'Invalid training analysis query',
      });
    }

    const userTimezone =
      resolvedTimezone ??
      (await ctx.userService.getPreferredTimezone(userId)) ??
      ctx.currentTurnCalendar?.timezone ??
      'UTC';
    const from = dayjs
      .tz(String(input?.from ?? ''), userTimezone)
      .startOf('day');
    const to = dayjs.tz(String(input?.to ?? ''), userTimezone).endOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }
    const rangeDays = to.startOf('day').diff(from.startOf('day'), 'day') + 1;
    if (rangeDays > MAX_TRAINING_ANALYSIS_QUERY_DAYS) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.date_range_too_large') ??
          `Date range too large (max ${MAX_TRAINING_ANALYSIS_QUERY_DAYS} days)`,
      });
    }

    const effectiveGroupBy =
      rangeDays > 365 && input.groupBy === 'DAY' ? 'MONTH' : input.groupBy;

    const query: TrainingAnalysisQuery = {
      ...input,
      groupBy: effectiveGroupBy,
      from: from.format('YYYY-MM-DD'),
      to: to.format('YYYY-MM-DD'),
      sportTypes: normalizedSportTypes,
      limit:
        input.limit == null
          ? undefined
          : Math.max(1, Math.min(200, Math.floor(Number(input.limit) || 1))),
    };

    if (query.source === 'METRICS') {
      const hasFitnessMetric = query.measures.some(
        (measure) => !['WEIGHT', 'HEIGHT'].includes(measure),
      );
      query.metricSource = hasFitnessMetric
        ? (input.metricSource ?? 'ESTIMATED')
        : undefined;
      if (
        query.measures.every((measure) =>
          ['VO2_MAX', 'WEIGHT', 'HEIGHT'].includes(measure),
        )
      )
        query.sportTypes = [];
      return readTrainingMetricHistory({
        users: this.users(ctx),
        userId,
        query,
        timezone: userTimezone,
        calendarWeekStart: ctx.calendarWeekStart,
      });
    }

    if (query.source === 'PMC') {
      const records = await ctx.pmc.listRange(
        userId,
        dayjs.utc(query.from).startOf('day').toDate(),
        dayjs.utc(query.to).endOf('day').toDate(),
        { orderBy: 'asc' },
      );
      return buildPmcTrainingDataset({
        query,
        timezone: userTimezone,
        records,
        calendarWeekStart: ctx.calendarWeekStart,
      });
    }

    const explicitLimit = query.limit;
    const take =
      explicitLimit != null
        ? Math.min(250, explicitLimit + 20)
        : MAX_TRAINING_ANALYSIS_ACTIVITIES + 1;
    const aggregateSportFilter = buildAiSportTypesPrismaFilter(
      query.sportTypes,
    );
    const rawActivities = await this.activities(ctx).findMany({
      where: readyActivityWhere({
        userId,
        startTime: {
          gte: from.subtract(1, 'day').toDate(),
          lte: to.add(1, 'day').toDate(),
        },
        ...(aggregateSportFilter ? { AND: [aggregateSportFilter] } : {}),
      }),
      orderBy: { startTime: 'desc' },
      take,
      select: {
        ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
        hashId: true,
        timerTime: true,
        elapsedTime: true,
        distance: true,
        avgHeartRate: true,
        avgPower: true,
      },
    });
    const activities = rawActivities.filter((row) => {
      const localDate = resolveActivityLocalDateFromRow(row, userTimezone);
      return Boolean(
        localDate && localDate >= query.from && localDate <= query.to,
      );
    });
    const resourceTruncated =
      explicitLimit == null &&
      activities.length > MAX_TRAINING_ANALYSIS_ACTIVITIES;
    return buildActivityTrainingDataset({
      query,
      timezone: userTimezone,
      activities: activities.slice(
        0,
        explicitLimit ?? MAX_TRAINING_ANALYSIS_ACTIVITIES,
      ),
      truncated: resourceTruncated,
      calendarWeekStart: ctx.calendarWeekStart,
    });
  }

  /**
   * compare.blocks
   * 对比两个时间段的训练负荷与强度分布（HR/POWER zones）
   */
  async compareBlocks(
    ctx: AiToolContext,
    input: {
      periodA: { from: string; to: string };
      periodB: { from: string; to: string };
    },
  ) {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }

    const parsePeriod = (p: { from: string; to: string }) => ({
      from: dayjs.utc(p.from).startOf('day'),
      to: dayjs.utc(p.to).startOf('day'),
    });
    const a = parsePeriod(input.periodA);
    const b = parsePeriod(input.periodB);
    if (
      !a.from.isValid() ||
      !a.to.isValid() ||
      !b.from.isValid() ||
      !b.to.isValid()
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }
    if (a.to.isBefore(a.from) || b.to.isBefore(b.from)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }

    const daysBetween = (from: dayjs.Dayjs, to: dayjs.Dayjs) =>
      to.diff(from, 'day') + 1;
    const daysA = daysBetween(a.from, a.to);
    const daysB = daysBetween(b.from, b.to);
    const maxDays = 120;
    if (daysA > maxDays || daysB > maxDays) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.date_range_too_large') ??
          `Date range too large (max ${maxDays} days per block)`,
      });
    }

    const preferredTimezone =
      ctx.currentTurnCalendar?.timezone ??
      (typeof ctx.userService?.getPreferredTimezone === 'function'
        ? await ctx.userService.getPreferredTimezone(userId)
        : null);
    const athleteTimezone = preferredTimezone || 'UTC';

    const [pmcA, pmcB] = await Promise.all([
      ctx.pmc.listRange(userId, a.from.toDate(), a.to.endOf('day').toDate()),
      ctx.pmc.listRange(userId, b.from.toDate(), b.to.endOf('day').toDate()),
    ]);

    const sumLoad = (xs: Array<{ dailyValue: number | null }>) =>
      xs.reduce((s, x) => s + (x.dailyValue ?? 0), 0);
    const countActive = (xs: Array<{ dailyValue: number | null }>) =>
      xs.filter((x) => (x.dailyValue ?? 0) >= 10).length;

    const totalLoadA = sumLoad(pmcA);
    const totalLoadB = sumLoad(pmcB);
    const activeDaysA = countActive(pmcA);
    const activeDaysB = countActive(pmcB);

    const zoneSummary = async (period: { from: string; to: string }) => {
      const localFrom = dayjs.tz(period.from, athleteTimezone).startOf('day');
      const localTo = dayjs.tz(period.to, athleteTimezone).endOf('day');
      const acts = await this.activityQuery.getActivitiesWithZonesForAi({
        userId,
        from: localFrom.toDate(),
        to: localTo.toDate(),
      });

      const byType = new Map<string, Map<string, number>>();
      const totalByType = new Map<string, number>();

      for (const a of acts) {
        for (const z of a.activityZones ?? []) {
          const zoneType = String(z.zoneType);
          const name = String(z.name ?? '');
          const duration = Number(z.duration ?? 0);
          if (!zoneType || !name || !Number.isFinite(duration) || duration <= 0)
            continue;
          const m = byType.get(zoneType) ?? new Map<string, number>();
          m.set(name, (m.get(name) ?? 0) + duration);
          byType.set(zoneType, m);
          totalByType.set(
            zoneType,
            (totalByType.get(zoneType) ?? 0) + duration,
          );
        }
      }

      const out: Array<{
        zoneType: 'HEART_RATE' | 'POWER';
        totals: ZoneTotals[];
      }> = [];
      for (const [zoneType, m] of byType.entries()) {
        if (zoneType !== 'HEART_RATE' && zoneType !== 'POWER') continue;
        const total = totalByType.get(zoneType) ?? 0;
        const totals = [...m.entries()]
          .map(([name, duration_s]) => {
            const roundedSec = Math.round(duration_s);
            const displayTime = formatDurationHms(roundedSec);
            return {
              name,
              duration_s: roundedSec,
              durationMin: round(roundedSec / 60, 1),
              ...(displayTime ? { displayTime } : {}),
              percent:
                total > 0 ? Math.round((duration_s / total) * 1000) / 10 : 0,
            };
          })
          .sort((x, y) => y.duration_s - x.duration_s)
          .slice(0, 10);
        out.push({ zoneType, totals });
      }
      return out;
    };

    const [zonesA, zonesB] = await Promise.all([
      zoneSummary(input.periodA),
      zoneSummary(input.periodB),
    ]);

    return {
      periodA: {
        from: a.from.format('YYYY-MM-DD'),
        to: a.to.format('YYYY-MM-DD'),
        days: daysA,
        totalLoad: Number(totalLoadA.toFixed(1)),
        activeDays: activeDaysA,
      },
      periodB: {
        from: b.from.format('YYYY-MM-DD'),
        to: b.to.format('YYYY-MM-DD'),
        days: daysB,
        totalLoad: Number(totalLoadB.toFixed(1)),
        activeDays: activeDaysB,
      },
      delta: {
        totalLoad: Number((totalLoadA - totalLoadB).toFixed(1)),
        totalLoadPct:
          totalLoadB > 0
            ? round(((totalLoadA - totalLoadB) / totalLoadB) * 100, 1)
            : null,
        activeDays: activeDaysA - activeDaysB,
        avgDailyLoad: Number(
          (
            totalLoadA / Math.max(daysA, 1) -
            totalLoadB / Math.max(daysB, 1)
          ).toFixed(1),
        ),
      },
      zones: { periodA: zonesA, periodB: zonesB },
    };
  }

  /**
   * strength.summary
   * Query strength training volume, sessions, and warmup/working/failure set breakdown.
   */
  async strengthSummary(
    ctx: AiToolContext,
    input: {
      from?: string;
      to?: string;
      days?: number;
      metric?: 'totalVolumeKg' | 'sessions' | 'totalSets';
    },
  ): Promise<StrengthSummaryData> {
    const userId = ctx.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: ctx.i18n.t('common.error.missing_user_id'),
      });
    }
    const clock = ctx.currentTurnCalendar
      ? {
          athleteLocalToday: ctx.currentTurnCalendar.date,
          athleteTimezone: ctx.currentTurnCalendar.timezone,
        }
      : await this.currentTime(ctx);
    const athleteTimezone = clock.athleteTimezone || 'UTC';
    const today = clock.athleteLocalToday;
    const toStr = input.to ?? today;
    const fromStr =
      input.from ??
      dayjs
        .utc(toStr)
        .subtract(Math.max(1, (input.days ?? 30) - 1), 'day')
        .format('YYYY-MM-DD');

    const from = dayjs.tz(fromStr, athleteTimezone).startOf('day');
    const to = dayjs.tz(toStr, athleteTimezone).endOf('day');
    if (!from.isValid() || !to.isValid() || to.isBefore(from)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          ctx.i18n.t('common.error.invalid_date_range') ?? 'Invalid date range',
      });
    }
    const days = dayjs.utc(toStr).diff(dayjs.utc(fromStr), 'day') + 1;
    if (days > MAX_SERVER_QUERY_DAYS) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: `Date range too large (max ${MAX_SERVER_QUERY_DAYS} days)`,
      });
    }

    const prevFromStr = dayjs
      .utc(fromStr)
      .subtract(days, 'day')
      .format('YYYY-MM-DD');
    const prevStart = dayjs.tz(prevFromStr, athleteTimezone).startOf('day');

    const rows = await this.activities(ctx).findMany({
      where: readyActivityWhere({
        userId,
        mergedIntoActivityId: null,
        startTime: { gte: prevStart.toDate(), lte: to.toDate() },
        OR: [
          { sportDefinitionCode: 'STRENGTH_TRAINING' },
          { strengthExercises: { some: {} } },
        ],
      }),
      select: {
        id: true,
        startTime: true,
        timezone: true,
        timerTime: true,
        elapsedTime: true,
        strengthExercises: {
          select: {
            sets: {
              select: {
                setType: true,
                completedReps: true,
                loadType: true,
                loadValue: true,
                loadUnit: true,
                actualRpe: true,
                actualRir: true,
              },
            },
          },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    type Bucket = StrengthSummaryData['current'];
    const emptyBucket = (): Bucket => ({
      sessions: 0,
      totalSets: 0,
      warmupSets: 0,
      workingSets: 0,
      failureSets: 0,
      totalReps: 0,
      totalVolumeKg: 0,
      durationSeconds: 0,
    });

    const current = emptyBucket();
    const previous = emptyBucket();
    const dailyMap = new Map<string, Bucket>();
    if (days <= 365) {
      for (let i = 0; i < days; i += 1) {
        const key = dayjs.utc(fromStr).add(i, 'day').format('YYYY-MM-DD');
        dailyMap.set(key, emptyBucket());
      }
    }

    for (const row of rows) {
      if (!row.startTime) continue;
      const localDayKey =
        formatActivityTemporalFacts({
          startTime: row.startTime,
          activityTimezone: row.timezone,
          athleteTimezone,
          sportDefinitionCode: 'STRENGTH_TRAINING',
          preferAthleteTimezone: true,
        })?.localDate ?? dayjs.utc(row.startTime).format('YYYY-MM-DD');
      if (localDayKey < prevFromStr || localDayKey > toStr) continue;
      const inCurrent = localDayKey >= fromStr && localDayKey <= toStr;
      const target = inCurrent ? current : previous;
      const dayKey = inCurrent ? localDayKey : null;
      const dayBucket = dayKey ? dailyMap.get(dayKey) : undefined;
      const duration = Math.round(
        Number(row.timerTime ?? row.elapsedTime ?? 0) || 0,
      );
      let setsCount = 0;
      let warmupCount = 0;
      let workingCount = 0;
      let failureCount = 0;
      let repsCount = 0;
      let volumeKg = 0;

      for (const exercise of row.strengthExercises) {
        for (const set of exercise.sets) {
          setsCount += 1;
          const isWarmup = set.setType === 'WARMUP';
          const isFailure =
            !isWarmup &&
            ((set.actualRpe != null && set.actualRpe >= 9.5) ||
              (set.actualRir != null && set.actualRir <= 0.5));
          if (isWarmup) warmupCount += 1;
          else if (isFailure) failureCount += 1;
          else workingCount += 1;
          const reps = Number(set.completedReps ?? 0) || 0;
          repsCount += reps;
          volumeKg += setVolumeKg(set) ?? 0;
        }
      }

      const addTo = (b: Bucket) => {
        b.sessions += 1;
        b.totalSets += setsCount;
        b.warmupSets += warmupCount;
        b.workingSets += workingCount;
        b.failureSets += failureCount;
        b.totalReps += repsCount;
        b.totalVolumeKg += volumeKg;
        b.durationSeconds += duration;
      };
      addTo(target);
      if (dayBucket) addTo(dayBucket);
    }

    const roundBucket = (b: Bucket): Bucket => ({
      ...b,
      totalVolumeKg: Math.round(b.totalVolumeKg),
    });

    return {
      metric: input.metric ?? 'totalVolumeKg',
      from: fromStr,
      to: toStr,
      days,
      current: roundBucket(current),
      previous: roundBucket(previous),
      daily: [...dailyMap.entries()].map(([date, b]) => ({
        date,
        ...roundBucket(b),
      })),
    };
  }
}
