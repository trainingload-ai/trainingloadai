import type {
  SleepClassification,
  SleepWindowResponse,
  SleepDaySummary,
} from "./health-sleep";

export type DailyHealthMetric = {
  type: string;
  value: number;
  unit: string | null;
  provider: string | null;
};

export type DailyHealthData = {
  date: string;
  timezone: string | null;
  metrics: DailyHealthMetric[];
  sleepSummary?: SleepDaySummary;
};

export type HealthOverviewResponse = {
  startDate: string;
  endDate: string;
  days: DailyHealthData[];
};

export type HealthIntradayMetricKey =
  | "sleep"
  | "hrv"
  | "restingHeartRate"
  | "stress"
  | "bodyBattery";

export type HealthIntradayPoint = {
  time: string;
  endTime?: string;
  value: number;
  stage?: string;
  provider?: string;
  summaryOnly?: boolean;
  sessionId?: string;
  classification?: SleepClassification;
};

export type HealthIntradayResponse = {
  key: HealthIntradayMetricKey;
  hrvType?: HealthHrvType;
  granularity: "intraday";
  currentDate: string;
  previousDate: string;
  current: HealthIntradayPoint[];
  previous: HealthIntradayPoint[];
  sleepClassification?: SleepWindowResponse;
};

const DAY_MS = 86_400_000;
const MAX_LATEST_AGE_DAYS = 3;

export type HealthChartKind = "sleep" | "line" | "range" | "bar";
export type HealthCardKey =
  | "sleep"
  | "hrv"
  | "restingHeartRate"
  | "stress"
  | "bodyBattery"
  | "spo2"
  | "steps";

export type HealthSleepValueKind = "timeAsleep" | "timeInBed";

export type HealthChartPoint = {
  date: string;
  value?: number;
  sleepValueKind?: HealthSleepValueKind;
  min?: number;
  max?: number;
  range?: [number, number];
  extreme?: "low" | "peak";
  core?: number;
  deep?: number;
  rem?: number;
  awake?: number;
  unclassifiedSleep?: number;
  provider?: string | null;
};

export type HealthBaseline = {
  lower: number;
  upper: number;
  center: number;
  sampleSize: number;
};

export type HealthBaselineStatus = "below" | "within" | "above";
export type HealthHrvReferenceStatus = HealthBaselineStatus | "building";

export type HealthOverviewCard = {
  key: HealthCardKey;
  chartKind: HealthChartKind;
  latestDate: string;
  latestValue: number;
  latestUnit: string;
  secondaryValue?: number;
  sleepValueKind?: HealthSleepValueKind;
  provider: string | null;
  points: HealthChartPoint[];
  hrvType?: HealthHrvType;
};

export const HEALTH_HRV_TYPES = ["HRV_RMSSD_MS", "HRV_SDNN_MS"] as const;
export type HealthHrvType = (typeof HEALTH_HRV_TYPES)[number];

const HEALTH_PROVIDER_NAMES: Record<string, string> = {
  APPLE_HEALTH: "Apple Health",
  GARMIN: "Garmin",
  COROS: "COROS",
  INTERVALS_ICU: "Intervals.icu",
  HEALTH_CONNECT: "Health Connect",
};

export function formatHealthProviderLabel(provider: string | null | undefined) {
  return provider ? (HEALTH_PROVIDER_NAMES[provider] ?? provider) : undefined;
}

export function formatHealthHrvLabel(
  card: Pick<HealthOverviewCard, "hrvType" | "provider">,
) {
  if (!card.hrvType) return undefined;
  const method = card.hrvType === "HRV_RMSSD_MS" ? "RMSSD" : "SDNN";
  const source = formatHealthProviderLabel(card.provider);
  return source ? `${method} · ${source}` : method;
}

export function getRecentHealthDate(latestDate: string, referenceDate: string) {
  const age = Date.parse(referenceDate) - Date.parse(latestDate);
  return age >= 0 && age <= MAX_LATEST_AGE_DAYS * DAY_MS
    ? latestDate
    : undefined;
}

export function formatHealthDate(
  value: string,
  locale: string,
  includeYear = false,
) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(includeYear ? { year: "numeric" as const } : {}),
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

type MetricMap = Map<
  string,
  { value: number; unit: string | null; provider: string | null }
>;

function dayMap(day: DailyHealthData): MetricMap {
  return new Map(day.metrics.map((metric) => [metric.type, metric]));
}

function finiteValue(map: MetricMap, ...keys: string[]) {
  for (const key of keys) {
    const metric = map.get(key);
    if (metric && Number.isFinite(metric.value)) return metric;
  }
  return undefined;
}

