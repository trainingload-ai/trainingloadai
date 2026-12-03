import { describe, expect, it } from "vitest";
import {
  buildHealthCardPeriod,
  buildHealthOverviewCards,
  buildSleepTrendPoints,
  calculateHealthBaseline,
  getHealthBaselineStatus,
  getHealthHrvReference,
  getHealthHrvValueStatus,
  getComparableHealthIntraday,
  getSleepTimelineRow,
  getSleepTimelineConnections,
  buildSleepTimelineLayout,
  buildSleepOverviewTimeline,
  groupSleepTimelineEpisodes,
  buildSleepClockLayout,
  formatHealthHrvLabel,
  type HealthChartPoint,
} from "./health-overview-model";

describe("sleep stacked chart trend", () => {
  it("puts independent episodes in one timeline with a marked gap and real endpoints", () => {
    const episodes = groupSleepTimelineEpisodes({
      key: "sleep",
      granularity: "intraday",
      currentDate: "2026-12-03",
      previousDate: "2026-12-02",
      previous: [],
      current: [
        {
          sessionId: "morning",
          time: "2026-12-03T05:00Z",
          endTime: "2026-12-03T10:00Z",
          stage: "core",
          value: 18000,
        },
        {
          sessionId: "afternoon",
          time: "2026-12-03T14:00Z",
          endTime: "2026-12-03T17:00Z",
          stage: "core",
          value: 10800,
        },
      ],
    });
    const layout = buildSleepOverviewTimeline(episodes);
    expect(layout.windows).toHaveLength(2);
    expect(layout.gaps).toHaveLength(1);
    expect(layout.gaps[0]).toMatchObject({
      from: Date.parse("2026-12-03T10:00Z"),
      to: Date.parse("2026-12-03T14:00Z"),
    });
    expect(layout.windows[0].width / layout.windows[1].width).toBeCloseTo(
      5 / 3,
    );
    expect(layout.spine.match(/M /g)).toHaveLength(2);
    expect(layout.segments[1].x).toBeGreaterThan(
      layout.segments[0].x + layout.segments[0].width,
    );
    expect(layout.segments[1].point.time).toBe("2026-12-03T14:00Z");
  });
  it("falls back from a local clock across a daylight-saving transition", () => {
    const start = Date.parse("2026-11-01T04:00:00Z"),
      end = Date.parse("2026-11-01T12:00:00Z");
    expect(
      buildSleepClockLayout({
        id: "dst",
        start,
        end,
        timezone: "America/New_York",
        asleepSeconds: 28800,
        points: [
          {
            time: new Date(start).toISOString(),
            endTime: new Date(end).toISOString(),
            stage: "core",
            value: 28800,
          },
        ],
      }),
    ).toBeNull();
  });
  it("keeps a night and nap on independent axes with their own session bounds", () => {
    const episodes = groupSleepTimelineEpisodes({
      key: "sleep",
      granularity: "intraday",
      currentDate: "2026-12-03",
      previousDate: "2026-12-02",
      previous: [],
      current: [
        {
          sessionId: "nap",
          time: "2026-12-03T04:20:00Z",
          endTime: "2026-12-03T04:45:00Z",
          value: 1500,
          stage: "core",
        },
        {
          sessionId: "night",
          time: "2026-12-02T14:20:00Z",
          endTime: "2026-12-02T22:35:00Z",
          value: 29700,
          stage: "core",
        },
      ],
    });
    expect(episodes).toHaveLength(2);
    expect(new Date(episodes[0].end).toISOString()).toBe(
      "2026-12-02T22:35:00.000Z",
    );
    expect(
      buildSleepTimelineLayout(episodes[0].points, episodes[0]).segments[0]
        .width,
    ).toBe(1000);
    expect(new Date(episodes[1].start).toISOString()).toBe(
      "2026-12-03T04:20:00.000Z",
    );
  });
  it("separates disconnected legacy observations without inventing roles", () => {
    const episodes = groupSleepTimelineEpisodes({
      key: "sleep",
      granularity: "intraday",
      currentDate: "2026-12-03",
      previousDate: "2026-12-02",
      previous: [],
      current: [
        {
          time: "2026-12-03T00:00Z",
          endTime: "2026-12-03T01:00Z",
          value: 3600,
        },
        {
          time: "2026-12-03T05:00Z",
          endTime: "2026-12-03T05:20Z",
          value: 1200,
        },
      ],
    });
    expect(episodes).toHaveLength(2);
    expect(episodes[1].classification).toBeUndefined();
  });
  it("uses a 12-hour local clock with overnight angles and actual stage durations", () => {
    const start = Date.parse("2026-12-02T15:00Z"),
      end = start + 2 * 3_600_000;
    const episode = {
      id: "night",
      start,
      end,
      timezone: "Asia/Shanghai",
      asleepSeconds: 7200,
      points: [
        {
          time: new Date(start).toISOString(),
          endTime: new Date(end).toISOString(),
          value: 7200,
          stage: "deep",
        },
      ],
    };
    const clock = buildSleepClockLayout(episode)!;
    expect(clock.segments[0].from).toBe(330);
    expect(clock.segments[0].to).toBe(390);
    expect(clock.polar(0, 100)).toEqual({ x: 120, y: 20 });
    expect(
      buildSleepClockLayout({ ...episode, end: start + 12 * 3_600_000 }),
    ).toBeNull();
  });
  it("lays out exact-duration bands and one stepped spine per continuous sleep run", () => {
    const layout = buildSleepTimelineLayout([
      {
        time: "2026-12-03T00:00Z",
        endTime: "2026-12-03T01:00Z",
        value: 3600,
        stage: "core",
        sessionId: "main",
      },
      {
        time: "2026-12-03T01:00Z",
        endTime: "2026-12-03T02:00Z",
        value: 3600,
        stage: "deep",
        sessionId: "main",
      },
      {
        time: "2026-12-03T04:00Z",
        endTime: "2026-12-03T05:00Z",
        value: 3600,
        stage: "rem",
        sessionId: "nap",
      },
    ]);
    expect(layout.rowCount).toBe(4);
    expect(layout.segments[0].width).toBe(200);
    expect(layout.segments[1].x).toBe(200);
    expect(layout.segments[2].x).toBe(800);
    expect(layout.spine).toBe("M 0 62.5 H 200 V 87.5 H 400 M 800 37.5 H 1000");
    expect(layout.segments[1].top).toBe(75);
  });
  it("connects only contiguous observed stages within the same sleep episode", () => {
    const point = (
      time: string,
      endTime: string,
      stage: string,
      sessionId = "night",
    ) => ({
      time,
      endTime,
      stage,
      sessionId,
      provider: "MANUAL",
      value: 1800,
      summaryOnly: false,
    });
    const connections = getSleepTimelineConnections([
      point("2026-12-02T21:00Z", "2026-12-02T22:00Z", "core"),
      point("2026-12-02T22:00Z", "2026-12-02T23:00Z", "deep"),
      point("2026-12-02T23:10Z", "2026-12-02T23:40Z", "rem"),
      point("2026-12-02T23:40Z", "2026-12-03T00:00Z", "awake", "nap"),
      point("2026-12-03T00:00Z", "2026-12-03T00:20Z", "unknown", "nap"),
      point("2026-12-03T00:20Z", "2026-12-03T01:00Z", "core", "nap"),
    ]);
    expect(connections).toEqual([
      { time: "2026-12-02T22:00Z", from: 2, to: 3, stage: "deep" },
    ]);
  });
  it("preserves reported time in bed when actual sleep remains unquantified", () => {
    const cards = buildHealthOverviewCards([
      {
        date: "2026-12-03",
        timezone: "UTC",
        metrics: [
          {
            type: "SLEEP_IN_BED_SECONDS",
            value: 28800,
            provider: "MANUAL",
            unit: "s",
          },
        ],
        sleepSummary: {
          date: "2026-12-03",
          totalAsleepSeconds: 0,
          mainAsleepSeconds: 0,
          napAsleepSeconds: 0,
          unknownAsleepSeconds: 0,
          unquantifiedSessionCount: 1,
          conflictCount: 0,
        },
      },
    ]);
    expect(cards.find((card) => card.key === "sleep")).toMatchObject({
      latestValue: 28800,
      sleepValueKind: "timeInBed",
    });
  });
  it("calculates stage averages separately and does not invent missing stage measurements", () => {
    const source: HealthChartPoint[] = [
      { date: "2026-12-01", value: 21600, core: 10800, deep: 3600, rem: 7200 },
      { date: "2026-12-02", value: 25200, core: 10800, deep: 7200, rem: 7200 },
      { date: "2026-12-03", value: 28800, core: 14400, deep: 7200, rem: 7200 },
    ];
    expect(buildSleepTrendPoints(source).at(-1)).toMatchObject({
      rollingAverage: 25200,
      averageCore: 12000,
      averageDeep: 6000,
      averageRem: 7200,
    });
    delete source[1].deep;
    expect(buildSleepTrendPoints(source).at(-1)?.averageDeep).toBeUndefined();
  });
  it("uses preceding calendar days outside the visible range for a 3-day rolling mean", () => {
    const history = points([6, 8, 10, 6, 8]).map((point) => ({
      ...point,
      value: point.value! * 3600,
    }));
    const trend = buildSleepTrendPoints(history.slice(2), history);
    expect(trend.map((point) => point.rollingAverage)).toEqual([
      8 * 3600,
      8 * 3600,
      8 * 3600,
    ]);
  });
  it("leaves gaps unplotted and excludes different sleep measurement kinds or providers", () => {
    const history: HealthChartPoint[] = [
      {
        date: "2026-12-01",
        value: 6 * 3600,
        provider: "GARMIN",
        sleepValueKind: "timeAsleep",
      },
      { date: "2026-12-02" },
      {
        date: "2026-12-03",
        value: 8 * 3600,
        provider: "GARMIN",
        sleepValueKind: "timeAsleep",
      },
      {
        date: "2026-12-04",
        value: 10 * 3600,
        provider: "GARMIN",
        sleepValueKind: "timeInBed",
      },
    ];
    const trend = buildSleepTrendPoints(history);
    expect(trend[1].rollingAverage).toBeUndefined();
    expect(trend[2]).toMatchObject({
      rollingAverage: 7 * 3600,
      averageSampleCount: 2,
    });
    expect(trend[3]).toMatchObject({
      rollingAverage: 10 * 3600,
      averageSampleCount: 1,
    });
  });
});

