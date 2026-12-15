import type messages from "@trainingloadai/messages/docs/en.json";
import { formatClock, KM_PER_MILE } from "@/lib/running-pace";
import type { BandSettings, evaluateBand } from "./settings";

export type ToolCopy = typeof messages.paceBandGenerator.tool;
type Band = NonNullable<ReturnType<typeof evaluateBand>["band"]>;

// A marathon at kilometer intervals fits on one 200 mm strip.
// Longer races distribute rows evenly across at most five strips.
const MAX_ROWS = 43;

export function strategyLabel(factor: number, copy: ToolCopy) {
  const name =
    copy.strategy[factor < 0 ? "negative" : factor > 0 ? "positive" : "even"];
  return name + " " + (factor > 0 ? "+" : "") + factor + copy.band.percentage;
}

export function makeStrips(band: Band, fields: BandSettings, copy: ToolCopy) {
  const { km, mi, elapsed, finish } = copy.band;
  const both = fields.interval === "both";
  const miles = fields.interval === "mi";
  const headers = both ? [km, mi, elapsed] : [miles ? mi : km, elapsed];
  const distance = band.rows.at(-1)!.km;
  const milePrecision = miles && fields.race === "custom" ? 4 : 2;
  const mileMarker = (km: number) =>
    String(Number((km / KM_PER_MILE).toFixed(milePrecision)));
  const distanceText = [distance, km, "/", mileMarker(distance), mi].join(" ");
  const title =
    fields.title.trim() ||
    (fields.race === "custom" ? distance + " " + km : copy.races[fields.race]);
  const rows = band.rows.map((row, index) => {
    const kmText = String(row.km);
    const miText = mileMarker(row.km);
    return {
      // A short last fraction can round to the previous marker and time.
      // Mark the finish before pagination so only one row gets this label.
      finishLabel: index === band.rows.length - 1 ? finish : null,
      cells: [
        ...(both ? [kmText, miText] : [miles ? miText : kmText]),
        formatClock(row.elapsedSec),
      ],
    };
  });
  const count = Math.ceil(rows.length / MAX_ROWS);
  const length = Math.ceil(rows.length / count);
  return Array.from({ length: count }, (_, index) => ({
    title,
    distanceText,
    strategy: strategyLabel(Number(fields.split), copy),
    target: finish + " " + formatClock(band.effectiveGoalSec),
    headers,
    rows: rows.slice(index * length, (index + 1) * length),
    number: count > 1 ? index + 1 + " / " + count : "",
  }));
}

export type Strips = ReturnType<typeof makeStrips>;

export function downloadStrips(strips: Strips, copy: ToolCopy) {
  // 32 × 200 mm at 300 pixels per inch, with one canvas per download.
  const width = 378,
    height = 2362;
  const canvas = document.createElement("canvas");
  canvas.width = width * strips.length;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, height);
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "black";
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    maxWidth: number,
    align: CanvasTextAlign = "center",
  ) {
    if (!ctx) return;
    ctx.font = "bold " + size + "px Arial, sans-serif";
    ctx.textAlign = align;
    ctx.fillText(value, x, y, maxWidth);
  }
  for (const strip of strips) {
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 10]);
    ctx.strokeRect(3, 3, width - 6, height - 6);
    ctx.beginPath();
    ctx.moveTo(10, 2140);
    ctx.lineTo(width - 10, 2140);
    ctx.stroke();
    ctx.fillStyle = "black";
    ctx.fillRect(11, 11, width - 22, 213);
    ctx.fillStyle = "white";
    ctx.font = "bold 30px Arial, sans-serif";
    if (ctx.measureText(strip.title).width > 380) {
      const chars = Array.from(strip.title);
      const mid = Math.ceil(chars.length / 2);
      text(chars.slice(0, mid).join(""), 189, 32, 27, 336);
      text(chars.slice(mid).join(""), 189, 62, 27, 336);
    } else {
      text(strip.title, 189, 46, 35, 336);
    }
    text(strip.distanceText, 189, 98, 29, 334);
    text(strip.strategy, 189, 144, 30, 334);
    text(strip.target, 189, 194, 37, 334);
    const columns = strip.headers.length;
    function cells(values: string[], y: number) {
      const dual = columns === 3;
      text(values[0], 19, y, dual ? 27 : 35, dual ? 85 : 143, "left");
      if (dual) text(values[1], 199, y, 26, 92, "right");
      text(
        values[columns - 1],
        359,
        y,
        dual ? 32 : 39,
        dual ? 150 : 193,
        "right",
      );
    }
    ctx.fillStyle = "black";
    cells(strip.headers, 259);
    const labelHeight = 34;
    const step = Math.min(96, (1820 - labelHeight) / strip.rows.length);
    strip.rows.forEach(({ cells: values, finishLabel }, index) => {
      const y = 292 + step * index;
      ctx.fillStyle = "black";
      ctx.fillRect(15, y, width - 30, finishLabel ? step + labelHeight : 1);
      if (finishLabel) {
        ctx.fillStyle = "white";
        text(finishLabel, 19, y + labelHeight / 2 + 1, 28, 143, "left");
      }
      cells(values, y + (finishLabel ? labelHeight : 0) + step / 2 + 1);
    });
    ctx.fillStyle = "black";
    text(copy.band.tape + " " + strip.number, 189, 2220, 32, 338);
    text(copy.band.brand, 189, 2280, 29, 338);
    ctx.translate(width, 0);
  }
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  if (link.href === "data:,") throw new Error();
  link.download = copy.filename;
  link.click();
}
