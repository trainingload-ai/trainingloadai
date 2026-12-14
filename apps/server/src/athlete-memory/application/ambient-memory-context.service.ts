import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { AthleteMemoryDocumentService } from './athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from './athlete-memory-preference.service';

export type AmbientMemoryContext = {
  asOf: string;
  timezone: string;
  markdown: string;
  documentVersion?: number;
  estimatedTokens: number;
  truncated: boolean;
  unavailable?: boolean;
  disabled?: boolean;
  semanticRevision?: string;
  omittedSafetyConstraints?: boolean;
};

/** Load the complete current athlete.md once per turn; never rank individual facts. */
@Injectable()
export class AmbientMemoryContextService {
  private readonly logger = new Logger(AmbientMemoryContextService.name);
  constructor(
    private readonly documents: AthleteMemoryDocumentService,
    private readonly preferences: AthleteMemoryPreferenceService,
  ) {}

  async build(input: {
    userId: string;
    asOf: Date;
    timezone: string;
  }): Promise<AmbientMemoryContext> {
    const empty = {
      asOf: input.asOf.toISOString(),
      timezone: input.timezone,
      markdown: '',
      estimatedTokens: 0,
      truncated: false,
    };
    if (!(await this.preferences.isEnabled(input.userId)))
      return { ...empty, disabled: true, semanticRevision: 'disabled' };
    try {
      const document = await this.documents.read(input.userId);
      return {
        ...empty,
        markdown: document.markdown,
        documentVersion: document.version,
        estimatedTokens: [...document.markdown].reduce(
          (count, char) => count + (char.codePointAt(0)! > 127 ? 2 : 0.25),
          0,
        ),
        semanticRevision: createHash('sha256')
          .update(JSON.stringify([document.version, document.markdown]))
          .digest('hex'),
      };
    } catch {
      this.logger.warn('Athlete memory document is unavailable');
      return { ...empty, unavailable: true };
    }
  }
}
