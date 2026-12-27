import en from "@trainingloadai/messages/docs/en.json" with { type: "json" };
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const OUT_DIR = path.join(process.cwd(), "public", "images", "charts");
const KM_PER_MILE = 1.609344;
const HALF_KM = 21.0975;
const MARATHON_KM = 42.195;

function escapeXml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function formatPace(secPerUnit) {
  const safe = Math.max(0, Math.round(secPerUnit));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function buildChartSvg({
  kicker,
  title,
  subtitle,
  columns,
  rows,
  colXs,
  rowHeight = 39,
  footerPath = "trainingload.ai/pace-charts",
  footerNote = "Even-split reference · Free printable chart",
}) {
  const width = 1200;
  const padX = 48;
  const headerH = 152;
  const tableHeadH = 44;
  const rowH = rowHeight;
  const footerH = 60;
  const tableW = width - padX * 2;
  const tableH = tableHeadH + rows.length * rowH;
  const height = headerH + tableH + footerH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="tableClip"><rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,

    // Clean crisp light neutral canvas
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,

    // Header: kicker, title, subtitle, and clean neutral brand mark
    `<text x="${padX}" y="52" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">${escapeXml(kicker.toUpperCase())}</text>`,
    `<text x="${padX}" y="94" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">${escapeXml(title)}</text>`,
    `<text x="${padX}" y="126" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">${escapeXml(subtitle)}</text>`,

    // Neutral monochrome logo + wordmark top-right
    `<g transform="translate(${width - padX - 204} 38) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="62" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,

    // Table surface container
    `<g clip-path="url(#tableClip)">`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${headerH + tableHeadH}" x2="${padX + tableW}" y2="${headerH + tableHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  columns.forEach((col, i) => {
    const align = i === 0 ? "start" : "end";
    lines.push(
      `  <text x="${colXs[i]}" y="${headerH + 28}" text-anchor="${align}" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  rows.forEach((row, idx) => {
    const y = headerH + tableHeadH + idx * rowH;
    const bg = row.highlight
      ? "#F4F4F5"
      : idx % 2 === 1
        ? "#FAFAFA"
        : "#FFFFFF";
    lines.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (row.highlight) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
      );
    }
    row.cells.forEach((cell, i) => {
      const align = i === 0 ? "start" : "end";
      const weight = row.highlight || i === 0 ? "700" : "500";
      const fill = row.highlight || i === 0 ? "#09090B" : "#3F3F46";
      lines.push(
        `  <text x="${colXs[i]}" y="${y + 25}" text-anchor="${align}" font-family="${mono}" font-size="15.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
      );
    });
  });

  lines.push(
    `</g>`,
    `<rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,

    // Clean footer
    `<text x="${padX}" y="${height - 24}" font-family="${sans}" font-size="13.5" font-weight="600" fill="#52525B">${escapeXml(footerPath)}</text>`,
    `<text x="${width - padX}" y="${height - 24}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">${escapeXml(footerNote)}</text>`,
    `</svg>`,
  );

  return lines.join("\n");
}

async function writePng(fileName, svg) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const target = path.join(OUT_DIR, fileName);
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(target);
  console.log(`Generated ${path.relative(process.cwd(), target)}`);
}

if (process.argv.includes("--treadmill-calorie")) {
  const {
    TREADMILL_CALORIE_CHART_INCLINES,
    buildTreadmillCalorieChartRows,
  } = await import("../src/lib/treadmill-calorie.ts");
  const rows = buildTreadmillCalorieChartRows(70, 30);
  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const headerH = 148;
  const tableHeadH = 48;
  const rowH = 54;
  const tableH = tableHeadH + rows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const colXs = [68, 306, 560, 702, 844, 986, 1126];
  const columns = [
    "SPEED (MPH / KM/H)",
    "MODE",
    ...TREADMILL_CALORIE_CHART_INCLINES.map((inc) => `${inc}% INCLINE`),
  ];

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="treadmillCalorieClip"><rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="2" fill="#71717A">ACSM INCLINE METABOLIC REFERENCE · 30 MINUTES · 70 KG (154 LB)</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">Treadmill Calories Burned Chart</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">Gross kcal burned in 30 min across 0%–12% incline (hands-free; holding handrails cuts burn ~20–35%)</text>`,
    `<g transform="translate(${width - padX - 204} 36) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#treadmillCalorieClip)">`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${headerH + tableHeadH}" x2="${padX + tableW}" y2="${headerH + tableHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  columns.forEach((col, i) => {
    const align = i <= 1 ? "start" : "end";
    lines.push(
      `  <text x="${colXs[i]}" y="${headerH + 30}" text-anchor="${align}" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  rows.forEach((row, idx) => {
    const y = headerH + tableHeadH + idx * rowH;
    const isHighlight = row.isTwelveThreeThirtyRow;
    const bg = isHighlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
    lines.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (isHighlight) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
      );
    }
    const speedCell = `${row.speedMph.toFixed(1)} mph (${row.speedKph.toFixed(1)} km/h)`;
    const modeCell = row.gait === "walk" ? "Walk" : "Run";
    const textY = y + 33;
    lines.push(
      `  <text x="${colXs[0]}" y="${textY}" text-anchor="start" font-family="${mono}" font-size="16" font-weight="700" fill="#09090B">${escapeXml(speedCell)}</text>`,
      `  <text x="${colXs[1]}" y="${textY}" text-anchor="start" font-family="${sans}" font-size="15" font-weight="${isHighlight ? "700" : "600"}" fill="${row.gait === "walk" ? "#3F3F46" : "#09090B"}">${escapeXml(modeCell)}${isHighlight ? " · 12-3-30" : ""}</text>`,
    );
    row.caloriesByIncline.forEach((cell, cIdx) => {
      const x = colXs[cIdx + 2];
      const weight = cell.isTwelveThreeThirtyCell || isHighlight ? "800" : "600";
      const fill = cell.isTwelveThreeThirtyCell ? "#09090B" : "#27272A";
      lines.push(
        `  <text x="${x}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="16.5" font-weight="${weight}" fill="${fill}">${cell.grossKcal} kcal</text>`,
      );
    });
  });

  const noteY = headerH + tableH + 42;
  lines.push(
    `</g>`,
    `<rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${noteY}" font-family="${sans}" font-size="14.5" font-weight="600" fill="#27272A">12-3-30 Benchmark (70 kg): 304 gross kcal / 267 net kcal (VO2 28.9 ml/kg/min) · Subtract ~37 kcal resting BMR for 30-min net burn.</text>`,
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="14" font-weight="600" fill="#52525B">trainingload.ai/treadmill-calorie-calculator</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="500" fill="#71717A">ACSM Walking &amp; Running Equations · Free printable chart</text>`,
    `</svg>`,
  );

  await writePng("treadmill-incline-calorie-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--heat-adjusted-pace")) {
  const { buildHeatPaceChartRows } = await import(
    "../src/lib/heat-adjusted-pace.ts"
  );
  const enMessages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  );
  const chartCopy = enMessages.heatAdjustedPaceCalculator.page.chart;
  const rows = buildHeatPaceChartRows();

  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const headerH = 148;
  const tableHeadH = 50;
  const rowH = 58;
  const tableH = tableHeadH + rows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const colXs = [72, 380, 588, 785, 822];
  const columns = [
    chartCopy.colCombined.toUpperCase(),
    chartCopy.colSlowdown.toUpperCase(),
    chartCopy.colPaceMi.toUpperCase(),
    chartCopy.colPaceKm.toUpperCase(),
    chartCopy.colSafety.toUpperCase(),
  ];

  const formatBand = (row) => {
    if (row.lowIndexF == null) return `<= ${row.highIndexF}°F`;
    if (row.isOpenEndedUpper) return `${row.lowIndexF + 1}–${row.highIndexF}+°F`;
    return `${row.lowIndexF + 1}–${row.highIndexF}°F`;
  };
  const formatSlowdown = (row) => {
    if (row.lowIndexF == null) return `${row.maxSlowdownPct.toFixed(1)}%`;
    if (row.isOpenEndedUpper) {
      return `${row.minSlowdownPct.toFixed(1)}%–${row.maxSlowdownPct.toFixed(1)}%+`;
    }
    return `${row.minSlowdownPct.toFixed(1)}%–${row.maxSlowdownPct.toFixed(1)}%`;
  };
  const formatPaceRange = (row, low, high, suffix) => {
    if (row.lowIndexF == null || low === high) return `${high} ${suffix}`;
    if (row.isOpenEndedUpper) return `${low}–${high}+ ${suffix}`;
    return `${low}–${high} ${suffix}`;
  };

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="heatPaceClip"><rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="2" fill="#71717A">TEMPERATURE (°F) + DEW POINT (°F) · UNACCLIMATED BASELINE</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">Heat &amp; Dew Point Running Pace Chart</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">Piecewise slowdown % and adjusted 8:00/mi &amp; 5:00/km paces (heat-acclimated 10–14d: ~0.75× slowdown)</text>`,
    `<g transform="translate(${width - padX - 204} 36) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#heatPaceClip)">`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${headerH + tableHeadH}" x2="${padX + tableW}" y2="${headerH + tableHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  columns.forEach((col, i) => {
    const align = i === 0 || i === 4 ? "start" : "end";
    lines.push(
      `  <text x="${colXs[i]}" y="${headerH + 31}" text-anchor="${align}" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  rows.forEach((row, idx) => {
    const y = headerH + tableHeadH + idx * rowH;
    const isHighlight = row.isDefaultExampleRow;
    const isWarning = row.isWarningRow;
    const bg = isWarning
      ? "#FEF2F2"
      : isHighlight
        ? "#ECFDF5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
    lines.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (isHighlight) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#009689"/>`,
      );
    } else if (isWarning) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#DC2626"/>`,
      );
    }

    const textY = y + 36;
    const safety = chartCopy.safetyNotes[row.id];
    const paceMi = formatPaceRange(
      row,
      row.adjusted8MinMiLow,
      row.adjusted8MinMiHigh,
      "/mi",
    );
    const paceKm = formatPaceRange(
      row,
      row.adjusted5MinKmLow,
      row.adjusted5MinKmHigh,
      "/km",
    );

    lines.push(
      `  <text x="${colXs[0]}" y="${textY}" text-anchor="start" font-family="${mono}" font-size="17" font-weight="800" fill="${isWarning ? "#991B1B" : "#09090B"}">${escapeXml(formatBand(row))}</text>`,
      `  <text x="${colXs[1]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="16.5" font-weight="800" fill="${isWarning ? "#B91C1C" : "#09090B"}">${escapeXml(formatSlowdown(row))}</text>`,
      `  <text x="${colXs[2]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="16" font-weight="${isHighlight || isWarning ? "800" : "600"}" fill="#18181B">${escapeXml(paceMi)}</text>`,
      `  <text x="${colXs[3]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="16" font-weight="${isHighlight || isWarning ? "800" : "600"}" fill="#18181B">${escapeXml(paceKm)}</text>`,
      `  <text x="${colXs[4]}" y="${textY}" text-anchor="start" font-family="${sans}" font-size="14.5" font-weight="${isWarning ? "700" : "500"}" fill="${isWarning ? "#991B1B" : "#3F3F46"}">${escapeXml(safety)}</text>`,
    );
  });

  const noteY = headerH + tableH + 46;
  lines.push(
    `</g>`,
    `<rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${noteY}" font-family="${sans}" font-size="14.5" font-weight="600" fill="#27272A">Default Example: 80°F + 70% RH → Dew Point 69.3°F (Combined 149.3°F) → +4.4% slowdown (8:00/mi → 8:21/mi).</text>`,
    `<text x="${padX}" y="${noteY + 28}" font-family="${sans}" font-size="14" font-weight="500" fill="#52525B">Above 170°F combined index, cap effort by Heart Rate &amp; RPE or move hard workouts indoors to prevent heat illness.</text>`,
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="14" font-weight="600" fill="#52525B">trainingload.ai/heat-adjusted-pace-calculator</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="500" fill="#71717A">Magnus-Tetens Dew Point Model · Free printable chart</text>`,
    `</svg>`,
  );

  await writePng("heat-dew-point-running-pace-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--altitude-pace")) {
  const { buildAltitudePaceChartRows } = await import(
    "../src/lib/altitude-pace.ts"
  );
  const enMessages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  );
  const chartCopy = enMessages.altitudePaceCalculator.page.chart;
  const rows = buildAltitudePaceChartRows();

  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const headerH = 148;
  const tableHeadH = 48;
  const rowH = 54;
  const tableH = tableHeadH + rows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const colXs = [66, 328, 442, 558, 678, 804, 830];
  const columns = [
    "ELEVATION (FT / M)",
    "VO2MAX",
    "UNACC.",
    "ACC. (2W+)",
    "8:00/MI",
    "5:00/KM",
    "REFERENCE CITIES",
  ];

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="altitudePaceClip"><rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="2" fill="#71717A">PÉRONNET / DANIELS HYPOXIC MODEL · 10K / STEADY WEIGHT (0.65)</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">Altitude Running Pace Slowdown Chart</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">VO2max retention, unacclimated vs. 2+ week acclimated slowdown %, and adjusted 8:00/mi &amp; 5:00/km paces (1,000–10,000 ft)</text>`,
    `<g transform="translate(${width - padX - 204} 36) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#altitudePaceClip)">`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${headerH + tableHeadH}" x2="${padX + tableW}" y2="${headerH + tableHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  columns.forEach((col, i) => {
    const align = i === 0 || i === 6 ? "start" : "end";
    lines.push(
      `  <text x="${colXs[i]}" y="${headerH + 30}" text-anchor="${align}" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  rows.forEach((row, idx) => {
    const y = headerH + tableHeadH + idx * rowH;
    const isHighlight = row.isDefaultExampleRow;
    const isWarning = row.isWarningRow;
    const bg = isWarning
      ? "#FEF2F2"
      : isHighlight
        ? "#ECFDF5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
    lines.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (isHighlight) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#009689"/>`,
      );
    } else if (isWarning) {
      lines.push(
        `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#DC2626"/>`,
      );
    }

    const textY = y + 34;
    const elevLabel = `${row.elevationFt.toLocaleString("en-US")} ft (${row.elevationM.toLocaleString("en-US")} m)`;
    const vo2Label = `${row.vo2Pct.toFixed(1)}%`;
    const unaccLabel = `+${row.slowdownUnacclimatedPct.toFixed(1)}%`;
    const accLabel = `+${row.slowdownAcclimatedPct.toFixed(1)}%`;
    const paceMi = `${row.adjusted8MinMiUnacclimated} /mi`;
    const paceKm = `${row.adjusted5MinKmUnacclimated} /km`;
    const cities = chartCopy.cities[row.id];

    lines.push(
      `  <text x="${colXs[0]}" y="${textY}" text-anchor="start" font-family="${mono}" font-size="15.5" font-weight="800" fill="${isWarning ? "#991B1B" : "#09090B"}">${escapeXml(elevLabel)}</text>`,
      `  <text x="${colXs[1]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="15" font-weight="600" fill="#27272A">${escapeXml(vo2Label)}</text>`,
      `  <text x="${colXs[2]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="15.5" font-weight="800" fill="${isWarning ? "#B91C1C" : "#09090B"}">${escapeXml(unaccLabel)}</text>`,
      `  <text x="${colXs[3]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="15" font-weight="600" fill="#3F3F46">${escapeXml(accLabel)}</text>`,
      `  <text x="${colXs[4]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="15" font-weight="${isHighlight || isWarning ? "800" : "600"}" fill="#18181B">${escapeXml(paceMi)}</text>`,
      `  <text x="${colXs[5]}" y="${textY}" text-anchor="end" font-family="${mono}" font-size="15" font-weight="${isHighlight || isWarning ? "800" : "600"}" fill="#18181B">${escapeXml(paceKm)}</text>`,
      `  <text x="${colXs[6]}" y="${textY}" text-anchor="start" font-family="${sans}" font-size="13.5" font-weight="${isWarning ? "700" : "500"}" fill="${isWarning ? "#991B1B" : "#3F3F46"}">${escapeXml(cities)}</text>`,
    );
  });

  const noteY = headerH + tableH + 46;
  lines.push(
    `</g>`,
    `<rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${noteY}" font-family="${sans}" font-size="14.5" font-weight="600" fill="#27272A">Denver Example (5,280 ft / 1,609 m): 94.6% VO2max → +3.7% unacclimated 10K slowdown (45:00 → 46:40 · 4:40/km · VDOT 45.3).</text>`,
    `<text x="${padX}" y="${noteY + 28}" font-family="${sans}" font-size="14" font-weight="500" fill="#52525B">Distance weights: 5K (0.62) · 10K / Pace (0.65) · Half Marathon (0.68) · Marathon (0.70). Acclimation (2+ weeks) restores ~35% of slowdown.</text>`,
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="14" font-weight="600" fill="#52525B">trainingload.ai/altitude-pace-calculator</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="500" fill="#71717A">Péronnet / Daniels Altitude Model · Free printable chart</text>`,
    `</svg>`,
  );

  await writePng("altitude-running-pace-slowdown-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--rpe-scale")) {
  const { RPE_BORG_BANDS } = await import("../src/lib/rpe-scale.ts");
  const enMessages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  );
  const content = enMessages.rpeScale.content;
  const calc = enMessages.rpeScale.calculator;

  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const headerH = 154;
  const tableHeadH = 52;
  const rowH = 74;
  const tableH = tableHeadH + RPE_BORG_BANDS.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const colXs = [72, 214, 344, 510, 704, 928];
  const columns = [
    "MODIFIED RPE",
    "BORG 6–20",
    "APPROX. HR",
    "HR ZONE (% MAX)",
    "EFFORT & SESSION",
    "TALK TEST",
  ];
  const accentColors = [
    "#64748B",
    "#0EA5E9",
    "#10B981",
    "#009689",
    "#F59E0B",
    "#DC2626",
  ];

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="rpeBorgClip"><rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="2" fill="#71717A">RATE OF PERCEIVED EXERTION · 4-IN-1 EFFORT CHART</text>`,
    `<text x="${padX}" y="94" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">RPE Scale 1–10 vs. Borg 6–20 Chart</text>`,
    `<text x="${padX}" y="128" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">Compare Modified 1–10 RPE meaning, Original Borg 6–20 scores, heart rate zones, talk test &amp; Session RPE load</text>`,
    `<g transform="translate(${width - padX - 204} 36) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#rpeBorgClip)">`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${headerH + tableHeadH}" x2="${padX + tableW}" y2="${headerH + tableHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  columns.forEach((col, i) => {
    lines.push(
      `  <text x="${colXs[i]}" y="${headerH + 32}" text-anchor="start" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  RPE_BORG_BANDS.forEach((band, idx) => {
    const y = headerH + tableHeadH + idx * rowH;
    const isTempoHighlight = band.id === "band_6_7";
    const bg = isTempoHighlight
      ? "#ECFDF5"
      : idx % 2 === 1
        ? "#FAFAFA"
        : "#FFFFFF";
    const bandCopy = content.borgBands[band.id];
    const zoneLabel = calc.zones[band.zoneKey];
    const accent = accentColors[idx] ?? "#09090B";

    lines.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
      `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="${accent}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      `  <text x="${colXs[0]}" y="${y + 44}" text-anchor="start" font-family="${mono}" font-size="20" font-weight="800" fill="#09090B">RPE ${escapeXml(band.rpeRange)}</text>`,
      `  <text x="${colXs[1]}" y="${y + 44}" text-anchor="start" font-family="${mono}" font-size="19" font-weight="800" fill="#18181B">${escapeXml(band.borgRange)}</text>`,
      `  <text x="${colXs[2]}" y="${y + 43}" text-anchor="start" font-family="${mono}" font-size="16" font-weight="600" fill="#3F3F46">${escapeXml(band.approxHrRange)} bpm</text>`,
      `  <text x="${colXs[3]}" y="${y + 34}" text-anchor="start" font-family="${sans}" font-size="15.5" font-weight="700" fill="#09090B">${escapeXml(zoneLabel)}</text>`,
      `  <text x="${colXs[3]}" y="${y + 56}" text-anchor="start" font-family="${mono}" font-size="13.5" font-weight="500" fill="#52525B">${escapeXml(band.hrPctRange)} Max HR</text>`,
      `  <text x="${colXs[4]}" y="${y + 34}" text-anchor="start" font-family="${sans}" font-size="15.5" font-weight="700" fill="#09090B">${escapeXml(bandCopy.effort)}</text>`,
      `  <text x="${colXs[4]}" y="${y + 56}" text-anchor="start" font-family="${sans}" font-size="13.5" font-weight="500" fill="#52525B">${escapeXml(bandCopy.session)}</text>`,
      `  <text x="${colXs[5]}" y="${y + 43}" text-anchor="start" font-family="${sans}" font-size="14.5" font-weight="600" fill="#27272A">${escapeXml(bandCopy.talkTest)}</text>`,
    );
  });

  const boxY = headerH + tableH + 28;
  const boxH = 148;
  const halfW = (tableW - 20) / 2;
  lines.push(
    `</g>`,
    `<rect x="${padX}" y="${headerH}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,

    // Left callout: Borg 6-20 Heart Rate Rule
    `<rect x="${padX}" y="${boxY}" width="${halfW}" height="${boxH}" rx="12" fill="#F4F4F5"/>`,
    `<rect x="${padX}" y="${boxY}" width="5" height="${boxH}" rx="2" fill="#09090B"/>`,
    `<text x="${padX + 24}" y="${boxY + 34}" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1" fill="#52525B">BORG 6–20 HEART RATE RULE</text>`,
    `<text x="${padX + 24}" y="${boxY + 66}" font-family="${mono}" font-size="18" font-weight="800" fill="#09090B">Borg Score × 10 ≈ Heart Rate (bpm)</text>`,
    `<text x="${padX + 24}" y="${boxY + 98}" font-family="${sans}" font-size="14" font-weight="500" fill="#3F3F46">Designed for healthy adults aged 20–40: Borg 6 ≈ 60 bpm rest,</text>`,
    `<text x="${padX + 24}" y="${boxY + 120}" font-family="${sans}" font-size="14" font-weight="500" fill="#3F3F46">Borg 15 ≈ 150 bpm tempo, Borg 20 ≈ 200 bpm maximal effort.</text>`,

    // Right callout: Foster (1998) Session RPE Load Formula
    `<rect x="${padX + halfW + 20}" y="${boxY}" width="${halfW}" height="${boxH}" rx="12" fill="#ECFDF5"/>`,
    `<rect x="${padX + halfW + 20}" y="${boxY}" width="5" height="${boxH}" rx="2" fill="#009689"/>`,
    `<text x="${padX + halfW + 44}" y="${boxY + 34}" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1" fill="#0F766E">SESSION RPE LOAD (FOSTER 1998)</text>`,
    `<text x="${padX + halfW + 44}" y="${boxY + 66}" font-family="${mono}" font-size="18" font-weight="800" fill="#09090B">sRPE Load = RPE × Duration (min)</text>`,
    `<text x="${padX + halfW + 44}" y="${boxY + 98}" font-family="${sans}" font-size="14" font-weight="600" fill="#18181B">Example: RPE 6 × 45 min = 270 AU (Moderate)</text>`,
    `<text x="${padX + halfW + 44}" y="${boxY + 120}" font-family="${sans}" font-size="13.5" font-weight="500" fill="#3F3F46">&lt;150 Recovery · 150–300 Moderate · 301–500 Hard · &gt;500 Very High</text>`,

    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="14" font-weight="600" fill="#52525B">trainingload.ai/rpe-scale</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="500" fill="#71717A">Borg (1982) &amp; Foster (1998) · Free printable RPE chart</text>`,
    `</svg>`,
  );

  await writePng("rpe-scale-1-10-vs-borg-6-20-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--cycling-calories")) {
  const { buildCyclingCalorieChartRows, REFERENCE_WEIGHTS_LBS } = await import(
    "../src/lib/cycling-calories.ts"
  );
  const enMessages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  );
  const copy = enMessages.cyclingCalorieCalculator.page;
  const pngCopy = copy.printable.png;
  const rows = buildCyclingCalorieChartRows();

  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableTop = 166;
  const tableHeadH = 48;
  const rowH = 62;
  const tableW = width - padX * 2;
  const tableH = tableHeadH + rows.length * rowH;
  const bannerY = tableTop + tableH + 22;
  const bannerH = 92;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const colXs = [74, 492, 650, 810, 970, 1126];

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="cyclingTableClip"><rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="52" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1.6" fill="#71717A">${escapeXml(pngCopy.kicker.toUpperCase())}</text>`,
    `<text x="${padX}" y="98" font-family="${sans}" font-size="36" font-weight="800" letter-spacing="-0.8" fill="#09090B">${escapeXml(pngCopy.title)}</text>`,
    `<text x="${padX}" y="132" font-family="${sans}" font-size="17" font-weight="500" fill="#52525B">${escapeXml(pngCopy.subtitle)}</text>`,
    `<g transform="translate(${width - padX - 204} 38) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="62" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#cyclingTableClip)">`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${tableTop + tableHeadH}" x2="${padX + tableW}" y2="${tableTop + tableHeadH}" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `  <text x="${colXs[0]}" y="${tableTop + 30}" text-anchor="start" font-family="${sans}" font-size="13.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${escapeXml(pngCopy.colIntensity)}</text>`,
    `  <text x="${colXs[1]}" y="${tableTop + 30}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${escapeXml(pngCopy.colMet)}</text>`,
    ...REFERENCE_WEIGHTS_LBS.map((lbs, index) =>
      `  <text x="${colXs[index + 2]}" y="${tableTop + 30}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${escapeXml(pngCopy.colWeight.replace("{lbs}", String(lbs)))}</text>`,
    ),
    ...rows.flatMap((row, idx) => {
      const y = tableTop + tableHeadH + idx * rowH;
      const rowCopy = copy.chart.rows[row.id];
      const bg = row.highlight
        ? "#F4F4F5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
      return [
        `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
        ...(row.highlight
          ? [`  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#18181B"/>`]
          : []),
        `  <text x="${colXs[0]}" y="${y + 28}" text-anchor="start" font-family="${sans}" font-size="17" font-weight="700" fill="#09090B">${escapeXml(rowCopy.label)}</text>`,
        `  <text x="${colXs[0]}" y="${y + 48}" text-anchor="start" font-family="${sans}" font-size="12.5" font-weight="500" fill="#71717A">${escapeXml(rowCopy.detail)}</text>`,
        `  <text x="${colXs[1]}" y="${y + 38}" text-anchor="end" font-family="${mono}" font-size="16" font-weight="600" fill="#52525B">${row.met.toFixed(1)}</text>`,
        ...REFERENCE_WEIGHTS_LBS.map(
          (lbs, weightIdx) =>
            `  <text x="${colXs[weightIdx + 2]}" y="${y + 38}" text-anchor="end" font-family="${mono}" font-size="18.5" font-weight="${row.highlight ? "800" : "600"}" fill="#09090B">${escapeXml(row.kcalByWeightLbs[lbs].toLocaleString("en-US"))}</text>`,
        ),
      ];
    }),
    `</g>`,
    `<rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<rect x="${padX}" y="${bannerY}" width="${tableW}" height="${bannerH}" rx="12" fill="#18181B"/>`,
    `<text x="${padX + 24}" y="${bannerY + 36}" font-family="${sans}" font-size="13.5" font-weight="800" letter-spacing="1.2" fill="#34D399">${escapeXml(pngCopy.powerBannerTitle)}</text>`,
    `<text x="${padX + 24}" y="${bannerY + 66}" font-family="${mono}" font-size="13.5" font-weight="600" fill="#F4F4F5">${escapeXml(pngCopy.powerBannerDetail)}</text>`,
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="14" font-weight="700" fill="#3F3F46">${escapeXml(pngCopy.footerPath)}</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">${escapeXml(pngCopy.footerNote)}</text>`,
    `</svg>`,
  ];

  await writePng("cycling-calorie-burned-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--swimming-calories")) {
  const { CHART_STROKES, CHART_WEIGHTS, SWIM_MET, swimCalories } =
    await import("../src/lib/swimming-calories.ts");
  const { kgToLbs } = await import("../src/lib/calorie-calculator.ts");
  const copy = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  ).swimmingCalorieCalculator;
  const rows = CHART_STROKES.map((stroke) => {
    const byWeight = (minutes) => Object.fromEntries(
      CHART_WEIGHTS.map((kg) => [
        kg, Math.round(swimCalories(stroke, kg, minutes).kcalGross),
      ]),
    );
    return {
      tierId: stroke,
      met: SWIM_MET[stroke],
      highlight: stroke === "freestyle_moderate",
      kcal30ByWeightKg: byWeight(30),
      kcal60ByWeightKg: byWeight(60),
    };
  });
  await writeCalorieChart({
    fileName: "swimming-calories-burned-by-stroke-chart.png",
    pngCopy: copy.page.chart.png,
    labels: copy.client.strokes,
    rows,
    weights: CHART_WEIGHTS,
    kgToRoundedLbs: (kg) => Math.round(kgToLbs(kg)),
  });
  process.exit(0);
}