function latestPoint(points: HealthChartPoint[]) {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    if (points[index].value != null) return points[index];
  }
  return undefined;
}

function quantile(sortedValues: number[], percentile: number) {
  if (sortedValues.length === 1) return sortedValues[0];
  const index = (sortedValues.length - 1) * percentile;
  const lowerIndex = Math.floor(index);
  const upperIndex = Math.ceil(index);
  if (lowerIndex === upperIndex) return sortedValues[lowerIndex];
  const weight = index - lowerIndex;
  return (
    sortedValues[lowerIndex] * (1 - weight) + sortedValues[upperIndex] * weight
  );
}

export function calculateHealthBaseline(
  points: HealthChartPoint[],
): HealthBaseline | null {
  const values = points
    .map((point) => point.value)
    .filter((value): value is number => value != null && Number.isFinite(value))
    .sort((left, right) => left - right);
  if (values.length < 7) return null;
  return {
    lower: quantile(values, 0.2),
    upper: quantile(values, 0.8),
    center: quantile(values, 0.5),
    sampleSize: values.length,
  };
}

export function getHealthBaselineStatus(
  value: number,
  baseline: HealthBaseline,
): HealthBaselineStatus {
  if (value < baseline.lower) return "below";
  if (value > baseline.upper) return "above";
  return "within";
}

export function getHealthHrvValueStatus(
  value: number | undefined,
  baseline: HealthBaseline | null | undefined,
): HealthHrvReferenceStatus {
  if (!baseline || value == null || !Number.isFinite(value) || value <= 0)
    return "building";
  return getHealthBaselineStatus(Math.round(value * 10) / 10, baseline);
}

/**
 * App reference band, not a diagnosis or a vendor's seven-day HRV Status.
 * Cards contain one provider and one HRV metric. Compare today's value with
 * P20–P80 of the preceding 28 calendar days, requiring 21 distinct valid days.
 * The current reading never trains its own reference range.
 * Reading and bounds use the same 0.1 ms resolution for consistent presentation.
 */
export function getHealthHrvReference(
  card: HealthOverviewCard,
  value: number | undefined,
  date = card.latestDate,
): {
  status: HealthHrvReferenceStatus;
  baseline: HealthBaseline | null;
  value: number | undefined;
} {
  const round = (value: number) => Math.round(value * 10) / 10;
  const normalized =
    value != null && Number.isFinite(value) ? round(value) : undefined;
  const unavailable = {
    status: "building" as const,
    baseline: null,
    value: normalized,
  };
  if (
    card.key !== "hrv" ||
    !card.hrvType ||
    !card.provider ||
    value == null ||
    !Number.isFinite(value) ||
    value <= 0
  )
    return unavailable;
  const end = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(end)) return unavailable;
  const start = end - 28 * DAY_MS;
  const history = new Map<string, HealthChartPoint>();
  for (const point of card.points) {
    const time = Date.parse(`${point.date}T00:00:00Z`);
    if (
      time >= start &&
      time < end &&
      point.value != null &&
      Number.isFinite(point.value) &&
      point.value > 0 &&
      (!point.provider || point.provider === card.provider)
    )
      history.set(point.date, point);
  }
  if (history.size < 21) return unavailable;
  const raw = calculateHealthBaseline([...history.values()])!;
  const baseline = {
    ...raw,
    lower: round(raw.lower),
    upper: round(raw.upper),
    center: round(raw.center),
  };
  return {
    status: getHealthHrvValueStatus(normalized, baseline),
    baseline,
    value: normalized,
  };
}

function buildLineCard(
  days: DailyHealthData[],
  args: {
    key: HealthCardKey;
    metricTypes: string[];
    unit: string;
  },
): HealthOverviewCard | null {
  let provider: string | null = null;
  const points: HealthChartPoint[] = days.map((day) => {
    const metric = finiteValue(dayMap(day), ...args.metricTypes);
    if (metric) provider = metric.provider;
    return { date: day.date, value: metric?.value };
  });
  const latestRecorded = latestPoint(points);
  if (!latestRecorded) return null;
  return {
    key: args.key,
    chartKind: "line",
    latestDate: latestRecorded.date,
    latestValue: latestRecorded.value!,
    latestUnit: args.unit,
    provider,
    points,
  };
}

