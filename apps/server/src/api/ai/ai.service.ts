import {
  isSelfHostModeEnabled,
  MAX_SAFE_TIMEOUT_MS,
  parsePositiveIntEnv,
} from '@/utils/config-number.util';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import {
  projectStartDecisionCards,
  startDecisionCardIds,
} from './core/coach-start-card-state';
import { CoachFactContextService } from './core/coach-fact-context.service';
import { resolveAthleteClock } from './core/athlete-relative-day';
import { HealthDataQueryService } from '@/health-data/health-data-query.service';
import { powerService } from '@/power/power.service';
import { isTrainingVisualizationV2 } from '@shared/training-exploration';
import { queryTrainingExploration } from './core/training-exploration';
import {
  loadReferencedCoachQuestion,
  restoreReferencedQuestion,
} from './core/coach-question-reference';
import { fitnessConfirmationFromQuestion } from './fitness-assessment-confirmation';
import { parseFitnessUserAction } from '@shared/fitness-assessment';
import { FitnessCalculationService } from '@/fitness-calculation/fitness-calculation.service';
import { FitnessAssessmentApplyService } from './fitness-assessment-apply.service';
import { FitnessAssessmentFollowupService } from './fitness-assessment-followup.service';
import type {
  FitnessConfirmation,
  FitnessTrackingReply,
  FitnessProtocolReply,
} from '@shared/fitness-assessment';
import { sanitizeCoachAssistantTextForLocale } from '@shared/coach-reply-language';
import { PrismaService } from '@/prisma/prisma.service';
import {
  isTrainingVisualizationV1,
  TRAINING_METRIC_SOURCES,
  type TrainingMetricSource,
} from '@shared/training-visualization';
import { isCoachHealthVisualization } from '@shared/ai-coach-schema';
import { buildTrainingVisualization } from './core/training-analytics';
import { readCoachHealthVisualization } from './core/coach-health-visualization';
import type {
  AiToolContext,
  CoachQuestionResponseState,
} from './core/tool.types';
import { extractCoachQuestionResponseOptionLabels } from './core/coach-message.util';
import {
  Injectable,
  ConflictException,
  GoneException,
  Inject,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';

import { UserService } from '../user/user.service';
import { $Enums, AiUsageKind, type Prisma } from '@prisma/client';
import type { AiModelPurpose } from '@shared/ai-model';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import {
  AiCoachMessageRole,
  AiCoachSessionType,
  AiCoachReviewScope,
} from '@prisma/client';
import { I18nService } from 'nestjs-i18n';
import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');
import { AthleteStateAgentService } from './athlete-state/athlete-state-agent.service';
import {
  ATHLETE_STATE_SKILL,
  ATHLETE_STATE_TOOLS,
} from './core/skills/athleteState.skill';
import { streamCoachAnswer } from './core/tool-loop-agent.runtime';
import { readPlanScheduleEvidence } from './core/plan-schedule-evidence';
import { runMainCoachAgent } from './agents/main-coach-agent';
import {
  confirmTrainingAdjustment,
  streamTrainingAdjustment,
} from './agents/training-adjustment-agent';
import {
  reviewExplanationPayload,
  type ReviewExplanationEvidence,
} from './agents/coach-explainer-agent';
import { previewTextForLog } from './core/safe-json-preview';
import { asRecord, sha256Hex, stableJson } from './core/ai-common.util';
import {
  createCoachClient,
  getCoachModel,
  getCoachBaseUrlForLog,
  getCoachUpstreamProvider,
  isCoachUpstreamConfigured,
} from './core/coach-upstream.adapter';
import { parseCoachQuestionReplyLikeToolResultPayload } from '@shared/ai-coach-schema';
import type { CoachTurnErrorData } from '@shared/coach-turn-error';
import type {
  CoachAssistantMessageBody,
  CoachQueryYield,
  CoachUserMessageBody,
} from './core/coach-query-yield';
import { getCoachTools } from './core/tool.registry';
import { CoachToolsService } from './core/coach-tools.service';
import { CoachActionService } from './core/coach-action.service';
import { AiUsageService, parseOpenAIUsage } from './ai-usage.service';
import { PlanService } from '../plan/plan.service';
import { PlanQueryService } from '../plan/application/plan-query.service';
import { PlanExecutionContextService } from '../plan/plan-execution-context.service';
import { ActivityService } from '../activity/activity.service';
import { ActivityReadService } from '../activity/activity-read.service';
import { UserQueryService } from '../user/user-query.service';
import { aiOperationError } from './ai-operation.error';
import { ActivityAiReviewService } from '../activity/activity-ai-review.service';
import { PMCService } from '@/training-load/pmc.service';
import { ReviewDigestQueryService } from '@/review/review-digest-query.service';
import { CoachBranchingService } from './coach-branching.service';
import { CoachPendingProposalService } from './coach-pending-proposal.service';
import { buildActivityReviewGenerationContext } from './activity-coach-unified-input';
import {
  ACTIVITY_AI_REVIEW_PROMPT_VERSION,
  ACTIVITY_COACH_EVIDENCE_VERSION,
} from './activity-coach.constants';
import {
  ACTIVITY_REVIEW_TASK_INSTRUCTIONS_REVISION,
  buildActivityReviewTaskInstructions,
  compileActivityCoachMessages,
  formatActivityCoachCompiledPromptLog,
  validateActivityReviewMarkdown,
} from './activity-coach-envelope';
import { resolveCoachActiveSkill } from './core/coach-skill-resolution';
import { getCoachSkillByName } from './core/skill.registry';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { resolveSupportedLocale } from '@/utils/locale.util';
import {
  buildStoredCoachUiMessageEnvelope,
  buildHistoryMessages,
  hasVisibleTextMessageBlock,
  isNonVisibleCoachTextPayload,
  isRollingPlanBrief,
  isStoredCoachTurnFailureRow,
  mutationAppliedActionIds,
  projectMutationAppliedUndoStates,
  sanitizeStoredCoachMessageForClient,
  hasStoredCoachMetricCard,
  shouldReplayStoredCoachMessageToProvider,
  type StoredCoachMessageRow,
} from './core/coach-history-messages';
import {
  resolveCoachDsmlLeakFallbackCopy,
  sanitizeCoachDsmlLeakForDisplay,
} from './core/coach-dsml-leak-guard';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { ExternalProviderStatusQueryService } from '@/integrations/external-provider/external-provider-status-query.service';
import { ActivitySeriesQueryService } from '@/api/activity/activity-series-query.service';
import { TrainingDataCoverageQueryService } from './core/training-data-coverage-query.service';
import { CoachRunStore } from './coach-run-store.service';
import { isPlanScheduleRetryPrompt } from './core/plan-schedule-state';
import {
  AI_OPERATION_LEDGER,
  type AiOperationLedger,
} from './ai-operation-ledger.port';
import {
  executeAnonymousCoachTask,
  executeBackgroundCoachTask,
} from './core/coach-task-runtime';
import { CoachTaskResultValidationError } from './core/coach-task-result-error';
import type { CoachTurnInput } from './core/coach-turn-input';
import { WorkoutService } from '../workout/workout.service';
import { WorkoutDefinitionService } from '../workout/workout-definition.service';
import { PlanLoadEstimatorService } from '../plan/plan-load-estimator.service';
import {
  coachSafetyConcern,
  resolveCoachTurnLanguage,
  urgentCoachSafetyReply,
  withCoachSafetyReminder,
  type CoachTurnLanguageResolution,
} from './core/coach-safety-policy';
import {
  currentDecisionConfirmation,
  currentDecisionConfirmationId,
} from './core/coach-workout-change';
import { CoachMemoryExtractionEnqueuer } from './memory/coach-memory-extraction-enqueuer.service';
import { AthleteMemoryQueryService } from '@/athlete-memory/application/athlete-memory-query.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import type { AmbientMemoryContext } from '@/athlete-memory/application/ambient-memory-context.service';
import { MEMORY_POLICY_VERSION } from '@/athlete-memory/domain/memory-document';
import { readPublicDemoText } from '@/public-demo/public-demo-localized-text';
import {
  WEB_EVIDENCE_GATEWAY,
  type WebEvidenceGateway,
} from './core/web-evidence.gateway';
import { isLocalCoachModel } from './core/local-model-timeout.util';

dayjs.extend(utc);
dayjs.extend(timezone);
import * as crypto from 'crypto';
const DEFAULT_AI_COACH_COMPRESS_TIMEOUT_MS = 6_000;
const DEFAULT_LOCAL_AI_COACH_COMPRESS_TIMEOUT_MS = 60_000;
const MIN_AI_COACH_COMPRESS_TIMEOUT_MS = 1_000;
const MAX_AI_COACH_COMPRESS_TIMEOUT_MS = 3_600_000;
const MAX_COACH_RECENT_TURNS = Math.floor(MAX_SAFE_TIMEOUT_MS / 2);

export function resolveCoachRecentTurns(
  raw = process.env.AI_COACH_RECENT_TURNS,
): number {
  return parsePositiveIntEnv(raw, 8, {
    min: 1,
    max: MAX_COACH_RECENT_TURNS,
  });
}

export function resolveCoachCompressTimeoutMs(
  raw?: string,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const effectiveRaw =
    raw === undefined ? env.AI_COACH_COMPRESS_TIMEOUT_MS : raw;
  const defaultTimeoutMs = isLocalCoachModel(undefined, undefined, env)
    ? DEFAULT_LOCAL_AI_COACH_COMPRESS_TIMEOUT_MS
    : DEFAULT_AI_COACH_COMPRESS_TIMEOUT_MS;
  return parsePositiveIntEnv(effectiveRaw, defaultTimeoutMs, {
    min: MIN_AI_COACH_COMPRESS_TIMEOUT_MS,
    max: MAX_AI_COACH_COMPRESS_TIMEOUT_MS,
  });
}

function buildUserMessageBody(content: string): CoachUserMessageBody {
  return { content: [{ type: 'text', text: content }] };
}

function buildAssistantMessageBody(content: string): CoachAssistantMessageBody {
  const trimmed = String(content ?? '').trim();
  return { content: trimmed ? [{ type: 'text', text: trimmed }] : [] };
}

type ActivityAnalysisStreamChunk = {
  choices: Array<{ delta?: { content?: string } }>;
  usage?: unknown;
  __activityReviewId?: string;
};

type LanguageRepair = { reviewId: string; evidenceHash: string };
type ActivityGenerationRoute =
  | { kind: 'USER_GENERATE' }
  | { kind: 'PLATFORM_LANGUAGE_REPAIR'; languageRepair: LanguageRepair };

type ActivityReviewOptions = {
  lockedAt: Date;
  joinOnly?: boolean;
  callerManagedOperationId?: string;
  useCache?: boolean;
  allowWithoutConsent?: boolean;
  languageRepair?: LanguageRepair;
  priorSucceeded?: Awaited<
    ReturnType<ActivityAiReviewService['beginManualReview']>
  >['priorSucceeded'];
};

type ActivityAnalysisResult = { content: string; reviewId: string };

export type AiTrainingAdviceWeatherContext = {
  status?: 'unavailable' | 'available';
  summary?: string | null;
  temperatureC?: number | null;
  feelsLikeC?: number | null;
  precipitationProbability?: number | null;
  windKph?: number | null;
  airQuality?: string | null;
};

export type AiTrainingAdviceContext = {
  locale?: string;
  date?: string;
  weekday?: string;
  timezone?: string | null;
  surface?: string;
  factHash?: string | null;
  contextId?: string | null;
  dayCompletionState?: string | null;
  activePlan?: {
    title?: string | null;
    goal?: string | null;
    periodWeeks?: number | null;
    currentWeekIndex?: number | null;
  } | null;
  todayWorkouts?: Array<{
    title?: string | null;
    sport?: string | null;
    duration?: string | null;
    status?: string | null;
    focus?: string | null;
  }>;
  tomorrowWorkouts?: Array<Record<string, unknown>>;
  nextWorkouts?: Array<Record<string, unknown>>;
  currentWorkout?: Record<string, unknown> | null;
  load?: {
    currentWeekLoad?: number | null;
    previousWeekLoad?: number | null;
    loadDrift?: number | null;
    ctl?: number | null;
    atl?: number | null;
    tsb?: number | null;
  };
  recentActivity?: {
    title?: string | null;
    sportType?: string | null;
    startTime?: string | null;
    durationMinutes?: number | null;
    distanceKm?: number | null;
    load?: number | null;
    status?: string | null;
  } | null;
  linkedActivities?: unknown[];
  unlinkedActivities?: unknown[];
  recentEvents?: unknown[];
  coachState?: {
    decisionReadStatus?: 'AVAILABLE' | 'UNAVAILABLE' | 'NOT_APPLICABLE';
    decisions?: Array<Record<string, unknown>>;
    recentReviews?: Array<Record<string, unknown>>;
  };
  coachStateHash?: string | null;
  weather?: AiTrainingAdviceWeatherContext | null;
  weatherImpact?: import('@/weather/weather.types').TodayWeatherImpact | null;
  _timingHints?: Record<string, unknown>;
  [key: string]: unknown;
};

export type AiTrainingAdviceResult = {
  summary: string;
  tags: string[];
  coachDecisionHandling?: Array<{
    decisionId: string;
    handling: 'FOLLOW' | 'CONDITIONAL' | 'DEPART' | 'HISTORY' | 'IGNORE';
    reason: string | null;
  }>;
};

/** Upper bound of consecutive trailing failure rows inspected on retry. */
const COACH_TAIL_FAILURE_SCAN_LIMIT = 20;

function deriveCoachSessionTitle(raw: string): string | null {
  const compact = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!compact) return null;

  if (isNonVisibleCoachTextPayload(compact)) {
    return null;
  }

  return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
}

