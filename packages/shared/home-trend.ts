export type VolumeRange = "week" | "month" | "year";
export type LoadRange = VolumeRange | "6m";
const loadGrouping = {
  week: "day",
  month: "day",
  "6m": "week",
  year: "month",
} as const;

// Local calendar keys have no time of day. Use UTC only for arithmetic so
// DST changes cannot turn a seven-day week into six or eight day buckets.
const dayMs = 86_400_000;
const stamp = (date: string) => Date.parse(date + "T00:00:00Z");
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const shift = (date: string, days: number) => iso(stamp(date) + days * dayMs);
const earlier = (a: string, b: string) => (a < b ? a : b);
const monday = (date: string) =>
  shift(date, -((new Date(stamp(date)).getUTCDay() + 6) % 7));

function startOf(date: string, range: VolumeRange) {
  if (range === "week") return monday(date);
  return range === "month"
    ? date.slice(0, 7) + "-01"
    : date.slice(0, 4) + "-01-01";
}

function shiftMonthStart(start: string, months: number) {
  const date = new Date(stamp(start));
  return iso(date.setUTCMonth(date.getUTCMonth() + months, 1));
}

function after(start: string, range: VolumeRange) {
  return range === "week"
    ? shift(start, 7)
    : shiftMonthStart(start, range === "year" ? 12 : 1);
}

// Keep the focused weekday or month/day when paging, so switching back
// to a shorter range doesn't unexpectedly send the user to January.
function focusIn(range: VolumeRange, start: string, focus: string) {
  if (range === "week")
    return shift(start, (stamp(focus) - stamp(monday(focus))) / dayMs);
  const month =
    range === "year"
      ? start.slice(0, 4) + focus.slice(4, 7)
      : start.slice(0, 7);
  return earlier(
    month + focus.slice(7),
    shift(after(month + "-01", "month"), -1),
  );
}

function bucketStarts(
  start: string,
  end: string,
  grouping: "day" | "week" | "month",
) {
  const dates: string[] = [];
  let date = start;
  while (date <= end) {
    dates.push(date);
    // Clip the first week to the page, then resume at the next Monday.
    date =
      grouping === "month"
        ? after(date, "month")
        : grouping === "week"
          ? shift(monday(date), 7)
          : shift(date, 1);
  }
  return dates;
}

function period(
  range: VolumeRange,
  start: string,
  limit: string,
  alignedDays?: number[],
) {
  const end = shift(after(start, range), -1);
  const through = earlier(end, limit);
  const grouping =
    range === "year" ? "month" : range === "month" ? "week" : "day";
  const dates = alignedDays ? [start] : bucketStarts(start, end, grouping);
  if (alignedDays) {
    // Compare the same day numbers even when the preceding month began on
    // another weekday. Clip short months and include any trailing days.
    for (const day of alignedDays.slice(1)) {
      const date = shift(start, day - 1);
      if (date <= end) dates.push(date);
    }
  }
  return {
    start,
    end,
    through,
    dates,
    ends: dates.map((_, i) => (dates[i + 1] ? shift(dates[i + 1], -1) : end)),
    mode: range === "year" ? ("month" as const) : ("day" as const),
    days: (stamp(through) - stamp(start)) / dayMs + 1,
  };
}

export function rollingWindows(days: number, today: string) {
  const window = (through: string): CalendarWindow => {
    const start = shift(through, 1 - days);
    const dates = bucketStarts(start, through, "day");
    return {
      start,
      end: through,
      through,
      dates,
      ends: dates,
      mode: "day",
      days,
    };
  };
  return { current: window(today), previous: window(shift(today, -days)) };
}

export function volumeWindows(
  range: VolumeRange,
  anchor: string,
  today: string,
  compareFullWeek = false,
) {
  const focus = earlier(anchor, today);
  const start = startOf(focus, range);
  const current = period(range, start, today);
  const prevEnd = shift(start, -1);
  const prevStart = startOf(prevEnd, range);
  // Weekly summary cards compare against Monday–Sunday even midweek.
  const alignDays =
    current.through < current.end && !(range === "week" && compareFullWeek);
  const cutoff = alignDays ? focusIn(range, prevStart, today) : prevEnd;
  const previous = period(
    range,
    prevStart,
    cutoff,
    range === "month"
      ? current.dates.map((date) => Number(date.slice(8)))
      : undefined,
  );
  const next = shift(current.end, 1);
  return {
    current,
    previous,
    back: focusIn(range, prevStart, focus),
    next: next <= today ? earlier(focusIn(range, next, focus), today) : null,
  };
}

