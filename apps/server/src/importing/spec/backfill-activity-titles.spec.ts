import { describe, expect, it, jest } from '@jest/globals';
import {
  maskActivityHashId,
  parseBackfillCliArgs,
  planActivityTitleBackfill,
  redactTitleForBackfillLog,
  runActivityTitleBackfill,
  type ActivityTitleBackfillCandidate,
  type ActivityTitleBackfillDb,
} from '../backfill-activity-titles';

function createInMemoryBackfillDb(
  initialRows: ActivityTitleBackfillCandidate[],
) {
  const rows = initialRows.map((row) => ({
    ...row,
    activitySources: row.activitySources.map((src) => ({ ...src })),
  }));
  const findMany = jest.fn(
    async (args: { where?: { id?: { gt: number } }; take: number }) => {
      const gt = args.where?.id?.gt;
      return rows
        .filter((row) => (gt === undefined ? true : row.id > gt))
        .sort((a, b) => a.id - b.id)
        .slice(0, args.take)
        .map((row) => ({ ...row }));
    },
  );
  const updateMany = jest.fn(
    async (args: {
      where: {
        id: number;
        OR: Array<
          { titleSource: null } | { titleSource: { not: 'USER_CUSTOM' } }
        >;
      };
      data: {
        activityName: string | null;
        titleSource: string;
        originalTitle: string | null;
      };
    }) => {
      const target = rows.find((row) => row.id === args.where.id);
      if (!target || target.titleSource === 'USER_CUSTOM') {
        return { count: 0 };
      }
      target.activityName = args.data.activityName;
      target.titleSource = args.data.titleSource;
      target.originalTitle = args.data.originalTitle;
      return { count: 1 };
    },
  );

  return {
    rows,
    db: {
      activity: { findMany, updateMany },
    } as unknown as ActivityTitleBackfillDb,
    findMany,
    updateMany,
  };
}

