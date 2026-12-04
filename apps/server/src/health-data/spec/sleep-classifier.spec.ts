import { classifySleep } from '../sleep/sleep-classifier';
import {
  actualSleepSeconds,
  normalizeSleepSources,
  sleepSourceRevision,
  sourceSleepRole,
  type SleepSource,
} from '../sleep/sleep-sources';
import { circularMedian, HOUR, shiftDate } from '../sleep/sleep-timing';

const date = '2026-12-03';
const instant = (day: string, hour: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + hour * HOUR);
let sequence = 0;
function source(
  day = date,
  start = 0,
  end = 6,
  extra: Partial<SleepSource> = {},
): SleepSource {
  const id = `source-${++sequence}`;
  return {
    id,
    provider: 'MANUAL',
    sourceNamespace: 'test-account',
    externalId: id,
    sessionType: 'SLEEP',
    startTime: instant(day, start),
    endTime: instant(day, end),
    timezone: 'UTC',
    summary: { asleepSeconds: (end - start) * 3600 },
    metadata: { sleepOnly: true },
    segments: [],
    ...extra,
  };
}
const role = (value: string) => ({
  sleepOnly: true,
  sleepRoleEvidence: { role: value, origin: 'UPSTREAM', contract: 'test-v1' },
});
const run = (
  sources: SleepSource[],
  wakeEvidence: Parameters<typeof classifySleep>[0]['wakeEvidence'] = [],
) =>
  classifySleep({
    sources,
    from: date,
    to: date,
    asOf: new Date('2027-01-01'),
    wakeEvidence,
  });
const history = (count = 7, start = 0, end = 6) =>
  Array.from({ length: count }, (_, i) =>
    source(shiftDate(date, -count + i), start, end),
  );

