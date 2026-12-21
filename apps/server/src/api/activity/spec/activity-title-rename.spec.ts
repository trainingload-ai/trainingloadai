import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { $Enums } from '@prisma/client';
import { createGlobalValidationPipe } from '@/bootstrap/runtime-safety';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { businessErrorHttpStatus } from '@/filters/business-exception/business-exception.filter';
import { ActivityService } from '../activity.service';
import { ActivityImportDraftService } from '../activity-import-draft.service';
import { UpdateActivityTitleDto } from '../dto/update-activity-title.dto';
import { CommitActivityImportDraftDto } from '../dto/activity-import-draft.dto';

function createActivityServiceForTitleTests() {
  const findFirst = jest.fn<(...args: unknown[]) => Promise<unknown>>();
  const update = jest.fn<(...args: unknown[]) => Promise<unknown>>();
  const initializeFromAvailableSignals = jest
    .fn<(...args: unknown[]) => Promise<{ timezone: string | null }>>()
    .mockResolvedValue({ timezone: 'Asia/Shanghai' });
  const i18n = { t: jest.fn((key: string) => key) };

  const service = new ActivityService(
    {
      activity: {
        findFirst,
        updateManyAndReturn: async (args: unknown) => {
          const row = await update(args);
          return row ? [row] : [];
        },
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { initializeFromAvailableSignals } as never,
    i18n as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  return {
    service,
    findFirst,
    update,
    initializeFromAvailableSignals,
  };
}

describe.each([UpdateActivityTitleDto, CommitActivityImportDraftDto])(
  '%p title characters',
  (metatype) => {
    const pipe = createGlobalValidationPipe();
    it.each(['a\nb', '\u0000', 'a\u0001b', 'a\tb', 'a\u001fb', '\u007f'])(
      'rejects %j with HTTP 400',
      async (activityName) => {
        await expect(
          pipe.transform({ activityName }, { type: 'body', metatype }),
        ).rejects.toBeInstanceOf(BadRequestException);
      },
    );
    it('allows whitespace removed by trim', async () => {
      await expect(
        pipe.transform({ activityName: '\tRun\n' }, { type: 'body', metatype }),
      ).resolves.toBeInstanceOf(metatype);
    });
  },
);

describe('UpdateActivityTitleDto validation', () => {
  const pipe = createGlobalValidationPipe();

  it('accepts valid strings, trimmed 200-char strings, empty strings, and null', async () => {
    const validPayloads = [
      { activityName: 'Evening Tempo' },
      { activityName: `  ${'a'.repeat(200)}  ` },
      { activityName: '' },
      { activityName: '   ' },
      { activityName: null },
    ];
    for (const payload of validPayloads) {
      const dto = await pipe.transform(payload, {
        type: 'body',
        metatype: UpdateActivityTitleDto,
      });
      expect(dto).toBeInstanceOf(UpdateActivityTitleDto);
    }
  });

  it('rejects missing field {}, >200 trimmed chars, and non-string/non-null values with 400', async () => {
    const invalidPayloads = [
      {},
      { activityName: undefined },
      { activityName: 'a'.repeat(201) },
      { activityName: 123 },
      { activityName: true },
      { activityName: {} },
      { activityName: [] },
    ];
    for (const payload of invalidPayloads) {
      await expect(
        pipe.transform(payload, {
          type: 'body',
          metatype: UpdateActivityTitleDto,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});

describe('CommitActivityImportDraftDto validation', () => {
  const pipe = createGlobalValidationPipe();

  it('accepts omitted, null, empty, and <=200-char activityName', async () => {
    for (const payload of [
      {},
      { sessionRpe: 6 },
      { activityName: null },
      { activityName: '' },
      { activityName: '   ' },
      { activityName: '  Morning Track 5K  ' },
      { activityName: ` ${'x'.repeat(200)} ` },
    ]) {
      const dto = await pipe.transform(payload, {
        type: 'body',
        metatype: CommitActivityImportDraftDto,
      });
      expect(dto).toBeInstanceOf(CommitActivityImportDraftDto);
    }
  });

  it('rejects >200 trimmed chars and non-string activityName with 400', async () => {
    for (const payload of [
      { activityName: 'x'.repeat(201) },
      { activityName: 42 },
      { activityName: false },
      { activityName: ['run'] },
    ]) {
      await expect(
        pipe.transform(payload, {
          type: 'body',
          metatype: CommitActivityImportDraftDto,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});

describe('ActivityService.updateActivityTitleByHash', () => {
  it('writes trimmed custom title as USER_CUSTOM and preserves originalTitle', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue({
      id: 77,
      hashId: 'act-hash-1',
      activityName: 'Evening Run',
      titleSource: $Enums.ActivityTitleSource.PROVIDER_DEFAULT,
      originalTitle: 'Evening Run',
      sportType: $Enums.SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-20T11:08:00.000Z'),
      timezone: 'Asia/Shanghai',
    });
    update.mockResolvedValue({
      id: 77,
      hashId: 'act-hash-1',
      activityName: '奥森节奏跑 10K',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: 'Evening Run',
    });

    const result = await service.updateActivityTitleByHash(
      'user-1',
      'act-hash-1',
      '  奥森节奏跑 10K  ',
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { id: 77, userId: 'user-1', hashId: 'act-hash-1' },
            { state: 1, mergedIntoActivityId: null },
          ]),
        },
        data: {
          activityName: '奥森节奏跑 10K',
          titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
        },
      }),
    );
    expect(result).toEqual({
      hashId: 'act-hash-1',
      activityId: 77,
      activityName: '奥森节奏跑 10K',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: 'Evening Run',
    });
  });

  it('writes USER_CUSTOM even when user manually enters a default-like title such as "Evening Run"', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue({
      id: 78,
      hashId: 'act-hash-2',
      activityName: 'Morning Run',
      titleSource: $Enums.ActivityTitleSource.AUTO,
      originalTitle: null,
      sportType: $Enums.SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-20T00:30:00.000Z'),
      timezone: 'Asia/Shanghai',
    });
    update.mockResolvedValue({
      id: 78,
      hashId: 'act-hash-2',
      activityName: 'Evening Run',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: null,
    });

    const result = await service.updateActivityTitleByHash(
      'user-1',
      'act-hash-2',
      'Evening Run',
    );

    expect(result.titleSource).toBe($Enums.ActivityTitleSource.USER_CUSTOM);
    expect(result.activityName).toBe('Evening Run');
  });

  it('restores originalTitle and reclassifies as PROVIDER_DEFAULT when cleared', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue({
      id: 79,
      hashId: 'act-hash-3',
      activityName: 'My Custom Title',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: '  Lunch Run  ',
      sportType: $Enums.SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-20T04:15:00.000Z'),
      timezone: 'Asia/Shanghai',
    });
    update.mockResolvedValue({
      id: 79,
      hashId: 'act-hash-3',
      activityName: 'Lunch Run',
      titleSource: $Enums.ActivityTitleSource.PROVIDER_DEFAULT,
      originalTitle: '  Lunch Run  ',
    });

    const result = await service.updateActivityTitleByHash(
      'user-1',
      'act-hash-3',
      '   ',
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          activityName: 'Lunch Run',
          titleSource: $Enums.ActivityTitleSource.PROVIDER_DEFAULT,
        },
      }),
    );
    expect(result.activityName).toBe('Lunch Run');
    expect(result.titleSource).toBe(
      $Enums.ActivityTitleSource.PROVIDER_DEFAULT,
    );
  });

  it('restores originalTitle and reclassifies as PROVIDER_CUSTOM when cleared', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue({
      id: 80,
      hashId: 'act-hash-4',
      activityName: 'Temporary Rename',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: '上海 跑步',
      sportType: $Enums.SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-20T11:08:00.000Z'),
      timezone: 'Asia/Shanghai',
    });
    update.mockResolvedValue({
      id: 80,
      hashId: 'act-hash-4',
      activityName: '上海 跑步',
      titleSource: $Enums.ActivityTitleSource.PROVIDER_CUSTOM,
      originalTitle: '上海 跑步',
    });

    const result = await service.updateActivityTitleByHash(
      'user-1',
      'act-hash-4',
      null,
    );

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          activityName: '上海 跑步',
          titleSource: $Enums.ActivityTitleSource.PROVIDER_CUSTOM,
        },
      }),
    );
    expect(result.titleSource).toBe($Enums.ActivityTitleSource.PROVIDER_CUSTOM);
  });

  it('regenerates AUTO fallback with activity timezone (or user preferred timezone) when no originalTitle exists', async () => {
    const { service, findFirst, update, initializeFromAvailableSignals } =
      createActivityServiceForTitleTests();
    // 2026-12-20T11:08:00Z is 19:08 in Asia/Shanghai -> Evening Run
    findFirst.mockResolvedValue({
      id: 81,
      hashId: 'act-hash-5',
      activityName: 'Custom Title',
      titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      originalTitle: null,
      sportType: $Enums.SportType.RUN,
      sportDefinitionCode: 'ROAD_RUNNING',
      startTime: new Date('2026-12-20T11:08:00.000Z'),
      timezone: null,
    });
    update.mockResolvedValue({
      id: 81,
      hashId: 'act-hash-5',
      activityName: 'Evening Run',
      titleSource: $Enums.ActivityTitleSource.AUTO,
      originalTitle: null,
    });

    const result = await service.updateActivityTitleByHash(
      'user-1',
      'act-hash-5',
      '',
    );

    expect(initializeFromAvailableSignals).toHaveBeenCalledWith('user-1');
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          activityName: 'Evening Run',
          titleSource: $Enums.ActivityTitleSource.AUTO,
        },
      }),
    );
    expect(result).toEqual({
      hashId: 'act-hash-5',
      activityId: 81,
      activityName: 'Evening Run',
      titleSource: $Enums.ActivityTitleSource.AUTO,
      originalTitle: null,
    });
  });

  it('returns the same not-found code when a reset loses the write race', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue({ id: 82, originalTitle: 'Original' });
    update.mockResolvedValue(null);
    await expect(
      service.updateActivityTitleByHash('user-1', 'hash', null),
    ).rejects.toMatchObject({
      response: { code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND },
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              id: 82,
              userId: 'user-1',
              hashId: 'hash',
              originalTitle: 'Original',
            },
            { state: 1, mergedIntoActivityId: null },
          ]),
        },
      }),
    );
  });

  it('rejects non-owned, missing, soft-deleted, or merged activities with 404 ACTIVITY_NOT_FOUND', async () => {
    const { service, findFirst, update } = createActivityServiceForTitleTests();
    findFirst.mockResolvedValue(null);

    try {
      await service.updateActivityTitleByHash(
        'other-user',
        'missing-or-merged',
        'New Name',
      );
      throw new Error('Expected BusinessException');
    } catch (error) {
      expect(error).toBeInstanceOf(BusinessException);
      const businessError = error as BusinessException;
      const body = businessError.getResponse() as { code: number };
      expect(body.code).toBe(BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND);
      expect(businessErrorHttpStatus(body.code)).toBe(404);
    }
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            { hashId: 'missing-or-merged', userId: 'other-user' },
            { state: 1, mergedIntoActivityId: null },
          ]),
        }),
      }),
    );
    expect(update).not.toHaveBeenCalled();
  });
});

