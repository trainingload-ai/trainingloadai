import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AiCoachMemoryExtractionJob,
  AiCoachMemoryExtractionJobStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { parsePositiveIntEnv } from '@/utils/config-number.util';
import { UserService } from '@/api/user/user.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import {
  findMemoryAppliedSourceMessageIds,
  hasExplicitMemoryProposalForSourceMessage,
} from '@/athlete-memory/infrastructure/persistence/prisma-athlete-memory-document.store';
import { MemoryDocumentConflictError } from '@/athlete-memory/domain/memory-document';
import {
  formatLocalDateTime,
  MemoryIsolationError,
  MemoryValidationError,
} from '@/athlete-memory/domain/memory-time';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import {
  MemoryJudgeService,
  resolveMemoryExtractionLeaseMs,
} from './memory-judge.service';
import { getStoredCoachLegacyMessage } from '../core/coach-history-messages';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import {
  safeParseAskUserQuestionData,
  safeParseCoachQuestionReplyLikeToolResultPayload,
  type AskUserQuestionItem,
  type CoachQuestionReplyToolResultPayload,
} from '@shared/ai-coach-schema';

const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));

export { resolveMemoryExtractionLeaseMs };

const VALIDATION_ERROR_MAX_ATTEMPTS = 2;
const MAX_TURN_DEFER_MS = 10 * 60_000;

function isDeterministicMemoryValidationError(error: unknown): boolean {
  if (!(error instanceof MemoryValidationError)) return false;
  if (error instanceof MemoryIsolationError) return false;
  if (error instanceof MemoryDocumentConflictError) return false;
  if (/version conflict/i.test(error.message)) return false;
  return true;
}

export function resolveMemoryExtractionMaxAttempts(
  raw = process.env.MEMORY_EXTRACTION_MAX_ATTEMPTS,
): number {
  return parsePositiveIntEnv(raw, 5, {
    min: 1,
    max: 10,
    outOfRange: 'clamp',
  });
}

function leaseDurationMs() {
  return resolveMemoryExtractionLeaseMs();
}