if (process.argv.includes("--stationary-bike-calories")) {
  const {
    buildStationaryBikePngRows,
    kgToRoundedLbs,
    REFERENCE_WEIGHTS_KG,
  } = await import("../src/lib/stationary-bike-calories.ts");
  const enMessages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
      "utf8",
    ),
  );
  const copy = enMessages.stationaryBikeCalorieCalculator.page;
  await writeCalorieChart({
    fileName: "stationary-bike-calories-burned-chart.png",
    pngCopy: copy.printable.png,
    labels: copy.chart.rows,
    rows: buildStationaryBikePngRows(),
    weights: REFERENCE_WEIGHTS_KG,
    kgToRoundedLbs,
  });
  process.exit(0);
}

async function writeCalorieChart({
  fileName, pngCopy, labels, rows, weights, kgToRoundedLbs,
}) {

  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableTop = 166;
  const tableHeadH = 60;
  const rowH = Math.min(92, Math.floor(480 / rows.length));
  const tableW = width - padX * 2;
  const tableH = tableHeadH + rows.length * rowH;
  const bannerY = tableTop + tableH + 26;
  const bannerH = 96;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const colXs = [74, 476, 636, 800, 964, 1126];

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="stationaryTableClip"><rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="52" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1.6" fill="#71717A">${escapeXml(pngCopy.kicker.toUpperCase())}</text>`,
    `<text x="${padX}" y="98" font-family="${sans}" font-size="36" font-weight="800" letter-spacing="-0.8" fill="#09090B">${escapeXml(pngCopy.title)}</text>`,
    `<text x="${padX}" y="132" font-family="${sans}" font-size="17" font-weight="500" fill="#52525B">${escapeXml(pngCopy.subtitle)}</text>`,
    `<g transform="translate(${width - padX - 204} 38) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="62" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#stationaryTableClip)">`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableHeadH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${tableTop + tableHeadH}" x2="${padX + tableW}" y2="${tableTop + tableHeadH}" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `  <text x="${colXs[0]}" y="${tableTop + 36}" text-anchor="start" font-family="${sans}" font-size="13.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${escapeXml(pngCopy.colProfile)}</text>`,
    `  <text x="${colXs[1]}" y="${tableTop + 36}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${escapeXml(pngCopy.colMet)}</text>`,
    ...weights.flatMap((kg, index) => {
      const label = pngCopy.colWeight
        .replace("{kg}", String(kg))
        .replace("{lbs}", String(kgToRoundedLbs(kg)));
      return [
        `  <text x="${colXs[index + 2]}" y="${tableTop + 26}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(label)}</text>`,
        `  <text x="${colXs[index + 2]}" y="${tableTop + 46}" text-anchor="end" font-family="${mono}" font-size="11.5" font-weight="600" fill="#71717A">${escapeXml(pngCopy.colSub)}</text>`,
      ];
    }),
    ...rows.flatMap((row, idx) => {
      const y = tableTop + tableHeadH + idx * rowH;
      const rowCopy = labels[row.tierId];
      const bg = row.highlight
        ? "#F4F4F5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
      return [
        `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
        ...(row.highlight
          ? [
              `  <rect x="${padX}" y="${y}" width="5" height="${rowH}" fill="#18181B"/>`,
            ]
          : []),
        `  <text x="${colXs[0]}" y="${y + 40}" text-anchor="start" font-family="${sans}" font-size="17" font-weight="700" fill="#09090B">${escapeXml(rowCopy.label)}</text>`,
        `  <text x="${colXs[0]}" y="${y + 64}" text-anchor="start" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">${escapeXml(rowCopy.detail)}</text>`,
        `  <text x="${colXs[1]}" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="17" font-weight="700" fill="#52525B">${row.met.toFixed(1)}</text>`,
        ...weights.flatMap((kg, weightIdx) => [
          `  <text x="${colXs[weightIdx + 2]}" y="${y + 40}" text-anchor="end" font-family="${mono}" font-size="18.5" font-weight="${row.highlight ? "800" : "700"}" fill="#09090B">${escapeXml(row.kcal30ByWeightKg[kg].toLocaleString("en-US"))}</text>`,
          `  <text x="${colXs[weightIdx + 2]}" y="${y + 66}" text-anchor="end" font-family="${mono}" font-size="15" font-weight="600" fill="#52525B">${escapeXml(row.kcal60ByWeightKg[kg].toLocaleString("en-US"))}${escapeXml(pngCopy.hourSuffix ?? " / 60m")}</text>`,
        ]),
      ];
    }),
    `</g>`,
    `<rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<rect x="${padX}" y="${bannerY}" width="${tableW}" height="${bannerH}" rx="12" fill="#18181B"/>`,
    `<text x="${padX + 24}" y="${bannerY + 38}" font-family="${sans}" font-size="13.5" font-weight="800" letter-spacing="1.2" fill="#34D399">${escapeXml(pngCopy.bannerTitle ?? pngCopy.powerBannerTitle)}</text>`,
    `<text x="${padX + 24}" y="${bannerY + 70}" font-family="${mono}" font-size="13.5" font-weight="600" fill="#F4F4F5">${escapeXml(pngCopy.bannerDetail ?? pngCopy.powerBannerDetail)}</text>`,
    `<text x="${padX}" y="${height - 24}" font-family="${sans}" font-size="14" font-weight="700" fill="#3F3F46">${escapeXml(pngCopy.footerPath)}</text>`,
    `<text x="${width - padX}" y="${height - 24}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">${escapeXml(pngCopy.footerNote)}</text>`,
    `</svg>`,
  ];

  await writePng(fileName, lines.join("\n"));
}

