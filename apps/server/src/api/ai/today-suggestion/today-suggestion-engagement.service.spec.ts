import { TodaySuggestionEngagementService } from './today-suggestion-engagement.service';

describe('TodaySuggestionEngagementService', () => {
  function harness() {
    let state: Record<string, any> | null = {
      userId: 'user-1',
      generationToken: 'generation-1',
      continuityHash: 'continuity-1',
      suggestionDate: '2026-10-28',
      firstPresentedAt: null,
      lastPresentedAt: null,
      resolvedAt: null,
      resolution: null,
      selectedIntent: null,
      unresolvedStreak: 0,
      quietUntil: null,
      workoutId: null,
      workoutActionId: null,
      reminderId: null,
    };
    const table = {
      findUnique: jest.fn(async () => (state ? { ...state } : null)),
      upsert: jest.fn(async ({ create, update }) => {
        state = state ? { ...state, ...update } : { ...create };
        return { ...state };
      }),
      update: jest.fn(async ({ data }) => {
        state = { ...state, ...data };
        return { ...state };
      }),
    };
    const cancelFutureTrainingReminderById = jest.fn(async () => ({
      cancelled: true,
    }));
    const notifications = { cancelFutureTrainingReminderById };
    const prisma: Record<string, any> = {
      todaySuggestionEngagementState: table,
      aiTodaySuggestion: {
        findFirst: jest.fn(async () => ({
          date: '2026-10-28',
          keyContext: { timezone: 'Asia/Shanghai' },
          continuityHash: 'continuity-1',
          validUntil: new Date('2026-10-28T16:00:00.000Z'),
          structuredResult: {
            primaryIntent: { type: 'OPEN_IMPORT' },
            secondaryIntents: [{ type: 'SCHEDULE_REMINDER' }],
          },
        })),
      },
      $executeRawUnsafe: jest.fn(async () => 1),
    };
    prisma.$transaction = jest.fn(async (callback) =>
      callback({
        todaySuggestionEngagementState: table,
        aiTodaySuggestion: prisma.aiTodaySuggestion,
        $executeRawUnsafe: (...args: unknown[]) =>
          prisma.$executeRawUnsafe(...args),
      }),
    );
    return {
      service: new TodaySuggestionEngagementService(
        prisma as never,
        notifications as never,
      ),
      prisma,
      table,
      cancelFutureTrainingReminderById,
      getState: () => state,
      setState: (next: Record<string, any>) => {
        state = next;
      },
    };
  }

  afterEach(() => jest.useRealTimers());

  it('records PRESENTED idempotently without counting page refreshes', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T01:00:00.000Z'));
    const { service, getState } = harness();
    await service.recordInteraction({
      userId: 'user-1',
      generationToken: 'generation-1',
      input: { kind: 'PRESENTED' },
    });
    const first = getState()?.firstPresentedAt;

    jest.setSystemTime(new Date('2026-10-28T01:05:00.000Z'));
    await service.recordInteraction({
      userId: 'user-1',
      generationToken: 'generation-1',
      input: { kind: 'PRESENTED' },
    });

    expect(getState()?.firstPresentedAt).toEqual(first);
    expect(getState()?.lastPresentedAt).toEqual(
      new Date('2026-10-28T01:05:00.000Z'),
    );
    expect(getState()?.unresolvedStreak).toBe(0);
  });

  it('marks generationToken opened idempotently, ignores invalid tokens, and guards against older token races', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-24T08:00:00.000Z'));
    const suggestions = new Map<
      string,
      { generationToken: string; date: string; generatedAt: Date }
    >([
      [
        'tok-old',
        {
          generationToken: 'tok-old',
          date: '2026-12-23',
          generatedAt: new Date('2026-12-23T08:00:00.000Z'),
        },
      ],
      [
        'tok-new',
        {
          generationToken: 'tok-new',
          date: '2026-12-24',
          generatedAt: new Date('2026-12-24T07:00:00.000Z'),
        },
      ],
    ]);
    const h = harness();
    const findFirstSuggestion = jest.fn(
      async (args?: { where?: { generationToken?: string } }) =>
        suggestions.get(args?.where?.generationToken ?? '') ?? null,
    );
    h.prisma.aiTodaySuggestion.findFirst = findFirstSuggestion;
    h.prisma.$transaction = jest.fn(async (callback) =>
      callback({
        todaySuggestionEngagementState: h.table,
        aiTodaySuggestion: { findFirst: findFirstSuggestion },
      }),
    );

    // Blank and unknown tokens are safe no-ops
    expect(
      await h.service.markOpened({ userId: 'user-1', generationToken: '   ' }),
    ).toEqual({ ok: true, openedGenerationToken: null, openedAt: null });
    expect(
      await h.service.markOpened({
        userId: 'user-1',
        generationToken: 'unknown-token',
      }),
    ).toEqual({ ok: true, openedGenerationToken: null, openedAt: null });

    // Opening the new token persists openedGenerationToken and openedAt
    const opened = await h.service.markOpened({
      userId: 'user-1',
      generationToken: 'tok-new',
    });
    expect(opened).toEqual({
      ok: true,
      openedGenerationToken: 'tok-new',
      openedAt: '2026-12-24T08:00:00.000Z',
    });

    // Repeat call with same token is idempotent and preserves original openedAt
    jest.setSystemTime(new Date('2026-12-24T09:30:00.000Z'));
    const repeat = await h.service.markOpened({
      userId: 'user-1',
      generationToken: 'tok-new',
    });
    expect(repeat).toEqual(opened);

    // Out-of-order open for an older token does NOT overwrite the newer opened token
    const staleOpen = await h.service.markOpened({
      userId: 'user-1',
      generationToken: 'tok-old',
    });
    expect(staleOpen).toEqual(opened);
  });

  it('increments continuity only after a prior suggestion was actually presented', async () => {
    const { service, table, setState } = harness();
    setState({
      userId: 'user-1',
      generationToken: 'old',
      continuityHash: 'same',
      firstPresentedAt: null,
      resolvedAt: null,
      unresolvedStreak: 2,
    });
    await service.rollover({
      userId: 'user-1',
      generationToken: 'new-1',
      continuityHash: 'same',
      suggestionDate: '2026-10-29',
    });
    expect(table.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ unresolvedStreak: 0 }),
      }),
    );

    setState({
      userId: 'user-1',
      generationToken: 'old',
      continuityHash: 'same',
      firstPresentedAt: new Date(),
      resolvedAt: null,
      unresolvedStreak: 0,
      quietUntil: null,
    });
    await service.rollover({
      userId: 'user-1',
      generationToken: 'new-2',
      continuityHash: 'same',
      suggestionDate: '2026-10-30',
    });
    expect(table.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ unresolvedStreak: 1 }),
      }),
    );
  });

  it('cancels a future reminder when a new generation supersedes it', async () => {
    const { service, table, cancelFutureTrainingReminderById, setState } =
      harness();
    setState({
      userId: 'user-1',
      generationToken: 'old',
      continuityHash: 'old-facts',
      reminderId: 'reminder-1',
      firstPresentedAt: new Date(),
      resolvedAt: null,
      unresolvedStreak: 0,
    });

    await service.rollover({
      userId: 'user-1',
      generationToken: 'new',
      continuityHash: 'new-facts',
      suggestionDate: '2026-10-29',
    });

    expect(cancelFutureTrainingReminderById).toHaveBeenCalledWith(
      expect.objectContaining({
        notificationId: 'reminder-1',
        userId: 'user-1',
      }),
      expect.any(Object),
    );
    expect(table.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ reminderId: null }),
      }),
    );
  });

  it('allows 1-day backward rollover when traveling west across timezones while blocking stale dates', async () => {
    const { service, table, setState } = harness();
    setState({
      userId: 'user-1',
      generationToken: 'utc-plus-8-token',
      continuityHash: 'facts-east',
      suggestionDate: '2026-11-27',
    });

    await service.rollover({
      userId: 'user-1',
      generationToken: 'utc-minus-8-token',
      continuityHash: 'facts-west',
      suggestionDate: '2026-11-26',
    });
    expect(table.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          generationToken: 'utc-minus-8-token',
          suggestionDate: '2026-11-26',
        }),
      }),
    );

    table.upsert.mockClear();
    setState({
      userId: 'user-1',
      generationToken: 'current-token',
      continuityHash: 'facts-current',
      suggestionDate: '2026-11-27',
    });
    await service.rollover({
      userId: 'user-1',
      generationToken: 'stale-token',
      continuityHash: 'facts-stale',
      suggestionDate: '2026-11-24',
    });
    expect(table.upsert).not.toHaveBeenCalled();
  });

  it('rejects forged selected intents that were not delivered', async () => {
    const { service } = harness();
    await expect(
      service.recordInteraction({
        userId: 'user-1',
        generationToken: 'generation-1',
        input: { kind: 'INTENT_SELECTED', intentType: 'OPEN_DECISION' },
      }),
    ).rejects.toThrow('TODAY_SUGGESTION_INTENT_NOT_OFFERED');
  });

  it('rejects a late interaction without rolling an old generation back into place', async () => {
    const { service, table } = harness();
    table.update.mockRejectedValueOnce({ code: 'P2025' } as never);
    await expect(
      service.recordInteraction({
        userId: 'user-1',
        generationToken: 'generation-1',
        input: { kind: 'FEEDBACK', feedback: 'REST_TODAY' },
      }),
    ).rejects.toThrow('TODAY_SUGGESTION_NOT_FOUND');
    expect(table.upsert).not.toHaveBeenCalled();
    expect(table.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', generationToken: 'generation-1' },
      }),
    );
  });

  it('sets a quiet period for explicit rest and later feedback', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-28T01:00:00.000Z'));
    const { service, getState } = harness();
    await service.recordInteraction({
      userId: 'user-1',
      generationToken: 'generation-1',
      input: { kind: 'FEEDBACK', feedback: 'REST_TODAY' },
    });
    expect(getState()?.resolution).toBe('FEEDBACK:REST_TODAY');
    expect(getState()?.quietUntil).toEqual(
      new Date('2026-10-28T16:00:00.000Z'),
    );
    await service.rollover({
      userId: 'user-1',
      generationToken: 'after-feedback',
      continuityHash: 'changed-facts',
      suggestionDate: '2026-10-28',
    });
    expect(await service.feedbackForDate('user-1', '2026-10-28')).toMatchObject(
      { feedback: 'REST_TODAY' },
    );
    expect(await service.feedbackForDate('user-1', '2026-10-29')).toBeNull();
  });

  it('distinguishes superseded vs expired generation tokens on 404', async () => {
    const { service, prisma } = harness();
    prisma.aiTodaySuggestion.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce({
        validUntil: new Date('2026-10-28T16:00:00.000Z'),
      } as never);
    await expect(
      service.recordInteraction({
        userId: 'user-1',
        generationToken: 'generation-1',
        input: { kind: 'PRESENTED' },
      }),
    ).rejects.toMatchObject({
      response: {
        message: 'TODAY_SUGGESTION_NOT_FOUND',
        code: 'TODAY_SUGGESTION_EXPIRED',
        reason: 'EXPIRED',
      },
    });

    prisma.aiTodaySuggestion.findFirst
      .mockResolvedValueOnce(null as never)
      .mockResolvedValueOnce(null as never);
    await expect(
      service.recordInteraction({
        userId: 'user-1',
        generationToken: 'older-token',
        input: { kind: 'PRESENTED' },
      }),
    ).rejects.toMatchObject({
      response: {
        message: 'TODAY_SUGGESTION_NOT_FOUND',
        code: 'TODAY_SUGGESTION_SUPERSEDED',
        reason: 'SUPERSEDED',
      },
    });
  });

  it('skips transaction and advisory lock on rollover when generationToken already matches', async () => {
    const { service, prisma, table } = harness();
    const result = await service.rollover({
      userId: 'user-1',
      generationToken: 'generation-1',
      continuityHash: 'continuity-1',
      suggestionDate: '2026-10-28',
    });

    expect(result?.generationToken).toBe('generation-1');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(table.upsert).not.toHaveBeenCalled();
  });

  it('verifies ownership inside the advisory-locked transaction and blocks older-token overwrite even after same-day in-place replacement', async () => {
    const { service, prisma, table, setState } = harness();
    const callOrder: string[] = [];
    prisma.$executeRawUnsafe = jest.fn(async () => {
      callOrder.push('lock');
      return 1;
    }) as never;

    setState({
      userId: 'user-1',
      generationToken: 'tok-d2-v2',
      openedGenerationToken: 'tok-d2-v1',
      openedAt: new Date('2026-12-24T10:00:00.000Z'),
    });

    // Owned suggestion is an older d1 row (generated BEFORE openedAt), while the
    // previously opened row `tok-d2-v1` was overwritten in-place so lookup returns null.
    prisma.aiTodaySuggestion.findFirst = jest.fn(async ({ where }: any) => {
      callOrder.push(`find:${where.generationToken}`);
      if (where.generationToken === 'tok-d1') {
        return {
          generationToken: 'tok-d1',
          date: '2026-12-23',
          generatedAt: new Date('2026-12-23T08:00:00.000Z'),
          signatureHash: 'sig-d1',
        };
      }
      return null;
    }) as never;

    const blocked = await service.markOpened({
      userId: 'user-1',
      generationToken: 'tok-d1',
    });

    // Ownership lookup happened strictly AFTER acquiring both advisory locks
    expect(callOrder[0]).toBe('lock');
    expect(callOrder[1]).toBe('lock');
    expect(callOrder[2]).toBe('find:tok-d1');
    expect(blocked.openedGenerationToken).toBe('tok-d2-v1');
    expect(table.upsert).not.toHaveBeenCalled();
  });

  it('allows opening a cross-locale sibling with the same (date, signatureHash) without getting stuck', async () => {
    const { service, prisma, table, setState } = harness();
    const initialOpenedAt = new Date('2026-12-24T08:00:00.000Z');
    setState({
      userId: 'user-1',
      generationToken: 'tok-zh',
      openedGenerationToken: 'tok-zh',
      openedAt: initialOpenedAt,
    });
    prisma.aiTodaySuggestion.findFirst = jest.fn(async ({ where }: any) => {
      if (where.generationToken === 'tok-en') {
        return {
          generationToken: 'tok-en',
          date: '2026-12-24',
          generatedAt: new Date('2026-12-24T07:59:00.000Z'),
          signatureHash: 'same-sig',
        };
      }
      if (where.generationToken === 'tok-zh') {
        return {
          date: '2026-12-24',
          generatedAt: new Date('2026-12-24T08:00:00.000Z'),
          signatureHash: 'same-sig',
        };
      }
      return null;
    }) as never;

    const result = await service.markOpened({
      userId: 'user-1',
      generationToken: 'tok-en',
    });
    expect(result.ok).toBe(true);
    expect(result.openedGenerationToken).toBe('tok-en');
    expect(result.openedAt).toBe(initialOpenedAt.toISOString());
    expect(table.upsert).toHaveBeenCalledTimes(1);
  });
});
