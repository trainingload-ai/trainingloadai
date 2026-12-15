// From apps/docs: node --experimental-strip-types scripts/generate-grade-pace-images.mjs
import sharp from "sharp";
import { gradeFactors } from "../src/lib/grade-adjusted-pace.ts";
import { readFile } from "node:fs/promises";

const messages = JSON.parse(
  await readFile("../../packages/messages/docs/en.json", "utf8"),
).gradeAdjustedPaceCalculator;
const { graphic, calculator } = messages;
const ink = "#132a36";
const muted = "#495c67";
const teal = "#007964";
const amber = "#b84410";
const x = (grade) => 628 + 25 * grade;
const y = (factor) => 757 - (factor - 0.25) * 198;
const ticks = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
const label = (
  x,
  y,
  text,
  size = 26,
  color = ink,
  weight = 500,
  align = "start",
) =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${align}">${String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</text>`;
function curve(model) {
  const points = ticks(161, (i) => {
    const grade = i / 4 - 20;
    return `${x(grade)},${y(gradeFactors(grade)[model])} `;
  });
  const style =
    model === "empirical"
      ? `stroke="${teal}"`
      : `stroke="${amber}" stroke-dasharray="14 12"`;
  return `<polyline fill="none" ${style} stroke-linejoin="round" stroke-width="7" points="${points}" />`;
}
const plot = curve("empirical") + curve("minetti");
const chart = [
  label(60, 80, graphic.title, 54, ink, 700),
  label(60, 132, graphic.subtitle, 32, muted),
  label(1140, 74, graphic.brand, 30, teal, 700, "end"),
  `<path d="M60 192h65" stroke="${teal}" stroke-width="7"/>`,
  label(145, 201, calculator.empirical, 28, ink, 600),
  `<path d="M500 192h65" stroke="${amber}" stroke-dasharray="14 12" stroke-width="7"/>`,
  label(585, 201, calculator.minetti, 28, ink, 600),
  ticks(5, (i) => {
    const factor = (i + 1) * 0.5;
    return (
      `<path d="M128 ${y(factor)}h1000" stroke="${factor === 1 ? "#80939b" : "#d3dee0"}" stroke-width="2"/>` +
      label(108, y(factor) + 9, factor.toFixed(1) + "×", 25, muted, 500, "end")
    );
  }),
  ticks(9, (i) => {
    const grade = 5 * i - 20;
    return (
      `<path d="M${x(grade)} 246V740" stroke="#d3dee0" stroke-width="2"/>` +
      label(
        x(grade),
        779,
        (grade > 0 ? "+" : "") + grade + "%",
        24,
        muted,
        500,
        "middle",
      )
    );
  }),
  plot,
  label(60, 853, graphic.note, 27, ink, 600),
  label(1140, 853, graphic.axis, 26, muted, 500, "end"),
].join("");
const og = [
  label(64, 87, graphic.brand, 36, teal, 700),
  label(64, 183, graphic.ogTitle, 62, ink, 700),
  label(64, 295, graphic.example, 40, ink, 600),
  label(56, 442, graphic.answer, 110, teal, 700),
  label(64, 505, graphic.label, 34, muted),
  `<g transform="translate(540 121) scale(.52 .55)">
    <path d="M128 ${y(1)}h1000" stroke="#80939b" stroke-width="3"/>
    ${plot}
  </g>`,
  label(64, 578, calculator.empirical, 26, muted, 600),
].join("");
async function render(height, body, file) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" font-family="Arial, sans-serif"><rect width="1200" height="${height}" fill="#ffffff"/>${body}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}
await render(
  900,
  chart,
  "public/images/charts/grade-adjusted-pace-gap-curve-chart.png",
);
await render(630, og, "public/og/grade-adjusted-pace-calculator.png");