describe('Activity title historical backfill (4-bucket idempotent planner & runner)', () => {
  describe('CLI argument parsing', () => {
    it('defaults to dry-run mode and rejects conflicting --dry-run + --apply', () => {
      expect(parseBackfillCliArgs([])).toEqual({
        apply: false,
        batchSize: 500,
        sampleLimit: 20,
      });
      expect(
        parseBackfillCliArgs([
          '--apply',
          '--batch-size=250',
          '--sample-limit=10',
        ]),
      ).toEqual({
        apply: true,
        batchSize: 250,
        sampleLimit: 10,
      });
      expect(() => parseBackfillCliArgs(['--dry-run', '--apply'])).toThrow(
        'BACKFILL_CONFLICTING_MODE_FLAGS',
      );
      expect(() => parseBackfillCliArgs(['--batch-size=0'])).toThrow(
        'BACKFILL_INVALID_BATCH_SIZE',
      );
    });
  });

  describe('planActivityTitleBackfill (4 buckets + USER_CUSTOM protection)', () => {
    it('strictly skips USER_CUSTOM regardless of source metadata', () => {
      const plan = planActivityTitleBackfill({
        id: 1,
        hashId: 'user-custom-1',
        activityName: 'Evening Run',
        titleSource: 'USER_CUSTOM',
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: true,
            metadata: { listActivityName: '奥森 10km 节奏跑' },
          },
        ],
      });
      expect(plan).toEqual({
        bucket: 'SKIPPED_USER_CUSTOM',
        shouldUpdate: false,
        nextActivityName: 'Evening Run',
        nextTitleSource: 'USER_CUSTOM',
        nextOriginalTitle: null,
      });
    });

    it('Bucket 1: recovers Intervals.icu listActivityName when current title is backend fallback', () => {
      const customPlan = planActivityTitleBackfill({
        id: 10,
        hashId: 'intervals-custom',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: true,
            metadata: { listActivityName: '  奥森 10km 节奏跑  ' },
          },
        ],
      });
      expect(customPlan).toEqual({
        bucket: 'INTERVALS_ICU_RECOVERED',
        shouldUpdate: true,
        nextActivityName: '奥森 10km 节奏跑',
        nextTitleSource: 'PROVIDER_CUSTOM',
        nextOriginalTitle: '奥森 10km 节奏跑',
      });

      const defaultPlan = planActivityTitleBackfill({
        id: 11,
        hashId: 'intervals-default',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: true,
            metadata: { listActivityName: 'Lunch Run' },
          },
        ],
      });
      expect(defaultPlan).toEqual({
        bucket: 'INTERVALS_ICU_RECOVERED',
        shouldUpdate: true,
        nextActivityName: 'Lunch Run',
        nextTitleSource: 'PROVIDER_DEFAULT',
        nextOriginalTitle: 'Lunch Run',
      });
    });

    it('Bucket 2: recovers Strava metadata.activityName when current title is backend fallback, and prioritizes Intervals.icu over Strava when both exist', () => {
      const stravaPlan = planActivityTitleBackfill({
        id: 20,
        hashId: 'strava-custom',
        activityName: 'Morning Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'STRAVA',
            isPrimary: true,
            metadata: { activityName: 'Morning tempo with club' },
          },
        ],
      });
      expect(stravaPlan).toEqual({
        bucket: 'STRAVA_RECOVERED',
        shouldUpdate: true,
        nextActivityName: 'Morning tempo with club',
        nextTitleSource: 'PROVIDER_CUSTOM',
        nextOriginalTitle: 'Morning tempo with club',
      });

      const bothCustomPlan = planActivityTitleBackfill({
        id: 21,
        hashId: 'multi-source-both-custom',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'STRAVA',
            isPrimary: true,
            metadata: { activityName: 'Strava Title' },
          },
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: false,
            metadata: { listActivityName: 'Intervals Title' },
          },
        ],
      });
      expect(bothCustomPlan).toEqual({
        bucket: 'INTERVALS_ICU_RECOVERED',
        shouldUpdate: true,
        nextActivityName: 'Intervals Title',
        nextTitleSource: 'PROVIDER_CUSTOM',
        nextOriginalTitle: 'Intervals Title',
      });

      // P2-1: When Intervals has a PROVIDER_DEFAULT template and Strava has PROVIDER_CUSTOM,
      // prefer Strava's PROVIDER_CUSTOM title over Intervals's generic template.
      const customBeatsDefaultPlan = planActivityTitleBackfill({
        id: 22,
        hashId: 'multi-source-custom-wins',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: true,
            metadata: { listActivityName: 'Morning Run' },
          },
          {
            sourceKind: 'STRAVA',
            isPrimary: false,
            metadata: { activityName: '奥森 10km 节奏跑' },
          },
        ],
      });
      expect(customBeatsDefaultPlan).toEqual({
        bucket: 'STRAVA_RECOVERED',
        shouldUpdate: true,
        nextActivityName: '奥森 10km 节奏跑',
        nextTitleSource: 'PROVIDER_CUSTOM',
        nextOriginalTitle: '奥森 10km 节奏跑',
      });
    });

    it('Bucket 3: classifies primary Apple Health 13 defaultName rows as PROVIDER_DEFAULT', () => {
      const plan = planActivityTitleBackfill({
        id: 30,
        hashId: 'apple-health-1',
        activityName: 'Treadmill Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'APPLE_HEALTH', isPrimary: true, metadata: {} },
        ],
      });
      expect(plan).toEqual({
        bucket: 'APPLE_HEALTH_DEFAULT',
        shouldUpdate: true,
        nextActivityName: 'Treadmill Run',
        nextTitleSource: 'PROVIDER_DEFAULT',
        nextOriginalTitle: 'Treadmill Run',
      });
    });

    it('Bucket 4: classifies backend fallback & legacy UNKNOWN as AUTO, provider templates as PROVIDER_DEFAULT, and custom titles as PROVIDER_CUSTOM', () => {
      expect(
        planActivityTitleBackfill({
          id: 40,
          hashId: 'garmin-auto',
          activityName: 'Evening Run',
          titleSource: null,
          originalTitle: null,
          activitySources: [
            { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
          ],
        }),
      ).toEqual({
        bucket: 'REMAINING_AUTO',
        shouldUpdate: true,
        nextActivityName: 'Evening Run',
        nextTitleSource: 'AUTO',
        nextOriginalTitle: null,
      });

      // Legacy "UNKNOWN" placeholder maps to AUTO (never PROVIDER_CUSTOM)
      expect(
        planActivityTitleBackfill({
          id: 42,
          hashId: 'legacy-unknown',
          activityName: 'UNKNOWN',
          titleSource: null,
          originalTitle: null,
          activitySources: [
            { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
          ],
        }),
      ).toEqual({
        bucket: 'REMAINING_AUTO',
        shouldUpdate: true,
        nextActivityName: 'UNKNOWN',
        nextTitleSource: 'AUTO',
        nextOriginalTitle: null,
      });

      // P1-1: Non-Apple-Health provider templates and non-primary Apple Health defaults -> PROVIDER_DEFAULT
      const providerDefaultCases: Array<{
        title: string;
        sourceKind: string;
        isPrimary: boolean;
      }> = [
        { title: 'Running', sourceKind: 'GARMIN', isPrimary: true },
        { title: 'Indoor Cycling', sourceKind: 'GARMIN', isPrimary: true },
        { title: 'Treadmill Running', sourceKind: 'GARMIN', isPrimary: true },
        { title: 'Lap Swimming', sourceKind: 'GARMIN', isPrimary: true },
        { title: 'Lunch Run', sourceKind: 'STRAVA', isPrimary: true },
        {
          title: 'Evening Weight Training',
          sourceKind: 'STRAVA',
          isPrimary: true,
        },
        { title: 'Morning Trail Run', sourceKind: 'STRAVA', isPrimary: true },
        {
          title: 'Afternoon Virtual Ride',
          sourceKind: 'STRAVA',
          isPrimary: true,
        },
        {
          title: 'Treadmill Run',
          sourceKind: 'APPLE_HEALTH',
          isPrimary: false,
        },
        { title: 'Pool Swim', sourceKind: 'APPLE_HEALTH', isPrimary: false },
        {
          title: 'Stretching & Mobility',
          sourceKind: 'APPLE_HEALTH',
          isPrimary: false,
        },
      ];
      for (const [index, sample] of providerDefaultCases.entries()) {
        expect(
          planActivityTitleBackfill({
            id: 100 + index,
            hashId: `provider-default-${index}`,
            activityName: sample.title,
            titleSource: null,
            originalTitle: null,
            activitySources: [
              {
                sourceKind: sample.sourceKind,
                isPrimary: sample.isPrimary,
                metadata: {},
              },
            ],
          }),
        ).toEqual({
          bucket: 'REMAINING_PROVIDER_DEFAULT',
          shouldUpdate: true,
          nextActivityName: sample.title,
          nextTitleSource: 'PROVIDER_DEFAULT',
          nextOriginalTitle: sample.title,
        });
      }

      expect(
        planActivityTitleBackfill({
          id: 41,
          hashId: 'legacy-custom',
          activityName: 'Shanghai Running',
          titleSource: null,
          originalTitle: null,
          activitySources: [
            { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
          ],
        }),
      ).toEqual({
        bucket: 'REMAINING_PROVIDER_CUSTOM',
        shouldUpdate: true,
        nextActivityName: 'Shanghai Running',
        nextTitleSource: 'PROVIDER_CUSTOM',
        nextOriginalTitle: null,
      });
    });
  });

  describe('runActivityTitleBackfill (--dry-run zero writes, redaction, batching, and strong idempotency)', () => {
    const fixtureRows: ActivityTitleBackfillCandidate[] = [
      {
        id: 1,
        hashId: 'abcdef123456',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'INTERVALS_ICU',
            isPrimary: true,
            metadata: { listActivityName: '奥森 10km 节奏跑' },
          },
        ],
      },
      {
        id: 2,
        hashId: 'bcdefg234567',
        activityName: 'Morning Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'STRAVA',
            isPrimary: true,
            metadata: { activityName: 'Morning tempo with club' },
          },
        ],
      },
      {
        id: 3,
        hashId: 'cdefgh345678',
        activityName: 'Pool Swim',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'APPLE_HEALTH', isPrimary: true, metadata: {} },
        ],
      },
      {
        id: 4,
        hashId: 'defghi456789',
        activityName: 'Evening Run',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
        ],
      },
      {
        id: 5,
        hashId: 'efghij567890',
        activityName: '上海 跑步',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
        ],
      },
      {
        id: 6,
        hashId: 'fghijk678901',
        activityName: 'Evening Run',
        titleSource: 'USER_CUSTOM',
        originalTitle: null,
        activitySources: [
          {
            sourceKind: 'STRAVA',
            isPrimary: true,
            metadata: { activityName: 'Should Never Overwrite' },
          },
        ],
      },
      {
        id: 7,
        hashId: 'ghijkl789012',
        activityName: 'Evening Weight Training',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'STRAVA', isPrimary: true, metadata: {} },
        ],
      },
      {
        id: 8,
        hashId: 'hijklm890123',
        activityName: 'UNKNOWN',
        titleSource: null,
        originalTitle: null,
        activitySources: [
          { sourceKind: 'GARMIN', isPrimary: true, metadata: {} },
        ],
      },
    ];

    it('performs zero DB writes in --dry-run mode and redacts custom titles and hashIds in samples', async () => {
      const { db, updateMany } = createInMemoryBackfillDb(fixtureRows);
      const report = await runActivityTitleBackfill({
        db,
        apply: false,
        batchSize: 2,
        sampleLimit: 10,
      });

      expect(report.mode).toBe('dry-run');
      expect(report.batches).toBe(4); // 4 non-empty cursor batches of 2 rows each
      expect(report.scanned).toBe(8);
      expect(report.plannedUpdates).toBe(7);
      expect(report.appliedUpdates).toBe(0);
      expect(updateMany).not.toHaveBeenCalled();
      expect(report.buckets).toEqual({
        INTERVALS_ICU_RECOVERED: 1,
        STRAVA_RECOVERED: 1,
        APPLE_HEALTH_DEFAULT: 1,
        REMAINING_AUTO: 2,
        REMAINING_PROVIDER_DEFAULT: 1,
        REMAINING_PROVIDER_CUSTOM: 1,
        SKIPPED_USER_CUSTOM: 1,
        ALREADY_CLASSIFIED: 0,
      });

      // Verify PII/custom titles & hashIds are redacted in dry-run samples
      const serializedSamples = JSON.stringify(report.samples);
      expect(serializedSamples).not.toContain('奥森 10km 节奏跑');
      expect(serializedSamples).not.toContain('Morning tempo with club');
      expect(serializedSamples).not.toContain('上海 跑步');
      expect(serializedSamples).not.toContain('abcdef123456');
      expect(maskActivityHashId('abcdef123456')).toBe('abcd…56');
      expect(redactTitleForBackfillLog('Evening Run')).toBe('Evening Run');
      expect(redactTitleForBackfillLog('奥森 10km 节奏跑')).toBe(
        '<redacted:11chars>',
      );
    });

    it('applies batched updates on --apply and produces 0 updates on a second --apply run (strong idempotency)', async () => {
      const { db, rows, updateMany } = createInMemoryBackfillDb(fixtureRows);

      const firstRun = await runActivityTitleBackfill({
        db,
        apply: true,
        batchSize: 2,
      });
      expect(firstRun.mode).toBe('apply');
      expect(firstRun.plannedUpdates).toBe(7);
      expect(firstRun.appliedUpdates).toBe(7);
      expect(updateMany).toHaveBeenCalledTimes(7);

      expect(rows[0]).toMatchObject({
        activityName: '奥森 10km 节奏跑',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: '奥森 10km 节奏跑',
      });
      expect(rows[1]).toMatchObject({
        activityName: 'Morning tempo with club',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: 'Morning tempo with club',
      });
      expect(rows[2]).toMatchObject({
        activityName: 'Pool Swim',
        titleSource: 'PROVIDER_DEFAULT',
        originalTitle: 'Pool Swim',
      });
      expect(rows[3]).toMatchObject({
        activityName: 'Evening Run',
        titleSource: 'AUTO',
        originalTitle: null,
      });
      expect(rows[4]).toMatchObject({
        activityName: '上海 跑步',
        titleSource: 'PROVIDER_CUSTOM',
        originalTitle: null,
      });
      expect(rows[5]).toMatchObject({
        activityName: 'Evening Run',
        titleSource: 'USER_CUSTOM',
        originalTitle: null,
      });
      expect(rows[6]).toMatchObject({
        activityName: 'Evening Weight Training',
        titleSource: 'PROVIDER_DEFAULT',
        originalTitle: 'Evening Weight Training',
      });
      expect(rows[7]).toMatchObject({
        activityName: 'UNKNOWN',
        titleSource: 'AUTO',
        originalTitle: null,
      });

      // Second --apply run must produce 0 planned and 0 applied updates!
      updateMany.mockClear();
      const secondRun = await runActivityTitleBackfill({
        db,
        apply: true,
        batchSize: 2,
      });
      expect(secondRun.plannedUpdates).toBe(0);
      expect(secondRun.appliedUpdates).toBe(0);
      expect(updateMany).not.toHaveBeenCalled();
    });
  });
});