function buildRangeCard(
  days: DailyHealthData[],
  args: {
    key: HealthCardKey;
    valueTypes: string[];
    minType: string;
    maxType: string;
    unit: string;
  },
): HealthOverviewCard | null {
  let provider: string | null = null;
  const points: HealthChartPoint[] = days.map((day) => {
    const metrics = dayMap(day);
    const valueMetric = finiteValue(metrics, ...args.valueTypes);
    const minMetric = finiteValue(metrics, args.minType);
    const maxMetric = finiteValue(metrics, args.maxType);
    const value = valueMetric?.value ?? maxMetric?.value ?? minMetric?.value;
    if (value == null) return { date: day.date };
    provider =
      valueMetric?.provider ??
      maxMetric?.provider ??
      minMetric?.provider ??
      null;
    const min = minMetric?.value ?? value;
    const max = maxMetric?.value ?? value;
    return {
      date: day.date,
      value,
      min,
      max,
      range: [Math.min(min, max), Math.max(min, max)],
    };
  });
  const latestRecorded = latestPoint(points);
  if (!latestRecorded) return null;
  return {
    key: args.key,
    chartKind: "range",
    latestDate: latestRecorded.date,
    latestValue: latestRecorded.value!,
    latestUnit: args.unit,
    secondaryValue: latestRecorded.max,
    provider,
    points,
  };
}

function buildHrvCard(days: DailyHealthData[]): HealthOverviewCard | null {
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const day = days[index];
    for (const hrvType of HEALTH_HRV_TYPES) {
      const latest = day.metrics.find(
        (metric) => metric.type === hrvType && Number.isFinite(metric.value),
      );
      if (!latest) continue;

      const points = days.map(({ date, metrics }) => ({
        date,
        value: metrics.find(
          (metric) =>
            metric.type === hrvType &&
            metric.provider === latest.provider &&
            Number.isFinite(metric.value),
        )?.value,
      }));
      return {
        key: "hrv",
        chartKind: "line",
        latestUnit: "ms",
        hrvType,
        provider: latest.provider,
        points,
        latestDate: day.date,
        latestValue: latest.value,
      };
    }
  }
  return null;
}

function buildSleepCard(days: DailyHealthData[]): HealthOverviewCard | null {
  const points: HealthChartPoint[] = days.map((day) => {
    const metrics = dayMap(day);
    const asleep = finiteValue(metrics, "SLEEP_ASLEEP_SECONDS");
    const inBed = finiteValue(metrics, "SLEEP_IN_BED_SECONDS");
    const core = finiteValue(metrics, "SLEEP_CORE_SECONDS");
    const deep = finiteValue(metrics, "SLEEP_DEEP_SECONDS");
    const rem = finiteValue(metrics, "SLEEP_REM_SECONDS");
    const completeStages =
      core &&
      deep &&
      rem &&
      core.provider === deep.provider &&
      core.provider === rem.provider;
    const unified = day.sleepSummary;
    if (unified && unified.unquantifiedSessionCount > 0)
      return inBed
        ? {
            date: day.date,
            value: inBed.value,
            provider: inBed.provider,
            sleepValueKind: "timeInBed",
          }
        : { date: day.date };
    const total =
      (unified && unified.unquantifiedSessionCount === 0
        ? { value: unified.totalAsleepSeconds, provider: "UNIFIED" }
        : undefined) ??
      asleep ??
      (completeStages
        ? {
            value: core.value + deep.value + rem.value,
            provider: core.provider,
          }
        : undefined);
    if (!total) {
      return inBed
        ? {
            date: day.date,
            value: inBed.value,
            provider: inBed.provider,
            sleepValueKind: "timeInBed",
          }
        : { date: day.date };
    }
    const stageFromSource = (metric: ReturnType<typeof finiteValue>) =>
      metric && metric.provider === total.provider ? metric.value : undefined;
    const knownCore = unified?.stageSeconds?.core ?? stageFromSource(core);
    const knownDeep = unified?.stageSeconds?.deep ?? stageFromSource(deep);
    const knownRem = unified?.stageSeconds?.rem ?? stageFromSource(rem);
    const classifiedSeconds =
      (knownCore ?? 0) + (knownDeep ?? 0) + (knownRem ?? 0);
    const stagesFitTotal = classifiedSeconds <= total.value;
    return {
      date: day.date,
      value: total.value,
      provider: total.provider,
      sleepValueKind: "timeAsleep",
      core: stagesFitTotal ? knownCore : undefined,
      deep: stagesFitTotal ? knownDeep : undefined,
      rem: stagesFitTotal ? knownRem : undefined,
      awake:
        unified?.stageSeconds?.awake ??
        stageFromSource(finiteValue(metrics, "SLEEP_AWAKE_SECONDS")),
      unclassifiedSleep: stagesFitTotal
        ? total.value - classifiedSeconds
        : total.value,
    };
  });
  const latest = latestPoint(points);
  if (!latest) return null;
  const latestDay = days.find((day) => day.date === latest.date);
  const score = latestDay
    ? finiteValue(dayMap(latestDay), "SLEEP_SCORE")
    : undefined;
  return {
    key: "sleep",
    chartKind: "sleep",
    latestDate: latest.date,
    latestValue: latest.value!,
    latestUnit: "s",
    sleepValueKind: latest.sleepValueKind,
    secondaryValue:
      score && score.provider === latest.provider ? score.value : undefined,
    provider: latest.provider ?? null,
    points,
  };
}

