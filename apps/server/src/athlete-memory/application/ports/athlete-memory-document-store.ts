import type {
  MemoryDocumentContent,
  MemoryDocumentTiming,
  MemoryDocumentUpdate,
} from '../../domain/memory-document';
import type { MemoryPreference } from '../athlete-memory-preference.service';
import type { AthleteMemoryProposalPayload } from '@shared/coach-pending-proposal';
import type { Prisma } from '@prisma/client';

export const ATHLETE_MEMORY_DOCUMENT_STORE = Symbol(
  'athlete-memory.document-store',
);

export type MemoryDocumentRecord = MemoryDocumentContent & {
  userId: string;
  version: number;
  updatedAt: Date;
  provenance: Array<{ text: string; sourceMessageIds: string[] }>;
  userEditedAt: Date | null;
};

export type MemoryBackgroundUpdateSnapshot = {
  beforeVersion: number;
  afterVersion: number;
  beforeMarkdown: string;
  afterMarkdown: string;
  beforeTiming: MemoryDocumentTiming[];
  beforeProvenance: Array<{ text: string; sourceMessageIds: string[] }>;
  addedLines: string[];
  removedLines: string[];
  sourceMessageId: string;
};

export type ClearMemoryDocumentResult = {
  version: number;
  updatedAt: Date;
  preference?: MemoryPreference;
};

export interface AthleteMemoryDocumentStore {
  read(userId: string, tx?: Prisma.TransactionClient): Promise<MemoryDocumentRecord>;
  isEnabled?(userId: string, tx?: Prisma.TransactionClient): Promise<boolean>;
  clear(
    userId: string,
    options?: { enabled?: boolean },
  ): Promise<ClearMemoryDocumentResult>;
  retractSources(
    userId: string,
    sourceMessageIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<number>;
  pending(
    userId: string,
    excludeSourceMessageId?: string,
  ): Promise<Array<{ id: string; status: string }>>;
  save(
    input: MemoryDocumentContent & {
      userId: string;
      expectedVersion: number;
      preserveProvenance?: boolean;
      reviewed?: MemoryDocumentContent;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<MemoryDocumentRecord>;
  applyExplicitProposal?(
    input: {
      userId: string;
      payload: AthleteMemoryProposalPayload;
      now?: Date;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<MemoryDocumentRecord>;
  apply(
    input: MemoryDocumentUpdate & {
      userId: string;
      expectedVersion: number;
      jobId: string;
      leaseOwner: string;
      sourceMessageId: string;
      model: string;
    },
  ): Promise<{
    applied: boolean;
    jobId?: string;
    snapshot?: MemoryBackgroundUpdateSnapshot;
  }>;
  undoBackgroundUpdate?(input: {
    userId: string;
    jobId: string;
  }): Promise<MemoryDocumentRecord>;
}
