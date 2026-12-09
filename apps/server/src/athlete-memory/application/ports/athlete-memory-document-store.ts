import type {
  MemoryDocumentContent,
  MemoryDocumentUpdate,
} from '../../domain/memory-document';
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

export interface AthleteMemoryDocumentStore {
  read(userId: string, tx?: Prisma.TransactionClient): Promise<MemoryDocumentRecord>;
  clear(userId: string): Promise<void>;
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
  ): Promise<{ applied: boolean }>;
}