function points(values: number[]): HealthChartPoint[] {
  return values.map((value, index) => ({
    date: `2026-10-${String(index + 1).padStart(2, "0")}`,
    value,
  }));
}

describe("health overview baseline", () => {
  it("builds a typical range from the middle 60 percent of history", () => {
    const baseline = calculateHealthBaseline(
      points([40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60]),
    );

    expect(baseline).toEqual({
      lower: 44,
      upper: 56,
      center: 50,
      sampleSize: 11,
    });
  });

  it("requires enough history and ignores missing readings", () => {
    const sparse = points([40, 42, 44, 46, 48, 50]);
    sparse.push({ date: "2026-10-07" });

    expect(calculateHealthBaseline(sparse)).toBeNull();
  });

  it("classifies values against the baseline without implying good or bad", () => {
    const baseline = { lower: 45, upper: 55, center: 50, sampleSize: 21 };

    expect(getHealthBaselineStatus(44, baseline)).toBe("below");
    expect(getHealthBaselineStatus(50, baseline)).toBe("within");
    expect(getHealthBaselineStatus(56, baseline)).toBe("above");
  });
});

describe("health overview ranges", () => {
  const readings = new Map([
    [13, 52],
    [15, 60],
    [17, 64],
  ]);
  const days = Array.from({ length: 9 }, (_, index) => {
    const date = `2026-11-${10 + index}`;
    const value = readings.get(10 + index);
    return {
      date,
      timezone: null,
      metrics:
        value == null
          ? []
          : [{ type: "HRV_RMSSD_MS", value, provider: "GARMIN", unit: "ms" }],
    };
  });
  const [card] = buildHealthOverviewCards(days);

  it("shows the latest reading when today has no data", () => {
    const period = buildHealthCardPeriod(
      card,
      "latest",
      undefined,
      "2026-11-18",
    );
    expect(period.currentPoints).toEqual([{ date: "2026-11-17", value: 64 }]);
    expect(period.currentAggregate).toBe(64);
    expect(period.previousAggregate).toBeUndefined();
  });

  it("ends the three-day trend on the latest recorded day and preserves gaps", () => {
    const period = buildHealthCardPeriod(card, "3", undefined, "2026-11-18");
    expect(
      period.currentPoints.map(({ date, value }) => [date, value]),
    ).toEqual([
      ["2026-11-15", 60],
      ["2026-11-16", undefined],
      ["2026-11-17", 64],
    ]);
    expect(period.currentAggregate).toBe(62);
    expect(period.previousAggregate).toBe(52);
  });

  it("keeps a reading three days old and omits older ones from the short ranges", () => {
    const latestDate = "2026-11-15";
    const older = { ...card, latestDate, points: card.points.slice(0, 6) };
    expect(
      buildHealthCardPeriod(older, "latest", undefined, "2026-11-18")
        .currentAggregate,
    ).toBe(60);
    expect(
      buildHealthCardPeriod(older, "3", undefined, "2026-11-18")
        .currentAggregate,
    ).toBe(56);
    expect(
      buildHealthCardPeriod(older, "latest", undefined, "2026-11-19")
        .currentAggregate,
    ).toBeUndefined();
    expect(
      buildHealthCardPeriod(older, "3", undefined, "2026-11-19")
        .currentAggregate,
    ).toBeUndefined();
  });

  it("ends the seven-day trend on the reference date", () => {
    const period = buildHealthCardPeriod(card, "7", undefined, "2026-11-18");
    expect(period.currentPoints[0]?.date).toBe("2026-11-12");
    expect(period.currentPoints.at(-1)).toEqual({
      date: "2026-11-18",
      value: undefined,
    });
  });
});

