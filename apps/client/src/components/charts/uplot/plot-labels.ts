import type uPlot from "uplot";

/**
 * Keep the grid full-width. Extend the domain only on the side occupied
 * by in-plot ticks, including when days are already padded for bars.
 */
export function insetPlotRange(
  [min, max]: [number, number],
  width: number,
  inset: number,
  side: "left" | "right",
): [number, number] {
  if (width <= inset || max <= min) return [min, max];
  const extra = (max - min) * inset / (width - inset);
  return side === "left" ? [min - extra, max] : [min, max + extra];
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// A monotone spline stays within each pair of endpoints. Include the
// projected series as well as history, even for dashed lines.
export function plotObstacles(plot: uPlot): Box[] {
  const blocks: Box[] = [];
  const [dates, ...series] = plot.data;
  for (const values of series) {
    let prev: { x: number; y: number } | undefined;
    values.forEach((value, index) => {
      if (value == null || !Number.isFinite(value)) return;
      const x = plot.valToPos(dates[index], "x", true);
      const y = plot.valToPos(value, "y", true);
      blocks.push({
        left: prev?.x ?? x,
        right: x,
        top: Math.min(prev?.y ?? y, y),
        bottom: Math.max(prev?.y ?? y, y),
      });
      prev = { x, y };
    });
  }
  return blocks;
}

export function placeBandLabel(
  band: Box,
  { width, height, gap }: { width: number; height: number; gap: number },
  obstacles: Box[],
  preferred: "top" | "bottom",
) {
  const inset = Math.max(0, Math.min(gap, (band.bottom - band.top - height) / 2));
  const top = band.top + inset;
  const bottom = band.bottom - height - inset;
  const start = preferred === "top" ? top : bottom;
  const end = preferred === "top" ? bottom : top;
  const right = Math.max(band.left, band.right - width - gap);
  const steps = Math.max(1, Math.ceil((bottom - top) / gap));
  let best = { x: right, y: start, hits: Infinity };
  for (let i = 0; i <= steps; i++) {
    const y = start + (end - start) * (i / steps);
    const blocks = obstacles.filter(b => b.top < y + height + gap && b.bottom > y - gap);
    // A free interval either reaches the right edge or ends before a segment.
    const candidates = [right, ...blocks.map(b => b.left - gap - width).sort((a, b) => b - a)];
    for (const x of candidates) {
      if (x < band.left || x > right) continue;
      const hits = blocks.filter(b => b.left < x + width + gap && b.right > x - gap).length;
      if (hits < best.hits) best = { x, y, hits };
      if (hits === 0) return best;
    }
  }
  return best;
}

export function drawBandLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  band: Box,
  obstacles: Box[],
  preferred: "top" | "bottom",
  ratio: number,
  background: string,
) {
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const metrics = ctx.measureText(text);
  const width = Math.ceil(metrics.width);
  const height = Math.ceil(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent);
  const position = placeBandLabel(band, { width, height, gap: 3 * ratio }, obstacles, preferred);
  const baseline = position.y + metrics.actualBoundingBoxAscent;
  // Dense or flat data can occupy every candidate. Keep the label readable.
  if (position.hits) {
    ctx.strokeStyle = background;
    ctx.lineWidth = 3 * ratio;
    ctx.lineJoin = "round";
    ctx.strokeText(text, position.x, baseline);
  }
  ctx.fillText(text, position.x, baseline);
  ctx.restore();
}