function buildStepsCard(days: DailyHealthData[]): HealthOverviewCard | null {
  const card = buildLineCard(days, {
    key: "steps",
    metricTypes: ["STEP_COUNT"],
    unit: "steps",
  });
  return card ? { ...card, chartKind: "bar" } : null;
}

// Preserve the type of a daily fallback. A peak does not describe remaining charge.
export function buildHomeHealthOverviewCards(days: Parameters<typeof buildHealthOverviewCards>[0]): HealthOverviewCard[] {
  const byDay = new Map(days.map(day => [day.date, day.metrics]));
  return buildHealthOverviewCards(days).map((card): HealthOverviewCard => {
    if (card.key !== "bodyBattery" && card.key !== "stress" && card.key !== "spo2") return card;
    const points = card.points.map((p): HealthChartPoint => {
      if (p.value == null) return p;
      const has = (type: string) => byDay.get(p.date)?.some(m => m.type === type && Number.isFinite(m.value));
      if (card.key === "stress") {
        const average = has("STRESS_LEVEL_AVG");
        return { ...p, extreme: average ? undefined : "peak", range: average && has("STRESS_LEVEL_MAX") ? p.range : undefined };
      }
      if (card.key === "spo2") {
        const average = has("SPO2_AVG_PERCENT");
        return { ...p, extreme: average ? undefined : "low", range: average && has("SPO2_MIN_PERCENT") ? p.range : undefined };
      }
      const high = has("BODY_BATTERY_MAX");
      const low = has("BODY_BATTERY_MIN");
      return { ...p, range: high && low ? p.range : undefined,
        extreme: has("BODY_BATTERY_LATEST") ? undefined : high ? "peak" : "low" };
    });
    return { ...card, points };
  });
}

export function buildHealthOverviewCards(days: DailyHealthData[]) {
  const cards = [
    buildSleepCard(days),
    buildHrvCard(days),
    buildLineCard(days, {
      key: "restingHeartRate",
      metricTypes: ["RESTING_HEART_RATE_BPM"],
      unit: "bpm",
    }),
    buildRangeCard(days, {
      key: "stress",
      valueTypes: ["STRESS_LEVEL_AVG"],
      minType: "STRESS_LEVEL_AVG",
      maxType: "STRESS_LEVEL_MAX",
      unit: "",
    }),
    buildRangeCard(days, {
      key: "bodyBattery",
      valueTypes: ["BODY_BATTERY_LATEST", "BODY_BATTERY_MAX"],
      minType: "BODY_BATTERY_MIN",
      maxType: "BODY_BATTERY_MAX",
      unit: "%",
    }),
    buildRangeCard(days, {
      key: "spo2",
      valueTypes: ["SPO2_AVG_PERCENT"],
      minType: "SPO2_MIN_PERCENT",
      maxType: "SPO2_AVG_PERCENT",
      unit: "%",
    }),
    buildStepsCard(days),
  ];
  return cards.filter((card): card is HealthOverviewCard => card != null);
}

function average(values: Array<number | undefined>) {
  const finite = values.filter(
    (value): value is number => value != null && Number.isFinite(value),
  );
  return finite.length > 0
    ? finite.reduce((total, value) => total + value, 0) / finite.length
    : undefined;
}

export function getComparableHealthIntraday(
  card: HealthOverviewCard,
  intraday: HealthIntradayResponse | undefined,
  date: string,
) {
  if (intraday?.key !== card.key || intraday.currentDate !== date) return;
  if (card.key === "hrv") {
    if (!card.hrvType || intraday.hrvType !== card.hrvType || !card.provider)
      return;
    return {
      ...intraday,
      current: intraday.current.filter(
        (point) => point.provider === card.provider,
      ),
      previous: intraday.previous.filter(
        (point) => point.provider === card.provider,
      ),
    };
  }
  if (card.key === "sleep") {
    const day = card.points.find((point) => point.date === date);
    if (intraday.sleepClassification) {
      return {
        ...intraday,
        current: intraday.current.filter(
          (point) => point.stage?.toLowerCase() !== "in_bed",
        ),
        previous: [],
      };
    }
    if (day?.sleepValueKind !== "timeAsleep" || !day.provider) return;
    const current = intraday.current.filter(
      (point) =>
        point.provider === day.provider &&
        !point.summaryOnly &&
        point.stage?.toLowerCase() !== "in_bed" &&
        point.endTime &&
        Date.parse(point.endTime) > Date.parse(point.time),
    );
    // Old servers did not distinguish a generic summary from a sleep segment.
    if (
      !current.some(
        (point) =>
          point.summaryOnly === false ||
          (point.stage && point.stage.toLowerCase() !== "sleep"),
      )
    )
      return;
    return { ...intraday, current, previous: [] };
  }
  return intraday;
}