if (process.argv.includes("--walking-calories")) {
  const {
    buildWalkingCalorieReferenceTable,
    buildInclineRuckingComparison,
    REFERENCE_WEIGHTS_LBS,
    lbsToKg,
  } = await import("../src/lib/walking-calories.ts");
  const rows = buildWalkingCalorieReferenceTable();
  const scenarios = buildInclineRuckingComparison();
  const rowLabels = {
    dist_1mi: "1 mile",
    dist_2mi: "2 miles",
    dist_3mi: "3 miles",
    dist_5mi: "5 miles",
    time_30m: "30 minutes",
    time_60m: "60 minutes",
    steps_5k: "5,000 steps",
    steps_10k: "10,000 steps",
  };
  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const tableTop = 166;
  const headH = 48;
  const rowH = 58;
  const tableH = headH + rows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const colXs = [72, 235, 625, 790, 955, 1120];

  const formatDur = (min) => {
    const r = Math.round(min);
    if (r < 60) return `${r} min`;
    const h = Math.floor(r / 60);
    const m = r % 60;
    return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
  };

  const steepNoPack = scenarios.find((s) => s.id === "steep_no_pack");
  const flatRuck = scenarios.find((s) => s.id === "flat_ruck_20");
  const steepRuck = scenarios.find((s) => s.id === "steep_ruck_20");
  const flatBase = scenarios.find((s) => s.id === "flat_no_pack");

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="walkTableClip"><rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="50" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1.8" fill="#71717A">ACSM WALKING CALORIE REFERENCE · 3.2 MPH (5.1 KM/H) · 0% GRADE</text>`,
    `<text x="${padX}" y="96" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">Calories Burned Walking Chart</text>`,
    `<text x="${padX}" y="130" font-family="${sans}" font-size="17" font-weight="500" fill="#52525B">Gross (total) and net activity calories by distance, time, steps (0.72 m stride), and body weight</text>`,
    `<g transform="translate(${width - padX - 204} 34) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="58" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#walkTableClip)">`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${headH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${tableTop + headH}" x2="${padX + tableW}" y2="${tableTop + headH}" stroke="#D4D4D8" stroke-width="1"/>`,
    `  <text x="${colXs[0]}" y="${tableTop + 30}" text-anchor="start" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">WALK TARGET</text>`,
    `  <text x="${colXs[1]}" y="${tableTop + 30}" text-anchor="start" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">TIME &amp; DISTANCE</text>`,
    ...REFERENCE_WEIGHTS_LBS.map(
      (lbs, i) =>
        `  <text x="${colXs[i + 2]}" y="${tableTop + 30}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">${lbs} LBS (${Math.round(lbsToKg(lbs))} KG)</text>`,
    ),
    ...rows.flatMap((row, idx) => {
      const y = tableTop + headH + idx * rowH;
      const bg = row.highlight
        ? "#F4F4F5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
      const detail = `${formatDur(row.durationMinutes)} · ${row.distanceMiles.toFixed(1)} mi (${row.distanceKm.toFixed(1)} km)`;
      return [
        `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
        ...(row.highlight
          ? [`  <rect x="${padX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`]
          : []),
        `  <text x="${colXs[0]}" y="${y + 35}" text-anchor="start" font-family="${sans}" font-size="16" font-weight="${row.highlight ? "700" : "600"}" fill="#09090B">${escapeXml(rowLabels[row.id])}</text>`,
        `  <text x="${colXs[1]}" y="${y + 35}" text-anchor="start" font-family="${sans}" font-size="14.5" font-weight="500" fill="#52525B">${escapeXml(detail)}</text>`,
        ...row.cells.flatMap((cell, i) => [
          `  <text x="${colXs[i + 2]}" y="${y + 27}" text-anchor="end" font-family="${mono}" font-size="16.5" font-weight="${row.highlight ? "700" : "600"}" fill="#09090B">${cell.grossKcal} kcal</text>`,
          `  <text x="${colXs[i + 2]}" y="${y + 46}" text-anchor="end" font-family="${sans}" font-size="12.5" font-weight="500" fill="#71717A">${cell.netKcal} net</text>`,
        ]),
      ];
    }),
    `</g>`,
    `<rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<rect x="${padX}" y="${tableTop + tableH + 24}" width="${tableW}" height="104" rx="12" fill="#F4F4F5" stroke="#E4E4E7" stroke-width="1"/>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 56}" font-family="${sans}" font-size="14" font-weight="700" fill="#09090B">INCLINE &amp; RUCKING IMPACT (3.0 MILES AT 3.2 MPH · 155 LBS BODY WEIGHT)</text>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 86}" font-family="${mono}" font-size="15" font-weight="600" fill="#27272A">${escapeXml(`Flat 0%: ${flatBase.grossKcal} kcal   |   20 lb Ruck (0%): ${flatRuck.grossKcal} kcal (+${flatRuck.percentDeltaVsFlat}%)   |   8% Uphill: ${steepNoPack.grossKcal} kcal (+${steepNoPack.percentDeltaVsFlat}%)   |   8% + 20 lb: ${steepRuck.grossKcal} kcal (+${steepRuck.percentDeltaVsFlat}%)`)}</text>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 112}" font-family="${sans}" font-size="13" font-weight="500" fill="#52525B">ACSM Walking Equation: VO2 = 3.5 + 0.1v + 1.8v × grade · Gross = (VO2 × effective_kg / 1000) × 5 × min · Net subtracts resting 3.5 mL/kg/min</text>`,
    `<text x="${padX}" y="${height - 30}" font-family="${sans}" font-size="14" font-weight="700" fill="#18181B">trainingload.ai/walking-calorie-calculator</text>`,
    `<text x="${width - padX}" y="${height - 30}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">Free interactive calculator with Time, Distance, Steps, Incline &amp; Rucking</text>`,
    `</svg>`,
  ];
  await writePng("walking-calorie-burned-chart.png", lines.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--running-calories")) {
  const {
    buildRunningCalorieReferenceTable,
    buildRunningFuelingTable,
    formatDurationClock,
    REFERENCE_WEIGHTS_LBS,
    lbsToKg,
  } = await import("../src/lib/running-calories.ts");
  const rows = buildRunningCalorieReferenceTable();
  const fueling = buildRunningFuelingTable();
  const rowLabels = {
    dist_1mi: "1 Mile",
    dist_5k: "5K Run",
    dist_10k: "10K Run",
    dist_10mi: "10 Miles",
    dist_half: "Half Marathon",
    dist_marathon: "Marathon",
  };
  const width = 1200;
  const height = 900;
  const padX = 48;
  const tableW = width - padX * 2;
  const tableTop = 166;
  const headH = 50;
  const rowH = 74;
  const tableH = headH + rows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const colXs = [72, 240, 625, 790, 955, 1120];

  const halfFuel = fueling.find((f) => f.presetId === "half");
  const marathonFuel = fueling.find((f) => f.presetId === "marathon");
  const fiveKFuel = fueling.find((f) => f.presetId === "5k");

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="runTableClip"><rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="50" font-family="${sans}" font-size="13" font-weight="700" letter-spacing="1.8" fill="#71717A">ACSM RUNNING CALORIE REFERENCE · 5:30 /KM (8:51 /MI) · 0% GRADE</text>`,
    `<text x="${padX}" y="96" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">Calories Burned Running Chart</text>`,
    `<text x="${padX}" y="130" font-family="${sans}" font-size="17" font-weight="500" fill="#52525B">Gross (total) and net running calories across 1 mile, 5K, 10K, 10 miles, half marathon &amp; marathon by weight</text>`,
    `<g transform="translate(${width - padX - 204} 34) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="58" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<g clip-path="url(#runTableClip)">`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tableTop}" width="${tableW}" height="${headH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${tableTop + headH}" x2="${padX + tableW}" y2="${tableTop + headH}" stroke="#D4D4D8" stroke-width="1"/>`,
    `  <text x="${colXs[0]}" y="${tableTop + 31}" text-anchor="start" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">RACE DISTANCE</text>`,
    `  <text x="${colXs[1]}" y="${tableTop + 31}" text-anchor="start" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">TIME &amp; DISTANCE</text>`,
    ...REFERENCE_WEIGHTS_LBS.map(
      (lbs, i) =>
        `  <text x="${colXs[i + 2]}" y="${tableTop + 31}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="700" fill="#3F3F46">${lbs} LBS (${Math.round(lbsToKg(lbs))} KG)</text>`,
    ),
    ...rows.flatMap((row, idx) => {
      const y = tableTop + headH + idx * rowH;
      const bg = row.highlight
        ? "#F4F4F5"
        : idx % 2 === 1
          ? "#FAFAFA"
          : "#FFFFFF";
      const milesText =
        row.distanceMiles === 1 || row.distanceMiles === 10
          ? row.distanceMiles.toFixed(1)
          : row.distanceMiles.toFixed(2);
      const detail = `${formatDurationClock(row.durationMinutes)} · ${milesText} mi (${row.distanceKm.toFixed(1)} km)`;
      return [
        `  <rect x="${padX}" y="${y}" width="${tableW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + tableW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
        ...(row.highlight
          ? [`  <rect x="${padX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`]
          : []),
        `  <text x="${colXs[0]}" y="${y + 43}" text-anchor="start" font-family="${sans}" font-size="17" font-weight="${row.highlight ? "700" : "600"}" fill="#09090B">${escapeXml(rowLabels[row.id])}</text>`,
        `  <text x="${colXs[1]}" y="${y + 43}" text-anchor="start" font-family="${sans}" font-size="15" font-weight="500" fill="#52525B">${escapeXml(detail)}</text>`,
        ...row.cells.flatMap((cell, i) => [
          `  <text x="${colXs[i + 2]}" y="${y + 33}" text-anchor="end" font-family="${mono}" font-size="17.5" font-weight="${row.highlight ? "700" : "600"}" fill="#09090B">${cell.grossKcal.toLocaleString("en-US")} kcal</text>`,
          `  <text x="${colXs[i + 2]}" y="${y + 54}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">${cell.netKcal.toLocaleString("en-US")} net</text>`,
        ]),
      ];
    }),
    `</g>`,
    `<rect x="${padX}" y="${tableTop}" width="${tableW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<rect x="${padX}" y="${tableTop + tableH + 26}" width="${tableW}" height="126" rx="12" fill="#F4F4F5" stroke="#E4E4E7" stroke-width="1"/>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 58}" font-family="${sans}" font-size="14" font-weight="700" fill="#09090B">GLYCOGEN &amp; RACE FUELING SNAPSHOT (70 KG / 154 LBS AT 5:30 /KM)</text>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 92}" font-family="${mono}" font-size="15" font-weight="600" fill="#27272A">${escapeXml(`5K: ${fiveKFuel.carbsBurnedGrams}g carbs (water only)   |   Half: ${halfFuel.carbsBurnedGrams}g carbs (${halfFuel.recommendedIntakeGramsPerHour}g/hr · ${halfFuel.recommendedGels} gels)   |   Marathon: ${marathonFuel.carbsBurnedGrams}g carbs (${marathonFuel.recommendedIntakeGramsPerHour}g/hr · ${marathonFuel.recommendedGels} gels)`)}</text>`,
    `<text x="${padX + 24}" y="${tableTop + tableH + 124}" font-family="${sans}" font-size="13.5" font-weight="500" fill="#52525B">ACSM Running Equation: VO2 = 3.5 + 0.2v + 0.9v × grade · Flat net cost = 1.0 kcal/kg/km (~0.73 kcal/lb/mi) regardless of pace</text>`,
    `<text x="${padX}" y="${height - 30}" font-family="${sans}" font-size="14" font-weight="700" fill="#18181B">trainingload.ai/running-calorie-calculator</text>`,
    `<text x="${width - padX}" y="${height - 30}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">Free interactive calculator with 5K–Marathon presets, grade/elevation &amp; carb fueling</text>`,
    `</svg>`,
  ];
  await writePng("running-calorie-burned-chart.png", lines.join("\n"));
  process.exit(0);
}

if (
  process.argv.includes("--running-standards-mile") ||
  process.argv.includes("--running-standards-1k") ||
  process.argv.includes("--running-standards-1-5-mile") ||
  process.argv.includes("--running-standards-2-mile") ||
  process.argv.includes("--running-standards-3-mile") ||
  process.argv.includes("--running-standards-3k") ||
  process.argv.includes("--running-standards-5k") ||
  process.argv.includes("--running-standards-5-mile") ||
  process.argv.includes("--running-standards-10-mile")
) {
  const {
    buildStandardsTableRows,
    formatDurationClock,
    formatTimeMMSS,
    RUNNING_STANDARDS_TIERS,
  } = await import("../src/lib/running-standards-data.ts");
  const flagToId = {
    "--running-standards-5k": "5k",
    "--running-standards-3k": "3k",
    "--running-standards-3-mile": "3-mile",
    "--running-standards-1k": "1k",
    "--running-standards-1-5-mile": "1-5-mile",
    "--running-standards-2-mile": "2-mile",
    "--running-standards-5-mile": "5-mile",
    "--running-standards-10-mile": "10-mile",
    "--running-standards-mile": "1-mile",
  };
  const matchedFlag = Object.keys(flagToId).find((f) =>
    process.argv.includes(f),
  );
  const distanceId = flagToId[matchedFlag] ?? "1-mile";
  const fileNamesById = {
    "1k": "average-1k-time-by-age-chart.png",
    "1-5-mile": "average-1-5-mile-run-time-by-age-chart.png",
    "2-mile": "average-2-mile-run-time-by-age-chart.png",
    "3k": "average-3k-time-by-age-chart.png",
    "3-mile": "average-3-mile-run-time-by-age-chart.png",
    "5-mile": "average-5-mile-run-time-by-age-chart.png",
    "10-mile": "average-10-mile-run-time-by-age-chart.png",
  };
  const useDurationClock =
    distanceId === "5-mile" || distanceId === "10-mile";
  const formatCellTime = useDurationClock ? formatDurationClock : formatTimeMMSS;
  const chartSpec = distanceId === "5k"
    ? {
        fileName: "average-5k-time-by-age-chart.png",
        kicker: "5K · 5 KILOMETERS (3.11 MILES) · RUNNING TIME STANDARDS",
        title: "Average 5K Time by Age & Gender",
        subtitle:
          "Regular-runner 5K standards (MM:SS) from Beginner to Elite · Mass-participation races average 30–38 min",
        banner:
          "Adult 20–35 intermediate average: Men 22:41 (4:32/km) · Women 27:19 (5:28/km)   |   WMA-style age progression 15–70+",
        maleTitle: "MALE 5K STANDARDS (MM:SS)",
        femaleTitle: "FEMALE 5K STANDARDS (MM:SS)",
        footerPath: "trainingload.ai/running-times/5k",
      }
    : distanceId in fileNamesById
      ? {
          fileName: fileNamesById[distanceId],
          ...en.runningStandards.distances[distanceId].assets.chart,
          footerPath: `trainingload.ai/running-times/${distanceId}`,
        }
      : {
          fileName: "average-mile-time-by-age-chart.png",
          kicker: "1 MILE · 1,609.344 METERS · ALL-OUT TIME STANDARDS",
          title: "Average Mile Time by Age & Gender",
          subtitle:
            "All-out 1-mile standards (MM:SS) from Beginner to Elite · Everyday jogging pace averages 9:00–11:00 /mi",
          banner:
            "Adult 20–35 intermediate average: Men 6:38 · Women 7:44   |   WMA-style age progression across ages 15–70+",
          maleTitle: "MALE 1-MILE STANDARDS (MM:SS)",
          femaleTitle: "FEMALE 1-MILE STANDARDS (MM:SS)",
          footerPath: "trainingload.ai/running-times/1-mile",
        };
  const maleRows = buildStandardsTableRows(distanceId, "male");
  const femaleRows = buildStandardsTableRows(distanceId, "female");
  const width = 1200;
  const height = 900;
  const padX = 44;
  const gap = 24;
  const panelW = (width - padX * 2 - gap) / 2;
  const panelTop = 196;
  const panelHeadH = 44;
  const colHeadH = 38;
  const rowH = 45;
  const panelH = panelHeadH + colHeadH + maleRows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const headers = chartSpec.headers ?? ["AGE", "BEG", "NOV", "INT", "ADV", "ELITE"];
  const colOffsets = [20, 146, 232, 318, 404, 524];

  const renderPanel = (title, rows, startX, clipId) => {
    const out = [
      `<g clip-path="url(#${clipId})">`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" fill="#FFFFFF"/>`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelHeadH}" fill="#18181B"/>`,
      `  <text x="${startX + 20}" y="${panelTop + 28}" font-family="${sans}" font-size="15.5" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">${escapeXml(title)}</text>`,
      `  <rect x="${startX}" y="${panelTop + panelHeadH}" width="${panelW}" height="${colHeadH}" fill="#F4F4F5"/>`,
      `  <line x1="${startX}" y1="${panelTop + panelHeadH + colHeadH}" x2="${startX + panelW}" y2="${panelTop + panelHeadH + colHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
    ];
    headers.forEach((col, i) => {
      const align = i === 0 ? "start" : "end";
      out.push(
        `  <text x="${startX + colOffsets[i]}" y="${panelTop + panelHeadH + 24}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${col}</text>`,
      );
    });
    rows.forEach((row, idx) => {
      const y = panelTop + panelHeadH + colHeadH + idx * rowH;
      const highlight = row.age === 30;
      const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
      out.push(
        `  <rect x="${startX}" y="${y}" width="${panelW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${startX}" y1="${y + rowH}" x2="${startX + panelW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      );
      if (highlight) {
        out.push(
          `  <rect x="${startX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
        );
      }
      const ageLabel = row.isPlusBracket ? `${row.age}+` : String(row.age);
      const cells = [
        ageLabel,
        ...RUNNING_STANDARDS_TIERS.map((tier) =>
          formatCellTime(row.benchmarks[tier]),
        ),
      ];
      cells.forEach((cell, i) => {
        const align = i === 0 ? "start" : "end";
        const weight = highlight || i === 0 || i === 3 ? "700" : "500";
        const fill = highlight || i === 0 ? "#09090B" : "#3F3F46";
        out.push(
          `  <text x="${startX + colOffsets[i]}" y="${y + 28}" text-anchor="${align}" font-family="${mono}" font-size="14.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
        );
      });
    });
    out.push(
      `</g>`,
      `<rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    );
    return out.join("\n");
  };

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="maleClip"><rect x="${padX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `  <clipPath id="femaleClip"><rect x="${padX + panelW + gap}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="52" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">${escapeXml(chartSpec.kicker)}</text>`,
    `<text x="${padX}" y="96" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">${escapeXml(chartSpec.title)}</text>`,
    `<text x="${padX}" y="128" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">${escapeXml(chartSpec.subtitle)}</text>`,
    `<g transform="translate(${width - padX - 204} 38) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="62" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="148" width="${width - padX * 2}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="169" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">${escapeXml(chartSpec.banner)}</text>`,
    renderPanel(chartSpec.maleTitle, maleRows, padX, "maleClip"),
    renderPanel(
      chartSpec.femaleTitle,
      femaleRows,
      padX + panelW + gap,
      "femaleClip",
    ),
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="13.5" font-weight="600" fill="#52525B">${escapeXml(chartSpec.footerPath)}</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">${escapeXml(chartSpec.legend ?? "BEG = Beginner · NOV = Novice · INT = Intermediate · ADV = Advanced · Free printable reference")}</text>`,
    `</svg>`,
  ].join("\n");

  await writePng(chartSpec.fileName, svg);
  process.exit(0);
}

if (
  process.argv.includes("--running-standards-10k") ||
  process.argv.includes("--running-standards-half-marathon")
) {
  const {
    buildStandardsTableRows,
    formatDurationClock,
    RUNNING_STANDARDS_TIERS,
  } = await import("../src/lib/running-standards-data.ts");
  const isHalf = process.argv.includes("--running-standards-half-marathon");
  const distanceId = isHalf ? "half-marathon" : "10k";
  const chartSpec = isHalf
    ? {
        fileName: "average-half-marathon-time-by-age-chart.png",
        kicker: "HALF MARATHON · 13.1 MILES (21.0975 KM) · AGE-GRADED STANDARDS",
        title: "Average Half Marathon Time by Age & Gender",
        subtitle:
          "Regular-runner 13.1-mile standards (H:MM:SS) from Beginner to Elite · Mass races avg ~2:05–2:20",
        banner:
          "Adult 20–35 intermediate avg: Men 1:45:48 (5:01/km) · Women 2:02:58 (5:50/km)   |   Sub-2:00 = 9:09/mi · Ages 18–70+",
        maleTitle: "MALE HALF MARATHON STANDARDS (H:MM:SS)",
        femaleTitle: "FEMALE HALF MARATHON STANDARDS (H:MM:SS)",
        footerPath: "trainingload.ai/running-times/half-marathon",
        clipPrefix: "half",
      }
    : {
        fileName: "average-10k-time-by-age-chart.png",
        kicker: "10K RUN · 6.21 MILES (10,000 METERS) · AGE-GRADED STANDARDS",
        title: "Average 10K Time by Age & Gender",
        subtitle:
          "Good 10K run times (H:MM:SS / MM:SS) from Beginner to Elite · Sub-50 = 5:00/km (8:03/mi) · VDOT 40.0",
        banner:
          "Adult 20–35 intermediate average: Men 48:28 · Women 56:14   |   Beginner: Men 1:05:16 · Women 1:15:40   |   Ages 15–70+",
        maleTitle: "MALE 10K STANDARDS (H:MM:SS / MM:SS)",
        femaleTitle: "FEMALE 10K STANDARDS (H:MM:SS / MM:SS)",
        footerPath: "trainingload.ai/running-times/10k",
        clipPrefix: "10k",
      };
  const maleRows = buildStandardsTableRows(distanceId, "male");
  const femaleRows = buildStandardsTableRows(distanceId, "female");
  const width = 1200;
  const height = 900;
  const padX = 44;
  const gap = 24;
  const panelW = (width - padX * 2 - gap) / 2;
  const panelTop = 196;
  const panelHeadH = 44;
  const colHeadH = 38;
  const rowH = 45;
  const panelH = panelHeadH + colHeadH + maleRows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const headers = ["AGE", "BEG", "NOV", "INT", "ADV", "ELITE"];
  const colOffsets = [18, 152, 245, 338, 431, 526];

  const renderPanel = (title, rows, startX, clipId) => {
    const out = [
      `<g clip-path="url(#${clipId})">`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" fill="#FFFFFF"/>`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelHeadH}" fill="#18181B"/>`,
      `  <text x="${startX + 18}" y="${panelTop + 28}" font-family="${sans}" font-size="15" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">${escapeXml(title)}</text>`,
      `  <rect x="${startX}" y="${panelTop + panelHeadH}" width="${panelW}" height="${colHeadH}" fill="#F4F4F5"/>`,
      `  <line x1="${startX}" y1="${panelTop + panelHeadH + colHeadH}" x2="${startX + panelW}" y2="${panelTop + panelHeadH + colHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
    ];
    headers.forEach((col, i) => {
      const align = i === 0 ? "start" : "end";
      out.push(
        `  <text x="${startX + colOffsets[i]}" y="${panelTop + panelHeadH + 24}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${col}</text>`,
      );
    });
    rows.forEach((row, idx) => {
      const y = panelTop + panelHeadH + colHeadH + idx * rowH;
      const highlight = row.age === 30;
      const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
      out.push(
        `  <rect x="${startX}" y="${y}" width="${panelW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${startX}" y1="${y + rowH}" x2="${startX + panelW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      );
      if (highlight) {
        out.push(
          `  <rect x="${startX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
        );
      }
      const ageLabel = row.isPlusBracket ? `${row.age}+` : String(row.age);
      const cells = [
        ageLabel,
        ...RUNNING_STANDARDS_TIERS.map((tier) =>
          formatDurationClock(row.benchmarks[tier]),
        ),
      ];
      cells.forEach((cell, i) => {
        const align = i === 0 ? "start" : "end";
        const weight = highlight || i === 0 || i === 3 ? "700" : "500";
        const fill = highlight || i === 0 ? "#09090B" : "#3F3F46";
        out.push(
          `  <text x="${startX + colOffsets[i]}" y="${y + 28}" text-anchor="${align}" font-family="${mono}" font-size="13.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
        );
      });
    });
    out.push(
      `</g>`,
      `<rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    );
    return out.join("\n");
  };

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="male-${chartSpec.clipPrefix}-clip"><rect x="${padX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `  <clipPath id="female-${chartSpec.clipPrefix}-clip"><rect x="${padX + panelW + gap}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="52" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">${escapeXml(chartSpec.kicker)}</text>`,
    `<text x="${padX}" y="96" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">${escapeXml(chartSpec.title)}</text>`,
    `<text x="${padX}" y="128" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">${escapeXml(chartSpec.subtitle)}</text>`,
    `<g transform="translate(${width - padX - 204} 38) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="62" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="148" width="${width - padX * 2}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="169" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">${escapeXml(chartSpec.banner)}</text>`,
    renderPanel(
      chartSpec.maleTitle,
      maleRows,
      padX,
      `male-${chartSpec.clipPrefix}-clip`,
    ),
    renderPanel(
      chartSpec.femaleTitle,
      femaleRows,
      padX + panelW + gap,
      `female-${chartSpec.clipPrefix}-clip`,
    ),
    `<text x="${padX}" y="${height - 26}" font-family="${sans}" font-size="13.5" font-weight="600" fill="#52525B">${escapeXml(chartSpec.footerPath)}</text>`,
    `<text x="${width - padX}" y="${height - 26}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">BEG = Beginner · NOV = Novice · INT = Intermediate · ADV = Advanced · Free printable reference</text>`,
    `</svg>`,
  ].join("\n");

  await writePng(chartSpec.fileName, svg);
  process.exit(0);
}

