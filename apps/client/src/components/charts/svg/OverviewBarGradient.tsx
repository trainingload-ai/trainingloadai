import { overviewBars } from "@trainingloadai/design-tokens/charts";

export function OverviewBarGradient({
  id,
  color,
}: {
  id: string;
  color: string;
}) {
  return (
    <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
      <stop
        offset="0%"
        stopColor={color}
        stopOpacity={overviewBars.fillOpacity}
      />
      <stop
        offset="100%"
        stopColor={color}
        stopOpacity={overviewBars.gradientBottomOpacity}
      />
    </linearGradient>
  );
}