export function getSleepTimelineRow(stage?: string) {
  switch (stage?.toLowerCase()) {
    case "awake":
      return 0;
    case "rem":
      return 1;
    case "core":
    case "light":
      return 2;
    case "deep":
      return 3;
    default:
      return 4;
  }
}

export type SleepTimelineEpisode = {
  id: string;
  start: number;
  end: number;
  timezone?: string;
  classification?: SleepClassification;
  asleepSeconds: number | null;
  score?: number | null;
  points: HealthIntradayPoint[];
};

/** Keep episode identity and bounds; a wake-date aggregate is not one sleep. */
export function groupSleepTimelineEpisodes(
  intraday: HealthIntradayResponse,
): SleepTimelineEpisode[] {
  const sessions = new Map(
    intraday.sleepClassification?.sessions.map((session) => [
      session.id,
      session,
    ]),
  );
  const groups = new Map<string, HealthIntradayPoint[]>();
  let previous: HealthIntradayPoint | undefined;
  let legacyId = "";
  const ordered = intraday.current
    .filter(
      (point) =>
        !point.summaryOnly &&
        point.endTime &&
        Date.parse(point.endTime) > Date.parse(point.time),
    )
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  for (const point of ordered) {
    if (
      !point.sessionId &&
      (!previous ||
        previous.sessionId ||
        previous.provider !== point.provider ||
        Date.parse(point.time) - Date.parse(previous.endTime!) > 30 * 60_000)
    ) {
      legacyId = `observed-${point.time}`;
    }
    const id = point.sessionId ?? legacyId;
    const points = groups.get(id) ?? [];
    points.push(point);
    groups.set(id, points);
    previous = point;
  }
  return [...groups]
    .map(([id, points]) => {
      const session = sessions.get(id);
      return {
        id,
        start: session
          ? Date.parse(session.startTime)
          : Math.min(...points.map((point) => Date.parse(point.time))),
        end: session
          ? Date.parse(session.endTime)
          : Math.max(...points.map((point) => Date.parse(point.endTime!))),
        timezone: session?.timezone ?? undefined,
        classification: session?.classification ?? points[0].classification,
        asleepSeconds: session?.asleepSeconds ?? null,
        score: session?.score ?? null,
        points,
      };
    })
    .sort((a, b) => a.start - b.start);
}

/** Compress only the gaps between episodes; never fill them or connect their stages. */
export function buildSleepOverviewTimeline(episodes: SleepTimelineEpisode[]) {
  const ordered = [...episodes].sort((a, b) => a.start - b.start);
  const rowCount = ordered.some((episode) =>
    episode.points.some((point) => getSleepTimelineRow(point.stage) === 4),
  )
    ? 5
    : 4;
  const separated = ordered.map((episode, index) =>
    Boolean(ordered[index + 1] && ordered[index + 1].start > episode.end),
  );
  const gapCount = separated.filter(Boolean).length;
  const gapWidth = gapCount ? Math.min(24, 250 / gapCount) : 0;
  const available = 1000 - gapWidth * gapCount;
  const elapsed = ordered.reduce(
    (sum, episode) => sum + episode.end - episode.start,
    0,
  );
  let cursor = 0;
  const windows = ordered.map((episode, index) => {
    const width =
      elapsed > 0 ? ((episode.end - episode.start) / elapsed) * available : 0;
    const window = { episode, x: cursor, width };
    cursor += width + (separated[index] ? gapWidth : 0);
    return window;
  });
  const segments = windows.flatMap((window) =>
    buildSleepTimelineLayout(
      window.episode.points,
      window.episode,
    ).segments.map((segment) => ({
      ...segment,
      x: window.x + (segment.x / 1000) * window.width,
      width: (segment.width / 1000) * window.width,
      top: (segment.row / rowCount) * 100,
      height: 100 / rowCount,
      center: ((segment.row + 0.5) / rowCount) * 100,
      episodeId: window.episode.id,
    })),
  );
  const spine = segments
    .map((segment, index) => {
      const previous = segments[index - 1];
      return previous?.episodeId === segment.episodeId &&
        adjacentSleepStages(previous.point, segment.point)
        ? `V ${segment.center} H ${segment.x + segment.width}`
        : `M ${segment.x} ${segment.center} H ${segment.x + segment.width}`;
    })
    .join(" ");
  const gaps = windows.slice(1).flatMap((window, index) =>
    separated[index]
      ? [
          {
            x: window.x - gapWidth / 2,
            from: windows[index].episode.end,
            to: window.episode.start,
            fromTimezone: windows[index].episode.timezone,
            toTimezone: window.episode.timezone,
          },
        ]
      : [],
  );
  return {
    start: ordered[0]?.start ?? 0,
    end: ordered.at(-1)?.end ?? 0,
    rowCount,
    windows,
    segments,
    spine,
    gaps,
  };
}

