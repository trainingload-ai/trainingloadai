// Run from apps/docs with node scripts/generate-zone-2-guide.mjs.
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { colors } from "@trainingloadai/design-tokens/colors";
import messages from "@trainingloadai/messages/docs/en.json" with { type: "json" };

const { chart, publisher } = messages.zone2TrainingGuide;
const { light, dark } = colors;
const asset = (path) =>
  fileURLToPath(new URL(`../public/${path}`, import.meta.url));

function label(value, x, y, size, fill, weight = 500, anchor = "start") {
  const text = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return `<text x="${x}" y="${y}" font-size="${size}" font-family="Arial, sans-serif"
    font-weight="${weight}" text-anchor="${anchor}" fill="${fill}">${text}</text>`;
}

function writeImage(file, height, background, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}">
    <rect width="1200" height="${height}" fill="${background}"/>${body}
  </svg>`;
  return sharp(Buffer.from(svg))
    .png({ compressionLevel: 9 })
    .toFile(asset(file));
}

const bands = chart.bands.map((percentages, i) => {
  const [lo, hi] = percentages.match(/\d+/g).map(Number);
  const y = 193 + i * 82;
  return `
    ${label(chart.labels[i], 52, y + 14, 40, light.foreground)}
    <rect x="360" y="${y - 13}" width="550" height="26" rx="6" fill="${light.track}"/>
    <rect x="${360 + (lo - 50) * 11}" y="${y - 13}" width="${(hi - lo) * 11}" height="26" rx="6" fill="${light.brandText}"/>
    ${label(percentages, 1148, y + 14, 42, light.foreground, 700, "end")}`;
});

await writeImage(
  "images/charts/zone-2-training-zones-and-lactate-chart.png",
  900,
  light.card,
  `
  ${label(chart.title, 52, 79, 58, light.foreground, 700)}
  ${chart.axis.map((tick, i) => label(tick, 360 + i * 275, 139, 34, light.mutedForeground, 500, "middle")).join("")}
  ${bands.join("")}
  ${label(chart.lactate, 52, 565, 50, light.foreground, 700)}
  ${label(chart.illustration, 1148, 565, 36, light.mutedForeground, 500, "end")}
  <path d="M60 612 V810 H1140" stroke="${light.mutedForeground}" stroke-width="4" fill="none"/>
  <path d="M75 764 C280 765 400 764 530 756 S920 726 1125 606" fill="none" stroke="${light.brandText}" stroke-width="12"/>
  <circle cx="530" cy="756" r="14" fill="${light.brandText}"/>
  <path d="M530 740 V689" stroke="${light.brandText}" stroke-width="4"/>
  ${label(chart.turn, 530, 670, 38, light.brandText, 700, "middle")}
  ${label(chart.effort, 1140, 864, 38, light.mutedForeground, 500, "end")}
`,
);

const logo = await sharp(asset("LOGO.png")).resize(72, 72).png().toBuffer();
await writeImage(
  "og/blog-zone-2-training-guide.png",
  630,
  dark.background,
  `
  <image href="data:image/png;base64,${logo.toString("base64")}" x="65" y="56" width="72" height="72"/>
  ${label(publisher, 157, 108, 44, dark.foreground, 700)}
  ${label(chart.ogTitle, 62, 272, 118, dark.foreground, 700)}
  ${label(chart.ogSubtitle, 66, 361, 66, dark.brand, 700)}
  ${label(chart.ogFooter, 68, 446, 42, dark.foreground)}
  <path d="M70 562 C600 562 930 562 1135 245" fill="none" stroke="${dark.brand}" stroke-width="12"/>
`,
);