// A six-month page ends in the focused month. Plans cover the whole page,
// while measured load stops at today's date.
export function loadWindow(range: LoadRange, anchor: string, today: string) {
  const focus = earlier(anchor, today);
  const start =
    range === "6m" ? shiftMonthStart(focus, -5) : startOf(focus, range);
  const nextStart =
    range === "6m" ? shiftMonthStart(focus, 1) : after(start, range);
  const end = shift(nextStart, -1);
  const grouping = loadGrouping[range];
  const dates = bucketStarts(start, end, grouping);
  const page = (direction: -1 | 1) =>
    range === "6m"
      ? focusIn("month", shiftMonthStart(focus, 6 * direction), focus)
      : focusIn(
          range,
          direction === 1 ? nextStart : startOf(shift(start, -1), range),
          focus,
        );
  return {
    start,
    end,
    through: earlier(end, today),
    dates,
    ends: dates.map((_, i) => shift(dates[i + 1] ?? nextStart, -1)),
    grouping,
    back: page(-1),
    next: nextStart > today ? null : earlier(page(1), today),
  };
}

export function volumeSeries(
  window: Pick<
    ReturnType<typeof period>,
    "start" | "dates" | "through" | "ends"
  >,
  rows: readonly { time: string; value: number | null }[],
) {
  const { dates, ends, through } = window;
  const totals = new Map<number, number>();
  for (const row of rows) {
    const date = row.time.slice(0, 10);
    if (
      date < window.start ||
      date > through ||
      row.value == null ||
      !Number.isFinite(row.value)
    )
      continue;
    const x = ends.findIndex((end) => date <= end);
    if (x >= 0) totals.set(x, (totals.get(x) ?? 0) + Math.max(0, row.value));
  }
  const points = dates.flatMap((date, x) => {
    const value = totals.get(x);
    return value == null ? [] : [{ date, value, x }];
  });
  const summary = points.length
    ? points.reduce((sum, point) => sum + point.value, 0)
    : null;
  return { dates, ends, through, points, summary };
}

// Supply a zero for rest days, but never turn a future observation into zero.
export function loadSeries(
  window: ReturnType<typeof loadWindow>,
  rows: readonly { date: string; value: number }[],
  planned = false,
) {
  const through = planned ? window.end : window.through;
  const data = rows.filter((row) => {
    const date = row.date.slice(0, 10);
    return (
      date >= window.start && date <= through && Number.isFinite(row.value)
    );
  });
  const series = volumeSeries({ ...window, through }, [
    ...window.dates.map((time) => ({ time, value: 0 })),
    ...data.map((row) => ({ time: row.date, value: row.value })),
  ]);
  return { ...series, hasData: data.length > 0 };
}

// Weekly snapshots fill missing days with zero. Keep those ticks when either
// series has a bar, but avoid rendering an artificial 0–1 axis for an empty week.
export function hasLoadBars(
  current: ReturnType<typeof loadSeries>,
  planned?: ReturnType<typeof loadSeries>,
) {
  return (current.summary ?? 0) > 0 || (planned?.summary ?? 0) > 0;
}

type CalendarWindow = ReturnType<typeof period>;

// The summary endpoint returns averages per day (or per month for a year).
// Keep each reading equally weighted, even across partial calendar weeks.
export function averageSeries(
  window: CalendarWindow,
  rows: readonly { time: string; value: number | null }[],
) {
  const valid = rows.filter(
    (row) => row.value != null && row.value > 0 && Number.isFinite(row.value),
  );
  const sums = volumeSeries(window, valid);
  const counts = volumeSeries(
    window,
    valid.map(({ time }) => ({ time, value: 1 })),
  );
  const points = sums.points.map((p, i) => ({
    ...p,
    value: p.value / counts.points[i].value,
  }));
  return {
    ...sums,
    points,
    summary: counts.summary ? (sums.summary ?? 0) / counts.summary : null,
  };
}

// Strength history uses 30-day blocks for compatibility. Blocks
// never overlap. The first partial block is clipped when assigning buckets.
export function strengthChunks(start: string, through: string) {
  const ends: string[] = [];
  for (let end = through; end >= start; end = shift(end, -30)) ends.push(end);
  return ends;
}

