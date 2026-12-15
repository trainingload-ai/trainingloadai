// From apps/docs: node --experimental-strip-types scripts/generate-hrv-charts.mjs
import sharp from "sharp";
import en from "@trainingloadai/messages/docs/en.json" with { type: "json" };
import { ECG_RMSSD } from "../src/lib/hrv-norms.ts";

const { age, chart } = en.hrvNumbersByAge;
const ink = "#132328",
  teal = "#00695c",
  muted = "#475a63";
const groups = [
  ["women", teal],
  ["men", ink],
];

function label(
  x,
  y,
  content,
  size,
  fill = ink,
  weight = 400,
  anchor = "start",
) {
  const escaped = String(content)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return `<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escaped}</text>`;
}
function band(min) {
  return (min === 75 ? age.oldest : age.band)
    .replace("{min}", min)
    .replace("{max}", min + 4);
}

async function draw(height, path, plot) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}">
    <rect width="1200" height="${height}" fill="#fff"/>
    ${label(54, 78, chart.title, 56, ink, 700)}
    ${label(54, 127, chart.subtitle, 30, muted)}
    ${label(1146, 68, chart.brand, 28, teal, 700, "end")}
    ${plot.join("")}
    ${label(54, height - 36, chart.source, 22, muted)}
    </svg>`;
  await sharp(Buffer.from(svg))
    .png()
    .toFile(new URL("../public/" + path, import.meta.url).pathname);
}

const full = [label(54, 189, chart.age, 25, ink, 700)];
for (const [i, [key, color]] of groups.entries()) {
  const x = 240 + i * 470;
  full.push(label(x, 189, age[key], 26, color, 700));
  for (const [j, row] of ECG_RMSSD.entries()) {
    const y = 233 + j * 46;
    if (!i) full.push(label(54, y, band(row.min), 25, ink, 700));
    const median = row[key].median;
    full.push(
      `<rect x="${x}" y="${y - 18}" width="${median * 5.35}" height="18" fill="${color}"/>`,
      label(x + 417, y, median.toFixed(1), 26, color, 700, "end"),
    );
  }
}
full.push(label(54, 826, chart.note, 23, muted));
await draw(900, "images/charts/hrv-numbers-by-age-rmssd-chart.png", full);

const social = [];
for (const [i, [key, color]] of groups.entries()) {
  const x = 825 + i * 185;
  social.push(
    `<rect x="${x}" y="106" width="24" height="20" fill="${color}"/>`,
    label(x + 34, 126, age[key], 26, color, 700),
  );
}
for (const tick of [0, 20, 40, 60]) {
  const y = 480 - tick * 4.6;
  social.push(
    label(80, y + 8, tick, 23, muted, 400, "end"),
    `<line x1="98" y1="${y}" x2="1150" y2="${y}" stroke="#dfe5e6"/>`,
  );
}
for (const [j, row] of ECG_RMSSD.entries()) {
  const x = 140 + j * 81;
  for (const [i, [key, color]] of groups.entries()) {
    const height = row[key].median * 4.6;
    social.push(
      `<rect x="${x - 24 + i * 26}" y="${480 - height}" width="22" height="${height}" fill="${color}"/>`,
    );
  }
  social.push(label(x, 516, band(row.min), 22, ink, 700, "middle"));
}
social.push(label(623, 553, chart.age, 23, muted, 400, "middle"));
await draw(630, "og/blog-hrv-numbers-by-age.png", social);
