import { BodyMetricType, ChangeSource } from '@prisma/client';
import { UserService } from '../user.service';

describe('Onboarding preserveOtherDates body metrics (OB01)', () => {
  it('preserves existing manual dates and imported rows when preserveOtherDates is true', async () => {
    const existingRows = [
      {
        effectiveDate: new Date('2026-10-01T00:00:00.000Z'),
        value: '74.2',
        createdAt: new Date('2026-10-01T08:00:00.000Z'),
        originPayload: { manualUpdatedAt: '2026-10-01T08:00:00.000Z' },
      },
    ];
    let deletedWhere: unknown;
    let createdData: Array<Record<string, unknown>> = [];

    const tx = {
      userBodyMetric: {
        deleteMany: jest.fn(async ({ where }: { where: unknown }) => {
          deletedWhere = where;
          return { count: 1 };
        }),
        createMany: jest.fn(
          async ({ data }: { data: Array<Record<string, unknown>> }) => {
            createdData = data;
            return { count: data.length };
          },
        ),
      },
    };

    const prisma = {
      userBodyMetric: {
        findMany: jest.fn(async () => existingRows),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    };

    const usersRepo = {
      bodyMetrics: (client?: typeof tx) =>
        client ? client.userBodyMetric : prisma.userBodyMetric,
    };

    const service = new UserService(
      prisma as never,
      { t: (k: string) => k } as never,
      undefined as never,
      undefined as never,
      { emitAsync: jest.fn(async () => []) } as never,
      usersRepo as never,
      undefined as never,
      undefined as never,
    );

    await service.replaceUserBodyMetrics(
      'u-ob01',
      BodyMetricType.WEIGHT,
      [{ effectiveDate: '2026-12-13', value: '73.5' }],
      { preserveOtherDates: true },
    );

    // Scope only deletes USER_MANUAL / null rows (preserves SYSTEM_IMPORTED & SYSTEM_CALCULATED).
    expect(deletedWhere).toEqual({
      userId: 'u-ob01',
      type: BodyMetricType.WEIGHT,
      OR: [{ changeSource: null }, { changeSource: ChangeSource.USER_MANUAL }],
    });
    // Both the prior 2026-10-01 manual row AND the new 2026-12-13 row are persisted.
    expect(createdData).toHaveLength(2);
    expect(
      createdData.map((r) => ({
        date: (r.effectiveDate as Date).toISOString().slice(0, 10),
        value: r.value,
      })),
    ).toEqual([
      { date: '2026-10-01', value: '74.2' },
      { date: '2026-12-13', value: '73.5' },
    ]);
  });
});
