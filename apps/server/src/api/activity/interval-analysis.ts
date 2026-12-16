type Sample = {
  elapsedSec: number;
  powerWatts: number | null;
  heartRateBpm: number | null;
  speedMps: number | null;
  paused?: boolean;
};
type Metric = 'power' | 'heartRate' | 'pace';
type Window = { startSec: number; endSec: number };
interface Options {
  windows: Window[];
  metric: Metric;
  rule?:
    | { above: number; minSeconds: number }
    | { below: number; minSeconds: number };
  sampleSec?: number | null;
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const metrics = ['power', 'heartRate', 'pace'] as const;
function read(s: Sample, metric: Metric) {
  const value =
    metric === 'power'
      ? s.powerWatts
      : metric === 'heartRate'
        ? s.heartRateBpm
        : s.speedMps;
  if (
    value == null ||
    !Number.isFinite(value) ||
    value < 0 ||
    (metric !== 'power' && value === 0)
  )
    return null;
  return metric === 'pace' ? 1000 / value : value;
}

// A sample is held until the next timestamp. At a recording outage or
// end-of-file, at most one nominal sample interval is attributed to it.
export function analyzeIntervals(input: readonly Sample[], options: Options) {
  const { metric, rule, windows } = options;
  const step =
    options.sampleSec && options.sampleSec > 0 ? options.sampleSec : 1;
  const sorted = [
    ...new Map(
      input
        .filter((s) => Number.isFinite(s.elapsedSec) && s.elapsedSec >= 0)
        .map((s) => [s.elapsedSec, s]),
    ).values(),
  ].sort((a, b) => a.elapsedSec - b.elapsedSec);
  const spans = sorted.map((s, i) => {
    const next = sorted[i + 1]?.elapsedSec;
    const end =
      next !== undefined && next - s.elapsedSec <= step * 3
        ? next
        : s.elapsedSec + step;
    return { s, start: s.elapsedSec, end };
  });
  const events: {
    startSec: number;
    endSec: number;
    durationSec: number;
    windowIndex: number;
  }[] = [];
  let active: Window | null = null;
  function finish() {
    if (rule && active && active.endSec - active.startSec >= rule.minSeconds) {
      const start = active.startSec;
      const windowIndex = windows.findIndex(
        (w) => start >= w.startSec && start < w.endSec,
      );
      if (windowIndex !== -1)
        events.push({
          ...active,
          durationSec: round(active.endSec - start),
          windowIndex,
        });
    }
    active = null;
  }
  if (rule) {
    for (const { s, start, end } of spans) {
      const v = read(s, metric);
      if (active && start !== active.endSec) finish();
      if (
        !s.paused &&
        v !== null &&
        ('above' in rule ? v > rule.above : v < rule.below)
      )
        active = { startSec: active?.startSec ?? start, endSec: end };
      else finish();
    }
    finish();
  }
  const results = windows.map(({ startSec, endSec }, index) => {
    const midpoint = (startSec + endSec) / 2;
    const coverage = metrics.map((key) => {
      let valid = 0,
        gap = 0,
        last = startSec,
        sum = 0,
        early = 0,
        earlySeconds = 0;
      for (const { s, start, end } of spans) {
        if (start >= endSec) break;
        if (s.paused || end <= startSec) continue;
        const v = read(s, key);
        if (v === null) continue;
        const a = Math.max(start, startSec),
          b = Math.min(end, endSec);
        gap = Math.max(gap, a - last);
        last = b;
        valid += b - a;
        sum += v * (b - a);
        const seconds = Math.max(0, Math.min(b, midpoint) - a);
        early += seconds * v;
        earlySeconds += seconds;
      }
      const lateSeconds = valid - earlySeconds;
      const drift =
        earlySeconds > 0 && lateSeconds > 0
          ? round((sum - early) / lateSeconds - early / earlySeconds)
          : null;
      return {
        metric: key,
        validSeconds: round(valid),
        validPercent: round((valid * 100) / (endSec - startSec)),
        longestGapSec: round(Math.max(gap, endSec - last)),
        mean: valid ? round(sum / valid) : null,
        drift,
      };
    });
    const selected = coverage.find((c) => c.metric === metric)!;
    return {
      index,
      startSec,
      endSec,
      mean: selected.mean,
      drift: selected.drift,
      coverage: coverage.map(({ mean, drift, ...v }) => v),
      eventCount: events.filter((e) => e.windowIndex === index).length,
    };
  });
  return {
    eventCount: events.length,
    windows: results,
    events,
    nominalSampleSec: step,
  };
}