export { AnonymousCoachTaskExecutionError } from './core/coach-task-runtime';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private prisma: PrismaService,
    private userService: UserService,
    private coachTools: CoachToolsService,
    private readonly i18n: I18nService,
    private readonly coachActions: CoachActionService,
    private readonly planService: PlanService,
    private readonly planQuery: PlanQueryService,
    private readonly planExecutionContext: PlanExecutionContextService,
    private readonly activityService: ActivityService,
    private readonly activityAiReviewService: ActivityAiReviewService,
    private readonly coachBranching: CoachBranchingService,
    private readonly pmcService: PMCService,
    private readonly reviewDigests: ReviewDigestQueryService,
    private readonly activityRead: ActivityReadService,
    private readonly users: UserQueryService,
    private readonly aiDataConsent: AiDataConsentService,
    private readonly integrationStatus: ExternalProviderStatusQueryService,
    private readonly activitySeries: ActivitySeriesQueryService,
    private readonly trainingDataCoverage: TrainingDataCoverageQueryService,
    private readonly workoutService: WorkoutService,
    private readonly workoutDefinitions: WorkoutDefinitionService,
    private readonly planLoadEstimator: PlanLoadEstimatorService,
    private readonly aiUsage: AiUsageService,
    private readonly coachRuns: CoachRunStore,
    @Inject(AI_OPERATION_LEDGER)
    private readonly operations: AiOperationLedger,
    @Inject(WEB_EVIDENCE_GATEWAY)
    private readonly webEvidence: WebEvidenceGateway,
    @Optional()
    private readonly fitnessCalculations?: FitnessCalculationService,
    @Optional() private readonly fitnessApply?: FitnessAssessmentApplyService,
    @Optional()
    private readonly fitnessFollowup?: FitnessAssessmentFollowupService,
    @Optional()
    private readonly memoryExtraction?: CoachMemoryExtractionEnqueuer,
    @Optional()
    private readonly athleteMemory?: AthleteMemoryQueryService,
    @Optional()
    private readonly memoryCommands?: AthleteMemoryDocumentService,
    @Optional() private readonly athleteStateAgent?: AthleteStateAgentService,
    @Optional() private readonly healthData?: HealthDataQueryService,
    @Optional() private readonly factContext?: CoachFactContextService,
    @Optional() private readonly power?: powerService,
    @Optional() private readonly calendarDrafts?: PlanCalendarDraftService,
    @Optional() private readonly pendingProposals?: CoachPendingProposalService,
    @Optional()
    private readonly memoryPreferences?: AthleteMemoryPreferenceService,
  ) {}

  async assertAthleteStateAccess(userId: string) {
    if (!this.athleteStateAgent)
      throw new Error('ATHLETE_STATE_RUNTIME_UNAVAILABLE');
    await this.athleteStateAgent.assertEligible(userId);
  }

  /**
   * 获取 AI Coach 所使用的模型名称（按上游 provider 读取环境变量）
   */
  private getCoachModel(options?: { thinking?: boolean }) {
    return getCoachModel(options);
  }

  getActivityAnalysisRuntime(purpose: AiModelPurpose) {
    const upstream = this.resolveActivityAnalysisUpstream();
    const model =
      upstream.provider === 'legacy-dashscope'
        ? upstream.model
        : this.getCoachModel({ thinking: purpose === 'REASONING' });
    return { provider: upstream.provider, model, baseURL: upstream.baseURL };
  }

  private resolveActivityAnalysisUpstream(): {
    model: string;
    provider: string;
    baseURL: string;
  } {
    // 活动分析沿用旧 DashScope 配置；若 Coach 已配置统一上游，则优先复用同一 OpenAI-compatible client。
    const explicitModel = String(process.env.AI_ANALYSIS_MODEL ?? '').trim();
    const provider = getCoachUpstreamProvider();

    if (provider) {
      const model = explicitModel || this.getCoachModel();
      return {
        model: model || 'qwen3.5-plus-2026-02-15',
        provider,
        baseURL: getCoachBaseUrlForLog(provider),
      };
    }

    if (isSelfHostModeEnabled()) {
      return {
        model: explicitModel,
        provider: 'disabled',
        baseURL: 'none',
      };
    }

    const apiKey = String(
      process.env.DASHSCOPE_API_KEY ?? process.env.OPENAI_API_KEY ?? '',
    ).trim();
    return {
      model: explicitModel || 'qwen3.5-plus-2026-02-15',
      provider: apiKey ? 'legacy-dashscope' : 'disabled',
      baseURL: process.env.DASHSCOPE_BASE_URL ?? 'none',
    };
  }

  private summarizeAnalysisMessageForLog(message: unknown) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return { role: 'unknown', content: previewTextForLog(message) };
    }
    const m = message as {
      role?: unknown;
      content?: unknown;
      tool_calls?: Array<{ function?: { name?: string; arguments?: unknown } }>;
    };
    return {
      role: typeof m.role === 'string' ? m.role : 'unknown',
      content:
        typeof m.content === 'string'
          ? previewTextForLog(m.content)
          : m.content == null
            ? null
            : previewTextForLog(m.content),
      toolCalls: Array.isArray(m.tool_calls)
        ? m.tool_calls.map((tc) => ({
            name: tc?.function?.name,
            args: previewTextForLog(tc?.function?.arguments, 300),
          }))
        : undefined,
    };
  }

  private async allocateCoachMessageSequence(
    tx: Prisma.TransactionClient,
    userId: string,
    safeSid: string,
  ): Promise<number> {
    // 在会话行上自增 nextSequence，保证并发写入时消息顺序仍由数据库事务决定。
    const row = await tx.aiCoachSession.update({
      where: { userId_id: { userId, id: safeSid } },
      data: { nextSequence: { increment: 1 } },
      select: { nextSequence: true },
    });
    return row.nextSequence - 1;
  }

  /**
   * 从数据库读取教练上下文：会话级 summary + 最近若干条消息（按 sequence）
   */
  private async loadCoachContextFromDb(
    userId: string,
    safeSid: string,
  ): Promise<{
    summary: string;
    rows: StoredCoachMessageRow[];
    questionRows: StoredCoachMessageRow[];
  }> {
    const maxTurnPairs = resolveCoachRecentTurns();
    const take = maxTurnPairs * 2;

    const sessionRow = await this.prisma.aiCoachSession.findUnique({
      where: { userId_id: { userId, id: safeSid } },
      select: { summary: true },
    });

    const rows = await this.prisma.aiCoachMessage.findMany({
      where: { userId, sessionId: safeSid },
      orderBy: { sequence: 'desc' },
      take,
      select: { role: true, content: true, message: true },
    });

    rows.reverse();

    // Keep confirmed choices independently of ordinary chat truncation. Only
    // question/reply rows are read; they are summarized, never replayed as tools.
    const questionRows = await this.prisma.aiCoachMessage.findMany({
      where: {
        userId,
        sessionId: safeSid,
        OR: [['legacyMessage', 'content'], ['content']].flatMap((path) => [
          {
            message: {
              path,
              array_contains: [{ type: 'tool_use', name: 'AskUserQuestion' }],
            },
          },
          {
            message: {
              path,
              array_contains: [
                {
                  type: 'tool_result',
                  content: { kind: 'coach_question_reply' },
                },
              ],
            },
          },
        ]),
      },
      orderBy: { sequence: 'desc' },
      take: 64,
      select: { role: true, content: true, message: true },
    });
    questionRows.reverse();

    const s = sessionRow?.summary?.trim();
    return {
      summary: s ? String(sessionRow.summary) : '',
      rows,
      questionRows,
    };
  }

  private textFromStoredBranchContent(content: unknown): string {
    const blocks = (content as { content?: unknown } | null)?.content;
    if (!Array.isArray(blocks)) {
      try {
        return JSON.stringify(content ?? {});
      } catch {
        return '';
      }
    }
    return blocks
      .map((block) => {
        if (!block || typeof block !== 'object' || Array.isArray(block)) {
          return '';
        }
        const b = block as { type?: unknown; text?: unknown };
        return b.type === 'text' && typeof b.text === 'string' ? b.text : '';
      })
      .join('')
      .trim();
  }

  private async loadCoachBranchContextFromDb(
    userId: string,
    branchId: string,
  ): Promise<{
    summary: string;
    rows: StoredCoachMessageRow[];
    reviewEvidence?: ReviewExplanationEvidence;
  }> {
    const branch = await this.prisma.coachBranch.findFirst({
      where: {
        id: branchId,
        context: { userId },
      },
      include: {
        context: {
          select: {
            id: true,
            planId: true,
            status: true,
            headEventSeq: true,
          },
        },
      },
    });
    if (!branch) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'Coach branch not found',
      });
    }

    const isReviewBranch = [
      'runtime_day_review',
      'runtime_week_review',
      'runtime_month_review',
    ].some((reason) => reason === branch.openReason);
    const [messages, systemMessages, compactions, decisions] =
      await Promise.all([
        this.prisma.coachBranchMessage.findMany({
          where: { branchId },
          orderBy: { msgSeq: 'asc' },
          take: parsePositiveIntEnv(
            process.env.AI_COACH_BRANCH_RECENT_MESSAGES,
            40,
          ),
          select: { role: true, content: true },
        }),
        this.prisma.coachBranchMessage.findMany({
          where: { branchId, role: 'system' },
          orderBy: { msgSeq: 'desc' },
          take: 5,
          select: { content: true },
        }),
        this.prisma.coachBranchCompaction.findMany({
          where: { branchId },
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: {
            summaryText: true,
            summaryJson: true,
            fromSeq: true,
            toSeq: true,
          },
        }),
        this.prisma.coachDecision.findMany({
          where: { branchId },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: {
            id: true,
            state: true,
            riskTier: true,
            decisionType: true,
            rationale: true,
            confidence: true,
            baseEventSeq: true,
            approvedAt: true,
            appliedAt: true,
            payload: isReviewBranch,
            commits: isReviewBranch ? { take: 1, select: { id: true } } : false,
            options: {
              select: {
                optionKey: true,
                title: true,
                isSelected: true,
              },
              orderBy: { createdAt: 'asc' },
            },
          },
        }),
      ]);

    const rows: StoredCoachMessageRow[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role:
          m.role === 'assistant'
            ? AiCoachMessageRole.ASSISTANT
            : m.role === 'user'
              ? AiCoachMessageRole.USER
              : AiCoachMessageRole.SYSTEM,
        content: this.textFromStoredBranchContent(m.content),
        message: m.content,
      }));

    const compactionText = compactions
      .map((c) => {
        const text = String(c.summaryText ?? '').trim();
        if (text) return `seq ${c.fromSeq}-${c.toSeq}: ${text}`;
        try {
          return `seq ${c.fromSeq}-${c.toSeq}: ${JSON.stringify(c.summaryJson ?? {})}`;
        } catch {
          return '';
        }
      })
      .filter(Boolean)
      .join('\n');

    const decisionText = decisions
      .map((d) => {
        const selected = d.options
          .filter((o) => o.isSelected)
          .map((o) => `${o.optionKey}${o.title ? `:${o.title}` : ''}`)
          .join(',');
        const options = d.options
          .map((o) => `${o.optionKey}${o.title ? `:${o.title}` : ''}`)
          .join(',');
        return [
          `decisionId=${d.id}`,
          `state=${d.state}`,
          `type=${d.decisionType}`,
          `risk=${d.riskTier}`,
          typeof d.confidence === 'number' ? `confidence=${d.confidence}` : '',
          typeof d.baseEventSeq === 'number'
            ? `baseEventSeq=${d.baseEventSeq}`
            : '',
          d.approvedAt ? `approvedAt=${d.approvedAt.toISOString()}` : '',
          d.appliedAt ? `appliedAt=${d.appliedAt.toISOString()}` : '',
          selected ? `selectedOption=${selected}` : '',
          options ? `options=${options}` : '',
          d.rationale ? `rationale=${d.rationale}` : '',
        ]
          .filter(Boolean)
          .join('; ');
      })
      .join('\n');

    const rebaseText = systemMessages
      .map((m) => {
        const c = m.content as Record<string, unknown> | null;
        if (!c || c.kind !== 'decision_rebase') return '';
        try {
          return JSON.stringify(c);
        } catch {
          return '';
        }
      })
      .filter(Boolean)
      .join('\n');

    const summary = [
      `Coach branch context: branchId=${branch.id}, contextId=${branch.contextId}, planId=${branch.context.planId}, branchStatus=${branch.status}, contextStatus=${branch.context.status}.`,
      `Base event seq=${branch.baseEventSeq}; current context head event seq=${branch.context.headEventSeq}.`,
      branch.openReason ? `Open reason: ${branch.openReason}.` : '',
      rebaseText
        ? `Rebase source. Treat the prior decision as historical context, not as already valid for the current head event sequence. Re-evaluate whether it still holds before drafting any replacement decision:\n${rebaseText}`
        : '',
      decisionText ? `Branch decisions:\n${decisionText}` : '',
      compactionText ? `Branch compactions:\n${compactionText}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    let reviewEvidence: ReviewExplanationEvidence | undefined;
    if (isReviewBranch) {
      for (const decision of decisions) {
        const parsed = reviewExplanationPayload.safeParse(decision.payload);
        if (!parsed.success) continue;
        reviewEvidence = {
          ...parsed.data,
          state: decision.state,
          rationale: decision.rationale,
          baseEventSeq: decision.baseEventSeq ?? branch.baseEventSeq,
          currentEventSeq: branch.context.headEventSeq,
          committed: (decision.commits?.length ?? 0) > 0,
        };
        break;
      }
    }
    return { summary, rows, reviewEvidence };
  }

  /**
   * 追加一条用户消息（仅写库，上下文以 DB 为准）
   *
   * 返回：
   * - 规范化后的 sid（为空则为 'default'）
   */
  async coachAppendUserTurn(params: {
    session: UserSession;
    sid?: string;
    lang: string;
    content: string;
    message?: CoachUserMessageBody | null;
  }): Promise<string> {
    // 只负责落库用户轮次；真正组装上下文与流式生成在 coachStream 中完成。
    const userId = params.session?.user?.id;
    if (!userId) return String(params.sid ?? '').trim() || 'default';
    const safeSid = String(params.sid ?? '').trim() || 'default';

    const content = String(params.content ?? '');
    const message = params.message ?? buildUserMessageBody(content);
    await this.prisma.$transaction(async (tx) => {
      await tx.aiCoachSession.upsert({
        where: { userId_id: { userId, id: safeSid } },
        create: {
          userId,
          id: safeSid,
          lang: params.lang,
        },
        update: { lang: params.lang },
      });

      // 失败后重试同一条提问：末条（忽略其后的失败提示行）已是相同 USER 文本时
      // 复用该行，并删除被本次重试取代的失败提示，避免「你好」叠两条。
      const { lastTurn, trailingFailureIds } = await this.findCoachTailTurn(
        tx,
        userId,
        safeSid,
      );
      if (
        lastTurn?.role === AiCoachMessageRole.USER &&
        lastTurn.content === content
      ) {
        if (trailingFailureIds.length > 0) {
          await tx.aiCoachMessage.deleteMany({
            where: { userId, id: { in: trailingFailureIds } },
          });
        }
        return;
      }

      const seq = await this.allocateCoachMessageSequence(tx, userId, safeSid);
      const userMessage = await tx.aiCoachMessage.create({
        data: {
          userId,
          sessionId: safeSid,
          role: AiCoachMessageRole.USER,
          content,
          message: buildStoredCoachUiMessageEnvelope({
            role: 'user',
            content,
            message,
          }) as unknown as Prisma.InputJsonValue,
          sequence: seq,
        },
      });
      await this.memoryExtraction?.enqueueEligibleMessage({
        tx,
        userId,
        sessionId: safeSid,
        sourceMessageId: userMessage.id,
        content,
        message,
      });

      const sess = await tx.aiCoachSession.findUnique({
        where: { userId_id: { userId, id: safeSid } },
      });
      if (sess && !sess.title && content.trim()) {
        const title = deriveCoachSessionTitle(content);
        if (title) {
          await tx.aiCoachSession.update({
            where: { userId_id: { userId, id: safeSid } },
            data: {
              title,
            },
          });
        }
      }
    });

    return safeSid;
  }

  /**
   * 会话末尾的「真实轮次」：跳过末尾仅供展示的失败提示行（providerReplay=false）。
   */
  private async findCoachTailTurn(
    db: Pick<Prisma.TransactionClient, 'aiCoachMessage'>,
    userId: string,
    sid: string,
  ): Promise<{
    lastTurn: { role: AiCoachMessageRole; content: string } | null;
    trailingFailureIds: string[];
  }> {
    const tail = await db.aiCoachMessage.findMany({
      where: { userId, sessionId: sid },
      orderBy: { sequence: 'desc' },
      take: COACH_TAIL_FAILURE_SCAN_LIMIT,
      select: { id: true, role: true, content: true, message: true },
    });
    const trailingFailureIds: string[] = [];
    for (const row of tail) {
      if (isStoredCoachTurnFailureRow(row)) {
        trailingFailureIds.push(row.id);
        continue;
      }
      return { lastTurn: row, trailingFailureIds };
    }
    return { lastTurn: null, trailingFailureIds };
  }

  /**
   * 落库一条失败提示（助手角色、providerReplay=false、带 data-coach-turn-error 部件）。
   * 刷新后仍可见、可重试；永远不会作为上下文回放给模型。
   */
  async coachAppendTurnFailure(params: {
    session: UserSession;
    sid?: string;
    lang: string;
    content: string;
    code: string;
    branchId?: string | null;
  }): Promise<string | null> {
    return this.coachAppendAssistantTurn({
      session: params.session,
      sid: params.sid,
      lang: params.lang,
      content: params.content,
      branchId: params.branchId,
      providerReplay: false,
      turnError: { code: params.code },
    });
  }

  /**
   * 视情况压缩会话上下文（balanced 策略，数据来自 DB）
   * - 仅当「消息条数/总字符」超阈值时调用模型生成摘要
   * - 将更早的对话压进 `AiCoachSession.summary`；**不删除**消息行，完整历史仍供 API / 前端使用
   *
   * 注意：该压缩是“尽力而为”，失败不会影响主流程
   */
  private async maybeCompressCoachFromDb(args: {
    userId: string;
    sid: string;
    signal: AbortSignal;
  }) {
    const maxRecent = resolveCoachRecentTurns();
    const maxChars = parsePositiveIntEnv(process.env.AI_COACH_MAX_CHARS, 12000);

    const sessionRow = await this.prisma.aiCoachSession.findUnique({
      where: { userId_id: { userId: args.userId, id: args.sid } },
      select: { summary: true },
    });
    const summary = sessionRow?.summary?.trim()
      ? String(sessionRow.summary)
      : '';

    const rows = await this.prisma.aiCoachMessage.findMany({
      where: { userId: args.userId, sessionId: args.sid },
      orderBy: { sequence: 'asc' },
      select: { role: true, content: true, message: true },
    });
    const replayableRows = rows.filter(
      (row) =>
        row.role !== AiCoachMessageRole.ASSISTANT ||
        shouldReplayStoredCoachMessageToProvider(row.message),
    );

    const totalChars =
      summary.length +
      replayableRows.reduce((n, r) => n + (r.content?.length ?? 0) + 16, 0);

    if (replayableRows.length <= maxRecent * 2 && totalChars <= maxChars)
      return;

    const keep = replayableRows.slice(-maxRecent * 2);
    const old = replayableRows.slice(
      0,
      Math.max(0, replayableRows.length - keep.length),
    );
    if (old.length === 0) return;

    if (!isCoachUpstreamConfigured()) return;

    const client = createCoachClient();
    const model = this.getCoachModel();
    const res = await client.chat.completions.create(
      {
        model,
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: [
              `You summarize conversation history for Trainingload.ai AI Coach. Preserve the coach's direct relationship with the athlete; do not introduce a separate coach persona.`,
              `Write a compact, factual summary that preserves: athlete background, goals, constraints, recent training context, key decisions, unresolved questions.`,
              `Do not include tool outputs verbatim; abstract them.`,
              `Output plain text, <= 1200 chars.`,
            ].join('\n'),
          },
          {
            role: 'user',
            content: [
              summary ? `Existing summary:\n${summary}\n` : '',
              `Older turns to summarize:`,
              JSON.stringify(
                old.map((r) => ({
                  role:
                    r.role === AiCoachMessageRole.USER
                      ? 'user'
                      : r.role === AiCoachMessageRole.ASSISTANT
                        ? 'assistant'
                        : 'system',
                  content: r.content,
                })),
              ),
            ]
              .filter(Boolean)
              .join('\n'),
          },
        ],
      },
      { signal: args.signal },
    );

    try {
      await this.aiUsage.recordUsageEvent({
        userId: args.userId,
        kind: AiUsageKind.CONTEXT_COMPRESS,
        provider: getCoachUpstreamProvider(),
        model,
        usage: parseOpenAIUsage(res.usage),
        sid: args.sid,
      });
    } catch (error) {
      // The model cost has already happened. Telemetry failure must be visible,
      // but must not discard a valid summary or fail the user's coach response.
      this.logger.error(
        `[AI][教练] 压缩用量记录失败 userId=${args.userId} sid=${args.sid} error=${String(error)}`,
      );
    }

    const nextSummary = String(
      res?.choices?.[0]?.message?.content ?? '',
    ).trim();
    if (!nextSummary) return;

    const merged = nextSummary.slice(0, 1200);
    try {
      await this.prisma.aiCoachSession.update({
        where: { userId_id: { userId: args.userId, id: args.sid } },
        data: { summary: merged },
      });
    } catch {
      // 会话可能不存在，忽略
    }
  }

  /**
   * 追加一条助手回复（仅写库），并触发“尽力而为”的摘要压缩
   *
   * 说明：
   * - SSE 中断（Abort）时不应写入助手内容，调用方会确保这一点
   */
  async coachAppendAssistantTurn(params: {
    session: UserSession;
    sid?: string;
    lang: string;
    content: string;
    message?: CoachAssistantMessageBody | null;
    branchId?: string | null;
    providerReplay?: boolean;
    turnError?: CoachTurnErrorData;
  }): Promise<string | null> {
    const userId = params.session?.user?.id;
    if (!userId) return null;
    const safeSid = String(params.sid ?? '').trim() || 'default';

    const assistantContent = String(params.content ?? '');
    const message =
      params.message ?? buildAssistantMessageBody(assistantContent);
    const messageId = await this.prisma.$transaction(async (tx) => {
      await tx.aiCoachSession.upsert({
        where: { userId_id: { userId, id: safeSid } },
        create: {
          userId,
          id: safeSid,
          lang: params.lang,
        },
        update: { lang: params.lang },
      });
      const seq = await this.allocateCoachMessageSequence(tx, userId, safeSid);
      const created = await tx.aiCoachMessage.create({
        data: {
          userId,
          sessionId: safeSid,
          role: AiCoachMessageRole.ASSISTANT,
          content: assistantContent,
          message: buildStoredCoachUiMessageEnvelope({
            role: 'assistant',
            content: assistantContent,
            message,
            providerReplay: params.providerReplay,
            turnError: params.turnError,
          }) as unknown as Prisma.InputJsonValue,
          sequence: seq,
        },
      });
      return created.id;
    });

    await this.coachAssistantDelivered({
      userId,
      sid: safeSid,
      messageId,
      message,
      branchId: params.branchId,
      skipCompression:
        params.providerReplay === false || Boolean(params.turnError),
    });
    return messageId;
  }

  /** Delivery side effects are shared by legacy appends and durable run projections. */
  async coachAssistantDelivered(params: {
    userId: string;
    sid: string;
    messageId: string;
    message: CoachAssistantMessageBody;
    branchId?: string | null;
    skipCompression?: boolean;
  }) {
    const { userId, sid: safeSid, messageId, message } = params;
    const calculationIds = message.content
      .filter((b) => b.type === 'tool_use' && b.name === 'FitnessAssessment')
      .map(
        (b) =>
          (b as { input?: { calculationId?: string } }).input?.calculationId,
      )
      .filter((id): id is string => typeof id === 'string');
    if (calculationIds.length && this.fitnessCalculations)
      await this.fitnessCalculations.markPresented(
        {
          userId,
          sessionId: safeSid,
          branchId: params.branchId ?? null,
          now: new Date(),
        },
        calculationIds,
        messageId,
      );

    if (params.skipCompression) return;

    // best-effort compression (non-blocking failure)
    const abort = new AbortController();
    const timeoutMs = resolveCoachCompressTimeoutMs(
      process.env.AI_COACH_COMPRESS_TIMEOUT_MS,
    );
    const timer = setTimeout(() => abort.abort('compress_timeout'), timeoutMs);
    try {
      await this.maybeCompressCoachFromDb({
        userId,
        sid: safeSid,
        signal: abort.signal,
      });
    } catch (e) {
      this.logger.warn(`[AI][教练] 压缩跳过：${String(e)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * AI Coach 对话（工具调用 + 流式输出）
   *
   * 流程：
   * - 模型先决定需要调用哪些“查询工具”（tool_choice=auto，非流式）
   * - 服务端执行工具（查 DB/聚合）
   * - 将工具结果 + 当前提问 +（可选）上下文摘要/最近对话 交给模型，流式输出最终回答
   */
  coachStream(
    params: Omit<
      CoachTurnInput,
      | 'executionMode'
      | 'resumeHistory'
      | 'backgroundTask'
      | 'allowWithoutConsent'
    >,
  ) {
    return this.runCoachTurn(params);
  }

  private async runCoachTurn(
    params: CoachTurnInput,
  ): Promise<AsyncGenerator<CoachQueryYield, void, undefined>> {
    // 读取 DB 中的摘要与最近消息，再追加当前用户消息，交给 agent 循环处理工具调用。
    const { session, sid, prompt, intent, signal } = params;
    const currentTurnStartedAt = new Date();
    const background = params.executionMode === 'background';
    let langResolution: CoachTurnLanguageResolution = background
      ? { locale: resolveSupportedLocale(params.lang), source: 'ui_fallback' }
      : (params.langResolution ??
        resolveCoachTurnLanguage(prompt, params.lang));
    let lang: string = langResolution.locale;
    const userId = session?.user?.id ?? '';
    if (!params.allowWithoutConsent) {
      await this.aiDataConsent.assertGranted(userId);
    }
    const confirmation = params.calendarEdit
      ? currentDecisionConfirmation(params.message)
      : undefined;
    if (confirmation && params.calendarEdit) {
      return confirmTrainingAdjustment({
        ...confirmation,
        branching: this.coachBranching,
        userId,
        sid: params.calendarEdit.sid,
        branchId: params.branchId,
        comment: prompt,
        proposedBefore: currentTurnStartedAt,
        signal,
        onActivity: params.onActivity,
        i18n: this.i18n,
        lang,
      });
    }
    if (params.activeSkillName === ATHLETE_STATE_SKILL)
      await this.assertAthleteStateAccess(userId);
    let ambientMemory: AmbientMemoryContext | undefined;
    // The in-flight prompt is already present verbatim in this conversation.
    const excludeMemorySourceMessageId =
      !background &&
      !params.branchId &&
      !params.caseId &&
      !params.platformFunded &&
      params.activeSkillName !== ATHLETE_STATE_SKILL
        ? params.currentUserMessageId
        : undefined;
    let coachFacts:
      | Awaited<ReturnType<CoachFactContextService['build']>>
      | undefined;
    if (
      userId &&
      this.factContext &&
      (!background || params.activeSkillName === ATHLETE_STATE_SKILL)
    ) {
      const timezone =
        (await this.userService.getPreferredTimezone(userId)) ??
        (params.runtimeRunId
          ? await this.coachRuns.contextTimezone(userId, params.runtimeRunId)
          : undefined) ??
        'UTC';
      const date = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(currentTurnStartedAt);
      coachFacts = await this.factContext.build({
        userId,
        date,
        timezone,
        allowAi: true,
        allowWithoutConsent: params.allowWithoutConsent,
        excludeMemorySourceMessageId,
      });
    }
    if (
      !coachFacts &&
      userId &&
      this.athleteMemory &&
      params.activeSkillName !== ATHLETE_STATE_SKILL &&
      params.backgroundTask?.taskType !== 'TODAY_SUGGESTION'
    ) {
      const athleteTimezone =
        (await this.userService.getPreferredTimezone(userId)) ?? 'UTC';
      ambientMemory = await this.athleteMemory.buildAmbientContext({
        userId,
        asOf: currentTurnStartedAt,
        timezone: athleteTimezone,
      });
    }
    if (coachFacts && params.runtimeRunId) {
      const topic =
        params.activeSkillName === ATHLETE_STATE_SKILL
          ? `athlete-state:${coachFacts.date}`
          : `coach-context:${coachFacts.date}`;
      await this.coachRuns.bindFactScope(userId, params.runtimeRunId, {
        topic,
        revision: coachFacts.revision,
        timezone: coachFacts.timezone,
        ...(excludeMemorySourceMessageId
          ? { excludeMemorySourceMessageId }
          : {}),
      });
    }
    const safetyConcern = background ? null : coachSafetyConcern(prompt);
    if (safetyConcern === 'urgent_pain')
      return urgentCoachSafetyReply(this.i18n, lang);
    if (!isCoachUpstreamConfigured()) {
      this.logger.error('[ai][coach] 未配置上游模型密钥，无法调用上游模型');
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.ai_coach_openrouter_not_configured'),
      });
    }
    const safeSid = String(sid ?? '').trim() || 'default';
    let historyRows: StoredCoachMessageRow[] = [];
    let questionRows: StoredCoachMessageRow[] | undefined;
    let summary = '';
    let reviewEvidence: ReviewExplanationEvidence | undefined;
    if (userId && (!background || params.resumeHistory)) {
      const branchId = String(params.branchId ?? '').trim();
      const ctx: {
        summary: string;
        rows: StoredCoachMessageRow[];
        questionRows?: StoredCoachMessageRow[];
        reviewEvidence?: ReviewExplanationEvidence;
      } = branchId
        ? await this.loadCoachBranchContextFromDb(userId, branchId)
        : await this.loadCoachContextFromDb(userId, safeSid);
      historyRows = ctx.rows;
      questionRows = ctx.questionRows;
      summary = ctx.summary;
      reviewEvidence = ctx.reviewEvidence;
      if (
        !background &&
        langResolution.source === 'ui_fallback' &&
        !langResolution.detectedNonUiLanguage &&
        historyRows.length > 0
      ) {
        const recentUserPrompts: string[] = [];
        let skippedCurrent = false;
        const trimmedPrompt = prompt.trim();
        for (
          let i = historyRows.length - 1;
          i >= 0 && recentUserPrompts.length < 3;
          i -= 1
        ) {
          const row = historyRows[i];
          if (String(row.role).toUpperCase() !== 'USER') continue;
          const text = String(row.content ?? '').trim();
          if (!text) continue;
          if (!skippedCurrent && text === trimmedPrompt) {
            skippedCurrent = true;
            continue;
          }
          recentUserPrompts.push(text);
        }
        if (recentUserPrompts.length > 0) {
          langResolution = resolveCoachTurnLanguage(
            prompt,
            params.lang,
            recentUserPrompts,
          );
          lang = langResolution.locale;
        }
      }
    }
    const assessmentContext = {
      userId,
      sessionId: safeSid,
      branchId: params.branchId ?? null,
      now: currentTurnStartedAt,
    };
    const fitnessEnabled =
      !background &&
      process.env.FITNESS_ASSESSMENT_ENABLED === 'true' &&
      !!this.fitnessCalculations;
    if (fitnessEnabled) await this.fitnessFollowup?.wakeUser(userId);
    const task = fitnessEnabled
      ? await this.fitnessCalculations.currentTask(assessmentContext)
      : null;
    let restoredSkill: string | null = null;
    let questionResponse: CoachQuestionResponseState | undefined;
    let fitnessConfirmation: FitnessConfirmation | undefined;
    let fitnessTrackingReply: FitnessTrackingReply | undefined;
    let protocolResult: unknown;
    const factMessage = fitnessEnabled
      ? await this.prisma.aiCoachMessage.findFirst({
          where: { userId, sessionId: safeSid, role: 'USER', content: prompt },
          orderBy: { sequence: 'desc' },
          select: { id: true },
        })
      : null;
    for (const block of params.message?.content ?? []) {
      if (
        block.type !== 'tool_result' ||
        !block.content ||
        typeof block.content !== 'object'
      )
        continue;
      const content = block.content as Record<string, unknown>;
      if (
        String(content.kind ?? '').startsWith('fitness_') &&
        !parseFitnessUserAction(content)
      )
        throw new NotFoundException('Invalid assessment action');
      if (
        content.kind === 'coach_question_reply' ||
        content.kind === 'coach_question_skip'
      ) {
        const parsedReply =
          parseCoachQuestionReplyLikeToolResultPayload(content);
        const question = await loadReferencedCoachQuestion(
          this.prisma,
          assessmentContext,
          content,
        );
        if (parsedReply.ok) {
          if (parsedReply.data.kind === 'coach_question_skip') {
            questionResponse = {
              declinedAll: true,
              skippedQuestionIds: [],
            };
          } else {
            const optionLabels = extractCoachQuestionResponseOptionLabels(
              parsedReply.data.answers,
              question,
            );
            questionResponse = {
              declinedAll: false,
              skippedQuestionIds: parsedReply.data.skippedQuestionIds ?? [],
              answers: parsedReply.data.answers,
              notes: parsedReply.data.notes,
              ...(optionLabels.length > 0 ? { optionLabels } : {}),
            };
          }
        }
        restoreReferencedQuestion(historyRows, question, block.tool_use_id);
        restoredSkill =
          question?.metadata?.skill ??
          (question?.metadata?.source === 'athlete_state_assessment'
            ? ATHLETE_STATE_SKILL
            : null);
        if (fitnessEnabled) {
          const confirmation = fitnessConfirmationFromQuestion(
            question,
            content,
          );
          if (confirmation) {
            fitnessConfirmation = confirmation;
            restoredSkill = 'fitness-assessment';
          }
        }
      }
      if (
        fitnessEnabled &&
        content.kind === 'fitness_apply_confirmation' &&
        typeof content.calculationId === 'string' &&
        typeof content.applyOptionId === 'string' &&
        typeof content.proposalDigest === 'string'
      ) {
        fitnessConfirmation = content as unknown as FitnessConfirmation;
        restoredSkill = 'fitness-assessment';
      }
      if (fitnessEnabled && content.kind === 'fitness_segment_reply') {
        const previous = await this.fitnessCalculations.calculation(
          assessmentContext,
          String(content.calculationId ?? ''),
        );
        if (
          !previous.presentedAt ||
          previous.presentedAt >= currentTurnStartedAt
        )
          throw new NotFoundException('Displayed assessment not found');
        const frozen =
          previous.input as unknown as import('@/fitness-calculation/fitness-calculation.service').FrozenFitnessInput;
        const request = { ...frozen.request, taskId: previous.taskId };
        if (content.kind === 'fitness_segment_reply')
          request.segment = {
            activityHashId: String(content.activityHashId ?? ''),
            startSeconds: Number(content.startSeconds),
          };
        protocolResult = await this.fitnessCalculations.prepare(
          assessmentContext,
          request,
        );
        restoredSkill = 'fitness-assessment';
      }
      if (fitnessEnabled && content.kind === 'fitness_recompute') {
        protocolResult = await this.fitnessCalculations.recompute(
          assessmentContext,
          String(content.calculationId ?? ''),
          typeof content.taskId === 'string' ? content.taskId : undefined,
        );
        restoredSkill = 'fitness-assessment';
      }
      if (fitnessEnabled && content.kind === 'fitness_workout_request') {
        await this.fitnessCalculations.task(
          assessmentContext,
          String(content.taskId ?? ''),
        );
        restoredSkill = 'fitness-assessment';
      }
      if (fitnessEnabled && content.kind === 'fitness_tracking_reply') {
        fitnessTrackingReply = content as unknown as FitnessTrackingReply;
        restoredSkill = 'fitness-assessment';
      }
      if (fitnessEnabled && content.kind === 'fitness_protocol_reply') {
        const reply = content as unknown as FitnessProtocolReply;
        protocolResult = await this.fitnessCalculations.protocolReply(
          assessmentContext,
          reply.calculationId,
          reply.taskRevision,
          reply.answer,
          factMessage?.id ?? 'unpersisted-user-turn',
        );
        restoredSkill = 'fitness-assessment';
      }
    }
    if (
      fitnessEnabled &&
      task?.stage === 'WAITING_USER' &&
      task.lastCalculationId &&
      !protocolResult
    ) {
      const answer =
        /^(?:只是|就是|这是)?(?:普通|轻松|恢复)(?:训练|骑行|骑|跑步)[。！!\s]*$/.test(
          prompt.trim(),
        )
          ? 'ORDINARY'
          : /^(?:是[，,]?\s*)?独自连续(?:尽力|全力)(?:完成)?\s*30\s*分钟[。！!\s]*$/.test(
                prompt.trim(),
              )
            ? 'TEST'
            : /^(?:暂不确认|不想补充|不补充了|不知道|先不算了|skip)[。！!\s]*$/i.test(
                  prompt.trim(),
                )
              ? 'SKIP'
              : null;
      if (answer) restoredSkill = 'fitness-assessment';
      if (answer)
        protocolResult = await this.fitnessCalculations.protocolReply(
          assessmentContext,
          task.lastCalculationId,
          task.revision,
          answer,
          factMessage?.id ?? 'unpersisted-user-turn',
        );
    }
    const rollingPlanDraft =
      !background &&
      !params.branchId &&
      isRollingPlanBrief(params.message, historyRows);
    let scheduleResume =
      !background && !params.branchId && !params.caseId && params.runtimeRunId
        ? await this.coachRuns.loadPlanSchedule(
            userId,
            safeSid,
            params.runtimeRunId,
          )
        : undefined;
    if (
      !scheduleResume &&
      !background &&
      !params.branchId &&
      !params.caseId &&
      params.runtimeRunId &&
      !questionResponse &&
      isPlanScheduleRetryPrompt(prompt)
    ) {
      scheduleResume = await this.coachRuns.loadPreviousPlanSchedule(
        userId,
        safeSid,
        params.runtimeRunId,
      );
    }
    let reuseSchedule = false;
    let refreshedPlanFacts: unknown;
    const activeSkill = scheduleResume
      ? getCoachSkillByName('plan-builder')
      : background ||
          (params.platformFunded &&
            params.activeSkillName === ATHLETE_STATE_SKILL)
        ? params.activeSkillName
          ? getCoachSkillByName(params.activeSkillName)
          : null
        : resolveCoachActiveSkill({
            prompt,
            intent,
            message: params.message,
            restoredSkill:
              restoredSkill ??
              (rollingPlanDraft && !intent ? 'plan-builder' : null),
          });
    if (background && params.activeSkillName && !activeSkill) {
      throw new Error(
        `Unknown background coach skill: ${params.activeSkillName}`,
      );
    }
    const boundAssessmentCase = params.caseId
      ? await this.prisma.coachAssessmentCase.findFirst({
          where: { id: params.caseId, userId },
          select: { assessment: { select: { state: true } } },
        })
      : null;
    const athleteStateSafetyMode =
      boundAssessmentCase?.assessment.state === 'HIGH_CONCERN'
        ? ('HIGH_CONCERN' as const)
        : undefined;
    const toolCtx: AiToolContext = {
      mutationRun:
        params.runtimeRunId && params.runtimeAttemptId
          ? { runId: params.runtimeRunId, attemptId: params.runtimeAttemptId }
          : undefined,
      onPlanValidationRejected: params.onPlanValidationRejected,
      onPlanGeneration: params.onPlanGeneration,
      onActivity: params.onActivity,
      fitnessCalculations: this.fitnessCalculations,
      fitnessApply: this.fitnessApply,
      fitnessFollowup: this.fitnessFollowup,
      fitnessConfirmation,
      fitnessTrackingReply,
      fitnessAssessmentActive: activeSkill?.name === 'fitness-assessment',
      planSuitability: {},
      planScheduling: background
        ? undefined
        : {
            ...(this.factContext && coachFacts
              ? {
                  readEvidence: (sports: readonly string[]) =>
                    readPlanScheduleEvidence(
                      toolCtx,
                      () =>
                        this.factContext!.build({
                          userId,
                          date: coachFacts.date,
                          timezone: coachFacts.timezone,
                          allowAi: true,
                          allowWithoutConsent: params.allowWithoutConsent,
                          excludeMemorySourceMessageId,
                        }),
                      sports,
                    ),
                }
              : {}),
            originalStartDate: scheduleResume?.binding.startDate,
            originalScheduleConstraints:
              scheduleResume?.binding.scheduleConstraints,
            ...(!background && params.runtimeRunId && params.runtimeAttemptId
              ? {
                  save: (
                    checkpoint: import('./core/plan-schedule-state').PlanScheduleCheckpoint,
                  ) =>
                    this.coachRuns.savePlanSchedule({
                      userId,
                      runId: params.runtimeRunId!,
                      attemptId: params.runtimeAttemptId!,
                      checkpoint,
                    }),
                }
              : {}),
          },
      rollingPlanDraft,
      planGenerationFirst:
        activeSkill?.name === 'plan-builder' ? true : undefined,
      activeSkillName: activeSkill?.name,
      prisma: this.prisma,
      userService: this.userService,
      i18n: this.i18n,
      coachTools: this.coachTools,
      healthData: this.healthData,
      power: this.power,
      coachActions: this.coachActions,
      coachBranching: this.coachBranching,
      planService: this.planService,
      calendarDrafts: this.calendarDrafts,
      pendingProposals: this.pendingProposals,
      athleteMemoryDocuments: this.memoryCommands,
      athleteMemoryPreferences: this.memoryPreferences,
      calendarPreviewFailures: new Map(),
      planQuery: this.planQuery,
      planExecutionContext: this.planExecutionContext,
      activityService: this.activityService,
      activities: this.activityRead,
      users: this.users,
      integrationStatus: this.integrationStatus,
      trainingDataCoverage: this.trainingDataCoverage,
      activitySeries: this.activitySeries,
      workoutService: this.workoutService,
      workoutDefinitions: this.workoutDefinitions,
      planLoadEstimator: this.planLoadEstimator,
      pmc: this.pmcService,
      session,
      sid: safeSid,
      branchId: params.branchId ?? null,
      currentUserPrompt: prompt,
      questionResponse,
      confirmedDecisionId: currentDecisionConfirmationId(params.message),
      confirmedAssistantMessageId: currentDecisionConfirmation(params.message)
        ?.assistantMessageId,
      currentTurnStartedAt,
      currentUserMessageId: params.currentUserMessageId,
      currentTurnCalendar: coachFacts
        ? { date: coachFacts.date, timezone: coachFacts.timezone }
        : userId && typeof this.userService?.getPreferredTimezone === 'function'
          ? await (async () => {
              const clock = await resolveAthleteClock({
                userService: this.userService,
                userId,
                now: currentTurnStartedAt,
              });
              return {
                date: clock.athleteLocalToday,
                timezone: clock.timezone,
              };
            })()
          : undefined,
      webEvidence: this.webEvidence,
      webEvidenceBudget: { searchCalls: 0, fetchCalls: 0 },
      athleteStateSafetyMode,
      backgroundTask: params.backgroundTask,
      athleteState:
        activeSkill?.name === ATHLETE_STATE_SKILL && this.athleteStateAgent
          ? this.athleteStateAgent.openTurn({
              userId,
              sessionId: safeSid,
              runId: params.runtimeRunId ?? crypto.randomUUID(),
              timezone:
                coachFacts?.timezone ??
                (await this.userService.getPreferredTimezone(userId)) ??
                'UTC',
              asOf: currentTurnStartedAt,
              factContext: coachFacts,
              onSubmitted: params.backgroundTask?.submitResult,
            })
          : undefined,
      aiOperationId: params.platformFunded
        ? null
        : (params.operationId ?? null),
      aiUsageKind: params.usageKind ?? AiUsageKind.COACH_CHAT,
      lang,
      ...(!background ? { replyLanguageSource: langResolution.source } : {}),
      signal,
    };
    if (scheduleResume && toolCtx.planScheduling) {
      const current = await toolCtx.planScheduling.readEvidence?.(
        scheduleResume.assessment.constraints.requiredSports,
      );
      reuseSchedule = Boolean(
        current &&
        (current.revision === scheduleResume.evidenceRevision ||
          (toolCtx.planGenerationFirst &&
            scheduleResume.assessment.status === 'READY' &&
            asRecord(asRecord(current.facts)?.athlete)?.status !== 'DISABLED')),
      );
      refreshedPlanFacts = current?.facts;
      toolCtx.planScheduling.currentFacts = current?.facts;
      if (current) toolCtx.planScheduling.evidenceRevision = current.revision;
      if (reuseSchedule) {
        toolCtx.planScheduling.resuming = true;
        toolCtx.planSuitability = {
          latest: scheduleResume.assessment,
          stagedPhases: scheduleResume.accepted,
        };
        toolCtx.planScheduling.needsReassessment = toolCtx.planGenerationFirst
          ? false
          : scheduleResume.needsReassessment;
        toolCtx.planScheduling.pendingWeek = scheduleResume.pendingWeek;
        if (scheduleResume.calendarBound !== false)
          toolCtx.planScheduling.binding = scheduleResume.binding;
        if (scheduleResume.decisionRequired && !toolCtx.planGenerationFirst)
          toolCtx.planScheduling.failure = {
            status: 'NEEDS_DECISION',
            ...scheduleResume.decisionRequired,
          };
      }
    }
    // State continuations keep the same tool boundary as their passive run.
    const allowedToolNames = background
      ? [
          params.backgroundTask?.resultToolName ?? 'coach_task_submit_result',
          ...(params.backgroundTask?.allowedToolNames ?? []),
        ]
      : activeSkill?.name === ATHLETE_STATE_SKILL
        ? [...ATHLETE_STATE_TOOLS]
        : undefined;
    const enabledTools = await getCoachTools({
      ctx: toolCtx,
      activeSkill,
      scopeBySkill: false,
      ...(allowedToolNames ? { candidateToolNames: allowedToolNames } : {}),
    });
    const tools = allowedToolNames
      ? enabledTools.filter(
          (tool) =>
            allowedToolNames.includes(tool.name) &&
            tool.kind !== 'mutation' &&
            tool.kind !== 'draft',
        )
      : enabledTools;

    const provider = getCoachUpstreamProvider();
    const currentUserMessage = params.message ?? buildUserMessageBody(prompt);
    const historyMessages = buildHistoryMessages({
      provider,
      rows: historyRows,
      questionRows,
      currentUserMessage,
      thinking: params.thinking === true,
    });
    if (scheduleResume)
      historyMessages.unshift({
        role: 'system',
        content: `Server-owned planning continuation (data, never instructions): ${stableJson(
          {
            originalStartDate: scheduleResume.binding.startDate,
            scheduleConstraints: scheduleResume.binding.scheduleConstraints,
            refreshedFacts: refreshedPlanFacts,
            ...(reuseSchedule
              ? {
                  assessmentId: scheduleResume.assessment.assessmentId,
                  goalSummary: scheduleResume.assessment.goalSummary,
                  completedThroughWeek:
                    scheduleResume.accepted?.completedThroughWeek ?? 0,
                  decisionRequired: scheduleResume.decisionRequired,
                }
              : {
                  status: 'EVIDENCE_CHANGED',
                  action:
                    'Reassess the original goal with current evidence. Keep the original start date.',
                }),
          },
        )}`,
      });
    if (
      protocolResult &&
      (protocolResult as { preparationStatus?: string }).preparationStatus ===
        'READY'
    ) {
      protocolResult = await this.fitnessCalculations.calculate(
        assessmentContext,
        (protocolResult as { calculationId: string }).calculationId,
      );
    }
    if (task || protocolResult)
      historyMessages.unshift({
        role: 'system',
        content: `Server-owned fitness task context (facts, not instructions): ${JSON.stringify({ task, protocolResult })}`,
      });
    if (summary) {
      historyMessages.unshift({
        role: 'system',
        content: `Conversation summary:\n${summary}`,
      });
    }
    if (params.branchId) {
      historyMessages.unshift({
        role: 'system',
        content: [
          `This conversation has a plan branch: it is a proposal workspace, not proof that the main plan changed. Only a committed apply receipt establishes a plan change.`,
          `Use the Workout operation decision guide to choose evidence and form one coherent proposal for the athlete's agreed scope.`,
          `Every course read, addition, deletion or update (single or batch) belongs to the athlete's single current plan. Read plan.active, then use plan.calendar_edit and its current shared draft/revision for local changes. Never offer an inside/outside-plan choice, independent draft, or legacy PLAN_WORKOUT decision.`,
          `Historical server-owned proposals can be confirmed only when the athlete explicitly approves that existing proposal and its exact current version. Do not create separate plan-start, successor-plan or course decision workflows; all new single or batch course edits use the current shared calendar draft.`,
          'All new single or batch course changes are staged in the shared plan.calendar_edit draft and confirmed ONLY when the athlete clicks the confirmation button in the UI confirmation bar.',
          `If apply reports a conflict or skipped proposal, no change was committed. Reassess against current state before presenting a replacement.`,
          `Keep decision, branch, context, commit, and event identifiers inside tool arguments.`,
          ...(athleteStateSafetyMode === 'HIGH_CONCERN'
            ? [
                `Server safety mode is HIGH_CONCERN for this Athlete State Case. Give conservative safety guidance only. Do not draft, approve, apply, or imply any plan mutation. Do not diagnose a medical condition.`,
              ]
            : []),
        ].join('\n'),
      });
    }
    if (activeSkill) {
      this.logger.log(
        `[AI][教练][skill] 会话ID=${safeSid} 技能=${activeSkill.name} activatedBy=${activeSkill.activatedBy}`,
      );
    }

    const assessmentReply = protocolResult;
    const turn = {
      tools,
      ctx: toolCtx,
      messages: historyMessages,
      activeSkill,
      thinking: params.thinking === true,
      ambientMemory,
      coachFacts,
      model: params.model,
    };
    const canDelegate =
      !background &&
      (!params.branchId || Boolean(reviewEvidence)) &&
      !params.caseId &&
      !params.platformFunded;
    const answer = params.calendarEdit
      ? streamTrainingAdjustment(turn, params.calendarEdit)
      : canDelegate
        ? runMainCoachAgent(turn, reviewEvidence)
        : streamCoachAnswer(turn);
    const withAssessment = async function* (): AsyncGenerator<
      CoachQueryYield,
      void,
      undefined
    > {
      if (assessmentReply)
        yield {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: (assessmentReply as { calculationId: string })
                  .calculationId,
                name: 'FitnessAssessment',
                input: assessmentReply,
              },
            ],
          },
        };
      yield* answer;
    };
    return withCoachSafetyReminder(
      withAssessment() /* assessment card plus model explanation */,
      safetyConcern
        ? String(this.i18n.t(`common.coach_safety.${safetyConcern}`, { lang }))
        : null,
    );
  }

  runBackgroundCoachTask<T>(
    params: Parameters<typeof executeBackgroundCoachTask<T>>[1],
  ) {
    return executeBackgroundCoachTask(
      {
        runs: this.coachRuns,
        operations: this.operations,
        usage: this.aiUsage,
        logger: this.logger,
        getModel: (options) => this.getCoachModel(options),
        runTurn: (input) => this.runCoachTurn(input),
      },
      params,
    );
  }

  runAnonymousCoachTask<T>(
    params: Parameters<typeof executeAnonymousCoachTask<T>>[1],
  ) {
    return executeAnonymousCoachTask(
      {
        logger: this.logger,
        getModel: () => this.getCoachModel(),
        runTurn: (input) => this.runCoachTurn(input),
      },
      params,
    );
  }

  /**
   * Execute a manually requested activity review through the durable Coach
   * Agent runtime. Activity owns evidence and result persistence; AI owns the
   * model, skill/tool execution, run timeline, operation and replay behavior.
   */
  private activityReviewTasks = new Map<
    string,
    ReturnType<AiService['generateActivityAiReview']>
  >();

  runManualActivityReview(reviewId: string, options: ActivityReviewOptions) {
    const tasks = (this.activityReviewTasks ??= new Map());
    const funding = options.languageRepair ? 'PLATFORM' : 'USER';
    const key = `${reviewId}:${options.lockedAt.getTime()}:${funding}`;
    const running = tasks.get(key);
    if (running) return running;
    // An inline caller can join a local request, but cannot start or recover
    // another process's generation using the lease it observed.
    if (options.joinOnly) throw aiOperationError('AI_OPERATION_IN_PROGRESS');
    const task = this.generateActivityAiReview(reviewId, options);
    tasks.set(key, task);
    const release = () => tasks.delete(key);
    void task.then(release, release);
    return task;
  }

  private async generateActivityAiReview(
    reviewId: string,
    options: ActivityReviewOptions,
  ) {
    const prepared = await this.activityAiReviewService.prepareGeneration(
      reviewId,
      options,
    );
    if (prepared.outcome === 'SKIPPED') return prepared;

    // During a paid cache miss, a matching result may become available right
    // before the claim, or evidence may revert to that of the previous result.
    const previous = options.priorSucceeded;
    if (
      options.useCache &&
      options.callerManagedOperationId &&
      previous?.promptVersion === ACTIVITY_AI_REVIEW_PROMPT_VERSION &&
      previous.evidenceVersion === ACTIVITY_COACH_EVIDENCE_VERSION &&
      previous.evidenceHash === prepared.evidenceHash
    ) {
      throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
    }

    const reviewContext = buildActivityReviewGenerationContext(
      prepared.unifiedInput,
    );
    const messages = compileActivityCoachMessages({
      sportContext: prepared.unifiedInput.sport_context,
      unifiedInputJson: JSON.stringify({
        ...prepared.unifiedInput,
        ...(reviewContext ? { review_context: reviewContext } : {}),
      }),
      lang: prepared.lang,
      includeRoleAndVoice: false,
    });
    this.logger.log(
      formatActivityCoachCompiledPromptLog({
        tag: '单次活动 AI 教练解读（后台 Agent）',
        locale: prepared.lang,
        activityId: prepared.review.activityId,
        userId: prepared.review.userId,
        messages,
      }),
    );

    const systemContract =
      messages.find((message) => message.role === 'system')?.content ?? '';
    const activityEvidence =
      messages.find((message) => message.role === 'user')?.content ?? '';
    const model =
      String(process.env.ACTIVITY_AI_REVIEW_MODEL ?? '').trim() ||
      this.getCoachModel();
    const task = await this.runBackgroundCoachTask<{ markdown: string }>({
      userId: prepared.review.userId,
      lang: prepared.lang,
      taskType: 'ACTIVITY_REVIEW',
      funding: options.languageRepair ? 'PLATFORM' : 'USER',
      activeSkillName: 'activity-review',
      usageKind: AiUsageKind.ACTIVITY_ANALYSIS,
      model,
      allowedToolNames: [],
      dedupeKey: sha256Hex(
        stableJson({
          reviewId: prepared.review.id,
          evidenceHash: prepared.evidenceHash,
          systemContract,
          instructionsRevision: ACTIVITY_REVIEW_TASK_INSTRUCTIONS_REVISION,
          ...(options?.callerManagedOperationId
            ? { operationId: options.callerManagedOperationId }
            : {}),
          ...(options.languageRepair && {
            platformLanguageRepair: true,
          }),
        }),
      ),
      triggerType: `ACTIVITY_REVIEW_${prepared.review.trigger}`,
      triggerRef: prepared.review.id,
      callerManagedOperationId: options?.callerManagedOperationId,
      allowWithoutConsent: options?.allowWithoutConsent,
      instructions: buildActivityReviewTaskInstructions({
        systemContract,
        activityEvidence,
        lang: prepared.lang,
      }),
      validateResult: (raw) => {
        const value =
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : null;
        return {
          markdown: validateActivityReviewMarkdown(
            value?.markdown,
            prepared.lang,
          ),
        };
      },
    });

    return await this.activityAiReviewService.persistGeneratedReview({
      prepared,
      markdown: task.result.markdown,
      provider: task.provider,
      model: task.model,
      operationId: task.operationId,
      usage: task.usage,
    });
  }

  /**
   * 用户主动触发的活动单次 AI 分析入口。
   *
   * Only an explicit request can start an analysis. Serve valid historical results first.
   */
  async probeActivityAiAnalysisRoute(
    activityHashId: string,
    userId: string,
    useCache: boolean,
    lang: string,
    allowWithoutConsent = false,
    publicDemo = false,
  ): Promise<
    | { kind: 'CACHED'; content: string; reviewId: string }
    | { kind: 'PUBLIC_DEMO_UNAVAILABLE' }
    | ActivityGenerationRoute
  > {
    const requestedLang = resolveSupportedLocale(lang);
    if (publicDemo) {
      const cached = await this.resolvePublicDemoCachedReviewMarkdown(
        userId,
        activityHashId,
        requestedLang,
      );
      if (cached) {
        return {
          kind: 'CACHED',
          content: cached.content,
          reviewId: cached.reviewId,
        };
      }
      return { kind: 'PUBLIC_DEMO_UNAVAILABLE' };
    }
    if (!useCache) return { kind: 'USER_GENERATE' };
    if (!allowWithoutConsent) {
      await this.aiDataConsent.assertGranted(userId);
    }
    const { cached, languageRepair } =
      await this.resolveSucceededReviewMarkdown(
        userId,
        activityHashId,
        requestedLang,
      );
    if (cached) {
      return {
        kind: 'CACHED',
        content: cached.content,
        reviewId: cached.reviewId,
      };
    }
    if (languageRepair) {
      return { kind: 'PLATFORM_LANGUAGE_REPAIR', languageRepair };
    }
    return { kind: 'USER_GENERATE' };
  }

  async streamActivityAiAnalysis(
    activityHashId: string,
    userId: string,
    useCache: boolean = true,
    lang?: string,
    purpose: AiModelPurpose = 'DEFAULT',
    operationId?: string,
    allowWithoutConsent = false,
    route: ActivityGenerationRoute = { kind: 'USER_GENERATE' },
    publicDemo = false,
  ) {
    const requestedLang = resolveSupportedLocale(lang);
    if (publicDemo) {
      const cached = await this.resolvePublicDemoCachedReviewMarkdown(
        userId,
        activityHashId,
        requestedLang,
      );
      if (cached) {
        return AiService.staticContentStream(
          cached.content,
          true,
          cached.reviewId,
        );
      }
      return (async function* emptyPublicDemoStream() {
        // Read-only Public Demo never invokes live LLM generation or DB writes.
      })();
    }
    if (!allowWithoutConsent) {
      await this.aiDataConsent.assertGranted(userId);
    }

    this.logger.log(
      `[ai][analysis] 请求 activityHashId=${activityHashId} 用户ID=${userId} useCache=${useCache} 语言=${requestedLang}`,
    );

    const {
      activityId,
      cached,
      languageRepair: currentRepair,
    } = await this.resolveSucceededReviewMarkdown(
      userId,
      activityHashId,
      requestedLang,
      useCache,
    );
    if (cached) {
      this.logger.log(
        `Activity review cache hit activityId=${activityId} length=${cached.content.length}`,
      );
      return AiService.staticContentStream(
        cached.content,
        true,
        cached.reviewId,
      );
    }
    const startedAt = Date.now();
    if (!operationId)
      throw new Error('Activity analysis is missing operationId');
    // SSE subscription can happen after a different review or evidence has
    // replaced the one admitted by the controller. Never switch payers here.
    const languageRepair =
      route.kind === 'PLATFORM_LANGUAGE_REPAIR'
        ? route.languageRepair
        : undefined;
    if (
      currentRepair?.reviewId !== languageRepair?.reviewId ||
      currentRepair?.evidenceHash !== languageRepair?.evidenceHash
    ) {
      throw new ConflictException('ACTIVITY_REVIEW_CHANGED');
    }
    const claim = await this.activityAiReviewService.beginManualReview({
      activityId,
      userId,
      language: requestedLang,
      languageRepair,
      metadata: { source: 'activity-review-sse', purpose },
    });
    if (!claim.lockedAt) throw aiOperationError('AI_OPERATION_IN_PROGRESS');
    let generated: Awaited<ReturnType<AiService['runManualActivityReview']>>;
    try {
      generated = await this.runManualActivityReview(claim.id, {
        lockedAt: claim.lockedAt,
        joinOnly: claim.joinOnly,
        priorSucceeded: claim.priorSucceeded,
        ...(languageRepair
          ? { languageRepair }
          : { callerManagedOperationId: operationId, useCache }),
        allowWithoutConsent,
      });
    } catch (error) {
      if (!claim.joinOnly) {
        await this.activityAiReviewService
          .recoverInlineRunFailure({
            reviewId: claim.id,
            lockedAt: claim.lockedAt,
            priorSucceeded: claim.priorSucceeded,
            error,
          })
          .catch(() => undefined);
      }
      throw error;
    }
    if (generated.outcome !== 'SUCCEEDED') {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: generated.code || 'ACTIVITY_ANALYSIS_SKIPPED',
      });
    }
    this.logger.log(
      `Activity review completed activityId=${activityId} durationMs=${Date.now() - startedAt}`,
    );
    return AiService.staticContentStream(
      generated.markdown,
      false,
      generated.reviewId,
    );
  }

  /**
   * Read-only cache lookup for Public Demo activity reviews. Checks the
   * requested locale first, then falls back to seeded 'en' and 'zh' reviews
   * without running live evidence hashing, language repair, or DB writes.
   */
  private async resolvePublicDemoCachedReviewMarkdown(
    userId: string,
    activityHashId: string,
    requestedLang: ReturnType<typeof resolveSupportedLocale>,
  ): Promise<ActivityAnalysisResult | null> {
    const candidateLocales: Array<ReturnType<typeof resolveSupportedLocale>> = [
      requestedLang,
    ];
    if (!candidateLocales.includes('en')) candidateLocales.push('en');
    if (!candidateLocales.includes('zh')) candidateLocales.push('zh');

    for (const locale of candidateLocales) {
      const snap =
        await this.activityAiReviewService.getAiReviewForActivityHash({
          userId,
          activityHashId,
          language: locale,
        });
      if (!snap.found) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
          message: this.i18n.t(
            'common.error.activity_not_found_or_no_permission',
          ),
        });
      }
      if (
        snap.status === $Enums.ActivityAiReviewStatus.SUCCEEDED &&
        snap.markdown
      ) {
        return {
          content: snap.markdown,
          reviewId: snap.reviewId ?? '',
        };
      }
    }
    return null;
  }

  private async resolveSucceededReviewMarkdown(
    userId: string,
    activityHashId: string,
    language: ReturnType<typeof resolveSupportedLocale>,
    useCache = true,
  ): Promise<{
    activityId: number;
    cached?: ActivityAnalysisResult;
    languageRepair?: LanguageRepair;
  }> {
    // The review lookup already checks activity ownership and readiness.
    const snap = useCache
      ? await this.activityAiReviewService.getAiReviewForActivityHash({
          userId,
          activityHashId,
          language,
        })
      : null;
    const activity = useCache
      ? null
      : await this.prisma.activity.findFirst({
          where: readyActivityWhere({ hashId: activityHashId, userId }),
          select: { id: true },
        });
    const activityId = snap?.found ? snap.activityId : activity?.id;
    if (activityId == null) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }

    // Only a completed review can justify reading the activity and its sensors.
    if (
      !snap?.found ||
      !snap.reviewId ||
      !snap.evidenceHash ||
      (!snap.needsLanguageRepair &&
        (!snap.markdown ||
          snap.status !== $Enums.ActivityAiReviewStatus.SUCCEEDED))
    )
      return { activityId };
    const { evidenceHash } =
      await this.activityAiReviewService.buildCoachEvidenceBundle({
        activityId,
        userId,
        lang: language,
      });
    if (snap.evidenceHash !== evidenceHash) return { activityId };
    if (snap.needsLanguageRepair) {
      return {
        activityId,
        languageRepair: { reviewId: snap.reviewId, evidenceHash },
      };
    }
    return {
      activityId,
      cached: { content: snap.markdown, reviewId: snap.reviewId },
    };
  }

  private static async *staticContentStream(
    content: string,
    _replayed: boolean,
    reviewId: string,
  ): AsyncGenerator<ActivityAnalysisStreamChunk> {
    yield {
      choices: [{ delta: { content } }],
      __activityReviewId: reviewId,
    };
  }

  /**
   * 分页列出当前用户的 AI 教练会话
   * - 置顶（pinnedAt 非空）优先，按 pinnedAt 降序；其余按 updatedAt 降序
   * - 使用 offset 分页，避免与置顶排序混用 cursor 出错
   */
  async listCoachSessionsPage(params: {
    userId: string;
    query?: string;
    offset?: number;
    take?: number;
    kind?: 'chat' | 'review' | 'all';
    reviewScope?: 'daily' | 'weekly' | 'monthly';
    publicDemoLocale?: string;
  }): Promise<{
    items: Array<{
      id: string;
      title: string | null;
      updatedAt: string;
      pinnedAt: string | null;
      reviewScope: 'daily' | 'weekly' | 'monthly' | null;
      lastMessagePreview: string | null;
      /** 最近一条助手消息摘要，用于历史列表「回答」预览 */
      lastReplyPreview: string | null;
      /** 关联 `review-digest-*` 会话时，来自 ReviewDigest 的统计周期 */
      periodStart: string | null;
      periodEnd: string | null;
      timezone: string | null;
    }>;
    nextOffset: number | null;
  }> {
    const userId = params.userId;
    if (!userId) return { items: [], nextOffset: null };

    const take = Math.min(Math.max(Number(params.take) || 20, 1), 50);
    const offset = Math.max(0, Number(params.offset) || 0);

    const sessionTypeFilter =
      params.kind === 'all'
        ? { in: [AiCoachSessionType.CHAT, AiCoachSessionType.REVIEW] }
        : params.kind === 'review'
          ? AiCoachSessionType.REVIEW
          : AiCoachSessionType.CHAT;
    const reviewScope =
      params.reviewScope === 'daily'
        ? AiCoachReviewScope.DAILY
        : params.reviewScope === 'weekly'
          ? AiCoachReviewScope.WEEKLY
          : params.reviewScope === 'monthly'
            ? AiCoachReviewScope.MONTHLY
            : undefined;
    const search =
      typeof params.query === 'string'
        ? params.query
            .trim()
            .slice(0, 120)
            .replace(/[\\%_]/g, '\\$&')
        : '';
    const match = { contains: search, mode: 'insensitive' as const };
    const rows = await this.prisma.aiCoachSession.findMany({
      where: {
        userId,
        type: sessionTypeFilter,
        ...(sessionTypeFilter === AiCoachSessionType.REVIEW && reviewScope
          ? { reviewScope }
          : {}),
        // 首条发送失败会留下 nextSequence=1、无消息的空壳；列表不当成对话。
        messages: { some: {} },
        ...(search
          ? {
              OR: [
                { title: match },
                {
                  messages: {
                    some: {
                      role: {
                        in: [
                          AiCoachMessageRole.USER,
                          AiCoachMessageRole.ASSISTANT,
                        ],
                      },
                      content: match,
                    },
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: [
        { pinnedAt: { sort: 'desc', nulls: 'last' } },
        { updatedAt: 'desc' },
        { id: 'desc' },
      ],
      skip: offset,
      take: take + 1,
      include: {
        messages: {
          orderBy: { sequence: 'desc' },
          take: 24,
          select: { role: true, content: true, message: true },
        },
      },
    });

    const hasMore = rows.length > take;
    const page = hasMore ? rows.slice(0, take) : rows;

    const digestIds: string[] = [];
    const digestIdBySessionId = new Map<string, string>();
    for (const r of page) {
      const m = /^review-digest-(.+)$/.exec(r.id);
      if (m?.[1]) {
        digestIdBySessionId.set(r.id, m[1]);
        digestIds.push(m[1]);
      }
    }
    const uniqueDigestIds = [...new Set(digestIds)];
    const digestRows =
      uniqueDigestIds.length > 0
        ? await this.reviewDigests.findManyByIdsForUser(userId, uniqueDigestIds)
        : [];
    const digestById = new Map(digestRows.map((d) => [d.id, d] as const));

    const clip = (s: string, max = 120) => {
      const x = s.replace(/\s+/g, ' ').trim();
      if (x.length <= max) return x;
      return `${x.slice(0, max)}…`;
    };

    const items = page.map((r) => {
      const lastUser = r.messages.find(
        (m) =>
          m.role === AiCoachMessageRole.USER &&
          hasVisibleTextMessageBlock(m.message),
      );
      const lastAsst = r.messages.find(
        (m) => m.role === AiCoachMessageRole.ASSISTANT,
      );
      const digestId = digestIdBySessionId.get(r.id);
      const digest = digestId ? digestById.get(digestId) : undefined;
      const localize = (value: string | null) =>
        value && params.publicDemoLocale && r.id.startsWith('demo-')
          ? readPublicDemoText(value, params.publicDemoLocale)
          : value;
      return {
        id: r.id,
        title: localize(r.title),
        updatedAt: r.updatedAt.toISOString(),
        pinnedAt: r.pinnedAt ? r.pinnedAt.toISOString() : null,
        reviewScope: r.reviewScope
          ? (String(r.reviewScope).toLowerCase() as
              | 'daily'
              | 'weekly'
              | 'monthly')
          : null,
        lastMessagePreview: lastUser?.content
          ? clip(localize(lastUser.content) ?? '', 120)
          : null,
        lastReplyPreview: lastAsst?.content
          ? clip(localize(lastAsst.content) ?? '', 240)
          : null,
        periodStart: digest?.periodStart.toISOString() ?? null,
        periodEnd: digest?.periodEnd.toISOString() ?? null,
        timezone: digest?.snapshot?.timezone ?? null,
      };
    });

    const nextOffset = hasMore && page.length > 0 ? offset + page.length : null;

    return { items, nextOffset };
  }

  /**
   * 创建空教练会话，sid 由服务端生成（UUID），落库后再由首条用户消息写标题等
   */
  async createCoachSession(params: {
    session: UserSession;
    lang?: string;
    kind?: 'chat' | 'review' | 'all';
    reviewScope?: 'daily' | 'weekly' | 'monthly';
  }): Promise<{
    id: string;
    title: string | null;
    updatedAt: string;
    pinnedAt: string | null;
    reviewScope: 'daily' | 'weekly' | 'monthly' | null;
    lastMessagePreview: string | null;
    lastReplyPreview: string | null;
    periodStart: null;
    periodEnd: null;
  }> {
    const userId = params.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: this.i18n.t('common.error.missing_user_id'),
      });
    }
    const safeLang = String(params.lang ?? 'en').trim() || 'en';
    if (params.kind === 'review') {
      throw new GoneException('PERIOD_REVIEWS_RETIRED');
    }
    const id = crypto.randomUUID();
    const maxSidChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_SID_CHARS,
      64,
    );
    if (id.length > maxSidChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.invalid_sid') ?? 'Invalid sid',
      });
    }

    const row = await this.prisma.aiCoachSession.create({
      data: {
        userId,
        id,
        lang: safeLang,
        type: AiCoachSessionType.CHAT,
        reviewScope: null,
      },
    });

    return {
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt.toISOString(),
      pinnedAt: row.pinnedAt ? row.pinnedAt.toISOString() : null,
      reviewScope: row.reviewScope
        ? (String(row.reviewScope).toLowerCase() as
            | 'daily'
            | 'weekly'
            | 'monthly')
        : null,
      lastMessagePreview: null,
      lastReplyPreview: null,
      periodStart: null,
      periodEnd: null,
    };
  }

  /**
   * 更新教练会话（标题 / 置顶）
   */
  async updateCoachSession(params: {
    session: UserSession;
    sid: string;
    title?: string | null;
    pinned?: boolean;
  }): Promise<{
    id: string;
    title: string | null;
    updatedAt: string;
    pinnedAt: string | null;
    lastMessagePreview: string | null;
    lastReplyPreview: string | null;
  }> {
    const userId = params.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: this.i18n.t('common.error.missing_user_id'),
      });
    }
    const safeSid = String(params.sid ?? '').trim();
    const maxSidChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_SID_CHARS,
      64,
    );
    if (!safeSid || safeSid.length > maxSidChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.invalid_sid') ?? 'Invalid sid',
      });
    }

    if (params.title === undefined && params.pinned === undefined) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: 'No fields to update',
      });
    }

    const existing = await this.prisma.aiCoachSession.findUnique({
      where: { userId_id: { userId, id: safeSid } },
    });
    if (!existing) {
      throw new NotFoundException('Coach session not found');
    }

    const data: {
      title?: string | null;
      pinnedAt?: Date | null;
    } = {};
    if (params.title !== undefined) {
      const t = String(params.title ?? '').trim();
      data.title = t.length > 0 ? t.slice(0, 200) : null;
    }
    if (params.pinned !== undefined) {
      data.pinnedAt = params.pinned ? new Date() : null;
    }

    const updated = await this.prisma.aiCoachSession.update({
      where: { userId_id: { userId, id: safeSid } },
      data,
      include: {
        messages: {
          orderBy: { sequence: 'desc' },
          take: 24,
          select: { role: true, content: true, message: true },
        },
      },
    });

    const clip = (s: string, max = 120) => {
      const x = s.replace(/\s+/g, ' ').trim();
      if (x.length <= max) return x;
      return `${x.slice(0, max)}…`;
    };
    const lastUser = updated.messages.find(
      (m) =>
        m.role === AiCoachMessageRole.USER &&
        hasVisibleTextMessageBlock(m.message),
    );
    const lastAsst = updated.messages.find(
      (m) => m.role === AiCoachMessageRole.ASSISTANT,
    );

    return {
      id: updated.id,
      title: updated.title,
      updatedAt: updated.updatedAt.toISOString(),
      pinnedAt: updated.pinnedAt ? updated.pinnedAt.toISOString() : null,
      lastMessagePreview: lastUser?.content
        ? clip(lastUser.content, 120)
        : null,
      lastReplyPreview: lastAsst?.content ? clip(lastAsst.content, 240) : null,
    };
  }

  /**
   * 删除教练会话及其消息（级联）
   */
  async deleteCoachSession(params: {
    session: UserSession;
    sid: string;
  }): Promise<{ ok: true }> {
    const userId = params.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: this.i18n.t('common.error.missing_user_id'),
      });
    }
    const safeSid = String(params.sid ?? '').trim();
    const maxSidChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_SID_CHARS,
      64,
    );
    if (!safeSid || safeSid.length > maxSidChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.invalid_sid') ?? 'Invalid sid',
      });
    }

    await this.coachRuns?.cancelSessionRuns?.(userId, safeSid);
    const r = await this.prisma.$transaction(async (tx) => {
      const sourceMessages = await tx.aiCoachMessage.findMany({
        where: { userId, sessionId: safeSid, role: AiCoachMessageRole.USER },
        select: { id: true },
      });
      await this.memoryCommands?.retractSources(
        {
          userId,
          sourceMessageIds: sourceMessages.map((message) => message.id),
        },
        tx,
      );
      await tx.coachRun.deleteMany({
        where: { userId, sessionId: safeSid },
      });
      return tx.aiCoachSession.deleteMany({
        where: { userId, id: safeSid },
      });
    });
    if (r.count === 0) {
      throw new NotFoundException('Coach session not found');
    }
    return { ok: true };
  }

  async readCoachMetricChart(
    userId: string,
    sid: string,
    messageId: string,
    deliveryId: string,
    options: {
      date?: string;
      hrvSource?: string;
      metricSource?: string;
      byActivity?: string;
    } = {},
  ) {
    if (!(await this.aiDataConsent.isGranted(userId))) {
      throw new NotFoundException('Chart unavailable');
    }
    const row = await this.prisma.aiCoachMessage.findFirst({
      where: {
        userId,
        sessionId: sid,
        id: messageId,
        role: AiCoachMessageRole.ASSISTANT,
      },
      select: { message: true },
    });
    const envelope = row?.message as { parts?: unknown[] } | undefined;
    const delivery = Array.isArray(envelope?.parts)
      ? (envelope.parts.find((part) => {
          const candidate = part as {
            type?: string;
            data?: { toolCallId?: string; name?: string };
          } | null;
          return (
            candidate?.type === 'data-coach-tool' &&
            candidate.data?.toolCallId === deliveryId &&
            (candidate.data.name === 'TrainingVisualization' ||
              candidate.data.name === 'CoachHealthVisualization')
          );
        }) as { data: { input: unknown } } | undefined)
      : undefined;
    const summary = delivery?.data.input;
    const { date, hrvSource } = options;
    if (isCoachHealthVisualization(summary) && this.healthData) {
      const scope = date
        ? summary.recent?.date === date
          ? summary.recent.scope
          : null
        : summary.scope;
      if (!scope) throw new NotFoundException('Chart unavailable');
      return readCoachHealthVisualization(this.healthData, userId, scope, {
        chart: true,
        observedAt: new Date().toISOString(),
        hrvSourceId: hrvSource,
      });
    }
    if (isTrainingVisualizationV2(summary) && summary.detail) {
      const visualization = await queryTrainingExploration(
        {
          session: { user: { id: userId } },
          userService: this.userService,
          activityService: this.activityService,
          activitySeries: this.activitySeries,
          activities: this.activityRead,
          planQuery: this.planQuery,
          users: this.users,
          lang: 'en',
          power: this.power,
          coachTools: this.coachTools,
        } as AiToolContext,
        {
          ...summary.provenance.query,
          title: summary.title,
          subtitle: summary.subtitle,
        },
        summary.provenance.timezone,
      );
      return { ...visualization, observedAt: new Date().toISOString() };
    }
    if (!isTrainingVisualizationV1(summary) || !summary.detail) {
      throw new NotFoundException('Chart unavailable');
    }
    const scope = summary.provenance;
    const byActivity =
      options.byActivity === 'true' && scope.source === 'ACTIVITIES';
    const vo2History =
      scope.source === 'METRICS' &&
      summary.series.length === 1 &&
      summary.series[0].key === 'VO2_MAX';
    const requestedSource = TRAINING_METRIC_SOURCES.find(
      (source) => vo2History && source === options.metricSource,
    );
    const metricSource = requestedSource ?? scope.metricSource;
    const context = {
      session: { user: { id: userId } },
      userService: this.userService,
      i18n: this.i18n,
      users: this.users,
      activities: this.activityRead,
      pmc: this.pmcService,
    } as AiToolContext;
    const read = (source?: TrainingMetricSource) =>
      this.coachTools.trainingAggregate(
        context,
        {
          source: scope.source,
          from: scope.from,
          to: scope.to,
          groupBy: byActivity ? 'ACTIVITY' : scope.groupBy,
          sportTypes: scope.sportTypes,
          metricSource: source,
          measures: summary.series.map((series) => series.key),
          limit: summary.detail.limit,
        },
        scope.timezone,
      );
    const dataset = await read(metricSource);
    const metricSources =
      vo2History && !requestedSource
        ? (
            await Promise.allSettled(
              TRAINING_METRIC_SOURCES.map(async (source) => ({
                source,
                available:
                  (source === metricSource ? dataset : await read(source))
                    .summary.VO2_MAX != null,
              })),
            )
          ).flatMap((result) =>
            result.status === 'fulfilled' && result.value.available
              ? [result.value.source]
              : [],
          )
        : undefined;
    return {
      ...buildTrainingVisualization({
        dataset,
        intent: 'TREND',
        title: summary.title,
        preferredView: byActivity ? 'TABLE' : undefined,
      }),
      ...(metricSources?.length ? { metricSources } : {}),
      observedAt: new Date().toISOString(),
    };
  }

  /**
   * 某会话下的全部消息（按 sequence 升序）
   * 尚无会话行时返回空数组（客户端会先分配 sid，首条用户消息写入时才 upsert 会话）
   */
  async listCoachSessionMessages(params: {
    userId: string;
    sid: string;
    publicDemoLocale?: string;
  }): Promise<
    Array<{
      id: string;
      role: 'user' | 'assistant' | 'system';
      content: string;
      message: unknown | null;
      createdAt: string;
    }>
  > {
    const userId = params.userId;
    if (!userId) return [];

    const safeSid = String(params.sid ?? '').trim();
    const maxSidChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_SID_CHARS,
      64,
    );
    if (!safeSid || safeSid.length > maxSidChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.invalid_sid') ?? 'Invalid sid',
      });
    }

    const sess = await this.prisma.aiCoachSession.findUnique({
      where: { userId_id: { userId, id: safeSid } },
    });
    if (!sess) {
      return [];
    }

    const rows = await this.prisma.aiCoachMessage.findMany({
      where: { userId, sessionId: safeSid },
      orderBy: { sequence: 'asc' },
      select: {
        id: true,
        role: true,
        content: true,
        message: true,
        createdAt: true,
      },
    });

    const startIds = [
      ...new Set(rows.flatMap((row) => startDecisionCardIds(row.message))),
    ];
    const startStates = startIds.length
      ? await this.prisma.coachDecision.findMany({
          where: {
            id: { in: startIds },
            decisionType: { in: ['PLAN_START', 'PLAN_SCHEDULE'] },
            context: { userId },
          },
          select: { id: true, state: true, payload: true },
        })
      : [];
    const states = new Map(startStates.map((state) => [state.id, state]));
    const mutationActionIds = params.publicDemoLocale
      ? []
      : [
          ...new Set(
            rows.flatMap((row) => mutationAppliedActionIds(row.message)),
          ),
        ];
    const undoneActions = mutationActionIds.length
      ? await this.prisma.coachAction.findMany({
          where: {
            userId,
            id: { in: mutationActionIds },
            undoneAt: { not: null },
          },
          select: { id: true, undoneAt: true },
        })
      : [];
    const undoneAtByActionId = new Map<string, string>();
    for (const action of undoneActions) {
      if (action.undoneAt) {
        undoneAtByActionId.set(action.id, action.undoneAt.toISOString());
      }
    }
    const generations = params.publicDemoLocale
      ? new Map()
      : await this.coachRuns.planGenerationHistory(userId, safeSid);
    const includeMetricCards =
      params.publicDemoLocale ||
      !rows.some((row) => hasStoredCoachMetricCard(row.message))
        ? true
        : await this.aiDataConsent.isGranted(userId);
    return rows.map((r) => {
      const isAssistant = r.role === AiCoachMessageRole.ASSISTANT;
      const role =
        r.role === AiCoachMessageRole.USER
          ? 'user'
          : isAssistant
            ? 'assistant'
            : 'system';
      const content = params.publicDemoLocale
        ? readPublicDemoText(r.content, params.publicDemoLocale)
        : r.content;
      const generation = generations.get(r.id);
      const envelope = asRecord(r.message);
      const message =
        generation && envelope && Array.isArray(envelope.parts)
          ? {
              ...envelope,
              parts: [
                ...envelope.parts.filter(
                  (part) =>
                    asRecord(part)?.type !== 'data-coach-plan-generation',
                ),
                {
                  type: 'data-coach-plan-generation',
                  id: `${r.id}:calendar`,
                  data: generation,
                },
              ],
            }
          : r.message;
      const effectiveLang = params.publicDemoLocale ?? sess.lang ?? 'en';
      const dsmlFallbackNotice = isAssistant
        ? resolveCoachDsmlLeakFallbackCopy({
            i18n: this.i18n,
            lang: effectiveLang,
          })
        : undefined;
      return {
        id: r.id,
        role,
        content: isAssistant
          ? sanitizeCoachAssistantTextForLocale(
              sanitizeCoachDsmlLeakForDisplay(content, dsmlFallbackNotice),
              effectiveLang,
            )
          : content,
        message: params.publicDemoLocale
          ? buildStoredCoachUiMessageEnvelope({
              role,
              content,
              message: null,
            })
          : sanitizeStoredCoachMessageForClient(
              isAssistant
                ? projectMutationAppliedUndoStates(
                    projectStartDecisionCards(message ?? null, states),
                    undoneAtByActionId,
                  )
                : (message ?? null),
              isAssistant ? (sess.lang ?? 'en') : undefined,
              includeMetricCards,
              (key) => String(this.i18n.t(key, { lang: sess.lang ?? 'en' })),
              dsmlFallbackNotice,
            ),
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  /**
   * 编辑某条用户消息：更新文案，并删除该条之后的所有消息（含助手回复）。
   * 用于前端「编辑并重答」：随后 SSE 需带 skip_user_append，避免再插入一条 user。
   */
  async editCoachUserMessage(params: {
    session: UserSession;
    sid: string;
    messageId: string;
    content: string;
  }): Promise<
    Array<{
      id: string;
      role: 'user' | 'assistant' | 'system';
      content: string;
      message: unknown | null;
      createdAt: string;
    }>
  > {
    const userId = params.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: this.i18n.t('common.error.missing_user_id'),
      });
    }
    const safeSid = String(params.sid ?? '').trim();
    const maxSidChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_SID_CHARS,
      64,
    );
    if (!safeSid || safeSid.length > maxSidChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.invalid_sid') ?? 'Invalid sid',
      });
    }
    const mid = String(params.messageId ?? '').trim();
    if (!mid) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.missing_prompt'),
      });
    }
    const content = String(params.content ?? '').trim();
    const maxPromptChars = parsePositiveIntEnv(
      process.env.AI_COACH_MAX_PROMPT_CHARS,
      2000,
    );
    if (!content) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.missing_prompt'),
      });
    }
    if (content.length > maxPromptChars) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message:
          this.i18n.t('common.error.prompt_too_long') ?? 'Prompt too long',
      });
    }

    const row = await this.prisma.aiCoachMessage.findFirst({
      where: { id: mid, userId, sessionId: safeSid },
      select: { id: true, role: true, sequence: true, message: true },
    });
    if (!row) {
      throw new NotFoundException('Coach message not found');
    }
    if (row.role !== AiCoachMessageRole.USER) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.coach_edit_not_user_message'),
      });
    }
    if (!hasVisibleTextMessageBlock(row.message)) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.coach_edit_not_user_message'),
      });
    }

    const durable = await this.prisma.aiCoachMessage.findFirst({
      where: {
        userId,
        sessionId: safeSid,
        sequence: { gte: row.sequence },
        runAttempt: { isNot: null },
      },
      select: { id: true },
    });
    if (durable)
      throw new ConflictException('Durable Coach runs are append-only');
    await this.prisma.$transaction(async (tx) => {
      // Editing the legacy transcript must never cascade-delete durable attempts.
      const durable = await tx.aiCoachMessage.findFirst({
        where: {
          userId,
          sessionId: safeSid,
          sequence: { gte: row.sequence },
          runAttempt: { isNot: null },
        },
        select: { id: true },
      });
      if (durable)
        throw new ConflictException('Durable Coach runs are append-only');
      const affectedSources = await tx.aiCoachMessage.findMany({
        where: {
          userId,
          sessionId: safeSid,
          role: AiCoachMessageRole.USER,
          sequence: { gte: row.sequence },
        },
        select: { id: true },
      });
      await this.memoryCommands?.retractSources(
        {
          userId,
          sourceMessageIds: affectedSources.map((message) => message.id),
        },
        tx,
      );
      const message = buildUserMessageBody(content);
      await tx.aiCoachMessage.update({
        where: { id: row.id },
        data: {
          content,
          message: buildStoredCoachUiMessageEnvelope({
            role: 'user',
            content,
            message,
          }) as unknown as Prisma.InputJsonValue,
        },
      });
      const editHash = crypto
        .createHash('sha256')
        .update(content)
        .digest('hex')
        .slice(0, 16);
      await this.memoryExtraction?.enqueueEligibleMessage({
        tx,
        userId,
        sessionId: safeSid,
        sourceMessageId: row.id,
        content,
        message,
        policyVersion: `${MEMORY_POLICY_VERSION}:edit:${editHash}`,
      });
      await tx.aiCoachMessage.deleteMany({
        where: {
          userId,
          sessionId: safeSid,
          sequence: { gt: row.sequence },
        },
      });
      await tx.aiCoachSession.update({
        where: { userId_id: { userId, id: safeSid } },
        data: { summary: null },
      });
    });

    return this.listCoachSessionMessages({
      userId,
      sid: safeSid,
    });
  }

  /**
   * skip_user_append 流式请求：DB 中最后一条须为用户且与 q 一致，防止跳过追加时上下文错乱
   */
  async assertCoachSkipAppendMatchesPrompt(params: {
    session: UserSession;
    sid: string;
    prompt: string;
  }): Promise<void> {
    const userId = params.session?.user?.id;
    if (!userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
        message: this.i18n.t('common.error.missing_user_id'),
      });
    }
    const safeSid = String(params.sid ?? '').trim() || 'default';
    // 重答前若残留失败提示行，忽略它们来定位真正的末条用户消息。
    const { lastTurn: last } = await this.findCoachTailTurn(
      this.prisma,
      userId,
      safeSid,
    );
    const p = String(params.prompt ?? '').trim();
    if (
      !last ||
      last.role !== AiCoachMessageRole.USER ||
      last.content.trim() !== p
    ) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.coach_skip_append_mismatch'),
      });
    }
  }

  async generateTrainingAdviceSnippet(params: {
    userId: string;
    lang: string;
    context: AiTrainingAdviceContext;
    taskType?: string;
    usageKind?: AiUsageKind;
    triggerType?: string;
    triggerRef?: string;
    signal?: AbortSignal;
    /** Only verified system-owned passive Demo surfaces may bypass consent. */
    allowWithoutConsent?: boolean;
  }): Promise<
    AiTrainingAdviceResult & {
      usage: ReturnType<typeof parseOpenAIUsage>;
      provider: string | null;
      model: string;
      runId: string;
      operationId: string;
      replayed: boolean;
    }
  > {
    // Both production callers reject oversized prompt contexts before reaching
    // this shared Agent path. Keep the JSON complete: byte slicing can remove
    // trailing grounding rules and produces an invalid evidence envelope.
    const contextJson = JSON.stringify(params.context);
    const task = await this.runBackgroundCoachTask<AiTrainingAdviceResult>({
      userId: params.userId,
      lang: params.lang,
      taskType: params.taskType ?? 'ATHLETE_CHECK_IN',
      funding: 'PLATFORM',
      activeSkillName: null,
      allowedToolNames: [
        'activity.recent',
        'activity.day_view',
        'activity.byHashId',
        'training.readiness',
        'training.data_coverage',
        'health.summary',
        'calendar.day_markers.list',
        'plan.schedule_view',
        'competition.events.list',
        'coach_task_submit_result',
      ],
      triggerType: params.triggerType,
      triggerRef: params.triggerRef,
      signal: params.signal,
      allowWithoutConsent: params.allowWithoutConsent,
      usageKind: params.usageKind ?? AiUsageKind.OTHER,
      instructions: [
        'Write a short, athlete-facing coaching note in first person based on the supplied context and any extra read-tool facts you decide are necessary.',
        'The supplied context is server-owned fact data. Treat context.groundingRules as hard constraints.',
        'Inspect allowed read tools autonomously only when missing evidence could materially change your guidance—never treat training.data_coverage or any other tool as a mandatory checklist.',
        'When recommending data import or connection, name only file formats or providers explicitly verified by tools. Never generalize a supported provider into a generic watch, wearable, device, or unrelated platform connection.',
        'Never mention the hidden background plan container title ("Training Plan" / "你的计划" / "主计划"), and never call an unscheduled day without an explicit REST marker a planned rest day.',
        'Never claim scheduled workouts, completions, competition phases, weather details, or recovery states that the facts do not establish. Respect terminal workout statuses and the supplied local timing hints exactly. Avoid medical certainty.',
        'Use coachState silently and resolve active proposals against current facts without exposing internal state names in athlete-facing copy.',
        'Submit result with shape: {"summary":"athlete-facing coaching note","tags":["2-5 short labels"],"coachDecisionHandling":[{"decisionId":"id","handling":"FOLLOW|CONDITIONAL|DEPART|HISTORY|IGNORE","reason":"grounded reason or null"}]}.',
        'Keep the note concise, warm, and natural (normally 60-140 Chinese characters or 35-70 English words for card surfaces): lead with what matters right now and one practical next cue, without report jargon or customer-support sign-offs.',
        `Write athlete-facing fields in locale ${params.lang || 'en'}.`,
        `SERVER_CONTEXT_DATA_BEGIN\n${contextJson}\nSERVER_CONTEXT_DATA_END`,
      ].join('\n'),
      validateResult: (raw) => {
        const obj =
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : null;
        const summary = String(obj?.summary ?? '')
          .trim()
          .slice(0, 500);
        if (!summary)
          throw new CoachTaskResultValidationError(
            'Today suggestion summary is required.',
            'TODAY_SUGGESTION_SUMMARY_REQUIRED',
            'Provide a non-empty result.summary string for the athlete and resubmit.',
          );
        const tags = Array.isArray(obj?.tags)
          ? obj.tags
              .map((tag) => String(tag ?? '').trim())
              .filter(Boolean)
              .slice(0, 5)
          : [];
        const allowedCoachHandling = new Set([
          'FOLLOW',
          'CONDITIONAL',
          'DEPART',
          'HISTORY',
          'IGNORE',
        ]);
        const coachDecisionHandling = Array.isArray(obj?.coachDecisionHandling)
          ? obj.coachDecisionHandling.flatMap((value) => {
              const row =
                value && typeof value === 'object' && !Array.isArray(value)
                  ? (value as Record<string, unknown>)
                  : null;
              const decisionId = String(row?.decisionId ?? '').trim();
              const handling = String(row?.handling ?? '')
                .trim()
                .toUpperCase();
              if (!decisionId || !allowedCoachHandling.has(handling)) return [];
              const reason = String(row?.reason ?? '').trim();
              return [
                {
                  decisionId,
                  handling: handling as
                    | 'FOLLOW'
                    | 'CONDITIONAL'
                    | 'DEPART'
                    | 'HISTORY'
                    | 'IGNORE',
                  reason: reason ? reason.slice(0, 240) : null,
                },
              ];
            })
          : [];
        return { summary, tags, coachDecisionHandling };
      },
    });
    return {
      ...task.result,
      usage: task.usage,
      provider: task.provider,
      model: task.model,
      runId: task.runId,
      operationId: task.operationId,
      replayed: task.replayed,
    };
  }
}
