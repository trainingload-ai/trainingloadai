import { Inject, Injectable, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  ATHLETE_MEMORY_DOCUMENT_STORE,
  type AthleteMemoryDocumentStore,
} from './ports/athlete-memory-document-store';
import { validateMemoryDocument } from '../domain/memory-document';
import { emitAthleteMemoryChanged } from '../domain/athlete-memory.events';
import type { Prisma } from '@prisma/client';

@Injectable()
export class AthleteMemoryDocumentService {
  constructor(
    @Inject(ATHLETE_MEMORY_DOCUMENT_STORE)
    private readonly store: AthleteMemoryDocumentStore,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  read(userId: string) {
    return this.store.read(userId);
  }
  pending(userId: string, excludeSourceMessageId?: string) {
    return this.store.pending(userId, excludeSourceMessageId);
  }

  async clear(userId: string) {
    await this.store.clear(userId);
    await emitAthleteMemoryChanged(this.events, { userId, change: 'CLEARED' });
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

  async save(input: {
    userId: string;
    markdown: string;
    expectedVersion: number;
  }) {
    const previous = await this.read(input.userId);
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
    const document = await this.store.save({ ...input, ...content });
    await emitAthleteMemoryChanged(this.events, {
      userId: input.userId,
      change: 'CORRECTED',
    });
    return document;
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
