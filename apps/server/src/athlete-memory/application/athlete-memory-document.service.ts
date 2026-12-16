import { Inject, Injectable, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { AthleteMemoryProposalPayload } from '@shared/coach-pending-proposal';
import {
  ATHLETE_MEMORY_DOCUMENT_STORE,
  type AthleteMemoryDocumentStore,
  type ClearMemoryDocumentResult,
  type MemoryDocumentRecord,
} from './ports/athlete-memory-document-store';
import { AthleteMemoryPreferenceService } from './athlete-memory-preference.service';
import { editMemorySection, type MemoryLineEdit } from '../domain/memory-section';
import { MemoryDocumentConflictError, validateMemoryDocument } from '../domain/memory-document';
import { emitAthleteMemoryChanged } from '../domain/athlete-memory.events';
import type { Prisma } from '@prisma/client';

@Injectable()
export class AthleteMemoryDocumentService {
  constructor(
    @Inject(ATHLETE_MEMORY_DOCUMENT_STORE)
    private readonly store: AthleteMemoryDocumentStore,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly preferences?: AthleteMemoryPreferenceService,
  ) {}

  read(userId: string, tx?: Prisma.TransactionClient) {
    return this.store.read(userId, tx);
  }

  // Expiration can change the visible document without advancing its version.
  async saveSection(
    reviewed: MemoryDocumentRecord,
    section: string,
    edit: MemoryLineEdit,
    tx: Prisma.TransactionClient,
  ) {
    const { userId, version } = reviewed;
    const current = await this.read(userId, tx);
    if (
      version !== current.version ||
      current.markdown !== reviewed.markdown ||
      JSON.stringify(current.timing) !== JSON.stringify(reviewed.timing) ||
      !(await this.isEnabled(userId, tx))
    ) {
      throw new MemoryDocumentConflictError('Memory document version conflict');
    }
    return this.store.save(
      {
        userId,
        expectedVersion: version,
        ...editMemorySection(current, section, edit),
        preserveProvenance: true,
      },
      tx,
    );
  }

  pending(userId: string, excludeSourceMessageId?: string) {
    return this.store.pending(userId, excludeSourceMessageId);
  }

  async isEnabled(
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (this.preferences) {
      return this.preferences.isEnabled(userId, tx);
    }
    if (typeof this.store.isEnabled === 'function') {
      return this.store.isEnabled(userId, tx);
    }
    return true;
  }

  async clear(
    userId: string,
    options?: { enabled?: boolean },
  ): Promise<ClearMemoryDocumentResult> {
    const result = await this.store.clear(userId, options);
    await emitAthleteMemoryChanged(this.events, { userId, change: 'CLEARED' });
    return result;
  }

  async applyExplicitProposal(
    input: {
      userId: string;
      payload: AthleteMemoryProposalPayload;
      now?: Date;
    },
    options?: { tx?: Prisma.TransactionClient },
  ) {
    if (typeof this.store.applyExplicitProposal === 'function') {
      const document = await this.store.applyExplicitProposal(
        input,
        options?.tx,
      );
      if (!options?.tx) {
        await emitAthleteMemoryChanged(this.events, {
          userId: input.userId,
          change: 'CORRECTED',
        });
      }
      return document;
    }
    return this.save(
      {
        userId: input.userId,
        markdown: input.payload.afterMarkdown,
        expectedVersion: input.payload.expectedDocumentVersion,
      },
      { tx: options?.tx, preserveProvenance: true },
    );
  }

  async undoBackgroundUpdate(input: { userId: string; jobId: string }) {
    if (typeof this.store.undoBackgroundUpdate !== 'function') {
      throw new Error('Background memory undo is unavailable');
    }
    const document = await this.store.undoBackgroundUpdate(input);
    await emitAthleteMemoryChanged(this.events, {
      userId: input.userId,
      change: 'RETRACTED',
    });
    return document;
  }

  async retractSources(
    input: { userId: string; sourceMessageIds: string[] },
    tx?: Prisma.TransactionClient,
  ) {
    const count = await this.store.retractSources(
      input.userId,
      input.sourceMessageIds,
      tx,
    );
    if (!tx && count)
      await emitAthleteMemoryChanged(this.events, {
        userId: input.userId,
        change: 'RETRACTED',
      });
    return count;
  }

  async save(
    input: {
      userId: string;
      markdown: string;
      expectedVersion: number;
    },
    options?: {
      tx?: Prisma.TransactionClient;
      preserveProvenance?: boolean;
    },
  ) {
    const previous = await this.store.read(input.userId, options?.tx);
    const lines = new Set(
      input.markdown.split('\n').map((line) => line.trim()),
    );
    const content = validateMemoryDocument(
      {
        markdown: input.markdown,
        timing: previous.timing.filter((rule) => lines.has(rule.text.trim())),
      },
      previous.markdown.length,
    );
    const document = await this.store.save(
      {
        ...input,
        ...content,
        ...(options?.preserveProvenance ? { preserveProvenance: true } : {}),
      },
      options?.tx,
    );
    if (!options?.tx) {
      await emitAthleteMemoryChanged(this.events, {
        userId: input.userId,
        change: 'CORRECTED',
      });
    }
    return document;
  }

  async notifyChanged(userId: string, change: 'CORRECTED' | 'CREATED' = 'CORRECTED') {
    await emitAthleteMemoryChanged(this.events, { userId, change });
  }

  async apply(input: Parameters<AthleteMemoryDocumentStore['apply']>[0]) {
    const result = await this.store.apply(input);
    if (result.applied)
      await emitAthleteMemoryChanged(this.events, {
        userId: input.userId,
        change: 'CREATED',
        sourceMessageId: input.sourceMessageId,
      });
    return result;
  }
}
