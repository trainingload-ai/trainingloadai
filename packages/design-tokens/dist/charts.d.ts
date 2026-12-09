export type ChartColorScheme = 'light' | 'dark';
export type ProgressColorRole = 'fitness' | 'fatigue' | 'optimal' | 'warning' | 'danger' | 'neutral';
export type ProgressColorPair = Readonly<{ fill: string; track: string }>;
export type ProgressPalette = Readonly<Record<ProgressColorRole, ProgressColorPair>>;
export declare const chartColors: Readonly<Record<string, string>>;
export declare const chartColorsByScheme: Readonly<Record<ChartColorScheme, Readonly<Record<string, string>>>>;
export declare const progressColors: ProgressPalette;
export declare const progressColorsByScheme: Readonly<Record<ChartColorScheme, ProgressPalette>>;
