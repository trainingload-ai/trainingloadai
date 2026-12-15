// Uncorrected RMSSD (ms), 10-second resting ECG. Original bins containing adults.
// Tegegne et al., Table 1, https://doi.org/10.1177/2047487319872567
export const ECG_RMSSD = [
  {
    min: 15,
    women: { median: 60.7, p2: 12.4, p98: 225.9 },
    men: { median: 59.9, p2: 9.8, p98: 213.2 },
  },
  {
    min: 20,
    women: { median: 52.1, p2: 11.3, p98: 205.5 },
    men: { median: 47.6, p2: 9.6, p98: 174 },
  },
  {
    min: 25,
    women: { median: 47.5, p2: 11.5, p98: 180.7 },
    men: { median: 42.3, p2: 10.1, p98: 172.7 },
  },
  {
    min: 30,
    women: { median: 42.3, p2: 11.5, p98: 161 },
    men: { median: 36.9, p2: 10.2, p98: 140.8 },
  },
  {
    min: 35,
    women: { median: 37.9, p2: 10.8, p98: 141.9 },
    men: { median: 32.8, p2: 8.6, p98: 123.8 },
  },
  {
    min: 40,
    women: { median: 33.9, p2: 9.7, p98: 123.7 },
    men: { median: 29, p2: 8.1, p98: 105.5 },
  },
  {
    min: 45,
    women: { median: 29.2, p2: 8.3, p98: 109.5 },
    men: { median: 26, p2: 7.1, p98: 95.5 },
  },
  {
    min: 50,
    women: { median: 26.6, p2: 7.5, p98: 96.3 },
    men: { median: 23.7, p2: 6.7, p98: 87.5 },
  },
  {
    min: 55,
    women: { median: 22.5, p2: 6.7, p98: 83.6 },
    men: { median: 21, p2: 5.5, p98: 89.5 },
  },
  {
    min: 60,
    women: { median: 20.5, p2: 5.5, p98: 79.3 },
    men: { median: 19.1, p2: 4.8, p98: 86.6 },
  },
  {
    min: 65,
    women: { median: 17.8, p2: 5, p98: 83 },
    men: { median: 17.7, p2: 4.87, p98: 110.5 },
  },
  {
    min: 70,
    women: { median: 18.3, p2: 5, p98: 115.8 },
    men: { median: 16, p2: 4.7, p98: 161.9 },
  },
  {
    min: 75,
    women: { median: 16.1, p2: 3.5, p98: 106.2 },
    men: { median: 14.9, p2: 3.7, p98: 130.3 },
  },
] as const;

export function ecgReference(age: number) {
  if (!Number.isInteger(age) || age < 18 || age > 91) return undefined;
  return ECG_RMSSD.findLast((row) => age >= row.min);
}

export function parseAge(input: string) {
  const age = Number(input);
  return /^\d+$/.test(input.trim()) && age >= 18 && age <= 95 ? age : null;
}

function inRange(value: number | null): value is number {
  return value !== null && value >= 5 && value <= 250;
}

export function parseHrv(input: string) {
  const ms = Number(input);
  return /^\d+(?:\.\d+)?$/.test(input.trim()) && inRange(ms) ? ms : null;
}

export function compareHrv(
  today: number | null,
  baseline: number | null,
  matched: boolean,
) {
  if (!matched || !inRange(today) || !inRange(baseline)) return null;
  const change = today - baseline;
  return { change, percent: (change / baseline) * 100 };
}