function judgeText(value: string, maxChars: number) {
  const text = String(value ?? '');
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

const EPHEMERAL_LANGUAGE_PROBE_RE =
  /^(?:(?:can|could|do|will|would)\s+you\s+)?(?:please\s+)?(?:speak|talk|reply|answer|respond|chat|write|switch\s+to)?\s*(?:in\s+)?(?:english|chinese|mandarin|cantonese|japanese|korean|german|french|spanish|italian|portuguese|en|zh|中文|英文|英语|英語|普通话|普通話|繁体|繁體|简体|簡體|日语|日語|韩语|韓語)(?:\s*(?:please|pls|ok|okay|吗|嗎|呢|可以吗|可以嗎|行吗|行嗎))?$|^(?:请|請)?(?:用|说|說|讲|講|切换成|切換成|换成|換成)?(?:中文|英文|英语|英語|繁体中文|繁體中文|简体中文|簡體中文)(?:回答|回复|回覆|聊|说话|說話)?(?:吗|嗎|可以吗|可以嗎|行吗|行嗎)?$/i;

/**
 * Deterministic pre-filter for short ephemeral language-probe turns
 * (e.g. "speak english ?", "用中文") that must never pollute permanent
 * athlete.md preferences.
 */
export function isEphemeralLanguageProbeMessage(raw: string): boolean {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[?!？！.,，。;；:："'`()（）[\]【】~～]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 36) return false;
  return EPHEMERAL_LANGUAGE_PROBE_RE.test(cleaned);
}

const SHORT_ACK_RE =
  /^(?:ok|okay|k|kk|yes|yep|yeah|yup|sure|alright|got\s+it|sounds\s+good|thanks|thank\s+you|thx|ty|great|cool|nice|perfect|understood|noted|continue|go\s+ahead|好的|好|好哒|好滴|好呀|好吧|收到|明白|明白了|知道了|知道|了解|谢谢|谢谢你|感谢|多谢|嗯|嗯嗯|行|行吧|可以|继续|没问题|没毛病|太好了|辛苦了)$/i;

const GOAL_OR_FACT_CUE_RE =
  /\d|race|marathon|goal|injur|pain|hurt|rest|week|day|run|bike|swim|km|mile|比赛|马拉松|目标|伤|痛|休息|周|天|跑|骑|游/i;

/**
 * Deterministic pre-filter for short polite acknowledgements (<= 16 chars, no
 * digits/dates/goal cues) such as "ok", "thanks", "好的", "收到". Prevents
 * Turn N+1 acknowledgements from triggering redundant Judge rewrites of facts
 * already saved on Turn N.
 */
export function isShortAcknowledgementMessage(raw: string): boolean {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[?!？！.,，。;；:："'`()（）[\]【】~～👍👌🙏]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 16) return false;
  if (GOAL_OR_FACT_CUE_RE.test(cleaned)) return false;
  return SHORT_ACK_RE.test(cleaned);
}

type MemoryMessageRowLike = {
  id?: string;
  role?: string;
  content: string;
  message: unknown;
};

function extractAskUserQuestionBlocks(
  message: unknown,
): Array<{ toolUseId: string; questions: AskUserQuestionItem[] }> {
  const legacy = getStoredCoachLegacyMessage(message) as {
    content?: Array<{
      type?: unknown;
      id?: unknown;
      name?: unknown;
      input?: unknown;
    }>;
  } | null;
  if (!Array.isArray(legacy?.content)) return [];
  const cards: Array<{ toolUseId: string; questions: AskUserQuestionItem[] }> =
    [];
  for (const block of legacy.content) {
    if (
      block?.type !== 'tool_use' ||
      block.name !== 'AskUserQuestion' ||
      typeof block.id !== 'string'
    ) {
      continue;
    }
    const parsed = safeParseAskUserQuestionData(block.input);
    if (parsed?.questions?.length) {
      cards.push({ toolUseId: block.id, questions: parsed.questions });
    }
  }
  return cards;
}

export function formatAskUserQuestionSummaryForMemory(
  row: MemoryMessageRowLike,
): string {
  const plain = String(row.content ?? '').trim();
  const cards = extractAskUserQuestionBlocks(row.message);
  if (!cards.length) return plain;
  const questionLines = cards.flatMap((card) =>
    card.questions.map((q) => {
      const options = q.options.map((opt) => opt.label).join(' / ');
      return `- ${q.header}: ${q.question}${options ? ` [options: ${options}]` : ''}`;
    }),
  );
  const block = `Clarification card asked:\n${questionLines.join('\n')}`;
  return plain ? `${plain}\n\n${block}` : block;
}

function extractCoachQuestionReplies(
  message: unknown,
): CoachQuestionReplyToolResultPayload[] {
  const legacy = getStoredCoachLegacyMessage(message) as {
    content?: Array<{ type?: unknown; content?: unknown }>;
  } | null;
  if (!Array.isArray(legacy?.content)) return [];
  const replies: CoachQuestionReplyToolResultPayload[] = [];
  for (const block of legacy.content) {
    if (block?.type !== 'tool_result') continue;
    const rawContent =
      typeof block.content === 'string'
        ? (() => {
            try {
              return JSON.parse(block.content) as unknown;
            } catch {
              return null;
            }
          })()
        : block.content;
    const parsed = safeParseCoachQuestionReplyLikeToolResultPayload(rawContent);
    if (parsed && parsed.kind === 'coach_question_reply') {
      replies.push(parsed);
    }
  }
  return replies;
}

function resolveQuestionsForReply(
  reply: CoachQuestionReplyToolResultPayload,
  contextMessages: readonly MemoryMessageRowLike[],
): AskUserQuestionItem[] {
  for (const row of contextMessages) {
    if (row.role && row.role !== 'ASSISTANT') continue;
    const cards = extractAskUserQuestionBlocks(row.message);
    if (!cards.length) continue;
    if (reply.questionToolUseId) {
      const byToolId = cards.find(
        (card) => card.toolUseId === reply.questionToolUseId,
      );
      if (byToolId) return byToolId.questions;
    }
    if (row.id && row.id === reply.repliesToAssistantMessageId) {
      return cards.flatMap((card) => card.questions);
    }
  }
  return [];
}

export function formatCoachQuestionReplyForMemory(
  message: MemoryMessageRowLike,
  contextMessages: readonly MemoryMessageRowLike[] = [],
): string | null {
  const replies = extractCoachQuestionReplies(message.message);
  if (!replies.length) return null;
  const sections: string[] = [];
  for (const reply of replies) {
    const questions = resolveQuestionsForReply(reply, contextMessages);
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const skipped = new Set(reply.skippedQuestionIds ?? []);
    const orderedIds = [
      ...questions.map((q) => q.id),
      ...Object.keys(reply.answers).filter((id) => !questionById.has(id)),
      ...Object.keys(reply.notes).filter(
        (id) => !questionById.has(id) && !(id in reply.answers),
      ),
    ];
    const lines: string[] = [];
    for (const id of orderedIds) {
      if (skipped.has(id)) continue;
      const question = questionById.get(id);
      const rawAnswer = reply.answers[id];
      const selectedValues = Array.isArray(rawAnswer)
        ? rawAnswer.filter((value) => String(value ?? '').trim())
        : typeof rawAnswer === 'string' && rawAnswer.trim()
          ? [rawAnswer.trim()]
          : [];
      const selectedLabels = selectedValues.map(
        (value) =>
          question?.options.find(
            (opt) => opt.value === value || opt.label === value,
          )?.label ?? value,
      );
      const note = reply.notes[id]?.trim() ?? '';
      if (!selectedLabels.length && !note) continue;
      const title = question ? `${question.header} (${question.question})` : id;
      const parts = [`- ${title}`];
      if (selectedLabels.length) {
        parts.push(`  Selected option: ${selectedLabels.join(', ')}`);
      }
      if (note) {
        parts.push(
          `  User note (authoritative if differing from option): ${note}`,
        );
      }
      lines.push(parts.join('\n'));
    }
    if (lines.length) {
      sections.push(`Clarification card response:\n${lines.join('\n')}`);
    }
  }
  if (!sections.length) return null;
  const plain = String(message.content ?? '').trim();
  const formatted = sections.join('\n\n');
  if (!plain) return formatted;
  return `${formatted}\n\nSubmitted summary text:\n${plain}`;
}

function memorySourceText(
  message: MemoryMessageRowLike,
  contextMessages: readonly MemoryMessageRowLike[] = [],
) {
  const questionReply = formatCoachQuestionReplyForMemory(
    message,
    contextMessages,
  );
  if (questionReply) return questionReply;
  const plain = String(message.content ?? '').trim();
  if (plain) return plain;
  const legacy = getStoredCoachLegacyMessage(message.message) as {
    content?: Array<{ type?: unknown; content?: unknown }>;
  } | null;
  const structured = legacy?.content
    ?.filter((block) => block?.type === 'tool_result')
    .map((block) => block.content);
  return structured?.length ? JSON.stringify(structured) : '';
}

type ClaimedMemoryExtractionJobRow = {
  id: string;
  user_id: string;
  session_id: string;
  source_message_id: string;
  status: AiCoachMemoryExtractionJobStatus;
  attempts: number;
  lease_owner: string | null;
  lease_expires_at: Date | null;
  model: string | null;
  policy_version: string;
  decision_json: Prisma.JsonValue | null;
  last_error: string | null;
  next_retry_at: Date | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
};

function mapClaimedMemoryExtractionJobRow(
  row: ClaimedMemoryExtractionJobRow,
): AiCoachMemoryExtractionJob {
  return {
    id: row.id,
    userId: row.user_id,
    sessionId: row.session_id,
    sourceMessageId: row.source_message_id,
    status: row.status,
    attempts: row.attempts,
    leaseOwner: row.lease_owner,
    leaseExpiresAt: row.lease_expires_at,
    model: row.model,
    policyVersion: row.policy_version,
    decisionJson: row.decision_json,
    lastError: row.last_error,
    nextRetryAt: row.next_retry_at,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

/**
 * Asynchronous extraction worker: claims a short lease, calls the Judge,
 * validates the result, and hands off atomic persistence to the Memory
 * application service so model failures stay decoupled from database consistency.
 */
@Injectable()
export class AiCoachMemoryExtractionWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AiCoachMemoryExtractionWorker.name);
  private readonly ownerId = randomUUID();
  private timer?: ReturnType<typeof setTimeout>;
  private nextTickAtMs: number | null = null;
  private unsubscribe?: () => void;
  private pollingActive = false;
  private running = false;
  private workNotifiedDuringTick = false;
  private consecutiveEmptyTicks = 0;
  private consecutiveFailures = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly userService: UserService,
    private readonly documents: AthleteMemoryDocumentService,
    private readonly preferences: AthleteMemoryPreferenceService,
    private readonly judge: MemoryJudgeService,
    private readonly consent: AiDataConsentService,
    @Optional() private readonly capabilities?: RuntimeCapabilityService,
  ) {}

  onModuleInit() {
    this.unsubscribe = this.capabilities?.onChange?.(() => this.reconcile());
    this.reconcile();
  }

  private basePollIntervalMs() {
    return parsePositiveIntEnv(process.env.MEMORY_EXTRACTION_POLL_MS, 2_000, {
      min: 500,
      max: 30_000,
      outOfRange: 'clamp',
    });
  }

  private nextPollIntervalMs() {
    const baseMs = this.basePollIntervalMs();
    if (this.consecutiveEmptyTicks <= 0) return baseMs;
    const maxIdleMs = Math.max(baseMs, 10_000);
    return Math.min(
      maxIdleMs,
      baseMs * 2 ** Math.min(this.consecutiveEmptyTicks, 4),
    );
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.nextTickAtMs = null;
  }

  private scheduleNextTick(delayMs = this.nextPollIntervalMs()) {
    if (!this.pollingActive || this.capabilities?.isEnabled('ai') === false) {
      return;
    }
    this.clearTimer();
    this.nextTickAtMs = Date.now() + delayMs;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.nextTickAtMs = null;
      void this.tick();
    }, delayMs);
    this.timer.unref?.();
  }

  notifyWorkAvailable() {
    this.consecutiveEmptyTicks = 0;
    if (!this.pollingActive) return;
    if (this.capabilities?.isEnabled('ai') === false) return;
    if (this.running) {
      this.workNotifiedDuringTick = true;
      return;
    }
    const baseMs = this.basePollIntervalMs();
    const targetAtMs = Date.now() + baseMs;
    // Only pull an idle-backed-off timer earlier; never push an already-sooner
    // timer back, or continuous enqueues would starve tick() indefinitely.
    if (this.nextTickAtMs === null || targetAtMs < this.nextTickAtMs) {
      this.scheduleNextTick(baseMs);
    }
  }

  private reconcile() {
    if (this.capabilities?.isEnabled('ai') === false) {
      this.pollingActive = false;
      this.clearTimer();
      return;
    }
    if (this.pollingActive) return;
    this.pollingActive = true;
    this.consecutiveEmptyTicks = 0;
    void this.tick();
  }

  onModuleDestroy() {
    this.pollingActive = false;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.clearTimer();
  }

  async processAvailableOnce() {
    if (this.capabilities?.isEnabled('ai') === false) return false;
    const job = await this.claim();
    if (!job) return false;
    await this.process(job);
    return true;
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    this.workNotifiedDuringTick = false;
    try {
      // Drain a small bounded batch so queued work does not pay one polling
      // interval per job. Jobs are still claimed one at a time, so a slow LLM
      // call never holds leases for jobs that have not started processing.
      const batchSize = parsePositiveIntEnv(
        process.env.MEMORY_EXTRACTION_BATCH_SIZE,
        5,
        { min: 1, max: 20, outOfRange: 'clamp' },
      );
      let processed = 0;
      for (let index = 0; index < batchSize; index += 1) {
        if (!(await this.processAvailableOnce())) break;
        processed += 1;
      }
      if (this.consecutiveFailures > 0) {
        this.logger.log(
          `Memory worker tick recovered after ${this.consecutiveFailures} consecutive failure(s)`,
        );
        this.consecutiveFailures = 0;
      }
      if (processed > 0 || this.workNotifiedDuringTick) {
        this.consecutiveEmptyTicks = 0;
      } else {
        this.consecutiveEmptyTicks = Math.min(
          this.consecutiveEmptyTicks + 1,
          4,
        );
      }
    } catch (error) {
      this.consecutiveFailures += 1;
      this.logger.error(
        `Memory worker tick failed consecutiveFailures=${this.consecutiveFailures} error=${error instanceof Error ? error.message : 'unknown'}`,
      );
    } finally {
      this.running = false;
      this.scheduleNextTick();
    }
  }

  private async claim(): Promise<AiCoachMemoryExtractionJob | null> {
    const now = new Date();
    const leaseMs = leaseDurationMs();
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    if (typeof this.prisma.$queryRaw === 'function') {
      const [row] = await this.prisma.$queryRaw<
        ClaimedMemoryExtractionJobRow[]
      >`
        WITH picked AS (
          SELECT "id"
          FROM "t_ai_coach_memory_extraction_job"
          WHERE (
            ("status" = 'PENDING' AND ("next_retry_at" IS NULL OR "next_retry_at" <= ${now}))
            OR ("status" = 'FAILED' AND "next_retry_at" <= ${now})
            OR ("status" = 'RUNNING' AND "lease_expires_at" < ${now})
          )
          ORDER BY "next_retry_at" ASC NULLS FIRST, "created_at" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE "t_ai_coach_memory_extraction_job" j
        SET
          "status" = 'RUNNING',
          "attempts" = j."attempts" + 1,
          "lease_owner" = ${this.ownerId},
          "lease_expires_at" = ${leaseExpiresAt},
          "started_at" = COALESCE(j."started_at", ${now}),
          "last_error" = NULL
        FROM picked
        WHERE j."id" = picked."id"
        RETURNING
          j."id",
          j."user_id",
          j."session_id",
          j."source_message_id",
          j."status",
          j."attempts",
          j."lease_owner",
          j."lease_expires_at",
          j."model",
          j."policy_version",
          j."decision_json",
          j."last_error",
          j."next_retry_at",
          j."created_at",
          j."started_at",
          j."finished_at"
      `;
      return row ? mapClaimedMemoryExtractionJobRow(row) : null;
    }
    const candidate = await this.prisma.aiCoachMemoryExtractionJob.findFirst({
      where: {
        OR: [
          {
            status: 'PENDING',
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
          { status: 'FAILED', nextRetryAt: { lte: now } },
          { status: 'RUNNING', leaseExpiresAt: { lt: now } },
        ],
      },
      orderBy: [{ nextRetryAt: 'asc' }, { createdAt: 'asc' }],
    });
    if (!candidate) return null;
    const claimed = await this.prisma.aiCoachMemoryExtractionJob.updateMany({
      where: {
        id: candidate.id,
        OR: [
          {
            status: 'PENDING',
            OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
          },
          { status: 'FAILED', nextRetryAt: { lte: now } },
          { status: 'RUNNING', leaseExpiresAt: { lt: now } },
        ],
      },
      data: {
        status: 'RUNNING',
        attempts: { increment: 1 },
        leaseOwner: this.ownerId,
        leaseExpiresAt,
        startedAt: candidate.startedAt ?? now,
        lastError: null,
      },
    });
    if (claimed.count !== 1) return null;
    return this.prisma.aiCoachMemoryExtractionJob.findUnique({
      where: { id: candidate.id },
    });
  }

  private async process(
    job: NonNullable<Awaited<ReturnType<typeof this.claim>>>,
  ) {
    try {
      if (await this.completeIfIneligible(job.id, job.userId)) return;
      const message = await this.prisma.aiCoachMessage.findFirst({
        where: {
          id: job.sourceMessageId,
          userId: job.userId,
          sessionId: job.sessionId,
          role: 'USER',
        },
      });
      if (!message) {
        throw new MemoryIsolationError('Memory source message is missing');
      }
      if (await this.deferIfTurnStillRunning(job, message.createdAt)) {
        return;
      }
      if (
        await this.completeIfExplicitProposalExists(
          job.id,
          job.userId,
          job.sourceMessageId,
        )
      ) {
        return;
      }
      const timezone =
        (await this.userService.getPreferredTimezone(job.userId)) ?? 'UTC';
      const recent = await this.prisma.aiCoachMessage.findMany({
        where: {
          userId: job.userId,
          sessionId: job.sessionId,
          sequence: { lte: message.sequence },
          role: { in: ['USER', 'ASSISTANT'] },
        },
        orderBy: { sequence: 'desc' },
        take: 8,
      });
      const replyRefs = extractCoachQuestionReplies(message.message);
      const missingReplyIds = [
        ...new Set(
          replyRefs
            .map((r) => r.repliesToAssistantMessageId)
            .filter(
              (id) => Boolean(id) && !recent.some((row) => row.id === id),
            ),
        ),
      ];
      const extraReferencedQuestions =
        missingReplyIds.length > 0
          ? await Promise.all(
              missingReplyIds.map((id) =>
                this.prisma.aiCoachMessage.findFirst({
                  where: {
                    id,
                    userId: job.userId,
                    sessionId: job.sessionId,
                    role: 'ASSISTANT',
                  },
                }),
              ),
            )
          : [];
      const contextForReply: MemoryMessageRowLike[] = [
        ...recent,
        ...extraReferencedQuestions.filter(
          (row): row is NonNullable<typeof row> => Boolean(row),
        ),
      ];
      const sourceText = memorySourceText(message, contextForReply);
      if (isEphemeralLanguageProbeMessage(sourceText)) {
        await this.completeWithoutApply(job.id, job.userId, {
          operation: 'IGNORE',
          reason: 'EPHEMERAL_LANGUAGE_PROBE',
        });
        return;
      }
      if (isShortAcknowledgementMessage(sourceText)) {
        await this.completeWithoutApply(job.id, job.userId, {
          operation: 'IGNORE',
          reason: 'SHORT_ACKNOWLEDGEMENT',
        });
        return;
      }
      const priorRecentUserIds = recent
        .filter((row) => row.role === 'USER' && row.id !== message.id)
        .map((row) => row.id);
      const appliedPriorUserIds = await findMemoryAppliedSourceMessageIds(
        this.prisma,
        job.userId,
        priorRecentUserIds,
      );
      const localDateTime = formatLocalDateTime(message.createdAt, timezone);
      const asOfLocalDate = localDateTime.slice(0, 10);
      let validationFeedback: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        await this.extendLease(job.id, job.userId);
        if (await this.completeIfIneligible(job.id, job.userId)) return;
        const document = await this.documents.read(job.userId);
        if (
          document.userEditedAt &&
          message.createdAt <= document.userEditedAt
        ) {
          await this.completeWithoutApply(job.id, job.userId, {
            operation: 'OBSOLETE_SOURCE',
          });
          return;
        }
        try {
          const judged = await this.judge.reviseDocument({
            document: { markdown: document.markdown, timing: document.timing },
            validationFeedback,
            sourceMessage: {
              id: message.id,
              content: judgeText(sourceText, 4_000),
              createdAt: message.createdAt.toISOString(),
            },
            conversationClock: {
              timezone,
              localDateTime,
            },
            recentConversation: [...recent].reverse().map((row) => ({
              role:
                row.role === 'USER'
                  ? ('user' as const)
                  : ('assistant' as const),
              content: judgeText(
                row.role === 'ASSISTANT'
                  ? formatAskUserQuestionSummaryForMemory(row)
                  : memorySourceText(row, contextForReply),
                1_500,
              ),
              createdAt: row.createdAt.toISOString(),
              ...(row.role === 'USER' && appliedPriorUserIds.has(row.id)
                ? { alreadyAppliedToMemory: true }
                : {}),
            })),
          });
          await this.extendLease(job.id, job.userId);
          if (await this.completeIfIneligible(job.id, job.userId)) return;
          if (
            await this.completeIfExplicitProposalExists(
              job.id,
              job.userId,
              job.sourceMessageId,
              judged.model,
            )
          ) {
            return;
          }
          if (judged.decision.operation === 'IGNORE') {
            await this.completeWithoutApply(
              job.id,
              job.userId,
              { operation: 'IGNORE' },
              judged.model,
            );
            return;
          }
          await this.documents.apply({
            ...judged.decision,
            userId: job.userId,
            expectedVersion: document.version,
            jobId: job.id,
            leaseOwner: this.ownerId,
            sourceMessageId: message.id,
            asOfLocalDate,
            model: judged.model,
          });
          return;
        } catch (error) {
          if (
            attempt === 1 ||
            !(error instanceof MemoryValidationError) ||
            error instanceof MemoryIsolationError
          )
            throw error;
          validationFeedback = error.validationFeedback ?? error.message;
          // A concurrent save requires fresh document input, never a blind overwrite.
        }
      }
    } catch (error) {
      await this.fail(job, error);
    }
  }

  private async deferIfTurnStillRunning(
    job: NonNullable<Awaited<ReturnType<typeof this.claim>>>,
    messageCreatedAt: Date,
  ): Promise<boolean> {
    if (typeof this.prisma.coachRun?.findFirst !== 'function') return false;
    // Cap active-run deferrals relative to the job's first claim so an orphaned
    // CoachRun left in `running` after a crash can never defer extraction forever.
    if (
      job.startedAt instanceof Date &&
      Date.now() - job.startedAt.getTime() >= MAX_TURN_DEFER_MS
    ) {
      return false;
    }
    const where: Prisma.CoachRunWhereInput = {
      userId: job.userId,
      sessionId: job.sessionId,
      status: 'running',
      startedAt: { gte: new Date(messageCreatedAt.getTime() - 60_000) },
    };
    const activeRun = await this.prisma.coachRun.findFirst({
      where,
      select: { id: true },
    });
    if (!activeRun) return false;
    const deferred = await this.prisma.aiCoachMemoryExtractionJob.updateMany({
      where: {
        id: job.id,
        userId: job.userId,
        status: 'RUNNING',
        leaseOwner: this.ownerId,
      },
      data: {
        status: 'PENDING',
        // Rewind the attempt incremented by claim() so waiting on an active
        // streaming turn never consumes failure retry budget.
        attempts: Math.max(0, job.attempts - 1),
        leaseOwner: null,
        leaseExpiresAt: null,
        nextRetryAt: new Date(Date.now() + 5_000),
      },
    });
    return deferred.count === 1;
  }

  private async completeIfExplicitProposalExists(
    jobId: string,
    userId: string,
    sourceMessageId: string,
    model?: string,
  ): Promise<boolean> {
    const exists = await hasExplicitMemoryProposalForSourceMessage(
      this.prisma,
      userId,
      sourceMessageId,
    );
    if (!exists) return false;
    await this.completeWithoutApply(
      jobId,
      userId,
      {
        operation: 'SKIPPED_EXPLICIT_PROPOSAL',
        sourceMessageId,
      },
      model,
    );
    return true;
  }

  private async completeIfIneligible(jobId: string, userId: string) {
    const reasonCode = !(await this.consent.isGranted(userId))
      ? 'CONSENT_REVOKED'
      : !(await this.preferences.get(userId)).enabled
        ? 'MEMORY_DISABLED'
        : null;
    if (!reasonCode) return false;
    await this.completeWithoutApply(jobId, userId, {
      operations: [{ operation: 'IGNORE', reasonCode }],
    });
    return true;
  }

  private async completeWithoutApply(
    jobId: string,
    userId: string,
    decision: unknown,
    model?: string,
  ) {
    const updated = await this.prisma.aiCoachMemoryExtractionJob.updateMany({
      where: {
        id: jobId,
        userId,
        status: 'RUNNING',
        leaseOwner: this.ownerId,
      },
      data: {
        status: 'SUCCEEDED',
        decisionJson: json(decision),
        model,
        finishedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: null,
        nextRetryAt: null,
      },
    });
    if (updated.count !== 1) throw new Error('Memory job lease was lost');
  }

  private async extendLease(jobId: string, userId: string) {
    const updated = await this.prisma.aiCoachMemoryExtractionJob.updateMany({
      where: {
        id: jobId,
        userId,
        status: 'RUNNING',
        leaseOwner: this.ownerId,
      },
      data: { leaseExpiresAt: new Date(Date.now() + leaseDurationMs()) },
    });
    if (updated.count !== 1) throw new Error('Memory job lease was lost');
  }

  private async fail(
    job: NonNullable<Awaited<ReturnType<typeof this.claim>>>,
    error: unknown,
  ) {
    const maxAttempts = resolveMemoryExtractionMaxAttempts();
    const effectiveMaxAttempts = isDeterministicMemoryValidationError(error)
      ? Math.min(maxAttempts, VALIDATION_ERROR_MAX_ATTEMPTS)
      : maxAttempts;
    // Tenant/ownership failures cannot heal on retry and must not repeatedly
    // probe another user's identifiers. Deterministic validation errors cap
    // outer retries at 2 rounds (up to 4 LLM calls), while version conflicts
    // and transient/network errors retain the full maxAttempts budget.
    const permanent = error instanceof MemoryIsolationError;
    const dead = permanent || job.attempts >= effectiveMaxAttempts;
    const backoffMs = Math.min(5 * 60_000, 2_000 * 2 ** job.attempts);
    const message =
      error instanceof Error ? error.message.slice(0, 2_000) : 'Unknown error';
    await this.prisma.aiCoachMemoryExtractionJob.updateMany({
      where: { id: job.id, status: 'RUNNING', leaseOwner: this.ownerId },
      data: {
        status: dead ? 'DEAD' : 'FAILED',
        lastError: message,
        nextRetryAt: dead ? null : new Date(Date.now() + backoffMs),
        leaseOwner: null,
        leaseExpiresAt: null,
        ...(dead ? { finishedAt: new Date() } : {}),
      },
    });
    this.logger.warn(
      `Memory extraction failed job=${job.id} user=${job.userId} attempt=${job.attempts} dead=${dead} error=${message}`,
    );
  }
}
