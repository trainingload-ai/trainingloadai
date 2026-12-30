import { palette } from "./palette.mjs";

export const schemaVersion = 1;

export const colors = {
  light: {
    background: "#FAFAFA",
    foreground: "#09090B",
    card: "#FFFFFF",
    // Pure neutral Zinc surface (Neutral 100), separated cleanly from canvas and shadowed white cards.
    surface: palette["neutral-100"],
    surfaceStrong: palette["neutral-100"],
    surfacePressed: "#E4E4E7",
    track: "#E4E4E7",
    stateNeutral: palette["slate-300"],
    cardForeground: "#09090B",
    popover: "#FFFFFF",
    popoverForeground: "#09090B",
    primary: "#18181B",
    primaryForeground: "#FAFAFA",
    secondary: "#E4E4E7",
    secondaryForeground: "#18181B",
    muted: "#ECECEF",
    mutedForeground: "#52525B",
    load: "#5B3CC4",
    loadSoft: "#F0ECFC",
    accent: "#E6F9F0",
    accentForeground: "#0A2618",
    brand: "#20C77A",
    brandForeground: "#082416",
    brandSoft: "#E6F9F0",
    brandText: "#0F6B41",
    destructive: "#B92B27",
    destructiveForeground: "#FFFFFF",
    destructiveSoft: "#FCEBE9",
    success: "#156E3E",
    successSoft: "#E7F6EE",
    warning: "#9A5106",
    warningSoft: "#FDF1E3",
    info: "#1D5FA7",
    infoSoft: "#E9F2FC",
    // Borderless system: keep transparent 8-digit hex so legacy border classes disappear cleanly
    // while remaining compatible with toRgb() / withAlpha() in native consumers.
    border: "#00000000",
    // Dedicated subtle structural hairline for dense grids, timelines, and navigation chrome.
    divider: "#09090B14",
    chartGrid: "#09090B14",
    input: "#D4D4D8",
    inputSurface: "#EFEFF2",
    ring: "#16865A",
    sidebar: "#F4F4F5",
    sidebarForeground: "#18181B",
    sidebarAccent: "#20C77A",
    sidebarAccentForeground: "#082416",
    sidebarBorder: "#00000000",
    navActive: "#E4E4E7",
    navActiveForeground: "#09090B",
  },
  dark: {
    background: "#09090B",
    foreground: "#FAFAFA",
    card: "#202026",
    // Pure neutral Zinc elevation ladder: background < surface < card < popover (~1.10-1.15 per step).
    surface: "#16161A",
    surfaceStrong: "#27272E",
    surfacePressed: "#35353E",
    track: "#35353E",
    stateNeutral: palette["slate-300"],
    cardForeground: "#FAFAFA",
    popover: "#2B2B32",
    popoverForeground: "#FAFAFA",
    primary: "#FAFAFA",
    primaryForeground: "#09090B",
    secondary: "#28282F",
    secondaryForeground: "#FAFAFA",
    muted: "#2E2E36",
    mutedForeground: "#A8A8B3",
    load: "#B79EFF",
    loadSoft: "#211A36",
    accent: "#13291E",
    accentForeground: "#D2F8E0",
    brand: "#20C77A",
    brandForeground: "#082416",
    brandSoft: "#13291E",
    brandText: "#3AD98E",
    destructive: "#F87171",
    destructiveForeground: "#09090B",
    destructiveSoft: "#2E1618",
    success: "#4ADE80",
    successSoft: "#12291B",
    warning: "#F5B041",
    warningSoft: "#2B2010",
    info: "#60A5FA",
    infoSoft: "#132238",
    border: "#00000000",
    divider: "#FAFAFA14",
    chartGrid: "#FAFAFA14",
    input: "#484854",
    inputSurface: "#27272E",
    ring: "#3AD98E",
    sidebar: "#0F0F12",
    sidebarForeground: "#FAFAFA",
    sidebarAccent: "#20C77A",
    sidebarAccentForeground: "#082416",
    sidebarBorder: "#00000000",
    navActive: "#292930",
    navActiveForeground: "#FAFAFA",
  },
};

export const shadows = {
  light: {
    card: "0 1px 2px rgba(9, 9, 11, 0.04)",
    popover: "0 4px 16px rgba(9, 9, 11, 0.08), 0 1px 3px rgba(9, 9, 11, 0.04)",
  },
  dark: {
    card: "none",
    popover: "0 6px 20px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.25)",
  },
};

export const spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 12,
  four: 16,
  five: 20,
  six: 24,
  eight: 32,
  ten: 40,
  twelve: 48,
  sixteen: 64,
};

export const semanticSpacing = {
  page: 32,
  section: 24,
  surface: 16,
  card: 16,
  grid: 16,
  rowY: 8,
  rowX: 12,
  rowGap: 8,
  rowMinHeight: 36,
  controlHeight: 36,
  controlPadX: 16,
  inputPadX: 12,
  iconGap: 8,
};

export const radii = {
  micro: 2,
  xs: 4,
  compact: 6,
  control: 8,
  lg: 10,
  controlLg: 10,
  card: 12,
  popover: 12,
  surface: 16,
  overlay: 18,
  feature: 20,
  badge: 999,
  full: 999,
};

export const motion = {
  fast: 120,
  standard: 180,
  overlay: 220,
  page: 260,
};