// A single 30-day block already covers a week and its comparison. For
// longer windows keep the primary read independent of comparison settings.
export function strengthCalendarReads(
  { current, previous }: { current: CalendarWindow; previous: CalendarWindow },
  compare: boolean,
) {
  const reuseCurrent = compare && previous.start >= shift(current.through, -29);
  return {
    currentEnds: strengthChunks(current.start, current.through),
    previousEnds:
      compare && !reuseCurrent
        ? strengthChunks(previous.start, previous.through)
        : [],
    reuseCurrent,
  };
}

type StrengthDay = {
  date: string;
  sessions: number;
  totalVolumeKg: number;
  totalSets: number;
  warmupSets?: number;
  workingSets?: number;
  failureSets?: number;
};

// Validate both current and optional history at the query boundary. An invalid
// day must not turn into a partial total, a zero bar or a render-time exception.
export function validateStrengthSummary<T extends {
  current: Omit<StrengthDay, "date">;
  previous: Omit<StrengthDay, "date">;
  daily: StrengthDay[];
  earlierDaily?: StrengthDay[];
}>(data: T | null | undefined) {
  if (data == null) return null;
  const validBucket = (row: Omit<StrengthDay, "date">) =>
    Number.isFinite(row?.totalVolumeKg) &&
    Number.isFinite(row?.sessions) &&
    Number.isFinite(row?.totalSets) &&
    [row.warmupSets, row.workingSets, row.failureSets].every(
      (value) => value == null || Number.isFinite(value),
    );
  const validDays = (rows: StrengthDay[]) =>
    Array.isArray(rows) &&
    rows.every((day) => typeof day?.date === "string" && validBucket(day));
  if (
    !validBucket(data.current) ||
    !validBucket(data.previous) ||
    !validDays(data.daily) ||
    (data.earlierDaily != null && !validDays(data.earlierDaily))
  ) {
    throw new Error("Invalid strength summary");
  }
  return data;
}

export function strengthSeries(
  window: CalendarWindow,
  days: readonly StrengthDay[],
) {
  const totals = window.dates.map((date) =>
    date > window.through
      ? null
      : {
          date,
          sessions: 0,
          totalVolumeKg: 0,
          totalSets: 0,
          warmupSets: 0,
          workingSets: 0,
          failureSets: 0,
        },
  );
  for (const day of days) {
    if (day.date < window.start || day.date > window.through) continue;
    const bucket = totals[window.ends.findIndex((end) => day.date <= end)];
    if (!bucket) continue;
    bucket.sessions += day.sessions;
    bucket.totalVolumeKg += day.totalVolumeKg;
    bucket.totalSets += day.totalSets;
    const warmup = day.warmupSets ?? 0;
    const failure = day.failureSets ?? 0;
    bucket.warmupSets += warmup;
    bucket.workingSets +=
      day.workingSets ?? Math.max(0, day.totalSets - warmup - failure);
    bucket.failureSets += failure;
  }
  return totals;
}

// The endpoint returns 30 current days plus up to 360 earlier days.
// Newest first, so a year with comparison needs at most two parallel reads.
export function strengthHistoryBatches(ends: readonly string[]) {
  const batches: string[][] = [];
  for (let i = 0; i < ends.length; i += 13) {
    batches.push(ends.slice(i, i + 13));
  }
  return batches;
}

export async function readStrengthHistory<T extends { date: string }>(
  ends: readonly string[],
  signal: AbortSignal,
  load: (
    end: string,
    earlierDays: number,
  ) => Promise<{ daily: T[]; earlierDaily?: T[] } | null | undefined>,
) {
  const daily: T[] = [];
  for (let i = 0; i < ends.length; i++) {
    if (signal.aborted) throw signal.reason ?? new Error("Cancelled");
    const earlierDays = (ends.length - i - 1) * 30;
    const page = await load(ends[i], earlierDays);
    if (!page || !Array.isArray(page.daily)) {
      throw new Error("Missing daily strength data");
    }
    daily.unshift(...page.daily);
    if (!earlierDays) break;
    if (page.earlierDaily?.length === earlierDays) {
      daily.unshift(...page.earlierDaily);
      break;
    }
    // Older servers ignore earlierDays. Fetch only the missing blocks, in
    // order, without starting a second burst of requests after a failure.
  }
  return { daily };
}