function metric(type: string, value: number, provider = "GARMIN", unit = "ms") {
  return { type, value, provider, unit };
}

function day(date: string, ...metrics: ReturnType<typeof metric>[]) {
  return { date, timezone: null, metrics };
}

describe("shared recovery overview", () => {
  it("uses the new watch automatically and excludes the old watch from its trend", () => {
    const garminDays = [
      day("2026-11-15", metric("HRV_RMSSD_MS", 55)),
      day("2026-11-16", metric("HRV_RMSSD_MS", 50)),
      day("2026-11-17", metric("HRV_RMSSD_MS", 51)),
    ];
    const [garmin] = buildHealthOverviewCards(garminDays);
    expect(formatHealthHrvLabel(garmin)).toBe("RMSSD · Garmin");
    expect(buildHealthCardPeriod(garmin, "latest").previousAggregate).toBe(50);

    const firstAppleDay = day(
      "2026-11-18",
      metric("HRV_SDNN_MS", 35, "APPLE_HEALTH"),
    );
    const [firstApple] = buildHealthOverviewCards([
      ...garminDays,
      firstAppleDay,
    ]);
    expect(formatHealthHrvLabel(firstApple)).toBe("SDNN · Apple Health");
    expect(
      buildHealthCardPeriod(firstApple, "latest").previousAggregate,
    ).toBeUndefined();

    const [apple] = buildHealthOverviewCards([
      ...garminDays,
      firstAppleDay,
      day("2026-11-19", metric("HRV_SDNN_MS", 39, "APPLE_HEALTH")),
    ]);
    expect(apple.points.map(({ value }) => value)).toEqual([
      undefined,
      undefined,
      undefined,
      35,
      39,
    ]);
    const period = buildHealthCardPeriod(apple, "3");
    expect(period.currentAggregate).toBe(37);
    expect(period.previousAggregate).toBeUndefined();
  });

  it("keeps HRV separate when the latest reading uses the same method at a different source", () => {
    const [card] = buildHealthOverviewCards([
      day("2026-11-18", metric("HRV_RMSSD_MS", 55)),
      day("2026-11-19", metric("HRV_RMSSD_MS", 52, "APPLE_HEALTH")),
    ]);
    expect(formatHealthHrvLabel(card)).toBe("RMSSD · Apple Health");
    expect(
      buildHealthCardPeriod(card, "latest").previousAggregate,
    ).toBeUndefined();
  });

  it("rejects legacy or cross-source HRV details and keeps daily summaries", () => {
    const [card] = buildHealthOverviewCards([
      day("2026-11-19", metric("HRV_RMSSD_MS", 50)),
    ]);
    const intraday = {
      key: "hrv",
      granularity: "intraday",
      currentDate: "2026-11-19",
      previousDate: "2026-11-18",
      current: [
        { time: "2026-11-19T04:00:00Z", value: 42, provider: "GARMIN" },
      ],
      previous: [
        { time: "2026-11-18T04:00:00Z", value: 30, provider: "COROS" },
      ],
    } as const;
    const legacy = {
      ...intraday,
      current: [...intraday.current],
      previous: [...intraday.previous],
    };
    expect(
      getComparableHealthIntraday(card, legacy, "2026-11-19"),
    ).toBeUndefined();
    expect(
      getComparableHealthIntraday(
        card,
        { ...legacy, hrvType: "HRV_SDNN_MS" },
        "2026-11-19",
      ),
    ).toBeUndefined();
    const typed = getComparableHealthIntraday(
      card,
      { ...legacy, hrvType: "HRV_RMSSD_MS" },
      "2026-11-19",
    );
    expect(typed?.previous).toEqual([]);
    expect(typed?.current).toEqual(legacy.current);
    expect(buildHealthCardPeriod(card, "latest", typed).currentAggregate).toBe(
      50,
    );
  });

  it("preserves reported sleep totals without inventing stages or mixing time in bed", () => {
    const [card] = buildHealthOverviewCards([
      day("2026-11-17", metric("SLEEP_ASLEEP_SECONDS", 25200, "GARMIN", "s")),
      day("2026-11-18", metric("SLEEP_IN_BED_SECONDS", 28800, "GARMIN", "s")),
      day(
        "2026-11-19",
        metric("SLEEP_ASLEEP_SECONDS", 21600, "GARMIN", "s"),
        metric("SLEEP_CORE_SECONDS", 18000, "APPLE_HEALTH", "s"),
      ),
    ]);
    expect(card.points[0]).toMatchObject({
      value: 25200,
      unclassifiedSleep: 25200,
    });
    expect(card.points[0].core).toBeUndefined();
    expect(card.points[0].awake).toBeUndefined();
    expect(card.points[2].core).toBeUndefined();
    expect(
      buildHealthCardPeriod(card, "latest").previousAggregate,
    ).toBeUndefined();
    expect(buildHealthCardPeriod(card, "3")).toMatchObject({
      currentAggregate: 23400,
      sleepValueKind: "timeAsleep",
    });
    expect(getSleepTimelineRow("asleep")).toBe(4);
    expect(getSleepTimelineRow("unmeasurable")).toBe(4);
  });
  it("shows real sleep segments and excludes time in bed and daily fallback spans", () => {
    const [card] = buildHealthOverviewCards([
      day("2026-11-19", metric("SLEEP_ASLEEP_SECONDS", 25200, "GARMIN", "s")),
    ]);
    const time = "2026-11-19T00:00:00Z";
    const endTime = "2026-11-19T07:00:00Z";
    const sleep = {
      time,
      endTime,
      value: 25200,
      provider: "GARMIN",
      stage: "sleep",
      summaryOnly: false,
    };
    const detail = getComparableHealthIntraday(
      card,
      {
        key: "sleep",
        granularity: "intraday",
        currentDate: "2026-11-19",
        previousDate: "2026-11-18",
        current: [
          { ...sleep, stage: "in_bed" },
          { ...sleep, summaryOnly: true },
          { ...sleep, provider: "APPLE_HEALTH" },
          sleep,
        ],
        previous: [],
      },
      "2026-11-19",
    );
    expect(detail?.current).toEqual([sleep]);
  });
});

