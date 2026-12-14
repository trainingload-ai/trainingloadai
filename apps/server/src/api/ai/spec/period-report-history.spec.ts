import { describe, expect, it, jest } from '@jest/globals';
import { GoneException } from '@nestjs/common';
import { AiService } from '../ai.service';

describe('period report history', () => {
  const session = { user: { id: 'owner' } } as never;
  it.each(['daily', 'weekly', 'monthly'] as const)(
    'rejects creation of a %s report session without a write',
    async (reviewScope) => {
      const service = Object.create(AiService.prototype) as AiService;
      const create = jest.fn(async () => ({
        id: 'unexpected',
        updatedAt: new Date(),
      }));
      Object.assign(service, { prisma: { aiCoachSession: { create } } });
      await expect(
        service.createCoachSession({ session, kind: 'review', reviewScope }),
      ).rejects.toBeInstanceOf(GoneException);
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('keeps regular chat available', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const create = jest.fn(async () => ({ id: 'chat', updatedAt: new Date() }));
    Object.assign(service, { prisma: { aiCoachSession: { create } } });
    await expect(
      service.createCoachSession({ session }),
    ).resolves.toMatchObject({
      id: 'chat',
      reviewScope: null,
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: 'CHAT',
        userId: 'owner',
        reviewScope: null,
      }),
    });
  });

  it('continues to read past reports in the owner’s history', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const findMany = jest.fn(async () => [
      {
        id: 'review-digest-old',
        title: 'Weekly',
        reviewScope: 'WEEKLY',
        updatedAt: new Date(),
        messages: [{ role: 'ASSISTANT', content: 'Previous report' }],
      },
    ]);
    const findManyByIdsForUser = jest.fn(async () => [
      {
        id: 'old',
        periodStart: new Date('2026-01-05'),
        periodEnd: new Date('2026-01-12'),
      },
    ]);
    Object.assign(service, {
      prisma: { aiCoachSession: { findMany } },
      reviewDigests: { findManyByIdsForUser },
    });
    const page = await service.listCoachSessionsPage({
      userId: 'owner',
      kind: 'review',
      reviewScope: 'weekly',
    });
    expect(findManyByIdsForUser).toHaveBeenCalledWith('owner', ['old']);
    expect(page.items).toMatchObject([
      {
        id: 'review-digest-old',
        lastReplyPreview: 'Previous report',
        reviewScope: 'weekly',
        periodStart: '2026-01-05T00:00:00.000Z',
      },
    ]);
  });

  it('excludes BACKGROUND system sessions when listing kind=all', async () => {
    const service = Object.create(AiService.prototype) as AiService;
    const findMany = jest.fn(async () => []);
    Object.assign(service, {
      prisma: { aiCoachSession: { findMany } },
      reviewDigests: { findManyByIdsForUser: jest.fn(async () => []) },
    });

    await service.listCoachSessionsPage({
      userId: 'owner',
      kind: 'all',
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'owner',
          type: { in: ['CHAT', 'REVIEW'] },
        }),
      }),
    );
  });
});
