import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

import {
  toAiOperationResult,
  type AiOperation,
  type AiOperationLedger,
} from './ai-operation-ledger.port';
import { AiOperationsController } from './ai-operations.controller';

describe('toAiOperationResult', () => {
  const baseOperation: AiOperation = {
    id: 'operation-1',
    userId: 'user-1',
    idempotencyKey: 'request-1',
    kind: 'COACH_CHAT',
    status: 'COMPLETED',
    purpose: 'DEFAULT',
    actualPurposes: ['DEFAULT'],
    completedAt: new Date('2026-10-22T00:00:00.000Z'),
    resultRef: { messageId: 'message-1' },
    errorCode: null,
    metadata: null,
    heartbeatAt: new Date('2026-10-22T00:00:00.000Z'),
    expiresAt: new Date('2026-10-23T00:00:00.000Z'),
  };

  it('normalizes Date, ISO string, epoch number, and invalid/empty completedAt values safely', () => {
    expect(toAiOperationResult(baseOperation, true).completedAt).toBe(
      '2026-10-22T00:00:00.000Z',
    );
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: '2026-10-22T00:00:00.000Z' as unknown as Date,
        },
        true,
      ).completedAt,
    ).toBe('2026-10-22T00:00:00.000Z');
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: Date.parse('2026-10-22T00:00:00.000Z') as unknown as Date,
        },
        true,
      ).completedAt,
    ).toBe('2026-10-22T00:00:00.000Z');
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: 'not-a-date' as unknown as Date,
        },
        true,
      ).completedAt,
    ).toBeNull();
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: new Date('invalid'),
        },
        true,
      ).completedAt,
    ).toBeNull();
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: null,
        },
        false,
      ).completedAt,
    ).toBeNull();
    expect(
      toAiOperationResult(
        {
          ...baseOperation,
          completedAt: undefined as unknown as Date | null,
        },
        false,
      ).completedAt,
    ).toBeNull();
  });
});

describe('AiOperationsController', () => {
  it('returns a neutral operation result', async () => {
    const operation = {
      id: 'operation-1',
      userId: 'user-1',
      idempotencyKey: 'request-1',
      kind: 'COACH_CHAT',
      status: 'COMPLETED',
      purpose: 'DEFAULT',
      actualPurposes: ['DEFAULT'],
      completedAt: new Date('2026-10-22T00:00:00.000Z'),
      resultRef: { messageId: 'message-1' },
      errorCode: null,
      metadata: null,
      heartbeatAt: new Date('2026-10-22T00:00:00.000Z'),
      expiresAt: new Date('2026-10-23T00:00:00.000Z'),
    } as AiOperation;
    const operations = {
      get: jest
        .fn<AiOperationLedger['get']>()
        .mockResolvedValue(operation),
    } as unknown as AiOperationLedger;

    await expect(
      new AiOperationsController(operations).operation('user-1', 'operation-1'),
    ).resolves.toEqual({
      operationId: 'operation-1',
      status: 'COMPLETED',
      purpose: 'DEFAULT',
      replayed: false,
      pending: false,
      recovery: { messageId: 'message-1' },
      completedAt: '2026-10-22T00:00:00.000Z',
      errorCode: null,
    });
    expect(operations.get).toHaveBeenCalledWith('user-1', 'operation-1');
  });

  it('does not leak whether another user owns an operation', async () => {
    const operations = {
      get: jest.fn<AiOperationLedger['get']>().mockResolvedValue(null),
    } as unknown as AiOperationLedger;

    await expect(
      new AiOperationsController(operations).operation('user-2', 'operation-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
