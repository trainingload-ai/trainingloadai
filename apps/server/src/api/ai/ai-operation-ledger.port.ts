import type { AiUsageKind } from '@prisma/client';
import type { AiModelPurpose } from '@shared/ai-model';
import type { AiOperationErrorCode } from './ai-operation.error';

export const AI_OPERATION_LEDGER = Symbol('AI_OPERATION_LEDGER');

export type AiOperationStatus =
  | 'STARTED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABANDONED';

export type AiOperation = {
  id: string;
  userId: string;
  idempotencyKey: string;
  kind: AiUsageKind;
  purpose: AiModelPurpose;
  actualPurposes: AiModelPurpose[];
  status: AiOperationStatus;
  resultRef: Record<string, unknown> | null;
  completedAt: Date | null;
  errorCode: string | null;
  metadata: Record<string, unknown> | null;
  heartbeatAt: Date;
  expiresAt: Date;
};

export type BeginAiOperationArgs = {
  userId: string;
  operationId: string;
  idempotencyKey?: string;
  kind: AiUsageKind;
  purpose: AiModelPurpose;
  metadata?: Record<string, unknown>;
  now?: Date;
};

export type AiOperationAdmissionPrecheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code: AiOperationErrorCode;
      data?: Record<string, unknown>;
    };

export interface AiOperationLedger {
  peekReplay(
    args: BeginAiOperationArgs,
  ): Promise<{ replay: true; operation: AiOperation } | { replay: false }>;
  /**
   * Optional read-only admission precheck run before creating durable Coach run
   * records so certain rejections do not persist empty failed runs.
   */
  peekAdmission?(
    args: BeginAiOperationArgs,
  ): Promise<AiOperationAdmissionPrecheckResult>;
  begin(args: BeginAiOperationArgs): Promise<{
    replay: boolean;
    operation: AiOperation;
  }>;
  get(userId: string, operationId: string): Promise<AiOperation | null>;
  heartbeat(userId: string, operationId: string, now?: Date): Promise<unknown>;
  updateKind(
    userId: string,
    operationId: string,
    kind: AiUsageKind,
  ): Promise<unknown>;
  markDelivered(args: {
    userId: string;
    operationId: string;
    resultRef: Record<string, unknown>;
    now?: Date;
  }): Promise<AiOperation>;
  complete(
    userId: string,
    operationId: string,
    now?: Date,
  ): Promise<AiOperation>;
  fail(args: {
    userId: string;
    operationId: string;
    errorCode?: string;
    now?: Date;
  }): Promise<unknown>;
}

function normalizeIsoTimestamp(
  value: Date | string | number | null | undefined,
): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

export function toAiOperationResult(
  operation: AiOperation,
  replayed: boolean,
) {
  return {
    operationId: operation.id,
    status: operation.status,
    purpose: operation.purpose,
    replayed,
    pending:
      operation.status === 'STARTED' || operation.status === 'RUNNING',
    recovery: operation.resultRef,
    completedAt: normalizeIsoTimestamp(
      operation.completedAt as Date | string | number | null | undefined,
    ),
    errorCode: operation.errorCode,
  };
}
