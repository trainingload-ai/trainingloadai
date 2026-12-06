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
  const font = "Inter, Arial, sans-serif";
  const text = (value, x, y, size = 20, weight = 500, fill = "#18181B") =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="white"/>
    ${text("TrainingLoad.ai · Walking & running reference", 48, 46, 16, 600, "#71717A")}
    ${text("How Many Steps Are in a Mile?", 48, 98, 38, 800)}
    ${text("Walking: ~2,000–2,500 steps/mile   ·   Running: ~1,400–1,950 steps/mile", 48, 138, 22, 500, "#3F3F46")}
    ${text("HEIGHT", 58, 194, 16, 700, "#3F3F46")}${text("WALK (FEMALE)", 320, 194, 16, 700, "#3F3F46")}${text("WALK (MALE)", 540, 194, 16, 700, "#3F3F46")}${text("EASY JOG", 760, 194, 16, 700, "#3F3F46")}${text("RUNNING", 980, 194, 16, 700, "#3F3F46")}
    ${data.heights
      .map((row, index) => {
        const y = 210 + index * 46;
        return `<rect x="48" y="${y}" width="1104" height="46" fill="${index % 2 === 0 ? "#F4F4F5" : "white"}"/>${text(row.label, 58, y + 30, 20, 600)}${text(row.femaleWalk.toLocaleString("en-US"), 320, y + 30, 20)}${text(row.maleWalk.toLocaleString("en-US"), 540, y + 30, 20)}${text(row.easyJog.toLocaleString("en-US"), 760, y + 30, 20)}${text(row.run.toLocaleString("en-US"), 980, y + 30, 20)}`;
      })
      .join("")}
    ${text("By pace & cadence: 20:00/mi walk ≈ 2,240 steps  ·  10:00/mi run ≈ 1,680 steps  ·  7:00/mi run ≈ 1,260 steps", 48, 766, 19, 600, "#27272A")}
    ${text("Height ratios match trainingload.ai/steps-to-miles-calculator (1 mile = 1,609.344 m).", 48, 814, 17, 500, "#52525B")}
    ${text("trainingload.ai/blog/how-many-steps-in-a-mile", 48, 864, 17, 700)}
  </svg>`;
  await writePng("how-many-steps-in-a-mile-chart.png", svg);
  process.exit(0);
}

if (process.argv.includes("--what-to-eat")) {
  const font = "Inter, Arial, sans-serif";
  const text = (value, x, y, size = 20, weight = 500, fill = "#18181B") =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;
  const windows = [
    {
      label: "3–4 HOURS BEFORE",
      carbs: "3.0–4.0 g carbs / kg",
      rule: "Full meal · Moderate lean protein · Low-to-moderate fat & fiber",
      eat: "Oatmeal + banana + honey  ·  Bagel + eggs  ·  White rice + lean protein",
      avoid: "Avoid: fried foods, large raw salads, spicy dishes, heavy bran",
    },
    {
      label: "1–2 HOURS BEFORE",
      carbs: "1.0–2.0 g carbs / kg",
      rule: "Carb-focused snack · Minimal fat & fiber · Easy digestion",
      eat: "White toast + honey + thin PB  ·  Plain bagel + jam  ·  Banana + granola bar",
      avoid: "Avoid: heavy dairy smoothies, pastries, beans, high-fat snacks",
    },
    {
      label: "15–30 MINUTES BEFORE",
      carbs: "0.3–0.5 g carbs / kg (~20–35 g)",
      rule: "Simple carbs only · Near-zero fat, protein & fiber",
      eat: "Half or whole banana  ·  Energy gel  ·  2–3 dates  ·  Sports drink",
      avoid: "Avoid: peanut butter, nuts, cheese, protein shakes, fibrous fruit skins",
    },
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="white"/>
    ${text("TrainingLoad.ai · Pre-run fueling reference (ACSM / ISSN)", 48, 46, 16, 600, "#71717A")}
    ${text("What and When to Eat Before a Run", 48, 98, 38, 800)}
    ${text("Match carbohydrate quantity and digestibility to the time remaining before you start.", 48, 138, 22, 500, "#3F3F46")}
    ${windows
      .map((w, idx) => {
        const y = 180 + idx * 206;
        return `
          <rect x="48" y="${y}" width="1104" height="184" rx="14" fill="#FAFAFA" stroke="#D4D4D8" stroke-width="1.5"/>
          <rect x="48" y="${y}" width="8" height="184" rx="4" fill="#18181B"/>
          ${text(w.label, 80, y + 40, 18, 800, "#09090B")}
          ${text(w.carbs, 420, y + 40, 20, 700, "#18181B")}
          ${text(w.rule, 80, y + 76, 17, 500, "#52525B")}
          ${text(`Best picks: ${w.eat}`, 80, y + 118, 19, 600, "#09090B")}
          ${text(w.avoid, 80, y + 154, 17, 500, "#71717A")}
        `;
      })
      .join("")}
    ${text("Hydration: drink 5–7 ml/kg (~400–600 ml) 2–4 hours pre-run; practice race-day fueling in training.", 48, 824, 18, 600, "#27272A")}
    ${text("trainingload.ai/blog/what-to-eat-before-running", 48, 868, 17, 700)}
  </svg>`;
  await writePng("what-to-eat-before-running-timing-chart.png", svg);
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