export const chartColorsByScheme = {
  light: {
    actual: "#6D4CE0",
    planned: "#218358",
    fitness: "#1D74A8",
    fatigue: "#8E52C4",
    form: "#9E6A14",
    recovery: "#1F8554",
    warning: "#B95E0A",
    danger: "#C83B35",
  },
  dark: {
    actual: "#967CED",
    planned: "#4ADE80",
    fitness: "#56B4E9",
    fatigue: "#B388EB",
    form: "#D9A74A",
    recovery: "#3AD98E",
    warning: "#F59E3D",
    danger: "#F26D66",
  },
};

export const chartColors = chartColorsByScheme.light;

// Shared by the canvas peak-power series and the SVG overview plots.
export const overviewBars = {
  barMaxWidth: 16,
  zoneBarMaxWidth: 36,
  pairedWidthFactor: 0.5,
  // Shift each period from the centre by a quarter of the column width.
  pairedOffsetFactor: 0.25,
  barWidthFactor: 0.62,
  barRadius: 4,
  fillOpacity: 0.9,
  gradientBottomOpacity: 0.35,
};

/**
 * Scheme A calibrated progress bar fill & track tokens for solid-fill bars.
 * - Light mode: airy, mid-bright fills with whisper-soft tinted tracks (no muddy dark strokes).
 * - Dark mode: calm, lower-luminance, desaturated fills on recessed dark tracks (no neon glare).
 * Kept separate from `chartColorsByScheme` so 2px line/stroke charts preserve >= 3:1
 * WCAG non-text contrast while large horizontal progress bars stay visually balanced.
 */
export const progressColorsByScheme = {
  light: {
    fitness: { fill: "#38B2EC", track: palette["sky-100"] },
    fatigue: { fill: "#9B7BF7", track: palette["violet-100"] },
    optimal: { fill: "#34C796", track: palette["emerald-100"] },
    warning: { fill: "#F5B138", track: palette["amber-100"] },
    danger: { fill: palette["red-400"], track: palette["red-100"] },
    neutral: { fill: palette["slate-400"], track: palette["slate-100"] },
  },
  dark: {
    fitness: { fill: "#2E7DA6", track: "#172936" },
    fatigue: { fill: "#6F59A8", track: "#262038" },
    optimal: { fill: "#2C855D", track: "#162D24" },
    warning: { fill: "#A87932", track: "#302514" },
    danger: { fill: "#A84A50", track: "#331D20" },
    neutral: { fill: "#636B78", track: "#23272F" },
  },
};

export const progressColors = progressColorsByScheme.light;

/**
 * Per-metric-domain progress bar fill & track tokens calibrated under Scheme A
 * (inverted light/dark luminance for large solid-fill progress bars, independent
 * from 2px line chart strokes in `chartColorsByScheme`).
 */
export const metricProgressColorsByScheme = {
  light: {
    volume: { fill: "#5B8DF2", track: "#EBF2FE" },
    duration: { fill: "#4CC7B4", track: "#E6F7F4" },
    locomotion: { fill: "#F2A950", track: "#FEF3E2" },
    power: { fill: "#9B7BF7", track: "#F3EFFE" },
    cardio: { fill: "#F4728C", track: "#FEECEF" },
    terrain: { fill: "#94A3B8", track: "#F1F5F9" },
    energy: { fill: "#FB923C", track: "#FFF2E6" },
    load: { fill: "#8F7AF4", track: "#F1EEFD" },
    fitness: { fill: "#38B2EC", track: "#E0F2FE" },
    sleep: { fill: "#4AA8E8", track: "#EAF5FD" },
    recovery: { fill: "#EBB042", track: "#FEF5E0" },
    efficiency: { fill: "#34C796", track: "#E6F8F1" },
    consistency: { fill: "#F2994A", track: "#FEF1E4" },
    mechanics: { fill: "#38BDD4", track: "#E6F7FA" },
    environment: { fill: "#E5B83B", track: "#FEF7E1" },
    neutral: { fill: "#94A3B8", track: "#F1F5F9" },
  },
  dark: {
    volume: { fill: "#3B6EB5", track: "#182538" },
    duration: { fill: "#2A827A", track: "#152C2A" },
    locomotion: { fill: "#A87932", track: "#302514" },
    power: { fill: "#6F59A8", track: "#262038" },
    cardio: { fill: "#A84A5D", track: "#331D22" },
    terrain: { fill: "#636B78", track: "#23272F" },
    energy: { fill: "#B36334", track: "#332016" },
    load: { fill: "#6160AD", track: "#232238" },
    fitness: { fill: "#2E7DA6", track: "#172936" },
    sleep: { fill: "#327BA8", track: "#172836" },
    recovery: { fill: "#9E7F34", track: "#2F2615" },
    efficiency: { fill: "#2C855D", track: "#162D24" },
    consistency: { fill: "#AD6D34", track: "#322316" },
    mechanics: { fill: "#28859A", track: "#152C32" },
    environment: { fill: "#9E822B", track: "#2E2713" },
    neutral: { fill: "#636B78", track: "#23272F" },
  },
};

export const metricProgressColors = metricProgressColorsByScheme.light;

export const typeScale = {
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 500,
    letterSpacing: "0.01em",
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 400,
    letterSpacing: "0em",
  },
  subheading: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: 600,
    letterSpacing: "-0.01em",
  },
  title: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: 600,
    letterSpacing: "-0.015em",
  },
  display: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: 600,
    letterSpacing: "-0.02em",
  },
  metric: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: 600,
    letterSpacing: "-0.03em",
  },
};

export const typography = {
  webSans:
    "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif",
  webDisplay:
    "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif",
  nativeSans: "system-ui",
  nativeMono: "ui-monospace",
};
