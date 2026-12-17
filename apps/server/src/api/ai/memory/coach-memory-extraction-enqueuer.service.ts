import { Injectable, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { CoachUserMessageBody } from '../core/coach-query-yield';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import { MEMORY_POLICY_VERSION } from '@/athlete-memory/domain/memory-document';
import { hasExplicitMemoryProposalForSourceMessage } from '@/athlete-memory/infrastructure/persistence/prisma-athlete-memory-document.store';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { AiCoachMemoryExtractionWorker } from './ai-coach-memory-extraction.worker';

const EXCLUDED_MEMORY_TOOL_USE_IDS = new Set([
  'client:ai_plan_seed',
  'client:today_suggestion_context',
]);

const EXCLUDED_MEMORY_TOOL_RESULT_KINDS = new Set([
  'ai_plan_seed',
  'today_suggestion_context',
  'coach_question_skip',
]);

function isExcludedMemoryExtractionBlock(
  block: CoachUserMessageBody['content'][number],
): boolean {
  if (block.type !== 'tool_result') return false;
  if (EXCLUDED_MEMORY_TOOL_USE_IDS.has(block.tool_use_id)) return true;
  const content =
    typeof block.content === 'string'
      ? (() => {
          try {
            return JSON.parse(block.content) as unknown;
          } catch {
            return null;
          }
        })()
      : block.content;
  if (content && typeof content === 'object' && !Array.isArray(content)) {
    const kind = (content as { kind?: unknown }).kind;
    if (
      typeof kind === 'string' &&
      EXCLUDED_MEMORY_TOOL_RESULT_KINDS.has(kind)
    )
      return true;
  }
  return false;
}

@Injectable()
export class CoachMemoryExtractionEnqueuer {
  constructor(
    private readonly preferences: AthleteMemoryPreferenceService,
    private readonly consent: AiDataConsentService,
    @Optional() private readonly worker?: AiCoachMemoryExtractionWorker,
  ) {}

  async enqueueEligibleMessage(input: {
    tx: Prisma.TransactionClient;
    userId: string;
    sessionId: string;
    sourceMessageId: string;
    content: string;
    message?: CoachUserMessageBody;
    policyVersion?: string;
  }) {
    // This method must only perform bounded database work. The caller supplies
    // the message transaction so USER message + PENDING job commit atomically;
    // the worker is the only place allowed to call the remote Judge.
    if (!input.content.trim() && !input.message?.content.length) return null;
    // Exclude system-prefilled seed/today-suggestion prompts and pure question
    // skips so AI-authored summaries are never extracted as athlete statements.
    if (input.message?.content.some(isExcludedMemoryExtractionBlock))
      return null;
    // Consent and preference are read through the caller's transaction. This
    // avoids a second pooled connection and keeps eligibility aligned with the
    // user message + job commit boundary.
    if (!(await this.consent.isGranted(input.userId, input.tx))) return null;
    if (!(await this.preferences.isEnabled(input.userId, input.tx)))
      return null;
    if (
      await hasExplicitMemoryProposalForSourceMessage(
        input.tx,
        input.userId,
        input.sourceMessageId,
      )
    ) {
      return null;
    }
    const policyVersion = input.policyVersion ?? MEMORY_POLICY_VERSION;
    const job = await input.tx.aiCoachMemoryExtractionJob.upsert({
      where: {
        sourceMessageId_policyVersion: {
          sourceMessageId: input.sourceMessageId,
          policyVersion,
        },
      },
      create: {
        userId: input.userId,
        sessionId: input.sessionId,
        sourceMessageId: input.sourceMessageId,
        policyVersion,
      },
      update: {},
      select: { id: true },
    });
    this.worker?.notifyWorkAvailable();
    return job;
  }
}