/** A 12-hour clock: angular distance is elapsed time, radius is sleep stage. */
export function buildSleepClockLayout(episode: SleepTimelineEpisode) {
  if (episode.end - episode.start >= 12 * 3_600_000) return null;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: episode.timezone,
  });
  const clockSeconds = (timestamp: number) => {
    const parts = formatter.formatToParts(timestamp);
    const part = (name: string) =>
      Number(parts.find((value) => value.type === name)?.value ?? 0);
    return (part("hour") % 12) * 3600 + part("minute") * 60 + part("second");
  };
  const startSeconds = clockSeconds(episode.start);
  const clockSpan =
    (clockSeconds(episode.end) - startSeconds + 43_200) % 43_200;
  // A daylight-saving transition cannot be represented faithfully on one clock face.
  if (Math.abs(clockSpan - (episode.end - episode.start) / 1000) > 1)
    return null;
  const startAngle = startSeconds / 120;
  const polar = (angle: number, radius: number) => ({
    x: 120 + Math.sin((angle * Math.PI) / 180) * radius,
    y: 120 - Math.cos((angle * Math.PI) / 180) * radius,
  });
  const segments = buildSleepTimelineLayout(episode.points).segments.map(
    ({ point, row }) => {
      const from =
        startAngle + (Date.parse(point.time) - episode.start) / 120_000;
      const to =
        startAngle + (Date.parse(point.endTime!) - episode.start) / 120_000;
      const outer = 95 - row * 12;
      const inner = outer - 10;
      const a = polar(from, outer),
        b = polar(to, outer),
        c = polar(to, inner),
        d = polar(from, inner);
      const large = to - from > 180 ? 1 : 0;
      return {
        point,
        from,
        to,
        radius: (outer + inner) / 2,
        path: `M ${a.x} ${a.y} A ${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${inner} ${inner} 0 ${large} 0 ${d.x} ${d.y} Z`,
      };
    },
  );
  const connections = segments.flatMap((segment, index) => {
    const previous = segments[index - 1];
    if (!previous || !adjacentSleepStages(previous.point, segment.point))
      return [];
    const a = polar(segment.from, previous.radius),
      b = polar(segment.from, segment.radius);
    return [{ x1: a.x, y1: a.y, x2: b.x, y2: b.y }];
  });
  return { segments, connections, polar };
}

function adjacentSleepStages(
  previous: HealthIntradayPoint | undefined,
  point: HealthIntradayPoint,
) {
  return Boolean(
    previous &&
    !previous.summaryOnly &&
    !point.summaryOnly &&
    previous.endTime &&
    Date.parse(previous.endTime) === Date.parse(point.time) &&
    (previous.sessionId || point.sessionId
      ? previous.sessionId === point.sessionId
      : previous.provider === point.provider) &&
    !["unmeasurable", "unknown", "in_bed"].includes(
      (previous.stage ?? "").toLowerCase(),
    ) &&
    !["unmeasurable", "unknown", "in_bed"].includes(
      (point.stage ?? "").toLowerCase(),
    ),
  );
}

/** Join observed adjacent stages, never the gap between independent episodes. */
export function getSleepTimelineConnections(points: HealthIntradayPoint[]) {
  const ordered = [...points].sort(
    (a, b) => Date.parse(a.time) - Date.parse(b.time),
  );
  return ordered.flatMap((point, index) => {
    const previous = ordered[index - 1];
    if (!previous || !adjacentSleepStages(previous, point)) return [];
    const from = getSleepTimelineRow(previous.stage);
    const to = getSleepTimelineRow(point.stage);
    return from === to
      ? []
      : [{ time: point.time, from, to, stage: point.stage }];
  });
}