if (process.argv.includes("--age-grading")) {
  const {
    buildScoreTierChartRows,
    buildQuickAgeReferenceRows,
    formatClockDuration,
  } = await import("../src/lib/age-grading-data.ts");
  const tierRows = buildScoreTierChartRows();
  const ageRows = buildQuickAgeReferenceRows();
  const tierMeta = {
    world_record: { range: "100%", label: "World Record" },
    world_class: { range: "90%+", label: "World Class" },
    national_class: { range: "80%–89.9%", label: "National Class" },
    regional_class: { range: "70%–79.9%", label: "Regional Class" },
    local_class: { range: "60%–69.9%", label: "Local Class" },
    recreational: { range: "<60%", label: "Recreational" },
  };
  const width = 1200;
  const height = 900;
  const padX = 44;
  const tableW = width - padX * 2;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const topPanelY = 192;
  const topHeadH = 40;
  const topColH = 34;
  const topRowH = 40;
  const topPanelH = topHeadH + topColH + tierRows.length * topRowH;

  const botPanelY = topPanelY + topPanelH + 24;
  const botHeadH = 40;
  const botColH = 34;
  const botRowH = 40;
  const botPanelH = botHeadH + botColH + ageRows.length * botRowH;

  const tierCols = [20, 126, 360, 468, 576, 684, 804, 924, 1090];
  const tierHeaders = [
    "SCORE",
    "WMA LEVEL",
    "MEN 5K",
    "WOMEN 5K",
    "MEN 10K",
    "WOMEN 10K",
    "MEN HALF",
    "MEN MAR",
    "WOMEN MAR",
  ];

  const ageCols = [20, 260, 480, 770, 1085];
  const ageHeaders = [
    "AGE",
    "MEN 5K (70% · FACTOR)",
    "WOMEN 5K (70% · FACTOR)",
    "MEN MARATHON (70% · FACTOR)",
    "WOMEN MARATHON (70% · FACTOR)",
  ];

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="tierClip"><rect x="${padX}" y="${topPanelY}" width="${tableW}" height="${topPanelH}" rx="12"/></clipPath>`,
    `  <clipPath id="ageClip"><rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">WMA ROAD AGE-GRADING · 1 MILE TO MARATHON · AGES 8–100</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">WMA Age-Graded Running Percentage Chart</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="15.5" font-weight="500" fill="#52525B">Performance levels (World Record to Recreational) and 70% Regional Class 5K &amp; Marathon benchmarks across ages</text>`,
    `<g transform="translate(${width - padX - 204} 34) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="58" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="144" width="${tableW}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="165" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">Age Standard = Open Standard / Age Factor   |   Score (%) = (Age Standard / Finish Time) × 100   |   Open Equivalent = Finish Time × Age Factor</text>`,
    // Top panel: 6 WMA tiers
    `<g clip-path="url(#tierClip)">`,
    `  <rect x="${padX}" y="${topPanelY}" width="${tableW}" height="${topPanelH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${topPanelY}" width="${tableW}" height="${topHeadH}" fill="#18181B"/>`,
    `  <text x="${padX + 20}" y="${topPanelY + 26}" font-family="${sans}" font-size="14.5" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">WMA AGE-GRADED SCORE TIERS · OPEN-AGE EQUIVALENT TIMES (AGES 20–34, FACTOR 1.0000)</text>`,
    `  <rect x="${padX}" y="${topPanelY + topHeadH}" width="${tableW}" height="${topColH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${topPanelY + topHeadH + topColH}" x2="${padX + tableW}" y2="${topPanelY + topHeadH + topColH}" stroke="#D4D4D8" stroke-width="1"/>`,
  ];

  tierHeaders.forEach((col, i) => {
    const align = i <= 1 ? "start" : "end";
    out.push(
      `  <text x="${padX + tierCols[i]}" y="${topPanelY + topHeadH + 22}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  tierRows.forEach((row, idx) => {
    const y = topPanelY + topHeadH + topColH + idx * topRowH;
    const highlight = row.level === "regional_class";
    const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
    const meta = tierMeta[row.level];
    out.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${topRowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + topRowH}" x2="${padX + tableW}" y2="${y + topRowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (highlight) {
      out.push(
        `  <rect x="${padX}" y="${y}" width="4" height="${topRowH}" fill="#18181B"/>`,
      );
    }
    const cells = [
      meta.range,
      meta.label,
      formatClockDuration(row.male5kSec),
      formatClockDuration(row.female5kSec),
      formatClockDuration(row.male10kSec),
      formatClockDuration(row.female10kSec),
      formatClockDuration(row.maleHalfSec),
      formatClockDuration(row.maleMarathonSec),
      formatClockDuration(row.femaleMarathonSec),
    ];
    cells.forEach((cell, i) => {
      const align = i <= 1 ? "start" : "end";
      const family = i === 1 ? sans : mono;
      const weight = highlight || i <= 1 ? "700" : "500";
      const fill = highlight || i <= 1 ? "#09090B" : "#3F3F46";
      out.push(
        `  <text x="${padX + tierCols[i]}" y="${y + 25}" text-anchor="${align}" font-family="${family}" font-size="13.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
      );
    });
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${topPanelY}" width="${tableW}" height="${topPanelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    // Bottom panel: 70% Regional Class by age
    `<g clip-path="url(#ageClip)">`,
    `  <rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botHeadH}" fill="#18181B"/>`,
    `  <text x="${padX + 20}" y="${botPanelY + 26}" font-family="${sans}" font-size="14.5" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">70.0% REGIONAL CLASS BENCHMARKS ACROSS AGES (5K &amp; MARATHON)</text>`,
    `  <rect x="${padX}" y="${botPanelY + botHeadH}" width="${tableW}" height="${botColH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${botPanelY + botHeadH + botColH}" x2="${padX + tableW}" y2="${botPanelY + botHeadH + botColH}" stroke="#D4D4D8" stroke-width="1"/>`,
  );

  ageHeaders.forEach((col, i) => {
    const align = i === 0 ? "start" : "end";
    out.push(
      `  <text x="${padX + ageCols[i]}" y="${botPanelY + botHeadH + 22}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  ageRows.forEach((row, idx) => {
    const y = botPanelY + botHeadH + botColH + idx * botRowH;
    const highlight = row.age === 45;
    const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
    out.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${botRowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + botRowH}" x2="${padX + tableW}" y2="${y + botRowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (highlight) {
      out.push(
        `  <rect x="${padX}" y="${y}" width="4" height="${botRowH}" fill="#18181B"/>`,
      );
    }
    const cells = [
      `Age ${row.age}`,
      `${formatClockDuration(row.male5k70Sec)}  (${row.male5kFactor.toFixed(4)})`,
      `${formatClockDuration(row.female5k70Sec)}  (${row.female5kFactor.toFixed(4)})`,
      `${formatClockDuration(row.maleMarathon70Sec)}  (${row.maleMarathonFactor.toFixed(4)})`,
      `${formatClockDuration(row.femaleMarathon70Sec)}  (${row.femaleMarathonFactor.toFixed(4)})`,
    ];
    cells.forEach((cell, i) => {
      const align = i === 0 ? "start" : "end";
      const weight = highlight || i === 0 ? "700" : "500";
      const fill = highlight || i === 0 ? "#09090B" : "#3F3F46";
      out.push(
        `  <text x="${padX + ageCols[i]}" y="${y + 25}" text-anchor="${align}" font-family="${mono}" font-size="13.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
      );
    });
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${height - 22}" font-family="${sans}" font-size="13.5" font-weight="700" fill="#18181B">trainingload.ai/age-grading-calculator</text>`,
    `<text x="${width - padX}" y="${height - 22}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">Free interactive WMA Age Grading Calculator · Single Runner &amp; Compare Two Runners</text>`,
    `</svg>`,
  );

  await writePng("wma-age-grading-score-chart.png", out.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--cooper-test")) {
  const {
    COOPER_AGE_NORMS,
    buildTrackPacingRows,
    formatCooperPace,
  } = await import("../src/lib/cooper-test-data.ts");
  const maleRows = COOPER_AGE_NORMS.male;
  const femaleRows = COOPER_AGE_NORMS.female;
  const trackRows = buildTrackPacingRows();

  const width = 1200;
  const height = 900;
  const padX = 44;
  const tableW = width - padX * 2;
  const halfGap = 20;
  const halfW = (tableW - halfGap) / 2;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const topPanelY = 186;
  const headH = 38;
  const colH = 32;
  const rowH = 38;
  const topPanelH = headH + colH + maleRows.length * rowH;

  const botPanelY = topPanelY + topPanelH + 24;
  const botRowH = 40;
  const botPanelH = headH + colH + trackRows.length * botRowH;

  const normCols = [16, 108, 210, 314, 424, 526];
  const normHeaders = [
    "AGE",
    "V. POOR",
    "POOR",
    "FAIR",
    "GOOD",
    "EXCELLENT",
  ];

  const trackCols = [20, 240, 405, 560, 715, 875, 1086];
  const trackHeaders = [
    "12-MIN DISTANCE",
    "400M LAPS",
    "PER 400M LAP",
    "PACE (/KM)",
    "PACE (/MI)",
    "MAS (KM/H)",
    "EST. VO2 MAX",
  ];

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="maleClip"><rect x="${padX}" y="${topPanelY}" width="${halfW}" height="${topPanelH}" rx="12"/></clipPath>`,
    `  <clipPath id="femaleClip"><rect x="${padX + halfW + halfGap}" y="${topPanelY}" width="${halfW}" height="${topPanelH}" rx="12"/></clipPath>`,
    `  <clipPath id="trackClip"><rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="46" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">COOPER (1968) 12-MINUTE RUN TEST · COOPER INSTITUTE AGE &amp; GENDER STANDARDS</text>`,
    `<text x="${padX}" y="88" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">Cooper Test VO2 Max &amp; Distance Norms Chart</text>`,
    `<text x="${padX}" y="118" font-family="${sans}" font-size="15" font-weight="500" fill="#52525B">12-minute run ratings for Men &amp; Women (ages 13–50+) plus 400m track lap pacing and VO2 max benchmarks</text>`,
    `<g transform="translate(${width - padX - 204} 32) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="56" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="138" width="${tableW}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="159" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">VO2 max = (Distance m − 504.9) / 44.73   |   1.5-Mile VO2 max = 3.5 + 483 / min   |   MAS (km/h) = (Distance m / 720) × 3.6</text>`,
  ];

  function renderNormPanel(panelX, clipId, title, rows, highlightBracket) {
    out.push(
      `<g clip-path="url(#${clipId})">`,
      `  <rect x="${panelX}" y="${topPanelY}" width="${halfW}" height="${topPanelH}" fill="#FFFFFF"/>`,
      `  <rect x="${panelX}" y="${topPanelY}" width="${halfW}" height="${headH}" fill="#18181B"/>`,
      `  <text x="${panelX + 16}" y="${topPanelY + 24}" font-family="${sans}" font-size="13.5" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">${escapeXml(title)}</text>`,
      `  <rect x="${panelX}" y="${topPanelY + headH}" width="${halfW}" height="${colH}" fill="#F4F4F5"/>`,
      `  <line x1="${panelX}" y1="${topPanelY + headH + colH}" x2="${panelX + halfW}" y2="${topPanelY + headH + colH}" stroke="#D4D4D8" stroke-width="1"/>`,
    );

    normHeaders.forEach((col, i) => {
      const align = i === 0 ? "start" : "end";
      out.push(
        `  <text x="${panelX + normCols[i]}" y="${topPanelY + headH + 20}" text-anchor="${align}" font-family="${sans}" font-size="10.5" font-weight="700" letter-spacing="0.3" fill="#3F3F46">${escapeXml(col)}</text>`,
      );
    });

    rows.forEach((row, idx) => {
      const y = topPanelY + headH + colH + idx * rowH;
      const highlight = row.bracketId === highlightBracket;
      const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
      out.push(
        `  <rect x="${panelX}" y="${y}" width="${halfW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${panelX}" y1="${y + rowH}" x2="${panelX + halfW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      );
      if (highlight) {
        out.push(
          `  <rect x="${panelX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
        );
      }
      const cells = [
        row.bracketId.replace("-", "–"),
        `<${row.poorMin}`,
        `${row.poorMin}–${row.fairMin - 1}`,
        `${row.fairMin}–${row.goodMin - 1}`,
        `${row.goodMin}–${row.goodMax}`,
        `>${row.goodMax}`,
      ];
      cells.forEach((cell, i) => {
        const align = i === 0 ? "start" : "end";
        const weight = highlight || i === 0 || i === 4 ? "700" : "500";
        const fill = highlight || i === 0 || i === 4 ? "#09090B" : "#3F3F46";
        out.push(
          `  <text x="${panelX + normCols[i]}" y="${y + 24}" text-anchor="${align}" font-family="${mono}" font-size="12" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
        );
      });
    });

    out.push(
      `</g>`,
      `<rect x="${panelX}" y="${topPanelY}" width="${halfW}" height="${topPanelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    );
  }

  renderNormPanel(
    padX,
    "maleClip",
    "MALE 12-MINUTE RUN NORMS (METERS)",
    maleRows,
    "30-39",
  );
  renderNormPanel(
    padX + halfW + halfGap,
    "femaleClip",
    "FEMALE 12-MINUTE RUN NORMS (METERS)",
    femaleRows,
    "30-39",
  );

  // Bottom panel: 400m Track Pacing & VO2 Max Reference
  out.push(
    `<g clip-path="url(#trackClip)">`,
    `  <rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${headH}" fill="#18181B"/>`,
    `  <text x="${padX + 20}" y="${botPanelY + 24}" font-family="${sans}" font-size="14" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">400M TRACK PACING &amp; VO2 MAX BENCHMARKS (EVEN-PACED 12-MINUTE EFFORT)</text>`,
    `  <rect x="${padX}" y="${botPanelY + headH}" width="${tableW}" height="${colH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${botPanelY + headH + colH}" x2="${padX + tableW}" y2="${botPanelY + headH + colH}" stroke="#D4D4D8" stroke-width="1"/>`,
  );

  trackHeaders.forEach((col, i) => {
    const align = i === 0 ? "start" : "end";
    out.push(
      `  <text x="${padX + trackCols[i]}" y="${botPanelY + headH + 20}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
    );
  });

  trackRows.forEach((row, idx) => {
    const y = botPanelY + headH + colH + idx * botRowH;
    const highlight = row.distanceM === 2400;
    const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
    out.push(
      `  <rect x="${padX}" y="${y}" width="${tableW}" height="${botRowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + botRowH}" x2="${padX + tableW}" y2="${y + botRowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (highlight) {
      out.push(
        `  <rect x="${padX}" y="${y}" width="4" height="${botRowH}" fill="#18181B"/>`,
      );
    }
    const cells = [
      `${row.distanceM.toLocaleString("en-US")} m`,
      `${row.laps400m.toFixed(1)} laps`,
      `${formatCooperPace(row.lap400mSec)} / lap`,
      `${formatCooperPace(row.paceSecPerKm)} /km`,
      `${formatCooperPace(row.paceSecPerMi)} /mi`,
      `${row.masKmh.toFixed(1)} km/h`,
      `${row.vo2Max.toFixed(1)} mL/kg/min`,
    ];
    cells.forEach((cell, i) => {
      const align = i === 0 ? "start" : "end";
      const weight = highlight || i === 0 || i === 6 ? "700" : "500";
      const fill = highlight || i === 0 || i === 6 ? "#09090B" : "#3F3F46";
      out.push(
        `  <text x="${padX + trackCols[i]}" y="${y + 25}" text-anchor="${align}" font-family="${mono}" font-size="13.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
      );
    });
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${botPanelY}" width="${tableW}" height="${botPanelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${height - 22}" font-family="${sans}" font-size="13.5" font-weight="700" fill="#18181B">trainingload.ai/cooper-test-calculator</text>`,
    `<text x="${width - padX}" y="${height - 22}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">Free Cooper 12-Minute Run &amp; 1.5-Mile VO2 Max Calculator · Age Norms &amp; Track Splits</text>`,
    `</svg>`,
  );

  await writePng("cooper-test-vo2max-norms-chart.png", out.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--running-standards-marathon")) {
  const {
    buildStandardsTableRows,
    formatDurationClock,
    RUNNING_STANDARDS_TIERS,
  } = await import("../src/lib/running-standards-data.ts");
  const maleRows = buildStandardsTableRows("marathon", "male");
  const femaleRows = buildStandardsTableRows("marathon", "female");
  const width = 1200;
  const height = 900;
  const padX = 44;
  const gap = 24;
  const panelW = (width - padX * 2 - gap) / 2;
  const panelTop = 192;
  const panelHeadH = 44;
  const colHeadH = 38;
  const rowH = 44;
  const panelH = panelHeadH + colHeadH + maleRows.length * rowH;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const headers = ["AGE", "BEG", "NOV", "INT", "ADV", "ELITE"];
  const colOffsets = [16, 152, 245, 338, 431, 528];

  const renderPanel = (title, rows, startX, clipId) => {
    const out = [
      `<g clip-path="url(#${clipId})">`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" fill="#FFFFFF"/>`,
      `  <rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelHeadH}" fill="#18181B"/>`,
      `  <text x="${startX + 18}" y="${panelTop + 28}" font-family="${sans}" font-size="15" font-weight="800" letter-spacing="0.4" fill="#FFFFFF">${escapeXml(title)}</text>`,
      `  <rect x="${startX}" y="${panelTop + panelHeadH}" width="${panelW}" height="${colHeadH}" fill="#F4F4F5"/>`,
      `  <line x1="${startX}" y1="${panelTop + panelHeadH + colHeadH}" x2="${startX + panelW}" y2="${panelTop + panelHeadH + colHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
    ];
    headers.forEach((col, i) => {
      const align = i === 0 ? "start" : "end";
      out.push(
        `  <text x="${startX + colOffsets[i]}" y="${panelTop + panelHeadH + 24}" text-anchor="${align}" font-family="${sans}" font-size="11.5" font-weight="700" letter-spacing="0.5" fill="#3F3F46">${col}</text>`,
      );
    });
    rows.forEach((row, idx) => {
      const y = panelTop + panelHeadH + colHeadH + idx * rowH;
      const highlight = row.age === 35;
      const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
      out.push(
        `  <rect x="${startX}" y="${y}" width="${panelW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${startX}" y1="${y + rowH}" x2="${startX + panelW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      );
      if (highlight) {
        out.push(
          `  <rect x="${startX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
        );
      }
      const ageLabel = row.isPlusBracket ? `${row.age}+` : String(row.age);
      const cells = [
        ageLabel,
        ...RUNNING_STANDARDS_TIERS.map((tier) =>
          formatDurationClock(row.benchmarks[tier]),
        ),
      ];
      cells.forEach((cell, i) => {
        const align = i === 0 ? "start" : "end";
        const weight = highlight || i === 0 || i === 3 ? "700" : "500";
        const fill = highlight || i === 0 ? "#09090B" : "#3F3F46";
        out.push(
          `  <text x="${startX + colOffsets[i]}" y="${y + 27}" text-anchor="${align}" font-family="${mono}" font-size="13.5" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
        );
      });
    });
    out.push(
      `</g>`,
      `<rect x="${startX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    );
    return out.join("\n");
  };

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="maleMarathonClip"><rect x="${padX}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `  <clipPath id="femaleMarathonClip"><rect x="${padX + panelW + gap}" y="${panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="50" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">MARATHON · 26.2 MILES (42.195 KM) · AGE-GRADED STANDARDS</text>`,
    `<text x="${padX}" y="94" font-family="${sans}" font-size="35" font-weight="800" letter-spacing="-0.8" fill="#09090B">Average Marathon Time by Age &amp; Gender</text>`,
    `<text x="${padX}" y="126" font-family="${sans}" font-size="16" font-weight="500" fill="#52525B">Trained-runner 26.2 standards (H:MM:SS) from Beginner to Elite · Global mass races avg ~4:21–4:32</text>`,
    `<g transform="translate(${width - padX - 204} 36) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="146" width="${width - padX * 2}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="167" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">Adult 20–35 intermediate median: Men 3:42:39 · Women 4:19:06   |   BQ 2026 (35–39): Men 3:00:00 · Women 3:30:00</text>`,
    renderPanel(
      "MALE MARATHON STANDARDS (H:MM:SS)",
      maleRows,
      padX,
      "maleMarathonClip",
    ),
    renderPanel(
      "FEMALE MARATHON STANDARDS (H:MM:SS)",
      femaleRows,
      padX + panelW + gap,
      "femaleMarathonClip",
    ),
    `<text x="${padX}" y="${height - 20}" font-family="${sans}" font-size="13.5" font-weight="600" fill="#52525B">trainingload.ai/running-times/marathon</text>`,
    `<text x="${width - padX}" y="${height - 20}" text-anchor="end" font-family="${sans}" font-size="13.5" font-weight="500" fill="#71717A">BEG = Beginner · NOV = Novice · INT = Intermediate · ADV = Advanced · Ages 18–75+</text>`,
    `</svg>`,
  ].join("\n");

  await writePng("average-marathon-time-by-age-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--running-standards-ja")) {
  const { createRequire } = await import("node:module");
  const {
    buildStandardsTableRows,
    formatDurationClock,
    formatTimeMMSS,
    RUNNING_STANDARDS_TIERS,
  } = await import("../src/lib/running-standards-data.ts");

  const req = createRequire(import.meta.url);
  let chromium;
  try {
    ({ chromium } = req("playwright"));
  } catch {
    ({ chromium } = req(
      path.resolve(process.cwd(), "../client/node_modules/@playwright/test"),
    ));
  }

  const jaChartSpecs = [
    {
      distanceId: "5k",
      fileName: "average-5k-time-by-age-chart-ja.png",
      kicker: "5km（5キロ） · 年代別ランニングタイム基準",
      title: "5km（5キロ）年代別・男女別 平均タイム一覧",
      subtitle:
        "初心者〜エリートまでの5km基準タイム（分:秒）｜市民大会の一般的な完走目安 30〜38分",
      banner:
        "20〜35歳 中級者目安：男性 22:41（4:32/km） · 女性 27:19（5:28/km）｜WMA年齢係数 15〜70歳以上",
      maleTitle: "男性 5km 基準タイム（分:秒）",
      femaleTitle: "女性 5km 基準タイム（分:秒）",
      footerPath: "trainingload.ai/ja/running-times/5k",
      footerNote: "初心者〜エリート5段階目安 · 15〜70歳以上 · 印刷・保存対応（無料）",
      highlightAge: 30,
      panelTop: 196,
      rowH: 45,
      fontSize: 14.5,
      formatCell: formatTimeMMSS,
      colOffsets: [18, 136, 226, 316, 406, 524],
    },
    {
      distanceId: "10k",
      fileName: "average-10k-time-by-age-chart-ja.png",
      kicker: "10km（10キロ） · 年代別ランニングタイム基準",
      title: "10km（10キロ）年代別・男女別 平均タイム一覧",
      subtitle:
        "初心者〜エリートまでの10km基準タイム（時間:分:秒 / 分:秒）｜50分切り = 5:00/km · VDOT 40.0",
      banner:
        "20〜35歳 中級者目安：男性 48:28（4:51/km） · 女性 56:14（5:37/km）｜初心者目安：男性 1:05:16 · 女性 1:15:40",
      maleTitle: "男性 10km 基準タイム（分:秒）",
      femaleTitle: "女性 10km 基準タイム（分:秒）",
      footerPath: "trainingload.ai/ja/running-times/10k",
      footerNote: "60分・50分・45分・40分切り対応 · 15〜70歳以上 · 印刷・保存対応（無料）",
      highlightAge: 30,
      panelTop: 196,
      rowH: 45,
      fontSize: 14,
      formatCell: formatDurationClock,
      colOffsets: [16, 146, 238, 330, 422, 526],
    },
    {
      distanceId: "half-marathon",
      fileName: "average-half-marathon-time-by-age-chart-ja.png",
      kicker: "ハーフマラソン（21.0975km） · 年代別ランニングタイム基準",
      title: "ハーフマラソン 年代別・男女別 平均タイム一覧",
      subtitle:
        "初心者〜エリートまでの21.0975km基準タイム（時間:分:秒）｜市民大会の完走平均 約2:05〜2:20",
      banner:
        "20〜35歳 中級者目安：男性 1:45:48（5:01/km） · 女性 2:02:58（5:50/km）｜2時間切り = 5:41/km · 18〜70歳以上",
      maleTitle: "男性 ハーフマラソン基準（時間:分:秒）",
      femaleTitle: "女性 ハーフマラソン基準（時間:分:秒）",
      footerPath: "trainingload.ai/ja/running-times/half-marathon",
      footerNote:
        "2時間切り・1時間45分切り・1時間30分切り対応 · 18〜70歳以上 · 印刷・保存対応（無料）",
      highlightAge: 30,
      panelTop: 196,
      rowH: 45,
      fontSize: 14,
      formatCell: formatDurationClock,
      colOffsets: [16, 146, 238, 330, 422, 526],
    },
    {
      distanceId: "marathon",
      fileName: "average-marathon-time-by-age-chart-ja.png",
      kicker: "フルマラソン（42.195km） · 年代別ランニングタイム基準",
      title: "フルマラソン 年代別・男女別 平均タイム一覧",
      subtitle:
        "初心者〜エリートまでの42.195km基準タイム（時間:分:秒）｜市民大会の世界平均 約4:21〜4:32",
      banner:
        "20〜35歳 中級者目安：男性 3:42:39（5:17/km） · 女性 4:19:06（6:08/km）｜サブ4 = 5:41/km · 18〜75歳以上",
      maleTitle: "男性 フルマラソン基準（時間:分:秒）",
      femaleTitle: "女性 フルマラソン基準（時間:分:秒）",
      footerPath: "trainingload.ai/ja/running-times/marathon",
      footerNote: "サブ4・サブ3.5・サブ3対応 · 18〜75歳以上 · 印刷・保存対応（無料）",
      highlightAge: 35,
      panelTop: 192,
      rowH: 44,
      fontSize: 13.5,
      formatCell: formatDurationClock,
      colOffsets: [16, 146, 238, 330, 422, 526],
    },
  ];

  const width = 1200;
  const height = 900;
  const padX = 44;
  const gap = 24;
  const panelW = (width - padX * 2 - gap) / 2;
  const panelHeadH = 44;
  const colHeadH = 38;
  const headers = ["年齢", "初心者", "初級者", "中級者", "上級者", "エリート"];
  const jaSans =
    "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Noto Sans CJK JP', -apple-system, BlinkMacSystemFont, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    fs.mkdirSync(OUT_DIR, { recursive: true });

    for (const spec of jaChartSpecs) {
      const maleRows = buildStandardsTableRows(spec.distanceId, "male");
      const femaleRows = buildStandardsTableRows(spec.distanceId, "female");
      const panelH = panelHeadH + colHeadH + maleRows.length * spec.rowH;

      const renderPanel = (panelTitle, rows, startX, clipId) => {
        const out = [
          `<g clip-path="url(#${clipId})">`,
          `  <rect x="${startX}" y="${spec.panelTop}" width="${panelW}" height="${panelH}" fill="#FFFFFF"/>`,
          `  <rect x="${startX}" y="${spec.panelTop}" width="${panelW}" height="${panelHeadH}" fill="#18181B"/>`,
          `  <text x="${startX + 18}" y="${spec.panelTop + 28}" font-family="${jaSans}" font-size="15" font-weight="700" fill="#FFFFFF">${escapeXml(panelTitle)}</text>`,
          `  <rect x="${startX}" y="${spec.panelTop + panelHeadH}" width="${panelW}" height="${colHeadH}" fill="#F4F4F5"/>`,
          `  <line x1="${startX}" y1="${spec.panelTop + panelHeadH + colHeadH}" x2="${startX + panelW}" y2="${spec.panelTop + panelHeadH + colHeadH}" stroke="#D4D4D8" stroke-width="1"/>`,
        ];
        headers.forEach((col, i) => {
          const align = i === 0 ? "start" : "end";
          out.push(
            `  <text x="${startX + spec.colOffsets[i]}" y="${spec.panelTop + panelHeadH + 24}" text-anchor="${align}" font-family="${jaSans}" font-size="12" font-weight="700" fill="#3F3F46">${escapeXml(col)}</text>`,
          );
        });
        rows.forEach((row, idx) => {
          const y = spec.panelTop + panelHeadH + colHeadH + idx * spec.rowH;
          const highlight = row.age === spec.highlightAge;
          const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
          out.push(
            `  <rect x="${startX}" y="${y}" width="${panelW}" height="${spec.rowH}" fill="${bg}"/>`,
            `  <line x1="${startX}" y1="${y + spec.rowH}" x2="${startX + panelW}" y2="${y + spec.rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
          );
          if (highlight) {
            out.push(
              `  <rect x="${startX}" y="${y}" width="4" height="${spec.rowH}" fill="#18181B"/>`,
            );
          }
          const ageLabel = row.isPlusBracket ? `${row.age}+` : String(row.age);
          const cells = [
            ageLabel,
            ...RUNNING_STANDARDS_TIERS.map((tier) =>
              spec.formatCell(row.benchmarks[tier]),
            ),
          ];
          cells.forEach((cell, i) => {
            const align = i === 0 ? "start" : "end";
            const weight = highlight || i === 0 || i === 3 ? "700" : "500";
            const fill = highlight || i === 0 ? "#09090B" : "#3F3F46";
            out.push(
              `  <text x="${startX + spec.colOffsets[i]}" y="${y + Math.round(spec.rowH * 0.62)}" text-anchor="${align}" font-family="${mono}" font-size="${spec.fontSize}" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
            );
          });
        });
        out.push(
          `</g>`,
          `<rect x="${startX}" y="${spec.panelTop}" width="${panelW}" height="${panelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
        );
        return out.join("\n");
      };

      const svg = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
        `<defs>`,
        `  <clipPath id="maleJaClip"><rect x="${padX}" y="${spec.panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
        `  <clipPath id="femaleJaClip"><rect x="${padX + panelW + gap}" y="${spec.panelTop}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
        `</defs>`,
        `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
        `<text x="${padX}" y="50" font-family="${jaSans}" font-size="13" font-weight="700" letter-spacing="0.8" fill="#71717A">${escapeXml(spec.kicker)}</text>`,
        `<text x="${padX}" y="94" font-family="${jaSans}" font-size="33" font-weight="800" letter-spacing="-0.4" fill="#09090B">${escapeXml(spec.title)}</text>`,
        `<text x="${padX}" y="126" font-family="${jaSans}" font-size="15.5" font-weight="500" fill="#52525B">${escapeXml(spec.subtitle)}</text>`,
        `<g transform="translate(${width - padX - 206} 36) scale(0.34)">`,
        `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
        `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
        `</g>`,
        `<text x="${width - padX}" y="60" text-anchor="end" font-family="Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
        `<rect x="${padX}" y="146" width="${width - padX * 2}" height="32" rx="8" fill="#F4F4F5"/>`,
        `<text x="${padX + 16}" y="167" font-family="${jaSans}" font-size="13" font-weight="600" fill="#3F3F46">${escapeXml(spec.banner)}</text>`,
        renderPanel(spec.maleTitle, maleRows, padX, "maleJaClip"),
        renderPanel(
          spec.femaleTitle,
          femaleRows,
          padX + panelW + gap,
          "femaleJaClip",
        ),
        `<text x="${padX}" y="${height - 22}" font-family="${jaSans}" font-size="13" font-weight="600" fill="#52525B">${escapeXml(spec.footerPath)}</text>`,
        `<text x="${width - padX}" y="${height - 22}" text-anchor="end" font-family="${jaSans}" font-size="12.5" font-weight="500" fill="#71717A">${escapeXml(spec.footerNote)}</text>`,
        `</svg>`,
      ].join("\n");

      await page.setContent(
        `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:1200px;height:900px;overflow:hidden;background:#fff;}svg{display:block;width:1200px;height:900px;}</style></head><body>${svg}</body></html>`,
        { waitUntil: "load" },
      );
      const rawPng = await page.screenshot({
        type: "png",
        clip: { x: 0, y: 0, width, height },
      });
      const target = path.join(OUT_DIR, spec.fileName);
      await sharp(rawPng).png({ compressionLevel: 9 }).toFile(target);
      console.log(`Generated ${path.relative(process.cwd(), target)}`);
    }
  } finally {
    await browser.close();
  }
  process.exit(0);
}

if (process.argv.includes("--watts-per-kg")) {
  const {
    COGGAN_POWER_PROFILE,
    ZWIFT_CATEGORY_BANDS,
    formatCogganRange,
    formatZwiftRange,
  } = await import("../src/lib/watts-per-kg.ts");

  const tierLabels = {
    world_class: "World Class",
    exceptional: "Exceptional (Pro)",
    excellent: "Excellent (Cat 1)",
    very_good: "Very Good (Cat 2)",
    good: "Good (Cat 3)",
    moderate: "Moderate (Cat 4)",
    fair: "Fair (Cat 5)",
    untrained: "Untrained",
  };

  const width = 1200;
  const height = 900;
  const padX = 44;
  const gapX = 24;
  const panelW = (width - padX * 2 - gapX) / 2;
  const tableY = 190;
  const headH = 38;
  const colH = 32;
  const rowH = 54;
  const panelH = headH + colH + 8 * rowH; // 38 + 32 + 432 = 502
  const zwiftY = tableY + panelH + 22; // 714
  const zwiftH = 126;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="maleClip"><rect x="${padX}" y="${tableY}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `  <clipPath id="femaleClip"><rect x="${padX + panelW + gapX}" y="${tableY}" width="${panelW}" height="${panelH}" rx="12"/></clipPath>`,
    `  <clipPath id="zwiftClip"><rect x="${padX}" y="${zwiftY}" width="${width - padX * 2}" height="${zwiftH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">DR. ANDREW COGGAN CYCLING POWER PROFILE · 5S / 1M / 5M / FTP (W/KG)</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">Cycling Watts per Kg (W/kg) Chart — Men &amp; Women</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="15.5" font-weight="500" fill="#52525B">Contiguous 8-tier Coggan cycling benchmarks across four durations plus Zwift Cat A–D cutoffs</text>`,
    `<g transform="translate(${width - padX - 204} 34) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="58" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="144" width="${width - padX * 2}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="165" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">W/kg = FTP (W) ÷ Weight (kg)   |   Weight (kg) = lbs × 0.45359237   |   Example: 250 W ÷ 70 kg = 3.57 W/kg (Male Moderate / Cat 4 · Zwift Cat B)</text>`,
  ];

  const cols = [16, 232, 332, 432, 528];
  const headers = ["CATEGORY", "5 SEC", "1 MIN", "5 MIN", "FTP"];

  function renderPanel(gender, x, clipId, heading) {
    const rows = COGGAN_POWER_PROFILE[gender];
    out.push(
      `<g clip-path="url(#${clipId})">`,
      `  <rect x="${x}" y="${tableY}" width="${panelW}" height="${panelH}" fill="#FFFFFF"/>`,
      `  <rect x="${x}" y="${tableY}" width="${panelW}" height="${headH}" fill="#18181B"/>`,
      `  <text x="${x + 16}" y="${tableY + 25}" font-family="${sans}" font-size="13.5" font-weight="800" letter-spacing="0.5" fill="#FFFFFF">${escapeXml(heading)}</text>`,
      `  <rect x="${x}" y="${tableY + headH}" width="${panelW}" height="${colH}" fill="#F4F4F5"/>`,
      `  <line x1="${x}" y1="${tableY + headH + colH}" x2="${x + panelW}" y2="${tableY + headH + colH}" stroke="#D4D4D8" stroke-width="1"/>`,
    );
    headers.forEach((col, i) => {
      const align = i === 0 ? "start" : "end";
      out.push(
        `  <text x="${x + cols[i]}" y="${tableY + headH + 21}" text-anchor="${align}" font-family="${sans}" font-size="11" font-weight="700" letter-spacing="0.4" fill="#3F3F46">${escapeXml(col)}</text>`,
      );
    });

    rows.forEach((row, idx) => {
      const y = tableY + headH + colH + idx * rowH;
      const highlight = gender === "male" && row.id === "moderate";
      const bg = highlight ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
      out.push(
        `  <rect x="${x}" y="${y}" width="${panelW}" height="${rowH}" fill="${bg}"/>`,
        `  <line x1="${x}" y1="${y + rowH}" x2="${x + panelW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
      );
      if (highlight) {
        out.push(
          `  <rect x="${x}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`,
        );
      }
      const cells = [
        tierLabels[row.id],
        formatCogganRange(row["5s"]),
        formatCogganRange(row["1m"]),
        formatCogganRange(row["5m"]),
        formatCogganRange(row.ftp),
      ];
      cells.forEach((cell, i) => {
        const align = i === 0 ? "start" : "end";
        const family = i === 0 ? sans : mono;
        const weight = highlight || i === 0 || i === 4 ? "700" : "500";
        const fill = highlight || i === 0 || i === 4 ? "#09090B" : "#3F3F46";
        out.push(
          `  <text x="${x + cols[i]}" y="${y + 32}" text-anchor="${align}" font-family="${family}" font-size="${i === 0 ? 12.5 : 12}" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`,
        );
      });
    });

    out.push(
      `</g>`,
      `<rect x="${x}" y="${tableY}" width="${panelW}" height="${panelH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    );
  }

  renderPanel("male", padX, "maleClip", "MALE CYCLING W/KG (COGGAN)");
  renderPanel(
    "female",
    padX + panelW + gapX,
    "femaleClip",
    "FEMALE CYCLING W/KG (COGGAN)",
  );

  // Zwift Categories strip
  const fullW = width - padX * 2;
  const cardW = (fullW - 24 * 3 - 32) / 4;
  out.push(
    `<g clip-path="url(#zwiftClip)">`,
    `  <rect x="${padX}" y="${zwiftY}" width="${fullW}" height="${zwiftH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${zwiftY}" width="${fullW}" height="34" fill="#18181B"/>`,
    `  <text x="${padX + 16}" y="${zwiftY + 22}" font-family="${sans}" font-size="12.5" font-weight="800" letter-spacing="0.5" fill="#FFFFFF">ZWIFT RACING CATEGORIES BY FTP W/KG (CLASSIC PACE GROUPS · CATEGORY ENFORCEMENT ALSO CHECKS zFTP &amp; zMAP)</text>`,
  );

  ZWIFT_CATEGORY_BANDS.forEach((band, i) => {
    const cx = padX + 16 + i * (cardW + 24);
    const cy = zwiftY + 46;
    const isB = band.id === "B";
    out.push(
      `  <rect x="${cx}" y="${cy}" width="${cardW}" height="66" rx="8" fill="${isB ? "#F4F4F5" : "#FAFAFA"}" stroke="${isB ? "#18181B" : "#E4E4E7"}" stroke-width="${isB ? 1.5 : 1}"/>`,
      `  <text x="${cx + 14}" y="${cy + 26}" font-family="${sans}" font-size="14" font-weight="800" fill="#09090B">Zwift Cat ${band.id}</text>`,
      `  <text x="${cx + cardW - 14}" y="${cy + 26}" text-anchor="end" font-family="${mono}" font-size="13" font-weight="700" fill="#09090B">${escapeXml(formatZwiftRange(band))} W/kg</text>`,
      `  <text x="${cx + 14}" y="${cy + 50}" font-family="${sans}" font-size="11.5" font-weight="500" fill="#52525B">${band.minFtpWattsMaleFloor > 0 ? `Open floor: ${band.minFtpWattsMaleFloor}+ W zFTP` : "No minimum watt floor"}</text>`,
    );
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${zwiftY}" width="${fullW}" height="${zwiftH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${height - 22}" font-family="${sans}" font-size="13.5" font-weight="700" fill="#18181B">trainingload.ai/watts-per-kg-calculator</text>`,
    `<text x="${width - padX}" y="${height - 22}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">Free Cycling Watts per Kg Calculator · Coggan 4-Duration Profile &amp; Gain Watts vs. Lose Weight</text>`,
    `</svg>`,
  );

  await writePng("cycling-watts-per-kg-coggan-chart.png", out.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--ironman-plan")) {
  const {
    IRONMAN_PHASE_IDS,
    IRONMAN_TIER_CONFIGS,
    IRONMAN_TIER_IDS,
    formatPhaseHoursRange,
    formatPhaseTssRange,
  } = await import("../src/lib/ironman-plan.ts");

  const width = 1200;
  const height = 900;
  const padX = 44;
  const fullW = width - padX * 2;
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const phaseMeta = {
    base: {
      label: "Base",
      sub: "Aerobic Foundation",
      weeks: "W1–W8",
      fill: "#E4E4E7",
      text: "#18181B",
      benchmark: "Swim 2.5 km / Bike 3.5 hrs / Run 1:30",
    },
    build: {
      label: "Build",
      sub: "Threshold & Durability",
      weeks: "W9–W16",
      fill: "#A1A1AA",
      text: "#09090B",
      benchmark: "Swim 3.2 km / Bike 5 hrs / Run 2:15 + 45m Brick",
    },
    peak: {
      label: "Peak",
      sub: "140.6 Race Simulation",
      weeks: "W17–W22",
      fill: "#18181B",
      text: "#FFFFFF",
      benchmark: "Swim 3.8 km / Bike 5.5–6 hrs (100 mi) / Run 2:45–3:00",
    },
    taper: {
      label: "Taper",
      sub: "Volume Cut & Freshness",
      weeks: "W23–W24",
      fill: "#D4D4D8",
      text: "#18181B",
      benchmark: "2–3 short race-pace touches; cut volume 40%–60%",
    },
  };

  const tierMeta = {
    time_crunched: {
      name: "Time-Crunched",
      sub: "Beginner / Busy Schedule",
      split: "18% Swim · 54% Bike · 28% Run",
    },
    finisher: {
      name: "Finisher (Default)",
      sub: "Balanced Age-Group Build",
      split: "17% Swim · 55% Bike · 28% Run",
    },
    competitive: {
      name: "Competitive",
      sub: "PR / KQ Aspirant",
      split: "16% Swim · 56% Bike · 28% Run",
    },
  };

  const ganttY = 192;
  const ganttH = 148;
  const tableY = ganttY + ganttH + 22; // 362
  const headH = 38;
  const colH = 32;
  const rowH = 62;
  const tableH = headH + colH + 4 * rowH; // 318 -> ends 680
  const tiersY = tableY + tableH + 22; // 702
  const tiersH = 144;

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">`,
    `<defs>`,
    `  <clipPath id="ganttClip"><rect x="${padX}" y="${ganttY}" width="${fullW}" height="${ganttH}" rx="12"/></clipPath>`,
    `  <clipPath id="roadClip"><rect x="${padX}" y="${tableY}" width="${fullW}" height="${tableH}" rx="12"/></clipPath>`,
    `  <clipPath id="tiersClip"><rect x="${padX}" y="${tiersY}" width="${fullW}" height="${tiersH}" rx="12"/></clipPath>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
    `<text x="${padX}" y="48" font-family="${sans}" font-size="12.5" font-weight="700" letter-spacing="2" fill="#71717A">FULL DISTANCE IRONMAN 140.6 · 2.4 MI SWIM · 112 MI BIKE · 26.2 MI RUN</text>`,
    `<text x="${padX}" y="92" font-family="${sans}" font-size="34" font-weight="800" letter-spacing="-0.8" fill="#09090B">24-Week Ironman Training Plan Roadmap (TSS &amp; CTL)</text>`,
    `<text x="${padX}" y="124" font-family="${sans}" font-size="15.5" font-weight="500" fill="#52525B">Four-phase periodization timeline (Base, Build, Peak &amp; Taper), weekly volume tiers, and race-day anchors</text>`,
    `<g transform="translate(${width - padX - 204} 34) scale(0.34)">`,
    `  <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#09090B"/>`,
    `  <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#09090B"/>`,
    `</g>`,
    `<text x="${width - padX}" y="58" text-anchor="end" font-family="${sans}" font-size="20" font-weight="800" letter-spacing="-0.4" fill="#09090B">TrainingLoad.ai</text>`,
    `<rect x="${padX}" y="144" width="${fullW}" height="32" rx="8" fill="#F4F4F5"/>`,
    `<text x="${padX + 16}" y="165" font-family="${sans}" font-size="13" font-weight="600" fill="#3F3F46">Bike Race Targets: IF 0.65–0.72 (Beginner) / 0.72–0.76 (Experienced) · 65%–75% FTP   |   Fueling: Bike 60–90 g/h · Run 45–70 g/h Carbs</text>`,
  ];

  // 24-week Gantt timeline strip
  out.push(
    `<g clip-path="url(#ganttClip)">`,
    `  <rect x="${padX}" y="${ganttY}" width="${fullW}" height="${ganttH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${ganttY}" width="${fullW}" height="34" fill="#18181B"/>`,
    `  <text x="${padX + 16}" y="${ganttY + 22}" font-family="${sans}" font-size="12.5" font-weight="800" letter-spacing="0.5" fill="#FFFFFF">24-WEEK PERIODIZATION TIMELINE (W1 → W24 · RECOVERY DOWN-WEEKS AT W4, W8, W12, W16, W20)</text>`,
  );

  const trackX = padX + 20;
  const trackW = fullW - 40;
  const weekW = trackW / 24;
  const barY = ganttY + 52;
  const barH = 52;
  const finisherPhases = IRONMAN_TIER_CONFIGS.finisher.phases;

  for (let w = 1; w <= 24; w += 1) {
    const wx = trackX + (w - 1) * weekW;
    out.push(
      `  <line x1="${wx}" y1="${barY + barH + 8}" x2="${wx}" y2="${barY + barH + 14}" stroke="#D4D4D8" stroke-width="1"/>`,
    );
    if (w === 1 || w === 4 || w === 8 || w === 9 || w === 12 || w === 16 || w === 17 || w === 20 || w === 22 || w === 23 || w === 24) {
      out.push(
        `  <text x="${wx + weekW / 2}" y="${barY + barH + 29}" text-anchor="middle" font-family="${mono}" font-size="10.5" font-weight="600" fill="#52525B">W${w}</text>`,
      );
    }
  }

  for (const phaseId of IRONMAN_PHASE_IDS) {
    const p = finisherPhases[phaseId];
    const meta = phaseMeta[phaseId];
    const bx = trackX + (p.startWeek - 1) * weekW + 2;
    const bw = p.durationWeeks * weekW - 4;
    const barTitle = phaseId === "taper" ? meta.label : `${meta.label} (${meta.weeks})`;
    const barSub = phaseId === "taper" ? `${p.hoursFirst}→${p.hoursSecond}h` : `${formatPhaseHoursRange(p)} hrs`;
    out.push(
      `  <rect x="${bx}" y="${barY}" width="${bw}" height="${barH}" rx="8" fill="${meta.fill}"/>`,
      `  <text x="${bx + bw / 2}" y="${barY + 23}" text-anchor="middle" font-family="${sans}" font-size="${phaseId === "taper" ? 13 : 14}" font-weight="800" fill="${meta.text}">${escapeXml(barTitle)}</text>`,
      `  <text x="${bx + bw / 2}" y="${barY + 41}" text-anchor="middle" font-family="${mono}" font-size="11.5" font-weight="600" fill="${meta.text}" opacity="0.88">${escapeXml(barSub)}</text>`,
    );
  }

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${ganttY}" width="${fullW}" height="${ganttH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
  );

  // Finisher 4-Phase Roadmap table
  const cols = [18, 196, 376, 496, 640, 672];
  out.push(
    `<g clip-path="url(#roadClip)">`,
    `  <rect x="${padX}" y="${tableY}" width="${fullW}" height="${tableH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tableY}" width="${fullW}" height="${headH}" fill="#18181B"/>`,
    `  <text x="${padX + 18}" y="${tableY + 24}" font-family="${sans}" font-size="13" font-weight="800" letter-spacing="0.5" fill="#FFFFFF">FINISHER TIER (12–16 HRS/WK) · 4-PHASE VOLUME, TSS, CTL &amp; LONG-SESSION BENCHMARKS</text>`,
    `  <rect x="${padX}" y="${tableY + headH}" width="${fullW}" height="${colH}" fill="#F4F4F5"/>`,
    `  <line x1="${padX}" y1="${tableY + headH + colH}" x2="${padX + fullW}" y2="${tableY + headH + colH}" stroke="#D4D4D8" stroke-width="1"/>`,
    `  <text x="${padX + cols[0]}" y="${tableY + headH + 21}" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">PHASE</text>`,
    `  <text x="${padX + cols[1]}" y="${tableY + headH + 21}" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">WEEKS</text>`,
    `  <text x="${padX + cols[2]}" y="${tableY + headH + 21}" text-anchor="end" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">HOURS / WK</text>`,
    `  <text x="${padX + cols[3]}" y="${tableY + headH + 21}" text-anchor="end" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">WEEKLY TSS</text>`,
    `  <text x="${padX + cols[4]}" y="${tableY + headH + 21}" text-anchor="end" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">TARGET CTL / TSB</text>`,
    `  <text x="${padX + cols[5]}" y="${tableY + headH + 21}" font-family="${sans}" font-size="11" font-weight="700" fill="#3F3F46">KEY LONG-SESSION BENCHMARKS</text>`,
  );

  IRONMAN_PHASE_IDS.forEach((phaseId, idx) => {
    const p = finisherPhases[phaseId];
    const meta = phaseMeta[phaseId];
    const y = tableY + headH + colH + idx * rowH;
    const isPeak = phaseId === "peak";
    const bg = isPeak ? "#F4F4F5" : idx % 2 === 1 ? "#FAFAFA" : "#FFFFFF";
    const ctlText =
      p.ctlMin != null && p.ctlMax != null
        ? `CTL ${p.ctlMin}–${p.ctlMax}`
        : `TSB +${p.tsbMin} to +${p.tsbMax}`;

    out.push(
      `  <rect x="${padX}" y="${y}" width="${fullW}" height="${rowH}" fill="${bg}"/>`,
      `  <line x1="${padX}" y1="${y + rowH}" x2="${padX + fullW}" y2="${y + rowH}" stroke="#E4E4E7" stroke-width="1"/>`,
    );
    if (isPeak) {
      out.push(`  <rect x="${padX}" y="${y}" width="4" height="${rowH}" fill="#18181B"/>`);
    }
    out.push(
      `  <text x="${padX + cols[0]}" y="${y + 27}" font-family="${sans}" font-size="14" font-weight="800" fill="#09090B">${escapeXml(meta.label)}</text>`,
      `  <text x="${padX + cols[0]}" y="${y + 46}" font-family="${sans}" font-size="11.5" font-weight="500" fill="#52525B">${escapeXml(meta.sub)}</text>`,
      `  <text x="${padX + cols[1]}" y="${y + 36}" font-family="${mono}" font-size="12.5" font-weight="700" fill="#18181B">${escapeXml(meta.weeks)}</text>`,
      `  <text x="${padX + cols[2]}" y="${y + 36}" text-anchor="end" font-family="${mono}" font-size="12.5" font-weight="700" fill="#09090B">${escapeXml(formatPhaseHoursRange(p))} hrs</text>`,
      `  <text x="${padX + cols[3]}" y="${y + 36}" text-anchor="end" font-family="${mono}" font-size="12.5" font-weight="700" fill="#09090B">${escapeXml(formatPhaseTssRange(p))}</text>`,
      `  <text x="${padX + cols[4]}" y="${y + 36}" text-anchor="end" font-family="${mono}" font-size="12.5" font-weight="700" fill="#09090B">${escapeXml(ctlText)}</text>`,
      `  <text x="${padX + cols[5]}" y="${y + 36}" font-family="${sans}" font-size="12.5" font-weight="500" fill="#3F3F46">${escapeXml(meta.benchmark)}</text>`,
    );
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${tableY}" width="${fullW}" height="${tableH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
  );

  // 3 Volume Tiers strip
  const cardGap = 18;
  const cardW = (fullW - 32 - cardGap * 2) / 3;
  out.push(
    `<g clip-path="url(#tiersClip)">`,
    `  <rect x="${padX}" y="${tiersY}" width="${fullW}" height="${tiersH}" fill="#FFFFFF"/>`,
    `  <rect x="${padX}" y="${tiersY}" width="${fullW}" height="34" fill="#18181B"/>`,
    `  <text x="${padX + 16}" y="${tiersY + 22}" font-family="${sans}" font-size="12.5" font-weight="800" letter-spacing="0.5" fill="#FFFFFF">CHOOSE YOUR WEEKLY VOLUME TIER · SUSTAINABLE 24-WEEK HOURS &amp; PEAK CTL TARGETS</text>`,
  );

  IRONMAN_TIER_IDS.forEach((tierId, idx) => {
    const cfg = IRONMAN_TIER_CONFIGS[tierId];
    const meta = tierMeta[tierId];
    const cx = padX + 16 + idx * (cardW + cardGap);
    const cy = tiersY + 46;
    const isDefault = tierId === "finisher";
    out.push(
      `  <rect x="${cx}" y="${cy}" width="${cardW}" height="84" rx="8" fill="${isDefault ? "#F4F4F5" : "#FAFAFA"}" stroke="${isDefault ? "#18181B" : "#E4E4E7"}" stroke-width="${isDefault ? 1.5 : 1}"/>`,
      `  <text x="${cx + 14}" y="${cy + 25}" font-family="${sans}" font-size="14" font-weight="800" fill="#09090B">${escapeXml(meta.name)}</text>`,
      `  <text x="${cx + cardW - 14}" y="${cy + 25}" text-anchor="end" font-family="${mono}" font-size="13" font-weight="700" fill="#09090B">${cfg.weeklyHoursMin}–${cfg.weeklyHoursMax} hrs/wk</text>`,
      `  <text x="${cx + 14}" y="${cy + 48}" font-family="${mono}" font-size="12" font-weight="700" fill="#18181B">Peak CTL ${cfg.peakCtlMin}–${cfg.peakCtlMax}  ·  ${cfg.weeklySessionsMin}–${cfg.weeklySessionsMax} sessions/wk</text>`,
      `  <text x="${cx + 14}" y="${cy + 69}" font-family="${sans}" font-size="11.5" font-weight="500" fill="#52525B">${escapeXml(meta.split)}</text>`,
    );
  });

  out.push(
    `</g>`,
    `<rect x="${padX}" y="${tiersY}" width="${fullW}" height="${tiersH}" rx="12" stroke="#D4D4D8" stroke-width="1.25"/>`,
    `<text x="${padX}" y="${height - 22}" font-family="${sans}" font-size="13.5" font-weight="700" fill="#18181B">trainingload.ai/ironman-training-plan</text>`,
    `<text x="${width - padX}" y="${height - 22}" text-anchor="end" font-family="${sans}" font-size="13" font-weight="500" fill="#71717A">Free 24-Week Ironman (140.6) Training Plan · Interactive Countdown Scheduler &amp; CTL Roadmap</text>`,
    `</svg>`,
  );

  await writePng("ironman-24-week-training-plan-chart.png", out.join("\n"));
  process.exit(0);
}

if (process.argv.includes("--15k")) {
  const { buildRaceChartRows } = await import("../src/lib/pace-charts.ts");
  const rows = buildRaceChartRows("15k");
  await writePng(
    "15k-pace-chart-miles-km.png",
    buildChartSvg({
      kicker: "15 kilometers · 9.32 miles",
      title: "15K Pace Chart",
      subtitle:
        "Goal times from 45:00 to 2:15:00 · Even-pace splits · 1 mile = 1.609344 km",
      columns: [
        "FINISH",
        "MIN/MILE",
        "MIN/KM",
        "5K SPLIT",
        "10K SPLIT",
        "MPH",
        "KM/H",
      ],
      colXs: [72, 320, 480, 650, 810, 960, 1128],
      rowHeight: (1500 - 256) / rows.length,
      footerPath: "trainingload.ai/pace-charts/15k",
      footerNote: "Constant-pace references · Not race predictions",
      rows: rows.map((row) => ({
        highlight: row.isHighlight,
        cells: [
          row.finishTime,
          row.pacePerMile,
          row.pacePerKm,
          ...row.splits,
          (3600 / row.secPerKm / KM_PER_MILE).toFixed(2),
          (3600 / row.secPerKm).toFixed(2),
        ],
      })),
    }),
  );
  process.exit(0);
}

if (process.argv.includes("--10000-steps")) {
  const { tenThousandStepsTables } =
    await import("../src/lib/ten-thousand-steps.ts");
  const data = tenThousandStepsTables();
  const font = "Inter, Arial, sans-serif";
  const text = (value, x, y, size = 20, weight = 500) =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="#18181B">${escapeXml(value)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="white"/>
    ${text("TrainingLoad.ai · Walking & jogging reference", 48, 46, 16, 600)}
    ${text("How Many Miles Is 10,000 Steps?", 48, 103, 38, 800)}
    ${text("Walking is roughly 4–5 miles (6.4–8.0 km). Your step length changes the estimate.", 48, 145, 23)}
    ${text("HEIGHT", 58, 205, 17, 700)}${text("WALK · MILES / KM", 405, 205, 17, 700)}${text("JOG · MILES / KM", 830, 205, 17, 700)}
    ${data.heights
      .map(({ label, walk, jog }, index) => {
        const y = 222 + index * 44;
        return `<rect x="48" y="${y}" width="1104" height="44" fill="${index % 2 === 0 ? "#F4F4F5" : "white"}"/>${text(label, 58, y + 29, 21, 600)}${text(`${walk.miles.toFixed(2)} mi / ${walk.kilometers.toFixed(2)} km`, 405, y + 29, 21)}${text(`${jog.miles.toFixed(2)} mi / ${jog.kilometers.toFixed(2)} km`, 830, y + 29, 21)}`;
      })
      .join("")}
    ${text("170 cm · 70 kg · Level ground: estimated time and total calories", 48, 752, 21, 700)}
    ${text(
      data.activities
        .filter(({ preset }) =>
          ["average_walk", "brisk_walk"].includes(preset.id),
        )
        .map(
          ({ preset, result, duration }) =>
            `${preset.shortLabel} ${preset.speedMph} mph: ${duration}, ~${result.caloriesGross} kcal`,
        )
        .join("    |    "),
      48,
      790,
      21,
    )}
    ${text("Height and activity presets are approximate. A measured step length improves distance estimates.", 48, 836, 18)}
    ${text("trainingload.ai/blog/how-many-miles-is-10000-steps", 48, 878, 17, 600)}
  </svg>`;
  await writePng("how-many-miles-is-10000-steps-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--10-miles")) {
  const { buildRaceChartRows } = await import("../src/lib/pace-charts.ts");
  const rows = buildRaceChartRows("10-miles");
  await writePng(
    "10-mile-pace-chart-miles-km.png",
    buildChartSvg({
      kicker: "10 miles · 16.09 kilometers",
      title: "10 Mile Pace Chart",
      subtitle:
        "Goal times from 50:00 to 2:30:00 · Even-pace splits · 1 mile = 1.609344 km",
      columns: [
        "FINISH",
        "MIN/MILE",
        "MIN/KM",
        "5-MILE",
        "10K SPLIT",
        "MPH",
        "KM/H",
      ],
      colXs: [72, 320, 480, 650, 810, 960, 1128],
      rowHeight: (1500 - 256) / rows.length,
      footerPath: "trainingload.ai/pace-charts/10-miles",
      footerNote: "Constant-pace references · Free printable chart",
      rows: rows.map((row) => ({
        highlight: row.isHighlight,
        cells: [
          row.finishTime,
          row.pacePerMile,
          row.pacePerKm,
          ...row.splits,
          (3600 / row.secPerKm / KM_PER_MILE).toFixed(2),
          (3600 / row.secPerKm).toFixed(2),
        ],
      })),
    }),
  );
  process.exit(0);
}

if (process.argv.includes("--steps-in-a-mile")) {
  const { stepsInAMileTables } = await import("../src/lib/steps-in-a-mile.ts");
  const data = stepsInAMileTables();
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  // Pick 6 high-frequency heights from 5'0" to 6'0" (indices 1, 2, 4, 5, 6, 7)
  const picked = [1, 2, 4, 5, 6, 7].map((i) => data.heights[i]);
  const highlightIdx = new Set([1, 3, 5]); // 5'2", 5'8", 6'0"
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" fill="none">
    <rect width="1200" height="800" fill="#09090B"/>
    <rect x="1" y="1" width="1198" height="798" stroke="#27272A" stroke-width="2"/>
    <rect width="1200" height="10" fill="#10B981"/>
    <text x="52" y="100" font-family="${sans}" font-size="74" font-weight="900" letter-spacing="-2.2" fill="#FFFFFF">STEPS IN A MILE</text>
    <text x="54" y="146" font-family="${sans}" font-size="25" font-weight="600" fill="#34D399">WALK: ~2,000–2,500 STEPS  ·  RUN: ~1,400–1,950 STEPS</text>
    <g transform="translate(900 46) scale(0.4)">
      <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#FFFFFF"/>
      <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#FFFFFF"/>
    </g>
    <text x="1148" y="76" text-anchor="end" font-family="${sans}" font-size="24" font-weight="800" fill="#FFFFFF">TrainingLoad.ai</text>

    <rect x="48" y="182" width="1104" height="546" rx="16" fill="#18181B" stroke="#27272A" stroke-width="2"/>
    <rect x="48" y="182" width="1104" height="62" rx="16" fill="#27272A"/>
    <rect x="48" y="220" width="1104" height="24" fill="#27272A"/>
    <text x="92" y="222" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">HEIGHT</text>
    <text x="560" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">WALK (F)</text>
    <text x="830" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">WALK (M)</text>
    <text x="1108" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">RUNNING</text>

    ${picked
      .map((row, idx) => {
        const y = 248 + idx * 79;
        const isHl = highlightIdx.has(idx);
        return `
          ${idx > 0 ? `<line x1="48" y1="${y}" x2="1152" y2="${y}" stroke="#27272A" stroke-width="1.5"/>` : ""}
          ${isHl ? `<rect x="48" y="${y}" width="1104" height="79" fill="#10B981" fill-opacity="0.11"/>` : ""}
          ${isHl ? `<rect x="48" y="${y}" width="8" height="79" fill="#10B981"/>` : ""}
          <text x="92" y="${y + 52}" font-family="${mono}" font-size="33" font-weight="900" fill="${isHl ? "#34D399" : "#FFFFFF"}">${escapeXml(row.label)}</text>
          <text x="560" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="800" fill="#FFFFFF">${row.femaleWalk.toLocaleString("en-US")}</text>
          <text x="830" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="800" fill="#FFFFFF">${row.maleWalk.toLocaleString("en-US")}</text>
          <text x="1108" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="700" fill="#A1A1AA">${row.run.toLocaleString("en-US")}</text>
        `;
      })
      .join("")}

    <text x="52" y="772" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/blog/how-many-steps-in-a-mile</text>
    <text x="1148" y="772" text-anchor="end" font-family="${sans}" font-size="20" font-weight="600" fill="#A1A1AA">Interactive height &amp; pace calculator →</text>
  </svg>`;
  await writePng("how-many-steps-in-a-mile-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--what-to-eat")) {
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const windows = [
    {
      label: "3–4 HOURS BEFORE",
      carbs: "3–4 g/kg CARBS",
      eat: "Oatmeal + banana + honey  ·  Bagel + eggs  ·  White rice + lean protein",
      avoid: "Avoid: fried foods, large raw salads, spicy dishes, heavy bran",
    },
    {
      label: "1–2 HOURS BEFORE",
      carbs: "1–2 g/kg CARBS",
      eat: "White toast + honey + thin PB  ·  Plain bagel + jam  ·  Banana + bar",
      avoid: "Avoid: heavy dairy smoothies, pastries, beans, high-fat snacks",
    },
    {
      label: "15–30 MIN BEFORE",
      carbs: "20–35 g SIMPLE",
      eat: "Half or whole banana  ·  Energy gel  ·  2–3 dates  ·  Sports drink",
      avoid: "Avoid: peanut butter, nuts, cheese, protein shakes, fibrous skins",
    },
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" fill="none">
    <rect width="1200" height="800" fill="#09090B"/>
    <rect x="1" y="1" width="1198" height="798" stroke="#27272A" stroke-width="2"/>
    <rect width="1200" height="10" fill="#10B981"/>
    <text x="52" y="96" font-family="${sans}" font-size="64" font-weight="900" letter-spacing="-2" fill="#FFFFFF">WHAT TO EAT BEFORE A RUN</text>
    <text x="54" y="140" font-family="${sans}" font-size="24" font-weight="600" fill="#34D399">PRE-RUN CARB &amp; TIMING CHEAT SHEET (ACSM / ISSN)</text>

    ${windows
      .map((w, idx) => {
        const y = 176 + idx * 184;
        return `
          <rect x="48" y="${y}" width="1104" height="164" rx="14" fill="#18181B" stroke="#27272A" stroke-width="2"/>
          <rect x="48" y="${y}" width="10" height="164" rx="4" fill="#10B981"/>
          <text x="84" y="${y + 46}" font-family="${sans}" font-size="28" font-weight="900" fill="#FFFFFF">${escapeXml(w.label)}</text>
          <text x="1116" y="${y + 46}" text-anchor="end" font-family="${mono}" font-size="28" font-weight="900" fill="#34D399">${escapeXml(w.carbs)}</text>
          <text x="84" y="${y + 96}" font-family="${sans}" font-size="24" font-weight="700" fill="#F4F4F5">${escapeXml(w.eat)}</text>
          <text x="84" y="${y + 136}" font-family="${sans}" font-size="20" font-weight="500" fill="#A1A1AA">${escapeXml(w.avoid)}</text>
        `;
      })
      .join("")}

    <text x="52" y="768" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/blog/what-to-eat-before-running</text>
    <text x="1148" y="768" text-anchor="end" font-family="${sans}" font-size="20" font-weight="600" fill="#A1A1AA">Pre-run carb calculator &amp; food chart →</text>
  </svg>`;
  await writePng("what-to-eat-before-running-timing-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--running-electrolytes")) {
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  const rows = [
    {
      duration: "<60 MIN · COOL / MILD (<22°C)",
      sodium: "0–250 mg/h",
      fluid: "250–450 mL/h",
      carbs: "None needed",
      note: "Plain water to thirst; electrolytes optional.",
      accent: "#71717A",
    },
    {
      duration: "<60 MIN · WARM / HOT (>22°C)",
      sodium: "300–500 mg/h",
      fluid: "400–600 mL/h",
      carbs: "Optional",
      note: "Light electrolyte bottle in humid heat.",
      accent: "#38BDF8",
    },
    {
      duration: "60–90 MIN · ANY WEATHER",
      sodium: "400–700 mg/h",
      fluid: "450–700 mL/h",
      carbs: "30–45 g/h",
      note: "Sip every 15–20 min before thirst spikes.",
      accent: "#34D399",
    },
    {
      duration: "90–150 MIN · LONG RUN / HALF",
      sodium: "500–900 mg/h",
      fluid: "550–800 mL/h",
      carbs: "45–60 g/h",
      note: "Replace 50–70% Na loss + steady carbs.",
      accent: "#10B981",
      highlight: true,
    },
    {
      duration: "MARATHON 2.5H+ / ULTRA",
      sodium: "600–1,200 mg/h",
      fluid: "600–850 mL/h",
      carbs: "60–90 g/h",
      note: "High-Na mix; stay below sweat rate.",
      accent: "#F59E0B",
    },
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900" fill="none">
    <rect width="1200" height="900" fill="#09090B"/>
    <rect x="1" y="1" width="1198" height="898" stroke="#27272A" stroke-width="2"/>
    <rect width="1200" height="10" fill="#10B981"/>
    <text x="52" y="86" font-family="${sans}" font-size="48" font-weight="900" letter-spacing="-1.4" fill="#FFFFFF">RUNNING ELECTROLYTES &amp; SODIUM CHART</text>
    <text x="54" y="126" font-family="${sans}" font-size="21" font-weight="600" fill="#34D399">HOURLY SODIUM, FLUID &amp; CARB TARGETS BY DURATION AND HEAT (ACSM / PRECISION HYDRATION)</text>

    ${rows
      .map((row, idx) => {
        const y = 160 + idx * 132;
        const fill = row.highlight ? "#11221D" : "#18181B";
        const stroke = row.highlight ? "#10B981" : "#27272A";
        return `
          <rect x="48" y="${y}" width="1104" height="116" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
          <rect x="48" y="${y}" width="10" height="116" rx="4" fill="${row.accent}"/>
          <text x="80" y="${y + 42}" font-family="${sans}" font-size="23" font-weight="900" fill="#FFFFFF">${escapeXml(row.duration)}</text>
          <text x="80" y="${y + 84}" font-family="${sans}" font-size="18" font-weight="500" fill="#D4D4D8">${escapeXml(row.note)}</text>
          <text x="765" y="${y + 42}" text-anchor="end" font-family="${mono}" font-size="22" font-weight="800" fill="#34D399">${escapeXml(row.sodium)}</text>
          <text x="965" y="${y + 42}" text-anchor="end" font-family="${mono}" font-size="22" font-weight="700" fill="#E4E4E7">${escapeXml(row.fluid)}</text>
          <text x="1126" y="${y + 42}" text-anchor="end" font-family="${mono}" font-size="20" font-weight="700" fill="#A1A1AA">${escapeXml(row.carbs)}</text>
          <text x="765" y="${y + 84}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="600" fill="#71717A">SODIUM TARGET</text>
          <text x="965" y="${y + 84}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="600" fill="#71717A">FLUID TARGET</text>
          <text x="1126" y="${y + 84}" text-anchor="end" font-family="${sans}" font-size="14" font-weight="600" fill="#71717A">CARB PAIRING</text>
        `;
      })
      .join("")}

    <rect x="48" y="822" width="1104" height="1" fill="#27272A"/>
    <text x="52" y="864" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/blog/running-electrolytes</text>
    <text x="1148" y="864" text-anchor="end" font-family="${sans}" font-size="19" font-weight="600" fill="#A1A1AA">Sweat &amp; Sodium Calculator · Replace 50–70% Na · Never exceed sweat rate</text>
  </svg>`;
  await writePng("running-electrolytes-hydration-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--marathon-targets")) {
  const { MARATHON_TARGET_CONFIGS, getMarathonTargetMetrics } =
    await import("../src/lib/marathon-target-paces.ts");
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const targets = [
    {
      slug: "2-55",
      file: "2-55-marathon-pace-chart-quick.png",
      title: "2:55 MARATHON",
    },
    {
      slug: "3-00",
      file: "sub-3-marathon-pace-chart-quick.png",
      title: "SUB-3 MARATHON",
    },
    {
      slug: "3-15",
      file: "3-15-marathon-pace-chart-quick.png",
      title: "3:15 MARATHON",
    },
    {
      slug: "3-25",
      file: "3-25-marathon-pace-chart-quick.png",
      title: "3:25 MARATHON",
    },
    {
      slug: "3-30",
      file: "3-30-marathon-pace-chart-quick.png",
      title: "3:30 MARATHON",
    },
    {
      slug: "3-45",
      file: "3-45-marathon-pace-chart-quick.png",
      title: "3:45 MARATHON",
    },
    {
      slug: "4-00",
      file: "4-hour-marathon-pace-chart-quick.png",
      title: "4-HOUR MARATHON",
    },
    {
      slug: "4-30",
      file: "4-30-marathon-pace-chart-quick.png",
      title: "4:30 MARATHON",
    },
  ];

  for (const item of targets) {
    const cfg = MARATHON_TARGET_CONFIGS[item.slug];
    const even = getMarathonTargetMetrics(cfg.targetSeconds);
    const buf = getMarathonTargetMetrics(cfg.bufferSeconds);
    const halfKm = MARATHON_KM / 2;
    const firstPaceKm = cfg.negativeFirstHalfSec / halfKm;
    const negativeTotalSec = cfg.negativeTargetSeconds ?? cfg.targetSeconds;
    const secondPaceKm =
      (negativeTotalSec - cfg.negativeFirstHalfSec) / halfKm;
    const negAt = (km) =>
      km <= halfKm
        ? formatClock(km * firstPaceKm)
        : formatClock(cfg.negativeFirstHalfSec + (km - halfKm) * secondPaceKm);

    const checkpoints = [
      { label: "5K", km: 5, hl: false },
      { label: "10K", km: 10, hl: false },
      { label: "Half (21.1K)", km: halfKm, hl: true },
      { label: "30K", km: 30, hl: false },
      { label: "40K", km: 40, hl: false },
      { label: "Finish (42.2K)", km: MARATHON_KM, hl: true },
    ];

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" fill="none">
      <rect width="1200" height="800" fill="#09090B"/>
      <rect x="1" y="1" width="1198" height="798" stroke="#27272A" stroke-width="2"/>
      <rect width="1200" height="10" fill="#10B981"/>
      <text x="52" y="102" font-family="${sans}" font-size="80" font-weight="900" letter-spacing="-2.4" fill="#FFFFFF">${escapeXml(item.title)}</text>
      <text x="54" y="148" font-family="${sans}" font-size="25" font-weight="600" fill="#34D399">${escapeXml(even.finishClock)}  ·  ${escapeXml(even.exactPacePerMile)} /MILE  ·  ${escapeXml(even.exactPacePerKm)} /KM  ·  VDOT ${escapeXml(`~${cfg.vdotApprox.toFixed(1)}`)}</text>
      <g transform="translate(900 48) scale(0.4)">
        <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#FFFFFF"/>
        <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#FFFFFF"/>
      </g>
      <text x="1148" y="78" text-anchor="end" font-family="${sans}" font-size="24" font-weight="800" fill="#FFFFFF">TrainingLoad.ai</text>

      <rect x="48" y="182" width="1104" height="546" rx="16" fill="#18181B" stroke="#27272A" stroke-width="2"/>
      <rect x="48" y="182" width="1104" height="62" rx="16" fill="#27272A"/>
      <rect x="48" y="220" width="1104" height="24" fill="#27272A"/>
      <text x="92" y="222" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">CHECKPOINT</text>
      <text x="580" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">EVEN SPLIT</text>
      <text x="850" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">NEG SPLIT</text>
      <text x="1108" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">GPS BUFFER</text>

      ${checkpoints
        .map((cp, idx) => {
          const y = 248 + idx * 79;
          const evenT = formatClock(even.secPerKm * cp.km);
          const negT = negAt(cp.km);
          const bufT = formatClock(buf.secPerKm * cp.km);
          return `
            ${idx > 0 ? `<line x1="48" y1="${y}" x2="1152" y2="${y}" stroke="#27272A" stroke-width="1.5"/>` : ""}
            ${cp.hl ? `<rect x="48" y="${y}" width="1104" height="79" fill="#10B981" fill-opacity="0.11"/>` : ""}
            ${cp.hl ? `<rect x="48" y="${y}" width="8" height="79" fill="#10B981"/>` : ""}
            <text x="92" y="${y + 52}" font-family="${sans}" font-size="30" font-weight="800" fill="${cp.hl ? "#34D399" : "#FFFFFF"}">${escapeXml(cp.label)}</text>
            <text x="580" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="34" font-weight="800" fill="#FFFFFF">${escapeXml(evenT)}</text>
            <text x="850" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="34" font-weight="700" fill="#E4E4E7">${escapeXml(negT)}</text>
            <text x="1108" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="34" font-weight="600" fill="#A1A1AA">${escapeXml(bufT)}</text>
          `;
        })
        .join("")}

      <text x="52" y="772" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/pace-charts/marathon/${escapeXml(item.slug)}</text>
      <text x="1148" y="772" text-anchor="end" font-family="${sans}" font-size="20" font-weight="600" fill="#A1A1AA">Full 26.2 mi / 42.2 km splits &amp; wristband →</text>
    </svg>`;

    await writePng(item.file, svg);
  }
  process.exit(0);
}

if (process.argv.includes("--half-marathon-targets")) {
  const {
    HALF_MARATHON_TARGET_CONFIGS,
    getHalfMarathonElapsedAtKm,
    getHalfMarathonTargetMetrics,
  } = await import("../src/lib/half-marathon-target-paces.ts");
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const targets = [
    {
      slug: "1-30",
      file: "1-30-half-marathon-pace-chart-quick.png",
      title: "1:30 HALF MARATHON",
    },
    {
      slug: "1-40",
      file: "1-40-half-marathon-pace-chart-quick.png",
      title: "1:40 HALF MARATHON",
    },
    {
      slug: "1-45",
      file: "1-45-half-marathon-pace-chart-quick.png",
      title: "1:45 HALF MARATHON",
    },
    {
      slug: "2-00",
      file: "2-hour-half-marathon-pace-chart-quick.png",
      title: "2-HOUR HALF MARATHON",
    },
  ];

  for (const item of targets) {
    const cfg = HALF_MARATHON_TARGET_CONFIGS[item.slug];
    const even = getHalfMarathonTargetMetrics(cfg.targetSeconds);

    const checkpoints = [
      { label: "5K", km: 5, hl: false },
      { label: "10K", km: 10, hl: true },
      { label: "15K", km: 15, hl: false },
      { label: "20K", km: 20, hl: false },
      { label: "Finish (21.1K)", km: HALF_KM, hl: true },
    ];

    const rowHeight = 96;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" fill="none">
      <rect width="1200" height="800" fill="#09090B"/>
      <rect x="1" y="1" width="1198" height="798" stroke="#27272A" stroke-width="2"/>
      <rect width="1200" height="10" fill="#10B981"/>
      <text x="52" y="98" font-family="${sans}" font-size="60" font-weight="900" letter-spacing="-1.8" fill="#FFFFFF">${escapeXml(item.title)}</text>
      <text x="54" y="146" font-family="${sans}" font-size="25" font-weight="600" fill="#34D399">${escapeXml(even.finishClock)}  ·  ${escapeXml(even.exactPacePerMile)} /MILE  ·  ${escapeXml(even.exactPacePerKm)} /KM  ·  VDOT ${escapeXml(cfg.vdotApprox)}</text>
      <g transform="translate(900 48) scale(0.4)">
        <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#FFFFFF"/>
        <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#FFFFFF"/>
      </g>
      <text x="1148" y="78" text-anchor="end" font-family="${sans}" font-size="24" font-weight="800" fill="#FFFFFF">TrainingLoad.ai</text>

      <rect x="48" y="182" width="1104" height="546" rx="16" fill="#18181B" stroke="#27272A" stroke-width="2"/>
      <rect x="48" y="182" width="1104" height="62" rx="16" fill="#27272A"/>
      <rect x="48" y="220" width="1104" height="24" fill="#27272A"/>
      <text x="92" y="222" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">CHECKPOINT</text>
      <text x="580" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">EVEN SPLIT</text>
      <text x="850" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">NEG SPLIT</text>
      <text x="1108" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">GPS BUFFER</text>

      ${checkpoints
        .map((cp, idx) => {
          const y = 248 + idx * rowHeight;
          const evenT = formatClock(
            getHalfMarathonElapsedAtKm(cfg, "even", cp.km),
          );
          const negT = formatClock(
            getHalfMarathonElapsedAtKm(cfg, "negative", cp.km),
          );
          const bufT = formatClock(
            getHalfMarathonElapsedAtKm(cfg, "buffer", cp.km),
          );
          return `
            ${idx > 0 ? `<line x1="48" y1="${y}" x2="1152" y2="${y}" stroke="#27272A" stroke-width="1.5"/>` : ""}
            ${cp.hl ? `<rect x="48" y="${y}" width="1104" height="${rowHeight}" fill="#10B981" fill-opacity="0.11"/>` : ""}
            ${cp.hl ? `<rect x="48" y="${y}" width="8" height="${rowHeight}" fill="#10B981"/>` : ""}
            <text x="92" y="${y + 60}" font-family="${sans}" font-size="30" font-weight="800" fill="${cp.hl ? "#34D399" : "#FFFFFF"}">${escapeXml(cp.label)}</text>
            <text x="580" y="${y + 60}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="800" fill="#FFFFFF">${escapeXml(evenT)}</text>
            <text x="850" y="${y + 60}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="700" fill="#E4E4E7">${escapeXml(negT)}</text>
            <text x="1108" y="${y + 60}" text-anchor="end" font-family="${mono}" font-size="36" font-weight="600" fill="#A1A1AA">${escapeXml(bufT)}</text>
          `;
        })
        .join("")}

      <text x="52" y="772" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/pace-charts/half-marathon/${escapeXml(item.slug)}</text>
      <text x="1148" y="772" text-anchor="end" font-family="${sans}" font-size="20" font-weight="600" fill="#A1A1AA">Full 13.1 mi / 21.1 km splits &amp; wristband →</text>
    </svg>`;

    await writePng(item.file, svg);
  }
  process.exit(0);
}

if (process.argv.includes("--quick-cards")) {
  const { PACE_CHART_CONFIGS, buildRaceChartRows } =
    await import("../src/lib/pace-charts.ts");
  const sans =
    "Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";
  const mono =
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  const specs = [
    {
      slug: "5k",
      title: "5K PACE CHART",
      subtitle: "5 KM = 3.11 MILES  ·  MIN/MILE & MIN/KM SPLITS",
      splitColLabel: "3K SPLIT",
      splitIndex: 2,
      timesSec: [18 * 60, 20 * 60, 22 * 60, 25 * 60, 28 * 60, 30 * 60],
      highlights: new Set([20 * 60, 25 * 60, 30 * 60]),
      footerCta: "Full 14:00–45:00 chart & free pace band →",
    },
    {
      slug: "10k",
      title: "10K PACE CHART",
      subtitle: "10 KM = 6.21 MILES  ·  MIN/MILE & MIN/KM SPLITS",
      splitColLabel: "5K SPLIT",
      splitIndex: 1,
      timesSec: [35 * 60, 40 * 60, 45 * 60, 50 * 60, 55 * 60, 60 * 60],
      highlights: new Set([40 * 60, 50 * 60, 60 * 60]),
      footerCta: "Full 30:00–1:20:00 chart & free pace band →",
    },
    {
      slug: "15k",
      title: "15K PACE CHART",
      subtitle: "15 KM = 9.32 MILES  ·  MIN/MILE & MIN/KM SPLITS",
      splitColLabel: "10K SPLIT",
      splitIndex: 1,
      timesSec: [60 * 60, 65 * 60, 75 * 60, 80 * 60, 90 * 60, 105 * 60],
      highlights: new Set([60 * 60, 75 * 60, 90 * 60]),
      footerCta: "Full 45:00–2:15:00 chart & free pace band →",
    },
    {
      slug: "10-miles",
      title: "10 MILE PACE CHART",
      subtitle: "10 MILES = 16.09 KM  ·  MIN/MILE & MIN/KM SPLITS",
      splitColLabel: "5-MILE",
      splitIndex: 0,
      timesSec: [60 * 60, 70 * 60, 80 * 60, 90 * 60, 100 * 60, 110 * 60],
      highlights: new Set([60 * 60, 80 * 60, 100 * 60]),
      footerCta: "Full 50:00–2:30:00 chart & free pace band →",
    },
    {
      slug: "half-marathon",
      title: "HALF MARATHON",
      subtitle: "21.1 KM = 13.1 MILES  ·  PACE CHART (MILE & KM)",
      splitColLabel: "10K SPLIT",
      splitIndex: 1,
      timesSec: [90 * 60, 100 * 60, 105 * 60, 110 * 60, 120 * 60, 135 * 60],
      highlights: new Set([90 * 60, 105 * 60, 120 * 60]),
      footerCta: "Full 1:10–3:15 chart & free pace band →",
    },
    {
      slug: "marathon",
      title: "MARATHON PACE",
      subtitle: "42.2 KM = 26.2 MILES  ·  MIN/MILE & MIN/KM SPLITS",
      splitColLabel: "HALF SPLIT",
      splitIndex: 1,
      timesSec: [175 * 60, 180 * 60, 195 * 60, 210 * 60, 240 * 60, 270 * 60],
      highlights: new Set([180 * 60, 210 * 60, 240 * 60]),
      footerCta: "Full 2:30–5:45 chart & free pace band →",
    },
  ];

  for (const spec of specs) {
    const cfg = PACE_CHART_CONFIGS[spec.slug];
    const allRows = buildRaceChartRows(spec.slug);
    const bySec = new Map(allRows.map((r) => [r.timeSec, r]));
    const picked = spec.timesSec.map((sec) => {
      const found = bySec.get(sec);
      if (found) return found;
      const secPerKm = sec / cfg.distanceKm;
      return {
        timeSec: sec,
        finishTime: formatClock(sec),
        pacePerMile: formatPace(secPerKm * KM_PER_MILE),
        pacePerKm: formatPace(secPerKm),
        splits: cfg.splitCheckpointsKm.map((cp) => formatClock(secPerKm * cp.km)),
      };
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" fill="none">
      <rect width="1200" height="800" fill="#09090B"/>
      <rect x="1" y="1" width="1198" height="798" stroke="#27272A" stroke-width="2"/>
      <rect width="1200" height="10" fill="#10B981"/>
      <text x="52" y="102" font-family="${sans}" font-size="80" font-weight="900" letter-spacing="-2.4" fill="#FFFFFF">${escapeXml(spec.title)}</text>
      <text x="54" y="148" font-family="${sans}" font-size="25" font-weight="600" fill="#34D399">${escapeXml(spec.subtitle)}</text>
      <g transform="translate(900 48) scale(0.4)">
        <path d="M20 18H76L72 30H64L60 42H56L40 82H18L22 70H26L30 58H34L38 46H42L46 34H14L16 28H20Z" fill="#FFFFFF"/>
        <path d="M68 42H74V50H72V58H68V66H64V70H88L86 76H82L80 82H46L50 70H54V62H58V54H62V46H68Z" fill="#FFFFFF"/>
      </g>
      <text x="1148" y="78" text-anchor="end" font-family="${sans}" font-size="24" font-weight="800" fill="#FFFFFF">TrainingLoad.ai</text>

      <rect x="48" y="182" width="1104" height="546" rx="16" fill="#18181B" stroke="#27272A" stroke-width="2"/>
      <rect x="48" y="182" width="1104" height="62" rx="16" fill="#27272A"/>
      <rect x="48" y="220" width="1104" height="24" fill="#27272A"/>
      <text x="92" y="222" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">FINISH</text>
      <text x="520" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">MIN / MILE</text>
      <text x="820" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">MIN / KM</text>
      <text x="1108" y="222" text-anchor="end" font-family="${sans}" font-size="22" font-weight="800" letter-spacing="1" fill="#A1A1AA">${escapeXml(spec.splitColLabel)}</text>

      ${picked
        .map((row, idx) => {
          const y = 248 + idx * 79;
          const isHl = spec.highlights.has(row.timeSec);
          const splitVal = row.splits[spec.splitIndex] ?? row.splits[0] ?? "—";
          return `
            ${idx > 0 ? `<line x1="48" y1="${y}" x2="1152" y2="${y}" stroke="#27272A" stroke-width="1.5"/>` : ""}
            ${isHl ? `<rect x="48" y="${y}" width="1104" height="79" fill="#10B981" fill-opacity="0.11"/>` : ""}
            ${isHl ? `<rect x="48" y="${y}" width="8" height="79" fill="#10B981"/>` : ""}
            <text x="92" y="${y + 52}" font-family="${mono}" font-size="38" font-weight="900" fill="${isHl ? "#34D399" : "#FFFFFF"}">${escapeXml(row.finishTime)}</text>
            <text x="520" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="38" font-weight="800" fill="#FFFFFF">${escapeXml(row.pacePerMile)}</text>
            <text x="820" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="38" font-weight="800" fill="#FFFFFF">${escapeXml(row.pacePerKm)}</text>
            <text x="1108" y="${y + 52}" text-anchor="end" font-family="${mono}" font-size="34" font-weight="600" fill="#A1A1AA">${escapeXml(splitVal)}</text>
          `;
        })
        .join("")}

      <text x="52" y="772" font-family="${sans}" font-size="20" font-weight="700" fill="#E4E4E7">trainingload.ai/pace-charts/${escapeXml(spec.slug)}</text>
      <text x="1148" y="772" text-anchor="end" font-family="${sans}" font-size="20" font-weight="600" fill="#A1A1AA">${escapeXml(spec.footerCta)}</text>
    </svg>`;

    await writePng(`${spec.slug}-pace-chart-quick.png`, svg);
  }
  process.exit(0);
}

if (process.argv.includes("--conversion")) {
  const { buildPrintableConversionRows } =
    await import("../src/lib/pace-conversion.ts");
  await writePng(
    "race-pace-conversion-chart-km-to-miles.png",
    buildChartSvg({
      kicker: "Running pace · Kilometers & miles",
      title: "Race Pace Conversion Chart",
      subtitle:
        "Pace, speed and constant-pace finish times · 1 mile = 1.609344 km",
      columns: [
        "MIN/KM",
        "MIN/MILE",
        "KM/H",
        "MPH",
        "5K",
        "10K",
        "HALF",
        "MARATHON",
      ],
      colXs: [72, 260, 390, 500, 650, 800, 960, 1128],
      rowHeight: 38.4,
      footerPath: "trainingload.ai/race-pace-conversion-chart",
      footerNote: "* Mile presets use unrounded pace",
      rows: buildPrintableConversionRows().map((row) => ({
        highlight: row.popular,
        cells: [
          row.km + (row.milePreset ? " *" : ""),
          row.mi,
          row.kph,
          row.mph,
          ...row.races,
        ],
      })),
    }),
  );
  process.exit(0);
}

// 1. Treadmill Pace Chart
const treadmillSpeeds = [
  4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0,
  11.5, 12.0,
];
await writePng(
  "treadmill-pace-chart-mph-to-min-mile.png",
  buildChartSvg({
    kicker: "Treadmill Pace Conversion",
    title: "Treadmill Pace Chart (MPH & KM/H)",
    subtitle:
      "Flat belt speed conversion with equivalent min/mile, min/km, and race finish times",
    columns: [
      "SPEED (MPH)",
      "KM/H",
      "MIN/MILE",
      "MIN/KM",
      "5K",
      "10K",
      "HALF",
      "MARATHON",
    ],
    colXs: [72, 240, 385, 520, 665, 810, 965, 1128],
    rows: treadmillSpeeds.map((mph) => {
      const kph = mph * KM_PER_MILE;
      const secKm = 3600 / kph;
      const secMi = secKm * KM_PER_MILE;
      return {
        highlight: Number.isInteger(mph) && mph >= 5 && mph <= 10,
        cells: [
          `${mph.toFixed(1)} mph`,
          `${kph.toFixed(1)}`,
          formatPace(secMi),
          formatPace(secKm),
          formatClock(secKm * 5),
          formatClock(secKm * 10),
          formatClock(secKm * HALF_KM),
          formatClock(secKm * MARATHON_KM),
        ],
      };
    }),
  }),
);

// 2 & 3. Half Marathon Pace Charts
const halfMinutes = [];
for (let m = 75; m <= 190; m += 5) halfMinutes.push(m);
const halfHighlights = new Set([90, 105, 120, 135, 150]);

await writePng(
  "half-marathon-pace-chart-miles.png",
  buildChartSvg({
    kicker: "Half Marathon · 13.1 Miles",
    title: "Half Marathon Pace Chart (Miles)",
    subtitle:
      "Target finish times from 1:15 to 3:10 with min/mile pace & key checkpoints",
    columns: [
      "FINISH TIME",
      "PACE / MILE",
      "5K",
      "10K",
      "10 MILES",
      "HALF (13.1 MI)",
    ],
    colXs: [72, 300, 510, 710, 920, 1128],
    rows: halfMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / HALF_KM;
      const secMi = secKm * KM_PER_MILE;
      return {
        highlight: halfHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secMi)} /mi`,
          formatClock(secKm * 5),
          formatClock(secKm * 10),
          formatClock(secMi * 10),
          formatClock(sec),
        ],
      };
    }),
  }),
);

await writePng(
  "half-marathon-pace-chart-km.png",
  buildChartSvg({
    kicker: "Half Marathon · 21.1 KM",
    title: "Half Marathon Pace Chart (Kilometers)",
    subtitle:
      "Target finish times from 1:15 to 3:10 with min/km pace & 5K / 10K / 15K splits",
    columns: [
      "FINISH TIME",
      "PACE / KM",
      "5K SPLIT",
      "10K SPLIT",
      "15K SPLIT",
      "FINISH (21.1K)",
    ],
    colXs: [72, 300, 510, 710, 920, 1128],
    rows: halfMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / HALF_KM;
      return {
        highlight: halfHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secKm)} /km`,
          formatClock(secKm * 5),
          formatClock(secKm * 10),
          formatClock(secKm * 15),
          formatClock(sec),
        ],
      };
    }),
  }),
);

// 4 & 5. Marathon Pace Charts
const marathonMinutes = [];
for (let m = 150; m <= 330; m += 10) marathonMinutes.push(m);
if (!marathonMinutes.includes(195)) marathonMinutes.push(195);
if (!marathonMinutes.includes(225)) marathonMinutes.push(225);
marathonMinutes.sort((a, b) => a - b);
const marathonHighlights = new Set([180, 210, 240, 270, 300]);

await writePng(
  "marathon-pace-chart-miles.png",
  buildChartSvg({
    kicker: "Marathon · 26.2 Miles",
    title: "Marathon Pace Chart (Miles)",
    subtitle:
      "Goal finish times from 2:30 to 5:30 with min/mile pace, Half & 20-mile checkpoints",
    columns: [
      "FINISH TIME",
      "PACE / MILE",
      "10K",
      "HALF (13.1 MI)",
      "20 MILES",
      "FINISH (26.2 MI)",
    ],
    colXs: [72, 300, 505, 720, 920, 1128],
    rows: marathonMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / MARATHON_KM;
      const secMi = secKm * KM_PER_MILE;
      return {
        highlight: marathonHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secMi)} /mi`,
          formatClock(secKm * 10),
          formatClock(sec / 2),
          formatClock(secMi * 20),
          formatClock(sec),
        ],
      };
    }),
  }),
);

