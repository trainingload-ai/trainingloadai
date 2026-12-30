export declare const overviewBars: Readonly<Record<"barMaxWidth" | "zoneBarMaxWidth" | "pairedWidthFactor" | "pairedOffsetFactor" | "barWidthFactor" | "barRadius" | "fillOpacity" | "gradientBottomOpacity", number>>;
export type ChartColorScheme = 'light' | 'dark';
export type ProgressColorRole = 'fitness' | 'fatigue' | 'optimal' | 'warning' | 'danger' | 'neutral';
export type MetricProgressColorRole =
  | 'volume'
  | 'duration'
  | 'locomotion'
  | 'power'
  | 'cardio'
  | 'terrain'
  | 'energy'
  | 'load'
  | 'fitness'
  | 'sleep'
  | 'recovery'
  | 'efficiency'
  | 'consistency'
  | 'mechanics'
  | 'environment'
  | 'neutral';
export type ProgressColorPair = Readonly<{ fill: string; track: string }>;
export type ProgressPalette = Readonly<Record<ProgressColorRole, ProgressColorPair>>;
export type MetricProgressPalette = Readonly<Record<MetricProgressColorRole, ProgressColorPair>>;
export declare const chartColors: Readonly<Record<string, string>>;
export declare const chartColorsByScheme: Readonly<Record<ChartColorScheme, Readonly<Record<string, string>>>>;
export declare const progressColors: ProgressPalette;
export declare const progressColorsByScheme: Readonly<Record<ChartColorScheme, ProgressPalette>>;
export declare const metricProgressColors: MetricProgressPalette;
export declare const metricProgressColorsByScheme: Readonly<Record<ChartColorScheme, MetricProgressPalette>>;