describe('unified sleep classification v1.2', () => {
  beforeEach(() => {
    sequence = 0;
  });
  it('sums multiple confirmed main sleeps and naps without counting their waking gaps', () => {
    const result = run([
      source(date, 5, 10, { metadata: role('MAIN') }),
      source(date, 14, 17, { metadata: role('MAIN') }),
      source(date, 18, 18.25, { metadata: role('NAP') }),
      source(date, 20, 20.5, { metadata: role('NAP') }),
    ]);
    expect(
      result.sessions.map((session) => session.classification.role),
    ).toEqual(['MAIN', 'MAIN', 'NAP', 'NAP']);
    expect(result.days[0]).toMatchObject({
      mainAsleepSeconds: 8 * 3600,
      napAsleepSeconds: 45 * 60,
      totalAsleepSeconds: 8 * 3600 + 45 * 60,
    });
  });
  it('does not invent two main sleeps from 5h and 3h durations alone', () => {
    const result = run([source(date, 5, 10), source(date, 14, 17)]);
    expect(
      result.sessions.map((session) => session.classification.role),
    ).toEqual(['UNKNOWN', 'UNKNOWN']);
    expect(result.days[0].mainAsleepSeconds).toBe(0);
  });
  it('promotes independent 5h cold-start roots and enables history after 7 dates (H01)', () => {
    const result = run([...history(), source(date, 2, 4)]);
    expect(result.sessions[0].classification).toMatchObject({
      role: 'MAIN',
      reason: 'HISTORICAL_MIDPOINT',
      history: { enabled: true },
    });
    expect(result.sessions[0].classification.anchor.eligible).toBe(false);
  });
  it('displays 3h MAIN without promoting it to the 5h history pool (H02)', () => {
    const result = run([...history(14, 1, 4), source(date, 2, 4)]);
    expect(result.sessions[0].classification.history.enabled).toBe(false);
    expect(result.sessions[0].classification.role).not.toBe('MAIN');
    expect(run([source(date, 1, 4)]).sessions[0].classification).toMatchObject({
      role: 'MAIN',
      anchor: { eligible: false },
    });
  });
  it('does not count repeated reports or multiple devices as additional history dates (H03)', () => {
    const raw = source(shiftDate(date, -1));
    const mirrors = Array.from({ length: 8 }, (_, i) => ({
      ...raw,
      id: `mirror-${i}`,
      sourceNamespace: `mirror-${i}`,
      externalId: `mirror-${i}`,
    }));
    expect(
      run([...mirrors, source(date, 2, 4)]).sessions[0].classification.history
        .dates,
    ).toHaveLength(1);
  });
  it('revokes cold-start dominance after a comparable competing sleep arrives (H04)', () => {
    const night = source(date, 0, 5);
    expect(run([night]).sessions[0].classification.anchor.eligible).toBe(true);
    expect(
      run([night, source(date, 12, 15)]).sessions[0].classification.anchor
        .eligible,
    ).toBe(false);
  });
  it('accepts generic SLEEP plus an explicit nap as complementary evidence (C01)', () => {
    const generic = source(date, 13, 13.5);
    const explicit = source(date, 13, 13.5, {
      provider: 'GARMIN',
      sourceNamespace: 'garmin',
      metadata: role('NAP'),
    });
    expect(run([generic, explicit]).sessions).toHaveLength(1);
    expect(run([generic, explicit]).sessions[0].classification).toMatchObject({
      role: 'NAP',
      conflict: false,
    });
  });
  it.each(['MAIN', 'NON_NAP'])(
    'keeps %s plus NAP in UNKNOWN conflict while counting confirmed sleep (C02/C03)',
    (other) => {
      const result = run([
        source(date, 13, 13.5, { metadata: role(other) }),
        source(date, 13, 13.5, {
          sourceNamespace: 'another',
          metadata: role('NAP'),
        }),
      ]);
      expect(result.sessions[0].classification).toMatchObject({
        role: 'UNKNOWN',
        conflict: true,
        anchor: { eligible: false },
      });
      expect(result.days[0]).toMatchObject({
        totalAsleepSeconds: 1800,
        mainAsleepSeconds: 0,
        napAsleepSeconds: 0,
        unknownAsleepSeconds: 1800,
      });
    },
  );
  it('does not use a duration-derived native HealthKit NAP label as upstream evidence (F02)', () => {
    expect(
      sourceSleepRole(
        source(date, 13, 14, { provider: 'APPLE_HEALTH', sessionType: 'NAP' }),
      ),
    ).toBe('UNSPECIFIED');
  });
  it.each([
    [true, 'NAP'],
    [false, 'NON_NAP'],
    [null, 'UNSPECIFIED'],
    [undefined, 'UNSPECIFIED'],
  ])('preserves Suunto IsNap=%s semantics (F01)', (value, expected) => {
    expect(
      sourceSleepRole(
        source(date, 13, 14, {
          provider: 'MANUAL',
          metadata: role(
            value === true
              ? 'NAP'
              : value === false
                ? 'NON_NAP'
                : 'UNSPECIFIED',
          ),
        }),
      ),
    ).toBe(expected);
  });
  it('excludes NON_NAP from inference even when every nap threshold is satisfied (F04)', () => {
    expect(
      run([source(), source(date, 13, 13.5, { metadata: role('NON_NAP') })])
        .sessions[1].classification.role,
    ).toBe('UNKNOWN');
  });
  it('retains explicit naps shorter than 5min and longer than 3h', () => {
    expect(
      run([source(date, 12, 12.01, { metadata: role('NAP') })]).sessions[0]
        .classification.role,
    ).toBe('NAP');
    expect(
      run([source(date, 12, 16, { metadata: role('NAP') })]).sessions[0]
        .classification.role,
    ).toBe('NAP');
  });
  it('does not substitute elapsed time for actual sleep (B03)', () => {
    const result = run([source(date, 0, 8, { summary: { in_bed: 28800 } })]);
    expect(result.sessions[0]).toMatchObject({
      asleepSeconds: null,
      classification: { role: 'UNKNOWN' },
    });
    expect(result.days[0].unquantifiedSessionCount).toBe(1);
  });
  it('counts overlapping detailed and generic asleep segments once and subtracts awake overlap', () => {
    const raw = source(date, 0, 2, {
      summary: null,
      segments: [
        {
          startTime: instant(date, 0),
          endTime: instant(date, 2),
          segmentType: 'asleep',
        },
        {
          startTime: instant(date, 0.5),
          endTime: instant(date, 1),
          segmentType: 'deep',
        },
        {
          startTime: instant(date, 1),
          endTime: instant(date, 1.25),
          segmentType: 'awake',
        },
      ],
    });
    expect(actualSleepSeconds(raw)).toBe(6300);
  });
  it('uses one source for boundaries and actual sleep without a cross-device union (B01)', () => {
    const a = source(date, 0, 8, { metadata: { qualityRank: 2 } });
    const b = source(date, 0.25, 7.8, {
      provider: 'GARMIN',
      sourceNamespace: 'garmin',
      metadata: { qualityRank: 1 },
    });
    const result = run([a, b]);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({
      startTime: a.startTime.toISOString(),
      endTime: a.endTime.toISOString(),
      asleepSeconds: 28800,
    });
  });
  it('does not splice adjacent fragments from different sources (B02)', () => {
    const result = run([
      source(date, 0, 1, {
        metadata: { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' },
      }),
      source(date, 1.1, 2.1, {
        sourceNamespace: 'another',
        metadata: { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' },
      }),
    ]);
    expect(result.sessions).toHaveLength(2);
  });
  it('merges only bounded same-lineage fragments without counting unknown gaps as sleep (M01)', () => {
    const meta = { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' };
    const result = run([
      source(date, 0, 1, { metadata: meta }),
      source(date, 1.1, 2.1, { metadata: meta }),
    ]);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({
      asleepSeconds: 7200,
      elapsedSeconds: 7560,
      classification: { anchor: { eligible: false } },
    });
  });
  it('rejects chain merging when the unknown/awake fraction exceeds 20% (M02)', () => {
    const meta = { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' };
    expect(
      normalizeSleepSources([
        source(date, 0, 1 / 3, { metadata: meta }),
        source(date, 0.75, 1.083333333, { metadata: meta }),
      ]),
    ).toHaveLength(2);
  });
  it('limits unidentified merging to at most three fragments (M03)', () => {
    const meta = { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' };
    const raw = Array.from({ length: 4 }, (_, i) =>
      source(date, i * 1.05, i * 1.05 + 1, { metadata: meta }),
    );
    expect(normalizeSleepSources(raw)).toHaveLength(2);
  });
  it('enforces a 90min historical main minimum and keeps brief window sleep unknown (S01)', () => {
    expect(
      run([...history(), source(date, 3, 3.25)]).sessions[0].classification
        .role,
    ).toBe('UNKNOWN');
  });
  it('groups two historical main segments without including the 90min gap (S02)', () => {
    const result = run([
      ...history(),
      source(date, 0.5, 2),
      source(date, 3.5, 6),
    ]);
    expect(result.sessions.map((s) => s.classification.role)).toEqual([
      'MAIN',
      'MAIN',
    ]);
    expect(result.sessions[0].classification.groupId).toBe(
      result.sessions[1].classification.groupId,
    );
    expect(result.days[0].mainAsleepSeconds).toBe(4 * 3600);
  });
  it('can group a compatible explicit MAIN with an inferred main without changing its provenance', () => {
    const result = run([
      ...history(),
      source(date, 0.5, 2, { metadata: role('MAIN') }),
      source(date, 3.5, 6),
    ]);
    expect(result.sessions[0].classification.groupId).toBe(
      result.sessions[1].classification.groupId,
    );
    expect(result.sessions[0].classification.reason).toBe('UPSTREAM_ROLE');
    expect(result.days[0].mainAsleepSeconds).toBe(14400);
  });
  it('does not infer a cold-start MAIN for one 2h sleep or two equally long sleeps (S03)', () => {
    expect(run([source(date, 0, 2)]).sessions[0].classification.role).toBe(
      'UNKNOWN',
    );
    expect(
      run([source(date, 0, 4), source(date, 12, 16)]).sessions.every(
        (s) => s.classification.role === 'UNKNOWN',
      ),
    ).toBe(true);
  });
  it.each([
    [7, 7, true],
    [6, 8, true],
    [8, 6, false],
  ])(
    'cuts old %i/new %i roots before IQR; does not recut each new date (T05–T07)',
    (oldCount, newCount, enabled) => {
      const raw = Array.from({ length: 14 }, (_, i) =>
        source(
          shiftDate(date, -14 + i),
          i < oldCount ? 0 : 8,
          i < oldCount ? 6 : 14,
        ),
      );
      const result = run([...raw, source(date, 10, 12)]).sessions[0]
        .classification;
      expect(result.history.enabled).toBe(enabled);
      expect(result.history.dates).toHaveLength(newCount);
      expect(result.history.cutDate).toBe(shiftDate(date, -newCount));
    },
  );
  it('disables historical matching after a 2h timezone offset change (T01)', () => {
    const current = source(date, 2, 4, {
      timezone: null,
      endOffsetSeconds: 7200,
    });
    expect(
      run([...history(), current]).sessions[0].classification.history,
    ).toMatchObject({ enabled: false, reason: 'CURRENT_OFFSET_CHANGED' });
  });
  it('does not automatically disable history for a 1h seasonal offset (T02)', () => {
    expect(
      run([
        ...history(),
        source(date, 2, 4, { timezone: null, endOffsetSeconds: 3600 }),
      ]).sessions[0].classification.history.enabled,
    ).toBe(true);
  });
  it('handles midnight and even-sample median arcs without arithmetic-mean drift (T03/T04)', () => {
    expect(circularMedian([23.5, 0.5])).toBe(0);
    expect(circularMedian([3, 3, 3, 3, 4, 4, 4, 4])).toBe(3.5);
    expect(circularMedian([0, 12])).toBeNull();
  });
  it('accepts long-gap inference for sleep-only sources but keeps the gap unknown (W01)', () => {
    const result = run([source(), source(date, 13, 13.5)]);
    expect(result.sessions[1].classification).toMatchObject({
      role: 'NAP',
      separation: 'LONG_GAP_INFERRED',
    });
    expect(result.days[0].totalAsleepSeconds).toBe(6.5 * 3600);
  });
  it('requires observed or activity evidence for gaps between 60min and 4h (W02)', () => {
    const raw = [source(), source(date, 7, 7.5)];
    expect(run(raw).sessions[1].classification.role).toBe('UNKNOWN');
    expect(
      run(raw, [
        {
          start: instant(date, 6.25).getTime(),
          end: instant(date, 6.5).getTime(),
          kind: 'ACTIVITY',
        },
      ]).sessions[1].classification,
    ).toMatchObject({ role: 'NAP', separation: 'ACTIVITY_SUPPORTED' });
  });
  it('does not treat heart rate or wearing as wake proof (W03)', () => {
    expect(
      run([
        source(),
        source(date, 7, 7.5, { metadata: { wearing: true, heartRate: 70 } }),
      ]).sessions[1].classification.role,
    ).toBe('UNKNOWN');
  });
  it('rejects a 35min sleep partly inside the habitual window even with its midpoint outside (N03)', () => {
    const past = history(7, -1, 7);
    const raw = [
      ...past,
      source(date, -1, 6),
      source(date, 6 + 50 / 60, 7 + 25 / 60),
    ];
    expect(run(raw).sessions[1].classification).toMatchObject({
      role: 'UNKNOWN',
      reason: 'OVERLAPS_HABITUAL_WINDOW',
    });
  });
  it('permits a cross-date main reference within 24h (N04)', () => {
    const raw = [
      source(shiftDate(date, -1), 16, 22),
      source(date, -0.25, 0.25),
    ];
    const proof = [
      {
        start: instant(date, -1).getTime(),
        end: instant(date, -0.5).getTime(),
        kind: 'AWAKE' as const,
      },
    ];
    expect(run(raw, proof).sessions[0].classification.role).toBe('NAP');
  });
  it('does not use a main reference more than 24h away (N05)', () => {
    expect(
      run([source(shiftDate(date, -2)), source(date, 13, 13.5)]).sessions[0]
        .classification.reason,
    ).toBe('NO_MAIN_REFERENCE_WITHIN_24H');
  });
  it('allows multiple independent naps in a day (N02)', () => {
    const raw = [source(), source(date, 12, 12.5), source(date, 17, 17.5)];
    expect(run(raw).sessions.map((s) => s.classification.role)).toEqual([
      'MAIN',
      'NAP',
      'NAP',
    ]);
  });
  it('honors revision-scoped user corrections and invalidates them after evidence changes', () => {
    const raw = source(date, 13, 13.5, { metadata: role('NAP') });
    raw.metadata = {
      ...role('NAP'),
      userSleepRole: { role: 'MAIN', revision: sleepSourceRevision(raw) },
    };
    expect(run([raw]).sessions[0].classification).toMatchObject({
      role: 'MAIN',
      reason: 'USER_CORRECTION',
    });
    raw.summary = { asleepSeconds: 1200 };
    expect(run([raw]).sessions[0].classification).toMatchObject({
      role: 'NAP',
      reason: 'UPSTREAM_ROLE',
    });
  });
  it('does not turn numeric disagreement into a confirmed total or history anchor', () => {
    const result = run([
      source(date, 0, 8),
      source(date, 0, 8, {
        sourceNamespace: 'other',
        summary: { asleepSeconds: 18000 },
      }),
    ]);
    expect(result.sessions[0].confirmedAsleepSeconds).toBeNull();
    expect(result.sessions[0].classification.anchor.eligible).toBe(false);
    expect(result.days[0].unquantifiedSessionCount).toBe(1);
  });
  it('does not identify a contained short nap as the same episode as an overnight report', () => {
    const result = run([
      source(date, 0, 8),
      source(date, 3, 3.5, { sourceNamespace: 'other', metadata: role('NAP') }),
    ]);
    expect(result.sessions).toHaveLength(2);
    expect(result.days[0].totalAsleepSeconds).toBe(0);
    expect(result.days[0].unquantifiedSessionCount).toBe(2);
  });
  it('does not invent a zero-sleep day when no facts exist', () => {
    expect(run([])).toMatchObject({ sessions: [], days: [] });
  });
  it.each(['top-level', 'nested'])(
    'excludes impossible %s actual sleep before source ranking or role resolution',
    (kind) => {
      const valid = source();
      const invalid = source(date, 0, 6, {
        sourceNamespace: 'bad-device',
        summary:
          kind === 'nested'
            ? { metrics: { asleepSeconds: 25200 } }
            : { asleepSeconds: 25200 },
        metadata: { ...role('NAP'), qualityRank: 100 },
      });
      const result = run([valid, invalid]);
      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0]).toMatchObject({
        asleepSeconds: 21600,
        classification: { role: 'MAIN', selectedSourceId: valid.id },
      });
    },
  );
  it('preserves a composed same-lineage basis when another source reports the whole episode', () => {
    const metadata = {
      sleepIdentity: 'FRAGMENT',
      measurementLineage: 'watch',
      qualityRank: 10,
    };
    const first = source(date, 0, 4, { metadata });
    const second = source(date, 4, 8, { metadata });
    const other = source(date, 0, 8, {
      sourceNamespace: 'other',
      metadata: { qualityRank: 1 },
    });
    expect(run([first, second, other]).sessions[0]).toMatchObject({
      elapsedSeconds: 28800,
      asleepSeconds: 28800,
      confirmedAsleepSeconds: 28800,
      classification: {
        selectedSourceId: first.id,
        selectedSourceRevision: sleepSourceRevision(first),
      },
    });
  });
  it('keeps correction revisions stable across DB segment regeneration and transport-only changes', () => {
    const raw = source(date, 0, 6, {
      segments: [
        {
          startTime: instant(date, 0),
          endTime: instant(date, 6),
          segmentType: 'asleep',
        },
      ],
    });
    const revision = sleepSourceRevision(raw);
    Object.assign(raw.segments[0], {
      id: 'regenerated-segment',
      position: 9,
      sessionId: 'storage-only',
    });
    raw.sourceUpdatedAt = new Date('2026-12-03T07:00Z');
    raw.snapshotId = 'reimported-snapshot';
    raw.metadata = {
      ...(raw.metadata as Record<string, unknown>),
      sourceObjectId: 'another-delivery',
    };
    expect(sleepSourceRevision(raw)).toBe(revision);
  });
  it('does not restrict a located main reference by the historical timezone-change threshold', () => {
    const nap = source(date, 13, 13.5, {
      timezone: null,
      endOffsetSeconds: 7200,
    });
    expect(run([source(), nap]).sessions[1].classification.role).toBe('NAP');
  });
  it('records changed main-reference evidence in the dependent nap input revision (R03)', () => {
    const main = source();
    const nap = source(date, 13, 13.5);
    const first = run([main, nap]).sessions[1].classification;
    main.summary = { asleepSeconds: 21000 };
    const second = run([main, nap]).sessions[1].classification;
    expect(second.role).toBe('NAP');
    expect(second.referenceRevisions[0].revision).not.toBe(
      first.referenceRevisions[0].revision,
    );
    expect(second.inputRevision).not.toBe(first.inputRevision);
  });
  it('re-evaluates raw evidence in a bounded 14-day window without derived-label feedback (R01/R02)', () => {
    const raw = [...history(), source(date, 2, 4)];
    const first = run(raw);
    const result = run([
      ...raw.filter((s) => s.startTime >= instant(shiftDate(date, -6), 0)),
      source(shiftDate(date, -30)),
    ]);
    expect(first.sessions[0].classification.role).toBe('MAIN');
    expect(result.sessions[0].classification.history.enabled).toBe(false);
  });
  it('does not use AWAKE from a rejected source as nap separation evidence', () => {
    const invalid = source(date, 6, 7, {
      summary: { asleepSeconds: 7200 },
      segments: [
        {
          startTime: instant(date, 6.25),
          endTime: instant(date, 6.5),
          segmentType: 'awake',
        },
      ],
    });
    const result = run([source(), source(date, 7, 7.5), invalid]);
    expect(result.sessions).toHaveLength(2);
    expect(result.sessions[1].classification).toMatchObject({
      role: 'UNKNOWN',
      reason: 'INSUFFICIENT_SEPARATION_EVIDENCE',
    });
  });
  it.each(['adoption', 'quality', 'priority'])(
    'keeps a legitimately selected whole observation despite cross-source differences (%s, B01)',
    (selection) => {
      const a = source(date, -1, 7, {
        summary: { asleepSeconds: 7.5 * 3600 },
        metadata: { qualityRank: selection === 'quality' ? 2 : 0 },
      });
      if (selection === 'adoption')
        a.canonicalSession = { selectedSourceId: a.id };
      const b = source(date, -0.75, 6 + 50 / 60, {
        provider: selection === 'priority' ? 'GARMIN' : 'MANUAL',
        sourceNamespace: 'other-device',
        summary: { asleepSeconds: 7.1 * 3600 },
      });
      const nap = source(date, 12, 12.5);
      const normalized = normalizeSleepSources([a, b]);
      expect(normalized[0]).toMatchObject({
        selected: a,
        confirmedAsleep: 27000,
        anchorSafe: true,
      });
      const result = run([a, b, nap]);
      expect(result.sessions[0]).toMatchObject({
        startTime: a.startTime.toISOString(),
        endTime: a.endTime.toISOString(),
        confirmedAsleepSeconds: 27000,
        classification: { anchor: { eligible: true }, selectedSourceId: a.id },
      });
      expect(result.days[0].totalAsleepSeconds).toBe(28800);
      expect(result.sessions[1].classification).toMatchObject({
        role: 'NAP',
        referenceIds: [normalized[0].id],
      });
    },
  );
  it('recognizes a 12-hour shift across the circular delta discontinuity', () => {
    const raw = Array.from({ length: 14 }, (_, i) => {
      const mid = i < 7 ? 3 : i % 2 ? 15 + 5 / 60 : 15 - 5 / 60;
      return source(shiftDate(date, -14 + i), mid - 3, mid + 3);
    });
    expect(
      run([...raw, source(date, 14, 16)]).sessions[0].classification.history,
    ).toMatchObject({
      enabled: true,
      cutDate: shiftDate(date, -7),
      dates: expect.arrayContaining([shiftDate(date, -7)]),
    });
  });
  it('ignores unfinished competitors and nap neighbours', () => {
    const raw = [source(), source(date, 12, 12.5), source(date, 12.75, 21)];
    const result = classifySleep({
      sources: raw,
      from: date,
      to: date,
      asOf: instant(date, 13),
    });
    expect(result.sessions.map((s) => s.classification.role)).toEqual([
      'MAIN',
      'NAP',
      'UNKNOWN',
    ]);
  });
  it.each(['ACTIVITY', 'AWAKE'] as const)(
    'accepts positive gap overlap from %s evidence instead of requiring full containment',
    (kind) => {
      const result = run(
        [source(), source(date, 7, 7.5)],
        [
          {
            start: instant(date, 5.9).getTime(),
            end: instant(date, 6.1).getTime(),
            kind,
          },
        ],
      );
      expect(result.sessions[1].classification).toMatchObject({
        role: 'NAP',
        separation: kind === 'AWAKE' ? 'OBSERVED_AWAKE' : 'ACTIVITY_SUPPORTED',
      });
    },
  );
  it('uses the last fragment offset and end as a single local wake-date basis', () => {
    const metadata = { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' };
    const result = normalizeSleepSources([
      source(date, 20, 21, { timezone: null, endOffsetSeconds: 0, metadata }),
      source(date, 21.1, 22.1, {
        timezone: null,
        endOffsetSeconds: 7200,
        metadata,
      }),
    ])[0];
    expect(result.selected.endOffsetSeconds).toBe(7200);
    expect(result.timing.date).toBe(shiftDate(date, 1));
  });
  it('sorts equal-start fragments by end before stable ID', () => {
    const metadata = { sleepIdentity: 'FRAGMENT', measurementLineage: 'watch' };
    const result = normalizeSleepSources([
      source(date, 0, 1, { id: 'z-short', metadata }),
      source(date, 0, 2, { id: 'a-long', metadata }),
      source(date, 2.1, 3.1, { id: 'next', metadata }),
    ]);
    expect(result.find((e) => e.id === 'a-long')?.end).toBe(
      instant(date, 3.1).getTime(),
    );
  });
  it('retains the unverified NON_NAP contract restriction without promoting it to explicit MAIN', () => {
    const result = run([
      source(date, 12, 12.5, {
        metadata: {
          sleepRoleEvidence: {
            role: 'NON_NAP',
            origin: 'UPSTREAM',
            contract: 'unverified-false',
            contractVerified: false,
          },
        },
      }),
    ]);
    expect(result.sessions[0].classification).toMatchObject({
      role: 'UNKNOWN',
      limitations: expect.arrayContaining(['SOURCE_ROLE_CONTRACT_UNVERIFIED']),
    });
  });
  it('does not let a future-ended overlapping report unconfirm or double-count completed sleep', () => {
    const result = classifySleep({
      sources: [
        source(date, 0, 6),
        source(date, 5, 15, { sourceNamespace: 'ongoing' }),
      ],
      from: date,
      to: date,
      asOf: instant(date, 13),
    });
    expect(result.sessions[0]).toMatchObject({
      confirmedAsleepSeconds: 21600,
      classification: { role: 'MAIN' },
    });
    expect(result.sessions[1]).toMatchObject({
      confirmedAsleepSeconds: null,
      classification: { reason: 'IN_PROGRESS' },
    });
    expect(result.days[0].totalAsleepSeconds).toBe(21600);
  });
  it('does not accept wake evidence that only touches a separation boundary', () => {
    const result = run(
      [source(), source(date, 7, 7.5)],
      [
        {
          start: instant(date, 5.9).getTime(),
          end: instant(date, 6).getTime(),
          kind: 'AWAKE',
        },
        {
          start: instant(date, 7).getTime(),
          end: instant(date, 7.1).getTime(),
          kind: 'ACTIVITY',
        },
      ],
    );
    expect(result.sessions[1].classification.role).toBe('UNKNOWN');
  });
  it('ignores an unfinished explicit nap while grouping completed historical main segments', () => {
    const result = classifySleep({
      sources: [
        ...history(),
        source(date, 0.5, 2),
        source(date, 3.5, 6),
        source(date, 2.5, 8, { metadata: role('NAP') }),
      ],
      from: date,
      to: date,
      asOf: instant(date, 7),
    });
    expect(
      result.sessions.filter(
        (r) => r.classification.reason === 'HISTORICAL_SPLIT_MAIN',
      ),
    ).toHaveLength(2);
    expect(result.days[0].mainAsleepSeconds).toBe(14400);
  });
  it('does not let a higher-ranked unfinished source replace a completed cross-source basis', () => {
    const completed = source(date, 0, 6);
    const pending = source(date, 0, 8, {
      sourceNamespace: 'pending',
      metadata: { qualityRank: 100 },
    });
    const result = classifySleep({
      sources: [completed, pending, source(date, 7, 7.25)],
      from: date,
      to: date,
      asOf: instant(date, 7.5),
      wakeEvidence: [
        {
          start: instant(date, 6).getTime(),
          end: instant(date, 6.5).getTime(),
          kind: 'ACTIVITY',
        },
      ],
    });
    expect(
      result.sessions.find((r) => r.id === completed.id)?.classification,
    ).toMatchObject({ role: 'MAIN', anchor: { eligible: true } });
    expect(
      result.sessions.find(
        (r) => r.startTime === instant(date, 7).toISOString(),
      )?.classification.role,
    ).toBe('NAP');
    expect(result.days[0].totalAsleepSeconds).toBe(22500);
  });
  it.each([
    ['after the nap', 15, 16, 'NAP'],
    ['before the main sleep ends', 5, 6, 'NAP'],
    ['touching the gap start', 6, 7, 'NAP'],
    ['touching the gap end', 13, 14, 'NAP'],
    ['inside the gap', 9, 10, 'UNKNOWN'],
    ['overlapping the gap start', 6.9, 7.1, 'UNKNOWN'],
    ['daily coverage', 0, 24, 'UNKNOWN'],
    ['point before the gap', 6, 6, 'NAP'],
    ['point inside the gap', 10, 10, 'UNKNOWN'],
    ['point at the gap end', 13, 13, 'NAP'],
  ] as const)(
    'scopes long-gap coverage to the separating interval: %s',
    (_label, start, end, expectedRole) => {
      const main = source(date, 0, 7);
      const nap = source(date, 13, 13 + 25 / 60);
      const result = classifySleep({
        sources: [main, nap],
        from: date,
        to: date,
        asOf: instant(date, 20),
        daytimeCoverage: [
          {
            start: instant(date, start).getTime(),
            end: instant(date, end).getTime(),
            provider: nap.provider,
          },
        ],
      });
      const classification = result.sessions.find(
        (r) => r.id === nap.id,
      )!.classification;
      expect(classification.role).toBe(expectedRole);
      expect(classification.separation).toBe(
        expectedRole === 'NAP' ? 'LONG_GAP_INFERRED' : undefined,
      );
    },
  );
  it.each(['role-conflict', 'unquantified', 'quality-limited'] as const)(
    'retains an ended %s sleep as the nearest nap neighbour',
    (kind) => {
      const nap = source(date, 12, 12.5);
      const neighbour = source(date, 12 + 50 / 60, 13 + 20 / 60, {
        sourceNamespace: 'nearby-device-a',
        metadata:
          kind === 'role-conflict'
            ? role('MAIN')
            : kind === 'quality-limited'
              ? { severeMissing: true }
              : {},
      });
      const other = source(date, 12 + 50 / 60, 13 + 20 / 60, {
        sourceNamespace: 'nearby-device-b',
        metadata: kind === 'role-conflict' ? role('NAP') : {},
        summary: { asleepSeconds: kind === 'unquantified' ? 900 : 1800 },
      });
      const result = run([
        source(),
        nap,
        neighbour,
        ...(kind === 'quality-limited' ? [] : [other]),
      ]);
      const nearby = result.sessions.find(
        (r) => r.startTime === neighbour.startTime.toISOString(),
      )!;
      if (kind === 'role-conflict')
        expect(nearby.classification.conflict).toBe(true);
      if (kind === 'unquantified')
        expect(nearby.confirmedAsleepSeconds).toBeNull();
      expect(
        result.sessions.find((r) => r.id === nap.id)!.classification,
      ).toMatchObject({
        role: 'UNKNOWN',
        reason: 'INSUFFICIENT_SEPARATION_EVIDENCE',
      });
    },
  );
});