describe("latest HRV personal reference", () => {
  const makeCard = (
    count = 21,
  ): import("./health-overview-model").HealthOverviewCard => ({
    key: "hrv",
    chartKind: "line",
    latestDate: "2026-12-03",
    latestValue: 64,
    latestUnit: "ms",
    provider: "MANUAL",
    hrvType: "HRV_RMSSD_MS",
    points: [
      ...Array.from({ length: count }, (_, index) => ({
        date: new Date(
          Date.parse("2026-12-03T00:00:00Z") - (count - index) * 86_400_000,
        )
          .toISOString()
          .slice(0, 10),
        value: 50 + index,
        provider: "MANUAL",
      })),
      { date: "2026-12-03", value: 64, provider: "MANUAL" },
    ],
  });
  it.each([
    [64, "within"],
    [40, "below"],
    [80, "above"],
    [54, "within"],
    [66, "within"],
  ] as const)("compares %s with personal history as %s", (value, status) => {
    const reference = getHealthHrvReference(makeCard(), value);
    expect(reference.status).toBe(status);
    expect(reference.baseline).toMatchObject({
      lower: 54,
      upper: 66,
      sampleSize: 21,
    });
  });
  it("keeps decimal readings and reference bounds at one shared resolution", () => {
    const card = makeCard(22);
    const reference = getHealthHrvReference(card, 54);
    expect(reference.baseline?.lower).toBe(54.2);
    expect(reference.status).toBe("below");
    const boundary = getHealthHrvReference(card, 54.19);
    expect(boundary.value).toBe(54.2);
    expect(boundary.status).toBe("within");
  });
  it("requires 21 distinct valid past days and never includes today's value", () => {
    expect(getHealthHrvReference(makeCard(20), 64).status).toBe("building");
    const card = makeCard();
    expect(
      getHealthHrvReference(
        {
          ...card,
          points: card.points.map((point) =>
            point.date === card.latestDate ? { ...point, value: 9999 } : point,
          ),
        },
        64,
      ).baseline,
    ).toEqual(getHealthHrvReference(card, 64).baseline);
    expect(
      getHealthHrvReference(
        { ...card, points: Array(21).fill(card.points[0]) },
        64,
      ).status,
    ).toBe("building");
    expect(
      getHealthHrvReference(
        {
          ...card,
          points: card.points.map((point) => ({
            ...point,
            date: "2026-01-01",
          })),
        },
        64,
      ).status,
    ).toBe("building");
    expect(
      getHealthHrvReference(
        {
          ...card,
          points: card.points.map((point) => ({
            ...point,
            provider: "GARMIN",
          })),
        },
        64,
      ).status,
    ).toBe("building");
  });
  it("does not treat zero, unknown HRV types or mixed measurement history as a reference", () => {
    expect(getHealthHrvReference(makeCard(), 0).status).toBe("building");
    expect(
      getHealthHrvReference({ ...makeCard(), hrvType: undefined }, 64).status,
    ).toBe("building");
    const days = makeCard(28).points.map((point, index) =>
      day(
        point.date,
        metric(
          index < 14 ? "HRV_SDNN_MS" : "HRV_RMSSD_MS",
          point.value!,
          "MANUAL",
          "ms",
        ),
      ),
    );
    const card = buildHealthOverviewCards(days).find(
      (card) => card.key === "hrv",
    )!;
    expect(getHealthHrvReference(card, 64).status).toBe("building");
  });
});

