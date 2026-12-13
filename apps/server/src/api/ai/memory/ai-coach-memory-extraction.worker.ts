import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { UserService } from '@/api/user/user.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import { hasExplicitMemoryProposalForSourceMessage } from '@/athlete-memory/infrastructure/persistence/prisma-athlete-memory-document.store';
import {
  formatLocalDateTime,
  MemoryIsolationError,
  MemoryValidationError,
} from '@/athlete-memory/domain/memory-time';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { MemoryJudgeService } from './memory-judge.service';
import { getStoredCoachLegacyMessage } from '../core/coach-history-messages';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';

const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));

function leaseDurationMs() {
  return Math.min(
    300_000,
    Math.max(30_000, Number(process.env.MEMORY_EXTRACTION_LEASE_MS) || 120_000),
  );
}

function judgeText(value: string, maxChars: number) {
  const text = String(value ?? '');
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

function memorySourceText(message: { content: string; message: unknown }) {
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

/**
 * 异步提取 worker：领取短租约、调用 Judge、校验结果，再交给 Memory
 * 应用服务原子写入。它不直接改文档，因此模型失败与数据库一致性解耦。
 */
@Injectable()
export class AiCoachMemoryExtractionWorker
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AiCoachMemoryExtractionWorker.name);
  private readonly ownerId = randomUUID();
  private timer?: ReturnType<typeof setInterval>;
  private unsubscribe?: () => void;
  private running = false;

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

  private reconcile() {
    if (this.capabilities?.isEnabled('ai') === false) {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      return;
    }
    if (this.timer) return;
    const configured = Number(process.env.MEMORY_EXTRACTION_POLL_MS);
    const intervalMs = Number.isFinite(configured)
      ? Math.min(30_000, Math.max(500, configured))
      : 2_000;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
    void this.tick();
  }

  onModuleDestroy() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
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
    try {
      // Drain a small bounded batch so queued work does not pay one polling
      // interval per job. Jobs are still claimed one at a time, so a slow LLM
      // call never holds leases for jobs that have not started processing.
      const configured = Number(process.env.MEMORY_EXTRACTION_BATCH_SIZE);
      const batchSize = Number.isFinite(configured)
        ? Math.min(20, Math.max(1, Math.floor(configured)))
        : 5;
      for (let index = 0; index < batchSize; index += 1) {
        if (!(await this.processAvailableOnce())) break;
      }
    } catch (error) {
      this.logger.error(
        `Memory worker tick failed error=${error instanceof Error ? error.message : 'unknown'}`,
      );
    } finally {
      this.running = false;
    }
  }

  private async claim() {
    const now = new Date();
    const leaseMs = leaseDurationMs();
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    if (typeof this.prisma.$transaction === 'function') {
      return this.prisma.$transaction(async (tx) => {
        const [picked] = await tx.$queryRaw<
          Array<{ id: string; started_at: Date | null }>
        >`
          SELECT "id", "started_at"
          FROM "t_ai_coach_memory_extraction_job"
          WHERE (
            ("status" = 'PENDING' AND ("next_retry_at" IS NULL OR "next_retry_at" <= ${now}))
            OR ("status" = 'FAILED' AND "next_retry_at" <= ${now})
            OR ("status" = 'RUNNING' AND "lease_expires_at" < ${now})
          )
          ORDER BY "next_retry_at" ASC NULLS FIRST, "created_at" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        `;
        if (!picked) return null;
        return tx.aiCoachMemoryExtractionJob.update({
          where: { id: picked.id },
          data: {
            status: 'RUNNING',
            attempts: { increment: 1 },
            leaseOwner: this.ownerId,
            leaseExpiresAt,
            startedAt: picked.started_at ?? now,
            lastError: null,
          },
        });
      });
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
      const sourceText = memorySourceText(message);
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
              localDateTime: formatLocalDateTime(message.createdAt, timezone),
            },
            recentConversation: [...recent].reverse().map((row) => ({
              role:
                row.role === 'USER'
                  ? ('user' as const)
                  : ('assistant' as const),
              content: judgeText(row.content, 1_500),
              createdAt: row.createdAt.toISOString(),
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
          validationFeedback = error.message;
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
    const coachRun = (
      this.prisma as unknown as {
        coachRun?: {
          findFirst?: (args: unknown) => Promise<{ id: string } | null>;
        };
      }
    ).coachRun;
    if (typeof coachRun?.findFirst !== 'function') return false;
    const activeRun = await coachRun.findFirst({
      where: {
        userId: job.userId,
        sessionId: job.sessionId,
        status: { in: ['QUEUED', 'RUNNING'] },
        createdAt: { gte: new Date(messageCreatedAt.getTime() - 60_000) },
      },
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
      this.prisma as unknown as Parameters<
        typeof hasExplicitMemoryProposalForSourceMessage
      >[0],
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
    const maxAttempts = Math.min(
      10,
      Math.max(1, Number(process.env.MEMORY_EXTRACTION_MAX_ATTEMPTS) || 5),
    );
    // Tenant/ownership failures cannot heal on retry and must not repeatedly
    // probe another user's identifiers. Model/network/validation failures keep
    // the normal bounded backoff path.
    const permanent = error instanceof MemoryIsolationError;
    const dead = permanent || job.attempts >= maxAttempts;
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