describe('ActivityImportDraftService.commitDraft custom activityName', () => {
  function createCommitHarness() {
    const readyRow = {
      id: 'draft_1',
      userId: 'user-1',
      sourceObjectId: 'src_1',
      sourceKind: 'FILE',
      sourceUid: 'file:draft_1',
      fileName: 'recording.fit',
      fileKey: 'recording.fit',
      rawStorageKey: 'recording.fit',
      status: 'READY' as const,
      payload: {
        source: { sourceUid: 'file:draft_1' },
        identity: { dedupeKey: 'dedupe:1' },
        summary: {
          sportType: 'RUN',
          startTime: '2026-12-20T11:08:00.000Z',
          timezone: 'Asia/Shanghai',
        },
        records: [],
        laps: [],
      },
      summary: {},
      sessionRpe: null,
      committedActivityId: null,
      committedAt: null,
      createdAt: new Date('2026-12-20T11:30:00.000Z'),
      updatedAt: new Date('2026-12-20T11:30:00.000Z'),
    };
    const committedRow = {
      ...readyRow,
      status: 'COMMITTED' as const,
      committedActivityId: 501,
      committedAt: new Date('2026-12-20T11:31:00.000Z'),
    };

    const queryRaw = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce([readyRow])
      .mockResolvedValue([committedRow]);
    const executeRaw = jest
      .fn<(...args: unknown[]) => Promise<number>>()
      .mockResolvedValueOnce(1);
    const activity = {
      id: 501,
      hashId: 'act-501',
      state: 1,
      userId: readyRow.userId,
      mergedIntoActivityId: null as number | null,
      activityName: 'Evening Run',
      titleSource: $Enums.ActivityTitleSource.AUTO,
      originalTitle: null,
      sportType: 'RUN',
      timezone: 'Asia/Shanghai',
      startTime: new Date(readyRow.payload.summary.startTime),
    };
    const activityUpdate = jest.fn(async ({ data }: { data: object }) =>
      Object.assign(activity, data),
    );
    const findFirst = jest.fn(async ({ where }: { where: object }) =>
      Object.entries(where).every(
        ([key, value]) => activity[key as keyof typeof activity] === value,
      )
        ? { ...activity }
        : null,
    );
    const itemUpdateMany = jest
      .fn<(...args: unknown[]) => Promise<{ count: number }>>()
      .mockResolvedValue({ count: 1 });
    const materialize = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValue({
        created: true,
        shouldRebuild: true,
        outcome: 'CREATED',
        activity: { id: 501, hashId: 'act-501' },
      });

    const tx = {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      activity: { update: activityUpdate, findFirst },
    };
    const prisma = {
      $queryRaw: queryRaw,
      $executeRaw: executeRaw,
      $transaction: jest.fn(
        async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      ),
    };
    const importJobs = {
      batchJobs: () => ({
        create: jest.fn(async () => ({ id: 'batch-1' })),
      }),
      itemJobs: () => ({
        create: jest.fn(async () => ({ id: 'item-1' })),
        updateMany: itemUpdateMany,
      }),
    };

    const service = new ActivityImportDraftService(
      prisma as never,
      {} as never,
      {} as never,
      { materialize } as never,
      {} as never,
      { findFirst } as never,
      { refreshBatchProgress: jest.fn() } as never,
      { t: jest.fn((key: string) => key) } as never,
      importJobs as never,
      {} as never,
      { emit: jest.fn() } as never,
    );

    return { service, activityUpdate, materialize, activity, findFirst };
  }

  const request = {
    draftId: 'draft_1',
    userId: 'user-1',
    sessionRpe: null,
    activityName: 'Draft title',
  };

  it.each([
    ['Later title', 'Later title', 'USER_CUSTOM'],
    [null, 'Evening Run', 'AUTO'],
  ])(
    'never re-applies a submitted title after PATCH %p',
    async (edited, expectedName, expectedSource) => {
      const { service, activityUpdate, activity } = createCommitHarness();
      const first = await service.commitDraft(request);
      expect(first.preview.activityName).toBe(request.activityName);
      const patch = createActivityServiceForTitleTests();
      patch.findFirst.mockResolvedValue({ ...activity });
      patch.update.mockImplementation(async (arg) =>
        Object.assign(activity, (arg as { data: object }).data),
      );
      await patch.service.updateActivityTitleByHash(
        request.userId,
        activity.hashId,
        edited,
      );
      expect(activity).toMatchObject({
        activityName: expectedName,
        titleSource: expectedSource,
      });
      const replay = await service.commitDraft(request);
      expect(activityUpdate).toHaveBeenCalledTimes(1);
      expect(activity).toMatchObject({
        activityName: expectedName,
        titleSource: expectedSource,
      });
      expect(replay).toMatchObject({
        activityHashId: activity.hashId,
        batchId: '',
        importItemId: '',
        preview: { activityName: expectedName },
      });
      const omitted = await service.commitDraft({
        ...request,
        activityName: undefined,
      });
      expect(omitted.preview.activityName).toBe(expectedName);
      expect(await service.getDraftPreview(request)).toMatchObject({
        activityName: expectedName,
        committedActivityHashId: activity.hashId,
      });
    },
  );

  it.each([
    { state: 0 },
    { mergedIntoActivityId: 999 },
    { userId: 'someone-else' },
  ])('rejects replay and safely falls back on GET for %j', async (change) => {
    const { service, activityUpdate, activity, findFirst } =
      createCommitHarness();
    await service.commitDraft(request);
    Object.assign(activity, change, { activityName: 'Private' });
    await expect(service.commitDraft(request)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.commitDraft({ ...request, sessionRpe: 7 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.getDraftPreview(request)).toMatchObject({
      activityName: null,
      committedActivityHashId: null,
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 501,
          userId: request.userId,
          state: 1,
          mergedIntoActivityId: null,
        },
      }),
    );
    expect(activityUpdate).toHaveBeenCalledTimes(1);
    expect(activity.activityName).toBe('Private');
  });

  it('rejects controls at both service boundaries before reading or writing', async () => {
    const { service, activityUpdate } = createCommitHarness();
    const patch = createActivityServiceForTitleTests();
    await expect(
      service.commitDraft({ ...request, activityName: 'x\0y' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      patch.service.updateActivityTitleByHash('user-1', 'act-501', 'x\ny'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(activityUpdate).not.toHaveBeenCalled();
    expect(patch.findFirst).not.toHaveBeenCalled();
  });

  it('persists trimmed custom activityName as USER_CUSTOM on commit and reflects it in preview', async () => {
    const { service, activityUpdate } = createCommitHarness();

    const result = await service.commitDraft({
      draftId: 'draft_1',
      userId: 'user-1',
      sessionRpe: 7,
      activityName: '  Evening Tempo 10K  ',
    });

    expect(activityUpdate).toHaveBeenCalledWith({
      where: {
        id: 501,
        userId: 'user-1',
        state: 1,
        mergedIntoActivityId: null,
      },
      data: {
        sessionRpe: 7,
        activityName: 'Evening Tempo 10K',
        titleSource: $Enums.ActivityTitleSource.USER_CUSTOM,
      },
    });
    expect(result.preview.activityName).toBe('Evening Tempo 10K');
  });

  it('keeps default AUTO title when activityName is omitted, null, or whitespace-only', async () => {
    for (const rawTitle of [undefined, null, '   ']) {
      const { service, activityUpdate } = createCommitHarness();

      const result = await service.commitDraft({
        draftId: 'draft_1',
        userId: 'user-1',
        sessionRpe: null,
        activityName: rawTitle,
      });

      expect(activityUpdate).not.toHaveBeenCalled();
      expect(result.preview.activityName).toBeNull();
    }
  });
});