await writePng(
  "marathon-pace-chart-km.png",
  buildChartSvg({
    kicker: "Marathon · 42.2 KM",
    title: "Marathon Pace Chart (Kilometers)",
    subtitle:
      "Goal finish times from 2:30 to 5:30 with min/km pace, 10K, Half, 30K & 40K splits",
    columns: ["FINISH TIME", "PACE / KM", "10K", "HALF (21.1K)", "30K", "40K"],
    colXs: [72, 300, 505, 720, 930, 1128],
    rows: marathonMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / MARATHON_KM;
      return {
        highlight: marathonHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secKm)} /km`,
          formatClock(secKm * 10),
          formatClock(sec / 2),
          formatClock(secKm * 30),
          formatClock(secKm * 40),
        ],
      };
    }),
  }),
);

// 6 & 7. 5K Pace Charts (Miles & KM)
const fiveKMinutes = [];
for (let m = 15; m <= 42; m += 1) {
  if (m <= 30 || m % 2 === 0) fiveKMinutes.push(m);
}
const fiveKHighlights = new Set([20, 25, 30]);

await writePng(
  "5k-pace-chart-miles.png",
  buildChartSvg({
    kicker: "5K · 3.11 Miles",
    title: "5K Pace Chart (Miles)",
    subtitle:
      "Goal finish times from 15 to 42 minutes with min/mile pace & Mile 1–3 splits",
    columns: [
      "FINISH TIME",
      "PACE / MILE",
      "MILE 1",
      "MILE 2",
      "MILE 3",
      "5K FINISH",
    ],
    colXs: [72, 300, 505, 710, 920, 1128],
    rows: fiveKMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / 5;
      const secMi = secKm * KM_PER_MILE;
      return {
        highlight: fiveKHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secMi)} /mi`,
          formatClock(secMi),
          formatClock(secMi * 2),
          formatClock(secMi * 3),
          formatClock(sec),
        ],
      };
    }),
  }),
);

