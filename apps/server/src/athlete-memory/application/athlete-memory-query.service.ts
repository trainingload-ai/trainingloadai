import { Injectable } from '@nestjs/common';
import { AmbientMemoryContextService } from './ambient-memory-context.service';
import { AthleteMemoryDocumentService } from './athlete-memory-document.service';

@Injectable()
export class AthleteMemoryQueryService {
  constructor(
    private readonly ambient: AmbientMemoryContextService,
    private readonly documents: AthleteMemoryDocumentService,
  ) {}

  buildAmbientContext(input: { userId: string; asOf: Date; timezone: string }) {
    return this.ambient.build(input);
  }

  async coachingContext(input: {
    userId: string;
    asOf: Date;
    timezone: string;
    excludeSourceMessageId?: string;
  }) {
    const snapshot = await this.ambient.build(input);
    return {
      snapshot,
      extraction:
        snapshot.disabled || snapshot.unavailable
          ? []
          : await this.documents.pending(
              input.userId,
              input.excludeSourceMessageId,
            ),
    };
  }
}