/** All bands and their stepped spine share one SVG coordinate system. */
export function buildSleepTimelineLayout(
  points: HealthIntradayPoint[],
  bounds?: { start: number; end: number },
) {
  const ordered = points
    .filter(
      (point) =>
        point.endTime &&
        Number.isFinite(Date.parse(point.time)) &&
        Date.parse(point.endTime) > Date.parse(point.time),
    )
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (!ordered.length)
    return { start: 0, end: 0, rowCount: 4, segments: [], spine: "" };
  const start =
    bounds?.start ??
    Math.min(...ordered.map((point) => Date.parse(point.time)));
  const end =
    bounds?.end ??
    Math.max(...ordered.map((point) => Date.parse(point.endTime!)));
  const span = end - start;
  const rowCount = ordered.some(
    (point) => getSleepTimelineRow(point.stage) === 4,
  )
    ? 5
    : 4;
  const rowHeight = 100 / rowCount;
  const segments = ordered.map((point) => {
    const row = getSleepTimelineRow(point.stage);
    return {
      point,
      row,
      x: ((Date.parse(point.time) - start) / span) * 1000,
      width:
        ((Date.parse(point.endTime!) - Date.parse(point.time)) / span) * 1000,
      center: (row + 0.5) * rowHeight,
      top: row * rowHeight,
      height: rowHeight,
    };
  });
  const spine = segments
    .map((segment, index) => {
      const previous = segments[index - 1];
      return previous && adjacentSleepStages(previous.point, segment.point)
        ? `V ${segment.center} H ${segment.x + segment.width}`
        : `M ${segment.x} ${segment.center} H ${segment.x + segment.width}`;
    })
    .join(" ");
  return { start, end, rowCount, segments, spine };
}

/** Calendar-window mean over available, comparable sleep totals; gaps remain unknown. */
export function buildSleepTrendPoints(
  points: HealthChartPoint[],
  history: HealthChartPoint[] = points,
  windowDays = 3,
) {
  return points.map((point) => {
    const end = Date.parse(`${point.date}T00:00:00Z`);
    const start = end - (windowDays - 1) * DAY_MS;
    const samples = history.filter((sample) => {
      const time = Date.parse(`${sample.date}T00:00:00Z`);
      return (
        time >= start &&
        time <= end &&
        sample.value != null &&
        Number.isFinite(sample.value) &&
        sample.sleepValueKind === point.sleepValueKind &&
        sample.provider === point.provider
      );
    });
    const averageStage = (stage: "core" | "deep" | "rem" | "awake") =>
      point.value != null &&
      samples.length > 0 &&
      samples.every((sample) => sample[stage] != null)
        ? samples.reduce((sum, sample) => sum + sample[stage]!, 0) /
          samples.length
        : undefined;
    return {
      ...point,
      rollingAverage:
        point.value != null && samples.length
          ? samples.reduce((sum, sample) => sum + sample.value!, 0) /
            samples.length
          : undefined,
      averageSampleCount: samples.length,
      averageCore: averageStage("core"),
      averageDeep: averageStage("deep"),
      averageRem: averageStage("rem"),
      averageAwake: averageStage("awake"),
    };
  });
}

export type AlignedIntradayPoint = {
  minuteOfDay: number;
  date: string;
  time: string;
  value?: number;
  comparisonValue?: number;
};

function extractMinuteOfDay(isoTime: string, timeZone?: string | null): number | null {
  const parsed = new Date(isoTime);
  if (Number.isNaN(parsed.getTime())) return null;
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(parsed);
      const hour = Number(parts.find((p) => p.type === "hour")?.value);
      const minute = Number(parts.find((p) => p.type === "minute")?.value);
      if (Number.isFinite(hour) && Number.isFinite(minute)) {
        return (hour % 24) * 60 + minute;
      }
    } catch {
      // Fall back to local/UTC extraction below.
    }
  }
  const offsetMatch = /T(\d{2}):(\d{2})/.exec(isoTime);
  if (offsetMatch && !isoTime.endsWith("Z")) {
    return (Number(offsetMatch[1]) % 24) * 60 + Number(offsetMatch[2]);
  }
  return parsed.getHours() * 60 + parsed.getMinutes();
}

/**
 * HOME-16: Align intraday current vs previous observations by real time-of-day
 * minute axis rather than stretching by sample index.
 * - Observations with `summaryOnly: true` are never stretched onto intraday curves.
 * - Missing times remain undefined (gapped) instead of duplicating neighboring values.
 */
