/** Constant-space statistics for a numeric series, including zero samples. */
export class SeriesStatistics {
  count = 0;
  sum = 0;
  min = 0;
  max = 0;

  add(value: number | null | undefined): void {
    if (value == null || !Number.isFinite(value)) return;
    if (!this.count || value < this.min) this.min = value;
    if (!this.count || value > this.max) this.max = value;
    this.count++;
    this.sum += value;
  }

  get average(): number {
    return this.count ? this.sum / this.count : 0;
  }
}
