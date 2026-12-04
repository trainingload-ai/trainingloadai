import dayjs = require('dayjs');
import utc = require('dayjs/plugin/utc');
import timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);
export const circularDelta = (a: number, b: number) =>
  ((((a - b + 12) % 24) + 24) % 24) - 12;
const clock = (hour: number) => ((hour % 24) + 24) % 24;

export function quantile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  return (
    sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower)
  );
}

/** Find the entire minimizer set, including even-sample median arcs. */
export function circularMedian(values: number[]): number | null {
  if (!values.length) return null;
  const breaks = [
    ...new Set(values.flatMap((v) => [clock(v), clock(v + 12)])),
  ].sort((a, b) => a - b);
  const loss = (x: number) =>
    values.reduce((sum, v) => sum + Math.abs(circularDelta(v, x)), 0);
  const losses = breaks.map(loss);
  const minimum = Math.min(...losses);
  const optimal = losses.map((v) => Math.abs(v - minimum) < 1e-8);
  if (optimal.every(Boolean)) return null;
  const arcs: Array<[number, number]> = [];
  for (let i = 0; i < breaks.length; i++) {
    if (!optimal[i]) continue;
    const prev = (i - 1 + breaks.length) % breaks.length;
    if (optimal[prev]) continue;
    let end = i;
    while (optimal[(end + 1) % breaks.length]) end++;
    const startHour = breaks[i];
    const endHour =
      breaks[end % breaks.length] + (end >= breaks.length ? 24 : 0);
    arcs.push([startHour, endHour]);
  }
  if (arcs.length !== 1 || arcs[0][1] - arcs[0][0] > 2 + 1e-8) return null;
  return clock((arcs[0][0] + arcs[0][1]) / 2);
}

export function distribution(values: number[]) {
  const midpoint = circularMedian(values);
  if (midpoint == null) return { midpoint: null, iqr: null };
  const differences = values.map((v) => circularDelta(v, midpoint));
  return {
    midpoint,
    iqr: quantile(differences, 0.75) - quantile(differences, 0.25),
  };
}

export function localTiming(
  start: Date,
  end: Date,
  zone?: string | null,
  offset?: number | null,
) {
  let validZone = false;
  if (zone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      validZone = true;
    } catch {
      /* Keep missing timezone explicit. */
    }
  }
  const wake = new Date(end.getTime() - 1);
  const midpoint = new Date((start.getTime() + end.getTime()) / 2);
  if (validZone) {
    const middle = dayjs(midpoint).tz(zone!);
    return {
      date: dayjs(wake).tz(zone!).format('YYYY-MM-DD'),
      midpoint: middle.hour() + middle.minute() / 60 + middle.second() / 3600,
      offset: dayjs(wake).tz(zone!).utcOffset() * 60,
      zone: zone!,
      reliable: true,
    };
  }
  const validOffset =
    offset != null && Number.isFinite(offset) && Math.abs(offset) <= 14 * 3600;
  const seconds = validOffset ? offset! : 0;
  const shifted = new Date(midpoint.getTime() + seconds * 1000);
  return {
    date: new Date(wake.getTime() + seconds * 1000).toISOString().slice(0, 10),
    midpoint:
      shifted.getUTCHours() +
      shifted.getUTCMinutes() / 60 +
      shifted.getUTCSeconds() / 3600,
    offset: validOffset ? seconds : null,
    zone: null,
    reliable: validOffset,
  };
}

/** Instantiate local clock endpoints separately so DST does not assume 24-hour days. */
export function overlapsHabitualWindow(
  start: number,
  end: number,
  date: string,
  midpoint: number,
  widthHours: number,
  zone: string | null,
  offset: number | null,
) {
  const instant = (day: string, hours: number) => {
    const dayShift = Math.floor(hours / 24);
    const seconds = Math.round(clock(hours) * 3600);
    const local = `${shiftDate(day, dayShift)}T${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    return zone
      ? dayjs.tz(local, zone).valueOf()
      : Date.parse(`${local}Z`) - (offset ?? 0) * 1000;
  };
  for (
    let day = shiftDate(date, -2);
    day <= shiftDate(date, 1);
    day = shiftDate(day, 1)
  ) {
    const a = instant(day, midpoint - widthHours / 2);
    const b = instant(day, midpoint + widthHours / 2);
    if (Math.min(end, b) > Math.max(start, a)) return true;
  }
  return false;
}
