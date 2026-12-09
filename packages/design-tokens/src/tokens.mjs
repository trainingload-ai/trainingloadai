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
    card: "#151517",
    // Pure neutral Zinc elevation ladder: background < surface < card < popover.
    surface: "#111114",
    surfaceStrong: "#1E1E22",
    surfacePressed: "#27272A",
    track: "#27272A",
    stateNeutral: palette["slate-300"],
    cardForeground: "#FAFAFA",
    popover: "#222226",
    popoverForeground: "#FAFAFA",
    primary: "#FAFAFA",
    primaryForeground: "#09090B",
    secondary: "#1E1E22",
    secondaryForeground: "#FAFAFA",
    muted: "#27272A",
    mutedForeground: "#A1A1AA",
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
    chartGrid: "#FAFAFA14",
    input: "#3F3F46",
    inputSurface: "#1C1C20",
    ring: "#3AD98E",
    sidebar: "#0E0E11",
    sidebarForeground: "#FAFAFA",
    sidebarAccent: "#20C77A",
    sidebarAccentForeground: "#082416",
    sidebarBorder: "#00000000",
    navActive: "#27272A",
    navActiveForeground: "#FAFAFA",
  },
};

export const shadows = {
  light: {
    card: "0 1px 2px rgba(9, 9, 11, 0.06), 0 6px 18px rgba(9, 9, 11, 0.05)",
    popover: "0 4px 12px rgba(9, 9, 11, 0.08), 0 18px 38px rgba(9, 9, 11, 0.14)",
  },
  dark: {
    card: "0 1px 2px rgba(0, 0, 0, 0.40), 0 8px 22px rgba(0, 0, 0, 0.34)",
    popover: "0 12px 32px rgba(0, 0, 0, 0.65), 0 2px 8px rgba(0, 0, 0, 0.45)",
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
  surface: 20,
  card: 20,
  grid: 16,
  rowY: 12,
  rowX: 16,
  rowGap: 8,
  rowMinHeight: 56,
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
