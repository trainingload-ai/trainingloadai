import { PlanStartService } from '../plan/application/plan-start.service';
import type { PlanValidationRejection } from './core/tool.types';
import { readPlanScheduleCheckpoint, type PlanScheduleCheckpoint } from './core/plan-schedule-state';
import { projectPlanGeneration } from './core/coach-plan-generation';
import { validCoachTimezone } from './core/coach-fact-scope.port';
import { Inject } from '@nestjs/common';
import {
  COACH_FACT_SCOPE_VALIDATOR,
  type CoachFactScope,
  type CoachFactScopeValidator,
} from './core/coach-fact-scope.port';
import type { FactGuidanceScope } from './today-suggestion/today-suggestion-guidance.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { AiCoachSessionType, Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  isCoachInteraction,
  type CoachActivityEvent,
  type CoachInteractionSnapshot,
  type CoachRunCommand,
  type CoachRunStatus,
} from '@shared/ai-coach-run-contract';
import {
  parseCoachQuestionReplyLikeToolResultPayload,
  safeParseAskUserQuestionData,
} from '@shared/ai-coach-schema';
import {
  buildStoredCoachUiMessageEnvelope,
  getStoredCoachLegacyMessage,
} from './core/coach-history-messages';
import type { CoachUserMessageBody } from './core/coach-query-yield';
import { CoachRunProjector } from './core/coach-run-projector';
import { COACH_RUN_ATTEMPT_LEASE_MS as LEASE_MS } from './core/coach-turn-input';
import {
  COACH_FACTS_CHANGED_ERROR_CODE,
  COACH_QUESTION_STALE_ERROR_CODE,
} from '@shared/coach-turn-error';
import type { CoachUiChunk } from './core/coach-ui-message-stream';
import { asRecord, stableJson } from './core/ai-common.util';
import {
  COACH_MUTATION_ACTIVITY_PREFIX,
  COACH_MUTATION_CARD_NAME,
  coachMutationCardId,
  readCoachMutationReceipt,
  toCoachMutationReceipt,
} from './core/coach-mutation-receipt';
import { CoachMemoryExtractionEnqueuer } from './memory/coach-memory-extraction-enqueuer.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { aiOperationError } from './ai-operation.error';
import {
  COACH_ASSESSMENT_ANSWERED_EVENT,
  type CoachAssessmentAnsweredEvent,
} from './athlete-state/coach-assessment.events';

const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));
const hash = (value: unknown) =>
  createHash('sha256').update(stableJson(value)).digest('hex');
export class CoachRunCancelledError extends Error {
  constructor(
    reason: 'facts_changed' | 'user_cancelled',
    readonly terminalChunks?: CoachUiChunk[],
  ) {
    super(reason);
  }
}

export type CoachRunHandle = {
  projector: CoachRunProjector;
  revision: number;
  userId: string;
  sessionId: string;
  operationId: string;
  inputMessageId?: string;
  previousExecutionMs: number;
};

export type BackgroundCoachRunResult = {
  resultType: string;
  result: unknown;
  usage: unknown;
  provider: string | null;
  model: string;
};