describe("HRV trend reference windows", () => {
  it.each([3, 7] as const)(
    "excludes the whole %s-day display interval from its reference",
    (days) => {
      const points = Array.from({ length: 30 }, (_, index) => ({
        date: new Date(
          Date.parse("2026-12-03T00:00Z") - (29 - index) * 86_400_000,
        )
          .toISOString()
          .slice(0, 10),
        value: index < 30 - days ? 60 : 10,
      }));
      const card: import("./health-overview-model").HealthOverviewCard = {
        key: "hrv",
        chartKind: "line",
        latestDate: "2026-12-03",
        latestValue: 10,
        latestUnit: "ms",
        hrvType: "HRV_RMSSD_MS",
        provider: "MANUAL",
        points,
      };
      const period = buildHealthCardPeriod(card, String(days) as "3" | "7");
      const reference = getHealthHrvReference(
        card,
        period.currentAggregate,
        period.currentPoints[0].date,
      );
      expect(reference.status).toBe("below");
      expect(reference.baseline).toMatchObject({
        lower: 60,
        upper: 60,
        sampleSize: Math.min(28, 30 - days),
      });
      expect(
        period.currentPoints.map((point) =>
          getHealthHrvValueStatus(point.value, reference.baseline),
        ),
      ).toEqual(Array(days).fill("below"));
    },
  );
  it("keeps missing-history and zero readings unclassified rather than assigning a good or bad color", () => {
    const baseline = { lower: 50, upper: 70, center: 60, sampleSize: 21 };
    expect(getHealthHrvValueStatus(64, null)).toBe("building");
    expect(getHealthHrvValueStatus(0, baseline)).toBe("building");
    expect(getHealthHrvValueStatus(64, baseline)).toBe("within");
    expect(getHealthHrvValueStatus(80, baseline)).toBe("above");
  });
});
