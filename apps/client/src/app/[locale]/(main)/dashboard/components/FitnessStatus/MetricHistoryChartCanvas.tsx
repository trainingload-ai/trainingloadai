import React from "react";
import uPlot from "uplot";
import UplotReact from "uplot-react";
import "uplot/dist/uPlot.min.css";
import { ChartSkeleton, SmoothChartFrame } from "@/components/charts/ChartSkeleton";

const MemoUplotReact = React.memo(UplotReact);

export function MetricHistoryChartCanvas({
  chartAreaSize,
  isLoading,
  isRefetching: isRefetchingProp,
  noDataLabel,
  options,
  setChartWrapperNode,
  tooltip,
  uplotData,
}: {
  chartAreaSize: { height: number; width: number };
  isLoading: boolean;
  isRefetching?: boolean;
  noDataLabel: string;
  options: uPlot.Options;
  setChartWrapperNode: (node: HTMLDivElement | null) => void;
  tooltip: React.ReactNode;
  uplotData: uPlot.AlignedData;
}) {
  const hasPoints = uplotData[0].length > 0;
  const isInitialLoading = isLoading && !hasPoints;
  const isRefetching = Boolean(isRefetchingProp ?? isLoading) && hasPoints;

  return (
    <SmoothChartFrame
      isInitialLoading={isInitialLoading}
      isRefetching={isRefetching}
      isEmpty={!isLoading && !hasPoints}
      skeleton={<ChartSkeleton variant="area" className="px-2 pt-2 pb-1" />}
      empty={
        <div className="min-h-[200px] h-full w-full flex items-center justify-center text-muted-foreground text-sm">
          {noDataLabel}
        </div>
      }
    >
      <div
        ref={setChartWrapperNode}
        className="h-full w-full relative"
        data-uplot-chart
      >
        {chartAreaSize.width > 0 && chartAreaSize.height > 0 ? (
          <MemoUplotReact options={options} data={uplotData} />
        ) : null}
        {tooltip}
      </div>
    </SmoothChartFrame>
  );
}