@Injectable()
export class CoachRunStore {
  private readonly logger = new Logger(CoachRunStore.name);
  private readonly ownerId = randomUUID();
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly memoryExtraction?: CoachMemoryExtractionEnqueuer,
    @Optional() private readonly events?: EventEmitter2,
    @Optional()
    @Inject(COACH_FACT_SCOPE_VALIDATOR)
    private readonly factScopes?: CoachFactScopeValidator,
    private readonly planStarts?: PlanStartService,
  ) {}

  async existingRequestBranch(
    userId: string,
    sid: string,
    command: CoachRunCommand,
  ) {
    const existing = await this.prisma.coachRunAttempt.findFirst({
      where: {
        userId,
        OR: [
          { requestId: command.requestId },
          ...(command.kind === 'answer'
            ? [{ submissionId: command.submissionId }]
            : []),
        ],
        run: { sessionId: sid },
      },
      select: { run: { select: { branchId: true } } },
    });
    return existing?.run.branchId;
  }

  async answerBranch(userId: string, sid: string, runId: string) {
    const run = await this.prisma.coachRun.findFirst({
      where: { id: runId, userId, sessionId: sid },
    });
    if (!run) throw new NotFoundException('Coach run not found');
    return run.branchId;
  }

  /** Legacy clients may read v2 cards, but cannot bypass the transactional receipt. */
  async assertLegacyInput(message: CoachUserMessageBody | null) {
    for (const block of message?.content ?? []) {
      if (block.type !== 'tool_result') continue;
      const reply = parseCoachQuestionReplyLikeToolResultPayload(block.content);
      if (!reply.ok) continue;
      if (
        await this.prisma.coachRunAttempt.findFirst({
          where: { messageId: reply.data.repliesToAssistantMessageId },
        })
      ) {
        throw new ConflictException('COACH_PROTOCOL_UPGRADE_REQUIRED');
      }
    }
  }

  /** UIMessage v1 clients can answer a durable question through the same transaction. */
  async legacyAnswerCommand(
    userId: string,
    sid: string,
    message: CoachUserMessageBody | null,
    actionId: string,
  ): Promise<CoachRunCommand | null> {
    if (!actionId) return null;
    for (const block of message?.content ?? []) {
      if (block.type !== 'tool_result') continue;
      const reply = parseCoachQuestionReplyLikeToolResultPayload(block.content);
      if (!reply.ok) continue;
      const source = await this.prisma.coachRunAttempt.findFirst({
        where: {
          messageId: reply.data.repliesToAssistantMessageId,
          userId,
          run: { sessionId: sid },
        },
      });
      if (!source) continue;
      const requestId = `legacy:${hash(actionId)}`;
      return {
        kind: 'answer',
        requestId,
        submissionId: requestId,
        runId: source.runId,
        interactionId: `${source.id}:question:${reply.data.questionToolUseId}`,
      };
    }
    return null;
  }

  async retryInput(
    userId: string,
    sid: string,
    command: Extract<CoachRunCommand, { kind: 'retry' }>,
  ) {
    const attempt = await this.prisma.coachRunAttempt.findFirst({
      where: {
        id: command.attemptId,
        runId: command.runId,
        userId,
        run: { sessionId: sid },
      },
      include: { run: true },
    });
    if (!attempt) throw new NotFoundException('Coach attempt not found');
    const message = await this.prisma.aiCoachMessage.findFirst({
      where: {
        id: attempt.inputMessageId,
        userId,
        sessionId: sid,
        role: 'USER',
      },
    });
    if (!message) throw new NotFoundException('Coach input not found');
    return {
      prompt: message.content,
      message: getStoredCoachLegacyMessage(message.message),
      branchId: attempt.run.branchId,
    };
  }

  /** Only server-owned persisted tasks can select platform-funded continuation. */
  async isAthleteStateContinuation(
    userId: string,
    sid: string,
    command: CoachRunCommand,
  ) {
    if (command.kind === 'start') return false;
    const run = await this.prisma.coachRun.findFirst({
      where: { id: command.runId, userId, sessionId: sid },
      select: { taskKind: true, originMessageId: true },
    });
    if (run?.taskKind === 'ATHLETE_STATE_UPDATE') return true;
    if (!run?.originMessageId.startsWith('assessment-case:')) return false;
    return Boolean(
      await this.prisma.coachAssessmentCase.findFirst({
        where: {
          id: run.originMessageId.slice('assessment-case:'.length),
          userId,
          sessionId: sid,
        },
        select: { id: true },
      }),
    );
  }

  private async replayCommittedMutations(attempt: {
    id: string;
    userId: string;
    run: { sessionId: string };
    message: { message: unknown };
  }) {
    const envelope = asRecord(attempt.message.message);
    if (!envelope || !Array.isArray(envelope.parts)) return attempt.message.message;

    const receipts = await this.prisma.coachAction.findMany({
      where: {
        userId: attempt.userId,
        sid: attempt.run.sessionId,
        invocationAttemptId: attempt.id,
        invocationKey: { not: null },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!receipts.length) return envelope;

    const parts = [...envelope.parts];
    const knownActions = new Set(parts.flatMap((part) => {
      const data = asRecord(asRecord(part)?.data);
      const input = asRecord(data?.input);
      return part?.type === 'data-coach-tool' && data?.name === COACH_MUTATION_CARD_NAME
        ? [input?.actionId]
        : [];
    }));
    const byActivityId = new Map(receipts.map((row) => [
      `${attempt.id}:${COACH_MUTATION_ACTIVITY_PREFIX}${row.invocationKey}`,
      row,
    ]));
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index];
      if (part?.type !== 'data-coach-activity') continue;
      const row = byActivityId.get(part.id);
      const data = asRecord(part.data);
      if (!row || !data || data.status === 'completed') continue;
      const { display: _display, ...visible } = data;
      parts[index] = {
        ...part,
        data: {
          ...visible,
          status: 'completed',
          endedAt: row.createdAt.toISOString(),
          revision: Number(data.revision) + 1,
        },
      };
    }
    for (const row of receipts) {
      if (knownActions.has(row.id)) continue;
      const id = coachMutationCardId(row.id);
      parts.push({
        type: 'data-coach-tool',
        id,
        data: {
          toolCallId: id,
          name: COACH_MUTATION_CARD_NAME,
          input: toCoachMutationReceipt(readCoachMutationReceipt(row)),
        },
      });
    }
    return { ...envelope, parts };
  }

  async begin(args: {
    userId: string;
    sid: string;
    branchId: string | null;
    lang: string;
    prompt: string;
    message: CoachUserMessageBody;
    operationId: string;
    command: CoachRunCommand;
    guidance?: FactGuidanceScope;
  }): Promise<{
    handle?: CoachRunHandle;
    replay?: { id: string; message: unknown; operationId: string };
  }> {
    const { userId, sid, command } = args;
    const requestHash = hash({
      sid,
      branchId: args.branchId,
      prompt: args.prompt,
      message: args.message,
      command,
    });
    const answersHash = hash(args.message);
    const findReplay = async () => {
      const existing = await this.prisma.coachRunAttempt.findFirst({
        where: {
          userId,
          OR: [
            { requestId: command.requestId },
            ...(command.kind === 'answer'
              ? [{ submissionId: command.submissionId }]
              : []),
          ],
        },
        include: { message: true, run: true },
      });
      if (!existing) return null;
      const sameAnswer =
        command.kind === 'answer' &&
        existing.submissionId === command.submissionId &&
        existing.interactionId === command.interactionId &&
        existing.runId === command.runId &&
        existing.answersHash === answersHash;
      if (
        existing.run.sessionId !== sid ||
        existing.run.branchId !== args.branchId ||
        (!sameAnswer && existing.requestHash !== requestHash)
      )
        throw new ConflictException('Coach request already used');
      return {
        replay: {
          id: existing.messageId,
          message: await this.replayCommittedMutations(existing),
          operationId: existing.operationId,
        },
      };
    };
    const replay = await findReplay();
    if (replay) return replay;
    if (command.kind === 'answer' && this.factScopes)
      await this.reconcileFactGuidance(
        userId,
        await this.factScopes.current(userId),
      );
    let acceptedAssessmentAnswer: CoachAssessmentAnsweredEvent | null = null;

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        if (command.kind !== 'retry')
          await this.planStarts?.prepareTurn(
            userId,
            sid,
            args.branchId,
            args.message,
            tx,
          );
        let guidanceDedupeKey: string | undefined;
        if (command.kind === 'start' && args.guidance) {
          if (sid !== args.guidance.sessionId || args.branchId)
            throw new ConflictException('FACT_GUIDANCE_SESSION_CHANGED');
          const dedupeKey = hash([args.guidance.topic, args.guidance.revision]);
          await acquireHashtextAdvisoryXactLock(
            tx,
            `fact-guidance:${userId}:${dedupeKey}`,
          );
          const existing = await tx.coachRun.findFirst({
            where: {
              userId,
              taskKind: 'CONVERSATION',
              triggerType: 'FACT_GUIDANCE',
              triggerRef: args.guidance.topic,
              inputHash: args.guidance.revision,
              status: { not: 'cancelled' },
            },
            include: {
              attempts: {
                orderBy: { startedAt: 'desc' },
                take: 1,
                include: { message: true },
              },
            },
          });
          const attempt = existing?.attempts[0];
          if (attempt)
            return {
              replay: {
                id: attempt.messageId,
                message: attempt.message.message,
                operationId: attempt.operationId,
              },
            };
          const prior = await tx.coachRun.findFirst({
            where: {
              userId,
              taskKind: 'CONVERSATION',
              triggerType: 'FACT_GUIDANCE',
              triggerRef: args.guidance.topic,
              inputHash: args.guidance.revision,
              status: 'cancelled',
            },
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
            select: { id: true, revision: true },
          });
          guidanceDedupeKey = prior
            ? hash([dedupeKey, prior.id, prior.revision])
            : dedupeKey;
        }
        const now = new Date();
        const attemptId = randomUUID();
        const messageId = randomUUID();
        let runId: string = randomUUID();
        let previousExecutionMs = 0;
        let parentAttemptId: string | undefined;
        let receipt: CoachInteractionSnapshot | undefined;
        let inputMessageId: string = randomUUID();

        if (command.kind === 'start') {
          for (const block of args.message.content) {
            if (block.type !== 'tool_result') continue;
            const reply = parseCoachQuestionReplyLikeToolResultPayload(
              block.content,
            );
            if (!reply.ok) continue;
            const source = await tx.coachRunAttempt.findFirst({
              where: { messageId: reply.data.repliesToAssistantMessageId },
            });
            if (source)
              throw new BadRequestException(
                'A durable Coach question requires an answer command',
              );
          }
        }

        if (command.kind !== 'start') {
          const run = await tx.coachRun.findFirst({
            where: { id: command.runId, userId, sessionId: sid },
          });
          if (!run) throw new NotFoundException('Coach run not found');
          if (run.branchId !== args.branchId)
            throw new ConflictException('Coach branch changed');
          runId = run.id;
          previousExecutionMs = run.executionMs;
          if (command.kind === 'answer') {
            if (
              run.status !== 'awaiting_input' ||
              !isCoachInteraction(run.pendingInteraction) ||
              run.pendingInteraction.interactionId !== command.interactionId
            )
              throw new ConflictException({
                code: COACH_QUESTION_STALE_ERROR_CODE,
                message: 'Coach question is no longer pending',
              });
            const pending = run.pendingInteraction;
            const source = await tx.aiCoachMessage.findUnique({
              where: { id: pending.questionMessageId },
            });
            const body = getStoredCoachLegacyMessage(source?.message) as {
              content?: Array<{ type: string; id?: string; input?: unknown }>;
            };
            const question = safeParseAskUserQuestionData(
              body?.content?.find((p) => p.id === pending.questionToolCallId)
                ?.input,
            );
            const block = args.message.content.find(
              (p) => p.type === 'tool_result',
            );
            const parsed = parseCoachQuestionReplyLikeToolResultPayload(
              block?.type === 'tool_result' ? block.content : null,
            );
            if (
              !question ||
              !parsed.ok ||
              parsed.data.repliesToAssistantMessageId !==
                pending.questionMessageId ||
              parsed.data.questionToolUseId !== pending.questionToolCallId
            )
              throw new BadRequestException('Invalid Coach answer');
            const reply = parsed.data;
            const assessmentCaseId = question.metadata?.assessmentCaseId;
            const assessmentQuestionId =
              question.metadata?.assessmentQuestionId;
            if (assessmentCaseId && assessmentQuestionId) {
              acceptedAssessmentAnswer = {
                userId,
                caseId: assessmentCaseId,
                questionId: assessmentQuestionId,
                promptMessageId: pending.questionMessageId,
                answerMessageId: inputMessageId,
                reply:
                  reply.kind === 'coach_question_reply'
                    ? {
                        kind: reply.kind,
                        answers: reply.answers,
                        notes: reply.notes,
                        skippedQuestionIds: reply.skippedQuestionIds ?? [],
                      }
                    : { kind: reply.kind },
              };
            }
            if (reply.kind === 'coach_question_reply') {
              const known = new Set(question.questions.map((q) => q.id));
              const skipped = new Set(reply.skippedQuestionIds ?? []);
              if (
                Object.keys(reply.answers).some((id) => !known.has(id)) ||
                Object.keys(reply.notes).some((id) => !known.has(id)) ||
                [...skipped].some((id) => !known.has(id))
              )
                throw new BadRequestException('Unknown question');
              for (const q of question.questions) {
                const answer = reply.answers[q.id];
                const values = Array.isArray(answer)
                  ? answer
                  : answer
                    ? [answer]
                    : [];
                const note = reply.notes[q.id]?.trim();
                if (skipped.has(q.id)) {
                  if (values.length || note)
                    throw new BadRequestException(
                      'Skipped question cannot also have an answer',
                    );
                  continue;
                }
                if (
                  (!q.multiSelect && values.length > 1) ||
                  values.some((v) => !q.options.some((o) => o.value === v)) ||
                  (!values.length && !note)
                )
                  throw new BadRequestException('Invalid question selection');
              }
            }
            receipt = {
              ...pending,
              status:
                reply.kind === 'coach_question_skip' ? 'skipped' : 'resolved',
              revision: pending.revision + 1,
              submissionId: command.submissionId,
              ...(reply.kind === 'coach_question_reply'
                ? {
                    answers: reply.answers,
                    notes: reply.notes,
                    skippedQuestionIds: reply.skippedQuestionIds ?? [],
                  }
                : {}),
            };
            const parent = await tx.coachRunAttempt.findUnique({
              where: { messageId: pending.questionMessageId },
            });
            parentAttemptId = parent?.id;
          } else {
            const source = await tx.coachRunAttempt.findFirst({
              where: { id: command.attemptId, runId, userId },
            });
            const latest = await tx.coachRunAttempt.findFirst({
              where: { runId },
              orderBy: { startedAt: 'desc' },
            });
            if (
              !source ||
              !['failed', 'interrupted', 'cancelled', 'completed'].includes(
                run.status,
              ) ||
              !['failed', 'interrupted', 'cancelled', 'completed'].includes(
                source.status,
              ) ||
              ((run.status === 'cancelled' || run.status === 'completed') &&
                run.taskKind === 'ATHLETE_STATE_UPDATE') ||
              latest?.id !== source.id ||
              source.mutationStarted ||
              (Array.isArray(source.unresolvedTools) &&
                source.unresolvedTools.length)
            ) {
              throw new ConflictException(
                'Coach attempt cannot be safely retried',
              );
            }
            parentAttemptId = source.id;
            inputMessageId = source.inputMessageId;
          }
          const claimed = await tx.coachRun.updateMany({
            where: { id: runId, revision: run.revision, activeAttemptId: null },
            data: {
              status: 'running',
              activeAttemptId: attemptId,
              endedAt: null,
              pendingInteraction: Prisma.DbNull,
              revision: { increment: 1 },
            },
          });
          if (claimed.count !== 1)
            throw new ConflictException('Coach run is already executing');
        }

        await tx.aiCoachSession.upsert({
          where: { userId_id: { userId, id: sid } },
          create: {
            userId,
            id: sid,
            lang: args.lang,
            title: args.prompt.trim().slice(0, 80) || null,
          },
          update: { lang: args.lang },
        });
        const count = command.kind === 'retry' ? 1 : 2;
        const session = await tx.aiCoachSession.update({
          where: { userId_id: { userId, id: sid } },
          data: { nextSequence: { increment: count } },
        });
        if (command.kind !== 'retry') {
          await tx.aiCoachMessage.create({
            data: {
              id: inputMessageId,
              userId,
              sessionId: sid,
              role: 'USER',
              content: args.prompt,
              sequence: session.nextSequence - count,
              message: json(
                buildStoredCoachUiMessageEnvelope({
                  role: 'user',
                  content: args.prompt,
                  message: args.message,
                }),
              ),
            },
          });
          await this.memoryExtraction?.enqueueEligibleMessage({
            tx,
            userId,
            sessionId: sid,
            sourceMessageId: inputMessageId,
            content: args.prompt,
            message: args.message,
          });
        }
        const projector = new CoachRunProjector({
          run: {
            runId,
            attemptId,
            messageId,
            revision: 0,
            status: 'running',
            startedAt: now.toISOString(),
            executionMs: previousExecutionMs,
            previousExecutionMs,
          },
          parentAttemptId,
          receipt,
        });
        projector.start();
        const envelope = projector.envelope();
        await tx.aiCoachMessage.create({
          data: {
            id: messageId,
            userId,
            sessionId: sid,
            role: 'ASSISTANT',
            content: envelope.content,
            message: json(envelope.message),
            sequence: session.nextSequence - 1,
          },
        });
        if (command.kind === 'start') {
          await tx.coachRun.create({
            data: {
              id: runId,
              userId,
              sessionId: sid,
              branchId: args.branchId,
              originMessageId: inputMessageId,
              ...(args.guidance
                ? {
                    triggerType: 'FACT_GUIDANCE',
                    triggerRef: args.guidance.topic,
                    inputHash: args.guidance.revision,
                    factScope: json({
                      topic: args.guidance.topic,
                      revision: args.guidance.revision,
                      timezone: args.guidance.timezone,
                    }),
                    dedupeKey: guidanceDedupeKey,
                  }
                : {}),
              activeAttemptId: attemptId,
              startedAt: now,
            },
          });
        }
        await tx.coachRunAttempt.create({
          data: {
            id: attemptId,
            runId,
            userId,
            requestId: command.requestId,
            requestHash,
            messageId,
            inputMessageId,
            parentAttemptId,
            trigger: command.kind,
            operationId: args.operationId,
            ownerId: this.ownerId,
            ...(command.kind === 'answer'
              ? {
                  interactionId: command.interactionId,
                  submissionId: command.submissionId,
                  answersHash,
                }
              : {}),
          },
        });
        return {
          handle: {
            projector,
            revision: 0,
            userId,
            sessionId: sid,
            operationId: args.operationId,
            inputMessageId,
            previousExecutionMs,
          },
        };
      });
      if (acceptedAssessmentAnswer && this.events) {
        try {
          await this.events.emitAsync(
            COACH_ASSESSMENT_ANSWERED_EVENT,
            acceptedAssessmentAnswer,
          );
        } catch (error) {
          this.logger.warn(
            `Assessment answer follow-up failed user=${userId} error=${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      return result;
    } catch (error) {
      if (
        (error as { code?: string }).code === 'P2002' ||
        error instanceof ConflictException
      ) {
        const replay = await findReplay();
        if (replay) return replay;
        if (error instanceof ConflictException) throw error;
        this.logger.warn(
          `interaction_conflict run=${command.kind === 'start' ? 'new' : command.runId} request=${command.requestId}`,
        );
        throw new ConflictException('Coach interaction already accepted');
      }
      throw error;
    }
  }

  /**
   * Start or resume a hidden server-owned Coach task.
   *
   * Background tasks deliberately use SYSTEM input messages, skip memory
   * extraction, and live in BACKGROUND sessions. The logical run is unique by
   * user/task/dedupe key; a completed run replays its validated result while a
   * failed or interrupted run creates a new immutable attempt.
   */
  async beginBackground(args: {
    userId: string;
    taskKind: string;
    lang: string;
    instructions: string;
    dedupeKey: string;
    inputHash: string;
    operationId: string;
    triggerType?: string | null;
    triggerRef?: string | null;
  }): Promise<{
    handle?: CoachRunHandle;
    replay?: {
      runId: string;
      operationId: string;
      result: BackgroundCoachRunResult;
    };
  }> {
    const userId = args.userId.trim();
    const taskKind = args.taskKind.trim();
    const dedupeKey = args.dedupeKey.trim();
    if (!userId || !taskKind || !dedupeKey || !args.inputHash.trim()) {
      throw new BadRequestException('Invalid background Coach task identity');
    }
    const sid = `background:${hash(taskKind).slice(0, 24)}`;
    await this.recoverStale(userId, sid);

    const replayFrom = (run: {
      id: string;
      status: string;
      inputHash: string | null;
      resultRef: Prisma.JsonValue | null;
      attempts: Array<{ operationId: string }>;
    }) => {
      if (run.inputHash && run.inputHash !== args.inputHash) {
        throw new ConflictException('Background Coach dedupe key changed');
      }
      if (run.status !== 'completed' || !run.resultRef) return null;
      const result = run.resultRef as unknown as BackgroundCoachRunResult;
      if (!result || typeof result !== 'object' || !result.resultType) {
        throw new ConflictException('Background Coach result is unavailable');
      }
      return {
        replay: {
          runId: run.id,
          operationId: run.attempts[0]?.operationId ?? '',
          result,
        },
      };
    };

    const findExisting = () =>
      this.prisma.coachRun.findFirst({
        where: { userId, taskKind, dedupeKey },
        include: {
          attempts: {
            orderBy: { startedAt: 'desc' as const },
            take: 1,
            select: { id: true, operationId: true },
          },
        },
      });

    const existing = await findExisting();
    const replay = existing ? replayFrom(existing) : null;
    if (replay) return replay;
    if (existing?.status === 'running') {
      throw aiOperationError('AI_OPERATION_IN_PROGRESS');
    }
    if (
      existing &&
      !['failed', 'interrupted', 'cancelled'].includes(existing.status)
    ) {
      throw new ConflictException(
        `Background Coach task cannot resume from ${existing.status}`,
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const attemptId = randomUUID();
        const messageId = randomUUID();
        const session = await tx.aiCoachSession.upsert({
          where: { userId_id: { userId, id: sid } },
          create: {
            userId,
            id: sid,
            type: AiCoachSessionType.BACKGROUND,
            lang: args.lang,
            title: `Background: ${taskKind}`.slice(0, 80),
          },
          update: { lang: args.lang },
        });
        if (session.type !== AiCoachSessionType.BACKGROUND) {
          throw new ConflictException(
            'Background Coach session id is reserved',
          );
        }

        const runId = existing?.id ?? randomUUID();
        let inputMessageId: string;
        let parentAttemptId: string | undefined;
        let previousExecutionMs = 0;
        let sequenceCount = 2;

        if (existing) {
          const current = await tx.coachRun.findUnique({
            where: { id: existing.id },
            include: {
              attempts: {
                orderBy: { startedAt: 'desc' },
                take: 1,
                select: { id: true, operationId: true },
              },
            },
          });
          if (!current)
            throw new ConflictException('Background Coach run changed');
          const currentReplay = replayFrom(current);
          if (currentReplay) return currentReplay;
          if (
            current.activeAttemptId ||
            !['failed', 'interrupted', 'cancelled'].includes(current.status) ||
            (current.inputHash && current.inputHash !== args.inputHash)
          ) {
            throw new ConflictException('Background Coach run changed');
          }
          const claimed = await tx.coachRun.updateMany({
            where: {
              id: current.id,
              revision: current.revision,
              activeAttemptId: null,
            },
            data: {
              status: 'running',
              activeAttemptId: attemptId,
              endedAt: null,
              resultType: null,
              resultRef: Prisma.DbNull,
              revision: { increment: 1 },
            },
          });
          if (claimed.count !== 1) {
            throw new ConflictException(
              'Background Coach run is already executing',
            );
          }
          inputMessageId = current.originMessageId;
          parentAttemptId = current.attempts[0]?.id;
          previousExecutionMs = current.executionMs;
          sequenceCount = 1;
        } else {
          inputMessageId = randomUUID();
        }

        const allocated = await tx.aiCoachSession.update({
          where: { userId_id: { userId, id: sid } },
          data: { nextSequence: { increment: sequenceCount } },
        });
        if (!existing) {
          await tx.aiCoachMessage.create({
            data: {
              id: inputMessageId,
              userId,
              sessionId: sid,
              role: 'SYSTEM',
              content: args.instructions,
              sequence: allocated.nextSequence - sequenceCount,
              message: json({
                id: inputMessageId,
                role: 'system',
                parts: [{ type: 'text', text: args.instructions }],
                metadata: { background: true, taskKind },
              }),
            },
          });
        }

        const projector = new CoachRunProjector({
          run: {
            runId,
            attemptId,
            messageId,
            revision: 0,
            status: 'running',
            startedAt: now.toISOString(),
            executionMs: previousExecutionMs,
            previousExecutionMs,
          },
          parentAttemptId,
        });
        projector.start();
        const envelope = projector.envelope();
        await tx.aiCoachMessage.create({
          data: {
            id: messageId,
            userId,
            sessionId: sid,
            role: 'ASSISTANT',
            content: envelope.content,
            message: json(envelope.message),
            sequence: allocated.nextSequence - 1,
          },
        });

        if (!existing) {
          await tx.coachRun.create({
            data: {
              id: runId,
              userId,
              sessionId: sid,
              originMessageId: inputMessageId,
              taskKind,
              triggerType: args.triggerType?.trim() || null,
              triggerRef: args.triggerRef?.trim() || null,
              dedupeKey,
              inputHash: args.inputHash,
              activeAttemptId: attemptId,
              startedAt: now,
            },
          });
        }
        await tx.coachRunAttempt.create({
          data: {
            id: attemptId,
            runId,
            userId,
            requestId: `background:${taskKind}:${attemptId}`,
            requestHash: args.inputHash,
            messageId,
            inputMessageId,
            parentAttemptId,
            trigger: existing ? 'retry' : 'start',
            operationId: args.operationId,
            ownerId: this.ownerId,
          },
        });
        return {
          handle: {
            projector,
            revision: 0,
            userId,
            sessionId: sid,
            operationId: args.operationId,
            inputMessageId,
            previousExecutionMs,
          },
        };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const raced = await findExisting();
        const racedReplay = raced ? replayFrom(raced) : null;
        if (racedReplay) return racedReplay;
        throw aiOperationError('AI_OPERATION_IN_PROGRESS');
      }
      throw error;
    }
  }

  checkpointStreamProgress(handle: CoachRunHandle) {
    return this.persistCheckpoint(handle, undefined, undefined, undefined, {
      requireLiveLease: true,
    });
  }

  async checkpointMutationStart(
    handle: CoachRunHandle,
    activity: CoachActivityEvent,
  ): Promise<CoachUiChunk[]> {
    const { projector, chunks } = handle.projector.stageMutationStart(activity);
    const staged = { ...handle, projector };
    await this.persistCheckpoint(staged, undefined, undefined, undefined, {
      requireLiveLease: true,
      requireUncancelled: true,
    });
    handle.projector = projector;
    handle.revision = staged.revision;
    return chunks;
  }

  checkpointStreamTerminal(
    handle: CoachRunHandle,
    terminal: CoachRunStatus,
    legacyMessage?: unknown,
    options?: { factsChangedMessage?: string },
  ) {
    return this.persistCheckpoint(handle, terminal, legacyMessage, undefined, {
      requireLiveLease: true,
      factsChangedMessage: options?.factsChangedMessage,
    });
  }

  checkpoint(
    handle: CoachRunHandle,
    terminal?: CoachRunStatus,
    legacyMessage?: unknown,
    runResult?: { resultType: string; resultRef: unknown },
  ) {
    return this.persistCheckpoint(handle, terminal, legacyMessage, runResult);
  }

  /** Retain validated partial artifacts privately across attempts of this conversation run. */
  async loadPlanSchedule(userId: string, sessionId: string, runId: string) {
    const run = await this.prisma.coachRun.findFirst({
      where: { id: runId, userId, sessionId, taskKind: 'CONVERSATION', resultType: 'PLAN_SCHEDULE_CHECKPOINT' },
      select: { resultRef: true },
    });
    return readPlanScheduleCheckpoint(run?.resultRef);
  }

  async loadPreviousPlanSchedule(userId: string, sessionId: string, runId: string) {
    const current = await this.prisma.coachRun.findFirst({
      where: { id: runId, userId, sessionId, branchId: null, taskKind: 'CONVERSATION' },
      select: { startedAt: true },
    });
    if (!current) return undefined;
    const previous = await this.prisma.coachRun.findFirst({
      where: { userId, sessionId, branchId: null, taskKind: 'CONVERSATION', startedAt: { lt: current.startedAt } },
      orderBy: { startedAt: 'desc' },
      select: { status: true, resultType: true, resultRef: true },
    });
    if (previous?.status === 'running' || previous?.resultType !== 'PLAN_SCHEDULE_CHECKPOINT') return undefined;
    const checkpoint = readPlanScheduleCheckpoint(previous.resultRef);
    return checkpoint?.assessment.status === 'READY' &&
      (checkpoint.accepted?.completedThroughWeek ?? 0) < checkpoint.assessment.constraints.periodWeeks
      ? checkpoint : undefined;
  }

  async planGenerationHistory(userId: string, sessionId: string) {
    const runs = await this.prisma.coachRun.findMany({
      where: { userId, sessionId, taskKind: 'CONVERSATION', branchId: null, resultType: 'PLAN_SCHEDULE_CHECKPOINT' },
      select: { resultRef: true, attempts: { orderBy: { startedAt: 'desc' }, take: 1, select: { messageId: true } } },
    });
    const result = new Map<string, NonNullable<ReturnType<typeof projectPlanGeneration>>>();
    for (const run of runs) {
      const checkpoint = readPlanScheduleCheckpoint(run.resultRef);
      const messageId = run.attempts[0]?.messageId;
      const generation = checkpoint && projectPlanGeneration(checkpoint);
      if (messageId && generation) result.set(messageId, generation);
    }
    return result;
  }

  async savePlanSchedule(args: {
    userId: string; runId: string; attemptId: string; checkpoint: PlanScheduleCheckpoint;
  }) {
    const stored = json(args.checkpoint);
    const updated = await this.prisma.coachRun.updateMany({
      where: {
        id: args.runId, userId: args.userId, taskKind: 'CONVERSATION',
        status: 'running', activeAttemptId: args.attemptId,
        attempts: { some: {
          id: args.attemptId, userId: args.userId, ownerId: this.ownerId,
          status: 'running', cancelRequestedAt: null,
          heartbeatAt: { gte: new Date(Date.now() - LEASE_MS) },
        } },
      },
      data: { resultType: 'PLAN_SCHEDULE_CHECKPOINT', resultRef: stored },
    });
    if (updated.count !== 1) throw new ConflictException('Coach weekly planning ownership changed');
  }

  private async persistCheckpoint(
    handle: CoachRunHandle,
    terminal?: CoachRunStatus,
    legacyMessage?: unknown,
    runResult?: { resultType: string; resultRef: unknown },
    options?: {
      requireLiveLease?: boolean;
      requireUncancelled?: boolean;
      factsChangedMessage?: string;
    },
  ) {
    const p = handle.projector;
    const planClarification =
      terminal === 'awaiting_input' && p.planClarification && !p.mutationStarted;
    let staleQuestionChunks: CoachUiChunk[] | undefined;
    if (terminal === 'awaiting_input' && this.factScopes) {
      try {
        await this.reconcileFactGuidance(
          handle.userId,
          await this.factScopes.current(handle.userId),
          { runId: p.run.runId, planClarification },
        );
      } catch (error) {
        if (!(error instanceof CoachRunCancelledError) || error.message !== 'facts_changed')
          throw error;
        terminal = 'cancelled';
        legacyMessage = undefined;
        runResult = undefined;
        const errorChunks = p.consume({
          type: 'result',
          subtype: 'error_during_execution',
          is_error: true,
          error_code: COACH_FACTS_CHANGED_ERROR_CODE,
          result:
            options?.factsChangedMessage ??
            'Training data has been updated. Regenerate to continue with the latest context.',
        });
        staleQuestionChunks = [
          ...errorChunks,
          ...p.finish('cancelled', undefined, { cancelReason: 'facts_changed' }),
        ];
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const leaseCutoff = new Date(now.getTime() - LEASE_MS);
      const requireUncancelled =
        options?.requireUncancelled ||
        terminal === 'completed' ||
        terminal === 'awaiting_input' ||
        terminal === 'interrupted';
      const where = {
        id: p.run.attemptId,
        userId: handle.userId,
        ownerId: this.ownerId,
        revision: handle.revision,
        status: 'running',
        ...(requireUncancelled ? { cancelRequestedAt: null } : {}),
        ...(options?.requireLiveLease
          ? { heartbeatAt: { gte: leaseCutoff } }
          : {}),
      } satisfies Prisma.CoachRunAttemptWhereInput;
      const envelope = p.envelope(legacyMessage);
      const updated = await tx.coachRunAttempt.updateMany({
        where,
        data: {
          revision: { increment: 1 },
          heartbeatAt: now,
          mutationStarted: p.mutationStarted,
          unresolvedTools: json([...p.unresolvedTools]),
          ...(terminal
            ? {
                status: terminal === 'awaiting_input' ? 'completed' : terminal,
                completionReason: terminal,
                endedAt: new Date(p.run.endedAt),
              }
            : {}),
        },
      });
      if (updated.count !== 1) {
        const current = await tx.coachRunAttempt.findUnique({
          where: { id: p.run.attemptId },
        });
        if (
          current?.status === 'running' &&
          current.cancelRequestedAt &&
          (!options?.requireLiveLease || current.heartbeatAt >= leaseCutoff)
        ) {
          throw new CoachRunCancelledError('user_cancelled');
        }
        throw new ConflictException('Coach execution ownership changed');
      }
      await tx.aiCoachMessage.update({
        where: { id: p.message.id },
        data: { content: envelope.content, message: json(envelope.message) },
      });
      if (terminal) {
        const run = await tx.coachRun.updateMany({
          where: { id: p.run.runId, activeAttemptId: p.run.attemptId },
          data: {
            status: terminal,
            activeAttemptId: null,
            revision: { increment: 1 },
            executionMs: p.run.executionMs,
            endedAt:
              terminal === 'awaiting_input' ? null : new Date(p.run.endedAt),
            pendingInteraction:
              terminal === 'awaiting_input' && p.pendingInteraction
                ? json({
                    ...p.pendingInteraction,
                    ...(planClarification ? { planClarification: true } : {}),
                  })
                : Prisma.DbNull,
            ...(runResult
              ? {
                  resultType: runResult.resultType,
                  resultRef: json(runResult.resultRef),
                }
              : {}),
          },
        });
        if (run.count !== 1)
          throw new ConflictException('Coach active attempt changed');
      }
    });
    handle.revision += 1;
    if (terminal)
      this.logger.log(
        `run_terminal run=${p.run.runId} attempt=${p.run.attemptId} status=${terminal} executionMs=${p.run.executionMs} retryBlocked=${p.run.retryBlocked}`,
      );
    if (staleQuestionChunks)
      throw new CoachRunCancelledError('facts_changed', staleQuestionChunks);
  }

  async contextTimezone(userId: string, runId: string) {
    const run = await this.prisma.coachRun.findFirst({
      where: { id: runId, userId },
      select: { sessionId: true, factScope: true },
    });
    if (!run) return undefined;
    const own = validCoachTimezone(
      (run.factScope as { timezone?: unknown } | null)?.timezone,
    );
    if (own) return own;
    const previous = await this.prisma.coachRun.findFirst({
      where: {
        userId,
        sessionId: run.sessionId,
        factScope: { not: Prisma.DbNull },
      },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: { factScope: true },
    });
    return validCoachTimezone(
      (previous?.factScope as { timezone?: unknown } | null)?.timezone,
    );
  }

  async bindFactScope(userId: string, runId: string, scope: CoachFactScope) {
    await this.prisma.$transaction(async (tx) => {
      const run = await tx.coachRun.findFirst({
        where: { id: runId, userId, status: 'running' },
      });
      if (
        !run?.activeAttemptId ||
        !(await tx.coachRunAttempt.findFirst({
          where: {
            id: run.activeAttemptId,
            userId,
            ownerId: this.ownerId,
            status: 'running',
          },
          select: { id: true },
        }))
      )
        throw new ConflictException('Coach execution ownership changed');
      if (run.triggerType === 'FACT_GUIDANCE' && run.factScope) return;
      await tx.coachRun.updateMany({
        where: {
          id: runId,
          userId,
          activeAttemptId: run.activeAttemptId,
          status: 'running',
        },
        data: { factScope: json(scope) },
      });
    });
  }

  async reconcileSessionFacts(userId: string, sessionId: string) {
    if (!this.factScopes) return 0;
    const candidates = await this.prisma.coachRun.findMany({
      where: {
        userId,
        sessionId,
        status: 'awaiting_input',
      },
      select: {
        id: true,
        taskKind: true,
        triggerRef: true,
        factScope: true,
      },
    });
    const needsHardCheck = candidates.some((run) => {
      const scope =
        run.factScope &&
        typeof run.factScope === 'object' &&
        !Array.isArray(run.factScope)
          ? (run.factScope as Partial<CoachFactScope>)
          : { topic: run.triggerRef ?? undefined };
      return (
        run.taskKind === 'ATHLETE_STATE_UPDATE' ||
        Boolean(scope?.topic?.startsWith('workout-match:'))
      );
    });
    if (!needsHardCheck) return 0;
    try {
      return await this.reconcileFactGuidance(
        userId,
        await this.factScopes.current(userId),
        undefined,
        { sessionId },
      );
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      return 0;
    }
  }

  async reconcileCurrentFacts(userId: string) {
    try {
      if (this.factScopes)
        await this.reconcileFactGuidance(
          userId,
          await this.factScopes.current(userId),
        );
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
    }
  }

  /** Persist invalidation before restore or answer; this is not a user refusal. */
  async reconcileFactGuidance(
    userId: string,
    topics: CoachFactScope[],
    finishing?: { runId: string; planClarification: boolean },
    scopeFilter?: { sessionId?: string },
  ) {
    const current = new Map(
      topics.map((topic) => [topic.topic, topic.revision]),
    );
    const runs = await this.prisma.coachRun.findMany({
      where: {
        userId,
        ...(scopeFilter?.sessionId ? { sessionId: scopeFilter.sessionId } : {}),
        AND: [
          {
            OR: [
              { factScope: { not: Prisma.DbNull } },
              { taskKind: { in: ['ATHLETE_STATE_UPDATE', 'CONVERSATION'] } },
              { triggerType: 'FACT_GUIDANCE' },
            ],
          },
          {
            OR: [
              { status: 'awaiting_input' },
              ...(finishing
                ? [{ id: finishing.runId, status: 'running' }]
                : []),
            ],
          },
        ],
      },
    });
    const alternate = new Map<string, Map<string, string>>();
    const projectedTimezone = topics[0]?.timezone ?? 'UTC';
    if (this.factScopes) {
      for (const run of runs) {
        const scope =
          run.factScope &&
          typeof run.factScope === 'object' &&
          !Array.isArray(run.factScope)
            ? (run.factScope as Partial<CoachFactScope>)
            : { topic: run.triggerRef ?? undefined };
        const hardInvalidation =
          run.taskKind === 'ATHLETE_STATE_UPDATE' ||
          Boolean(scope?.topic?.startsWith('workout-match:'));
        if (!hardInvalidation) continue;
        const zone = validCoachTimezone(scope?.timezone) ?? projectedTimezone;
        const sourceMessageId = scope?.excludeMemorySourceMessageId;
        if (!sourceMessageId && zone === projectedTimezone) continue;
        const key = JSON.stringify([zone, sourceMessageId]);
        if (!alternate.has(key)) {
          const scoped = await this.factScopes.current(userId, zone, sourceMessageId);
          alternate.set(
            key,
            new Map(scoped.map((value) => [value.topic, value.revision])),
          );
        }
      }
    }
    const result = await this.prisma.$transaction(async (tx) => {
      let cancelled = 0;
      let finishingRunStale = false;
      for (const run of runs) {
        const scope =
          run.factScope &&
          typeof run.factScope === 'object' &&
          !Array.isArray(run.factScope)
            ? (run.factScope as {
                topic?: string;
                revision?: string;
                timezone?: string;
                excludeMemorySourceMessageId?: string;
              })
            : { topic: run.triggerRef, revision: run.inputHash };
        const timezone = validCoachTimezone(
          'timezone' in scope ? scope.timezone : undefined,
        ) ?? projectedTimezone;
        const sourceMessageId =
          'excludeMemorySourceMessageId' in scope
            ? scope.excludeMemorySourceMessageId
            : undefined;
        const expected =
          alternate.get(JSON.stringify([timezone, sourceMessageId])) ?? current;
        // Only hard-invalidation tasks (athlete state updates and workout-match
        // reviews) auto-cancel on fact drift. Conversation runs (ordinary chat,
        // branches, and FACT_GUIDANCE) reload current facts on the next turn
        // and only cancel here when AI consent is withdrawn.
        const hardInvalidation =
          run.taskKind === 'ATHLETE_STATE_UPDATE' ||
          Boolean(scope.topic?.startsWith('workout-match:'));
        const consentDisabled =
          (scope.topic ? expected.get(scope.topic) === 'disabled' : false) ||
          (expected.size > 0 &&
            [...expected.values()].every(
              (revision) => revision === 'disabled',
            ));
        if (!hardInvalidation && !consentDisabled) continue;
        if (
          !consentDisabled &&
          scope.topic &&
          scope.revision &&
          expected.get(scope.topic) === scope.revision
        )
          continue;
        const finishingHere = run.id === finishing?.runId && run.status === 'running';
        const pending = isCoachInteraction(run.pendingInteraction)
          ? run.pendingInteraction
          : null;
        if (finishingHere) {
          // The producer must finalize the attempt and run together.
          finishingRunStale = true;
          continue;
        }
        const changed = await tx.coachRun.updateMany({
          where: {
            id: run.id,
            userId,
            revision: run.revision,
            status: run.status,
          },
          data: {
            status: 'cancelled',
            activeAttemptId: null,
            pendingInteraction: Prisma.DbNull,
            endedAt: new Date(),
            revision: { increment: 1 },
          },
        });
        if (!changed.count) continue;
        cancelled++;
        if (!pending) continue;
        await tx.coachRunAttempt.updateMany({
          where: {
            runId: run.id,
            messageId: pending.questionMessageId,
            userId,
            status: 'completed',
          },
          data: {
            status: 'cancelled',
            completionReason: 'facts_changed',
            endedAt: new Date(),
          },
        });
        const row = await tx.aiCoachMessage.findFirst({
          where: {
            id: pending.questionMessageId,
            userId,
            sessionId: run.sessionId,
          },
        });
        const envelope =
          row?.message &&
          typeof row.message === 'object' &&
          !Array.isArray(row.message)
            ? (row.message as Record<string, unknown>)
            : null;
        if (!row || !envelope || !Array.isArray(envelope.parts)) continue;
        const parts = envelope.parts.map((part: Record<string, unknown>) => {
          if (part.type === 'data-coach-interaction')
            return {
              ...part,
              data: {
                ...(part.data as object),
                status: 'cancelled',
                revision: pending.revision + 1,
              },
            };
          if (part.type === 'data-coach-run') {
            const runData = part.data as { retryBlocked?: boolean };
            return {
              ...part,
              data: {
                ...runData,
                status: 'cancelled',
                cancelReason: 'facts_changed',
                endedAt: new Date().toISOString(),
                retryBlocked:
                  run.taskKind === 'ATHLETE_STATE_UPDATE' ||
                  Boolean(runData.retryBlocked),
              },
            };
          }
          return part;
        });
        await tx.aiCoachMessage.update({
          where: { id: row.id },
          data: { message: json({ ...envelope, parts }) },
        });
      }
      return { cancelled, finishingRunStale };
    });
    if (result.finishingRunStale)
      throw new CoachRunCancelledError('facts_changed');
    return result.cancelled;
  }

  async cancel(userId: string, runId: string, attemptId: string) {
    const attempt = await this.prisma.coachRunAttempt.findFirst({
      where: { id: attemptId, runId, userId },
    });
    if (!attempt) throw new NotFoundException('Coach attempt not found');
    if (attempt.status !== 'running')
      return { accepted: false, status: attempt.status };
    const result = await this.prisma.coachRunAttempt.updateMany({
      where: {
        id: attemptId,
        userId,
        status: 'running',
        run: { activeAttemptId: attemptId },
      },
      data: { cancelRequestedAt: new Date() },
    });
    this.logger.log(
      `cancel_requested run=${runId} attempt=${attemptId} accepted=${result.count === 1}`,
    );
    return { accepted: result.count === 1, attemptId };
  }

  async cancelSessionRuns(userId: string, sessionId: string) {
    const result = await this.prisma.coachRunAttempt.updateMany({
      where: {
        userId,
        status: 'running',
        cancelRequestedAt: null,
        run: { sessionId },
      },
      data: { cancelRequestedAt: new Date() },
    });
    if (result.count > 0) {
      this.logger.log(
        `cancel_session_runs user=${userId} sid=${sessionId} count=${result.count}`,
      );
    }
    return result.count;
  }

  /** Log plan validation rejections without writing to the retired table. */
  async recordPlanValidationRejection(handle: CoachRunHandle, event: PlanValidationRejection) {
    const { attemptId } = handle.projector.run;
    const { toolCallId } = event;
    this.logger.warn(
      `Plan validation rejected attempt=${attemptId} toolCall=${toolCallId} code=${event.code}`,
    );
  }

  async recordLateOutcome(handle: CoachRunHandle, event: CoachActivityEvent) {
    if (!event.toolCallId || !['completed', 'failed'].includes(event.status))
      return;
    const invocation = event.key.startsWith(COACH_MUTATION_ACTIVITY_PREFIX);
    const unresolvedId = invocation ? event.key : event.toolCallId;
    const activityId = `${handle.projector.run.attemptId}:${event.key}`;
    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.coachRunAttempt.findFirst({
        where: {
          id: handle.projector.run.attemptId,
          userId: handle.userId,
          ownerId: this.ownerId,
        },
        include: { message: true },
      });
      if (!attempt || attempt.status === 'running') return;
      const envelope = attempt.message.message as unknown as {
        parts?: Array<Record<string, unknown>>;
      };
      const parts = (envelope.parts ?? []).map((part) => {
        const data = part.data as Record<string, unknown> | undefined;
        if (
          part.type !== 'data-coach-activity' ||
          (invocation ? part.id !== activityId : data?.toolCallId !== event.toolCallId) ||
          !data
        )
          return part;
        return {
          ...part,
          data: {
            ...data,
            status: event.status,
            revision: Number(data.revision) + 1,
            endedAt: new Date().toISOString(),
            summary: 'late_outcome',
          },
        };
      });
      const unresolved = Array.isArray(attempt.unresolvedTools)
        ? attempt.unresolvedTools.filter((id) => id !== unresolvedId)
        : [];
      const updated = await tx.coachRunAttempt.updateMany({
        where: {
          id: attempt.id,
          revision: attempt.revision,
          status: attempt.status,
        },
        data: { unresolvedTools: json(unresolved), revision: { increment: 1 } },
      });
      if (updated.count !== 1)
        throw new ConflictException('Coach outcome reconciliation raced');
      await tx.aiCoachMessage.update({
        where: { id: attempt.messageId },
        data: { message: json({ ...envelope, parts }) },
      });
    });
  }

  private async checkActive(handle: CoachRunHandle) {
    const row = await this.prisma.coachRunAttempt.findUnique({
      where: { id: handle.projector.run.attemptId },
      select: {
        status: true,
        ownerId: true,
        cancelRequestedAt: true,
        heartbeatAt: true,
      },
    });
    if (!row || row.status !== 'running' || row.ownerId !== this.ownerId)
      return 'ownership_lost';
    if (row.cancelRequestedAt) return 'user_cancelled';
    if (row.heartbeatAt.getTime() < Date.now() - LEASE_MS)
      return 'ownership_lost';
    return null;
  }

  async heartbeat(handle: CoachRunHandle) {
    const now = new Date();
    const updated = await this.prisma.coachRunAttempt.updateMany({
      where: {
        id: handle.projector.run.attemptId,
        ownerId: this.ownerId,
        status: 'running',
        cancelRequestedAt: null,
        heartbeatAt: { gte: new Date(now.getTime() - LEASE_MS) },
      },
      data: { heartbeatAt: now },
    });
    if (updated.count === 1) return null;
    return (await this.checkActive(handle)) ?? 'ownership_lost';
  }

  recoverStale(userId: string, sid: string) {
    return this.recoverStaleAttempts(userId, { run: { sessionId: sid } });
  }

  async recoverStaleOperation(userId: string, operationId: string) {
    await this.recoverStaleAttempts(userId, { operationId });
    const attempt = await this.prisma.coachRunAttempt.findFirst({
      where: {
        userId,
        operationId,
        OR: [
          // A history read may already have recovered the attempt.
          { status: 'interrupted', completionReason: null },
          {
            status: 'cancelled',
            completionReason: 'cancelled',
            cancelRequestedAt: { not: null },
            heartbeatAt: { lt: new Date(Date.now() - LEASE_MS) },
          },
        ],
      },
      select: { id: true },
    });
    return Boolean(attempt);
  }

  /** Lease expiry is recovery, never permission to replay a write. */
  private async recoverStaleAttempts(
    userId: string,
    target: Pick<Prisma.CoachRunAttemptWhereInput, 'operationId' | 'run'>,
  ) {
    const cutoff = new Date(Date.now() - LEASE_MS);
    const stale = await this.prisma.coachRunAttempt.findMany({
      where: {
        userId,
        status: 'running',
        heartbeatAt: { lt: cutoff },
        ...target,
      },
      include: { message: true, run: true },
    });
    for (const attempt of stale) {
      const legacyCancelledAt = attempt.run.status === 'cancelled' &&
        attempt.run.activeAttemptId === null && attempt.cancelRequestedAt
        ? attempt.run.endedAt
        : null;
      const cancellationRequestedAt =
        attempt.run.status === 'running' && attempt.run.activeAttemptId === attempt.id
          ? attempt.cancelRequestedAt
          : null;
      const status = legacyCancelledAt || cancellationRequestedAt
        ? 'cancelled'
        : 'interrupted';
      const endedAt = legacyCancelledAt ?? (cancellationRequestedAt
        ? new Date(Math.max(cancellationRequestedAt.getTime(), attempt.heartbeatAt.getTime()))
        : attempt.heartbeatAt);
      this.logger.warn(
        `stale_run run=${attempt.runId} attempt=${attempt.id} heartbeat=${attempt.heartbeatAt.toISOString()} outcome=${status}`,
      );
      await this.prisma.$transaction(async (tx) => {
        const changed = await tx.coachRunAttempt.updateMany({
          where: {
            id: attempt.id,
            status: 'running',
            heartbeatAt: { lt: cutoff },
            cancelRequestedAt: attempt.cancelRequestedAt,
            ...(legacyCancelledAt && {
              run: { status: 'cancelled', activeAttemptId: null, endedAt: legacyCancelledAt },
            }),
            ...(cancellationRequestedAt && {
              run: { status: 'running', activeAttemptId: attempt.id },
            }),
          },
          data: {
            status,
            endedAt,
            ...(status === 'cancelled' && { completionReason: status }),
            revision: { increment: 1 },
          },
        });
        if (!changed.count) return;
        const envelope = attempt.message.message as unknown as {
          parts?: Array<Record<string, unknown>>;
        };
        const executionMs = attempt.run.executionMs + (legacyCancelledAt
          ? 0
          : Math.max(0, endedAt.getTime() - attempt.startedAt.getTime()));
        const parts = (envelope.parts ?? []).map((part) => {
          if (part.type === 'data-coach-run')
            return {
              ...part,
              data: {
                ...(part.data as object),
                revision:
                  Number((part.data as { revision: number }).revision) + 1,
                status,
                endedAt: endedAt.toISOString(),
                executionMs,
                retryBlocked: attempt.mutationStarted,
              },
            };
          if (
            part.type === 'data-coach-activity' &&
            ['running', 'queued'].includes(
              String((part.data as { status?: string })?.status),
            )
          )
            return {
              ...part,
              data: {
                ...(part.data as object),
                status,
                endedAt: endedAt.toISOString(),
              },
            };
          if (status === 'cancelled' && part.type === 'data-coach-interaction') {
            const data = part.data as { status?: string; revision?: number } | undefined;
            if (data?.status === 'pending') {
              return { ...part, data: { ...data, status, revision: (data.revision ?? 0) + 1 } };
            }
          }
          return part;
        });
        await tx.aiCoachMessage.update({
          where: { id: attempt.messageId },
          data: { message: json({ ...envelope, parts }) },
        });
        if (legacyCancelledAt) return;
        const run = await tx.coachRun.updateMany({
          where: { id: attempt.runId, activeAttemptId: attempt.id },
          data: {
            status,
            activeAttemptId: null,
            endedAt,
            executionMs,
            ...(status === 'cancelled' && { pendingInteraction: Prisma.DbNull }),
            revision: { increment: 1 },
          },
        });
        if (cancellationRequestedAt && run.count !== 1)
          throw new ConflictException('Coach active attempt changed during cancellation');
      });
    }
  }
}