export function alignIntradaySeriesByTimeOfDay(
  intraday: HealthIntradayResponse,
  timeZone?: string | null,
): AlignedIntradayPoint[] {
  const currentSamples = (intraday.current ?? []).filter(
    (point) => !point.summaryOnly && Number.isFinite(point.value),
  );
  const previousSamples = (intraday.previous ?? []).filter(
    (point) => !point.summaryOnly && Number.isFinite(point.value),
  );

  const byMinute = new Map<
    number,
    { time: string; value?: number; comparisonValue?: number }
  >();

  for (const point of currentSamples) {
    const minute = extractMinuteOfDay(point.time, timeZone);
    if (minute == null) continue;
    const existing = byMinute.get(minute);
    byMinute.set(minute, {
      time: point.time,
      value: point.value,
      comparisonValue: existing?.comparisonValue,
    });
  }

  for (const point of previousSamples) {
    const minute = extractMinuteOfDay(point.time, timeZone);
    if (minute == null) continue;
    const existing = byMinute.get(minute);
    byMinute.set(minute, {
      time: existing?.time ?? point.time,
      value: existing?.value,
      comparisonValue: point.value,
    });
  }

  return Array.from(byMinute.entries())
    .sort(([a], [b]) => a - b)
    .map(([minuteOfDay, entry]) => ({
      minuteOfDay,
      date: intraday.currentDate,
      time: entry.time,
      value: entry.value,
      comparisonValue: entry.comparisonValue,
    }));
}

export function buildHealthPeriod(
  card: HealthOverviewCard,
  rangeDays: "latest" | "3" | "7",
  intraday?: HealthIntradayResponse,
  referenceDate = card.latestDate,
) {
  const recentDate = getRecentHealthDate(card.latestDate, referenceDate);
  if (rangeDays !== "7" && !recentDate) {
    return {
      currentPoints: [],
      previousPoints: [],
      baselinePoints: [],
      currentAggregate: undefined,
      previousAggregate: undefined,
      sleepValueKind: undefined,
    };
  }
  if (rangeDays === "latest") {
    const previousDate = new Date(card.latestDate);
    previousDate.setUTCDate(previousDate.getUTCDate() - 1);
    const current = card.points.find((point) => point.date === card.latestDate);
    const previous = card.points.find(
      (point) => point.date === previousDate.toISOString().slice(0, 10),
    );
    const comparablePrevious =
      card.key !== "sleep" ||
      (previous?.sleepValueKind === current?.sleepValueKind &&
        previous?.provider === current?.provider)
        ? previous
        : undefined;
    // Daily sleep, HRV, and Body Battery summaries have their own canonical readout
    // (e.g. BODY_BATTERY_LATEST). Intraday provides detail, not a replacement mean.
    const useIntraday =
      card.key !== "sleep" && card.key !== "hrv" && card.key !== "bodyBattery";
    return {
      currentPoints: current ? [current] : [],
      previousPoints: comparablePrevious ? [comparablePrevious] : [],
      baselinePoints: [],
      currentAggregate:
        (useIntraday
          ? average(intraday?.current.map((point) => point.value) ?? [])
          : undefined) ?? current?.value,
      previousAggregate:
        (useIntraday
          ? average(intraday?.previous.map((point) => point.value) ?? [])
          : undefined) ?? comparablePrevious?.value,
      sleepValueKind: current?.sleepValueKind,
    };
  }
  const count = Number(rangeDays);
  const endDate = rangeDays === "3" ? card.latestDate : referenceDate;
  const endIndex =
    card.points.findIndex((point) => point.date === endDate) + 1 ||
    card.points.length;
  const currentStart = Math.max(0, endIndex - count);
  const current = card.points.slice(currentStart, endIndex);
  const previous = card.points.slice(
    Math.max(0, endIndex - count * 2),
    currentStart,
  );
  const latestSleep = card.key === "sleep" ? latestPoint(current) : undefined;
  const comparable = (points: HealthChartPoint[]) =>
    card.key === "sleep"
      ? points.map((point) =>
          latestSleep &&
          point.sleepValueKind === latestSleep.sleepValueKind &&
          point.provider === latestSleep.provider
            ? point
            : { date: point.date, value: undefined },
        )
      : points;
  const currentPoints = comparable(current);
  const previousPoints = comparable(previous);
  return {
    currentPoints,
    previousPoints,
    baselinePoints: card.points.slice(
      Math.max(0, currentStart - 21),
      currentStart,
    ),
    currentAggregate: average(currentPoints.map((point) => point.value)),
    previousAggregate: average(previousPoints.map((point) => point.value)),
    sleepValueKind: latestSleep?.sleepValueKind,
  };
}