await writePng(
  "5k-pace-chart-km.png",
  buildChartSvg({
    kicker: "5K · 5 Kilometers",
    title: "5K Pace Chart (Kilometers)",
    subtitle:
      "Goal finish times from 15 to 42 minutes with min/km pace & 1K–4K splits",
    columns: ["FINISH TIME", "PACE / KM", "1K", "2K", "3K", "4K"],
    colXs: [72, 300, 515, 715, 920, 1128],
    rows: fiveKMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / 5;
      return {
        highlight: fiveKHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secKm)} /km`,
          formatClock(secKm),
          formatClock(secKm * 2),
          formatClock(secKm * 3),
          formatClock(secKm * 4),
        ],
      };
    }),
  }),
);

// 8 & 9. 10K Pace Charts (Miles & KM)
const tenKMinutes = [];
for (let m = 30; m <= 76; m += 2) tenKMinutes.push(m);
if (!tenKMinutes.includes(45)) tenKMinutes.push(45);
if (!tenKMinutes.includes(55)) tenKMinutes.push(55);
tenKMinutes.sort((a, b) => a - b);
const tenKHighlights = new Set([40, 45, 50, 60]);

await writePng(
  "10k-pace-chart-miles.png",
  buildChartSvg({
    kicker: "10K · 6.21 Miles",
    title: "10K Pace Chart (Miles)",
    subtitle:
      "Goal finish times from 30 to 76 minutes with min/mile pace & Mile 1/3/5 splits",
    columns: [
      "FINISH TIME",
      "PACE / MILE",
      "MILE 1",
      "MILE 3",
      "MILE 5",
      "10K FINISH",
    ],
    colXs: [72, 300, 505, 710, 920, 1128],
    rows: tenKMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / 10;
      const secMi = secKm * KM_PER_MILE;
      return {
        highlight: tenKHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secMi)} /mi`,
          formatClock(secMi),
          formatClock(secMi * 3),
          formatClock(secMi * 5),
          formatClock(sec),
        ],
      };
    }),
  }),
);

await writePng(
  "10k-pace-chart-km.png",
  buildChartSvg({
    kicker: "10K · 10 Kilometers",
    title: "10K Pace Chart (Kilometers)",
    subtitle:
      "Goal finish times from 30 to 76 minutes with min/km pace & 2K/5K/8K splits",
    columns: ["FINISH TIME", "PACE / KM", "2K", "5K", "8K", "10K FINISH"],
    colXs: [72, 300, 510, 710, 920, 1128],
    rows: tenKMinutes.map((m) => {
      const sec = m * 60;
      const secKm = sec / 10;
      return {
        highlight: tenKHighlights.has(m),
        cells: [
          formatClock(sec),
          `${formatPace(secKm)} /km`,
          formatClock(secKm * 2),
          formatClock(secKm * 5),
          formatClock(secKm * 8),
          formatClock(sec),
        ],
      };
    }),
  }),
);
