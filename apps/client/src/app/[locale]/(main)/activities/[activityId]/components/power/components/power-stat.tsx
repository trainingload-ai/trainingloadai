import React from "react";
import { EMPTY_METRIC_VALUE } from "@/lib/metric-display";

interface PowerStatProps {
  title: string;
  value: string | number | React.ReactNode;
  unit?: string;
  color?: string;
  extraRight?: React.ReactNode;
  extraRightPlain?: boolean;
  extraRightNoStyle?: boolean;
  className?: string;
  variant?: "grid" | "row";
}

/**
 * 功率统计组件，用于显示功率相关的统计数据
 */
const PowerStat: React.FC<PowerStatProps> = ({
  title,
  value,
  unit,
  color,
  extraRight,
  extraRightPlain,
  extraRightNoStyle,
  className,
  variant = "grid",
}) => {
  const layoutClasses =
    variant === "row"
      ? "min-w-[160px] flex-shrink-0"
      : "h-full";

  return (
    <div
      className={`flex min-w-0 flex-col rounded-control bg-card ${layoutClasses} ${className || ""}`}
    >
      <div className="flex min-w-0 flex-col gap-2 px-3 py-3 md:gap-4 md:px-4">
        <div className="flex min-w-0 items-center justify-between gap-2 text-left text-mobile-caption pc:text-caption font-medium text-muted-foreground md:text-body">
          <div className="flex min-w-0 items-center gap-1">
            {color && (
              <div
                className="h-2.5 w-2.5 shrink-0 rounded-full md:h-3 md:w-3"
                style={{ backgroundColor: color }}
              />
            )}
            <span className="min-w-0 truncate">{title}</span>
          </div>
          {extraRight && !extraRightPlain ? (
            <div
              className={
                extraRightNoStyle
                  ? "ml-2 shrink-0"
                  : "ml-2 shrink-0 rounded-badge bg-muted px-2 py-1 text-mobile-unit pc:text-caption text-muted-foreground md:text-mobile-caption"
              }
            >
              {extraRight}
            </div>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center justify-between gap-1 text-subheading font-medium tabular-nums md:gap-2 md:text-title">
          <div className="flex min-w-0 items-baseline gap-1">
            <span className="min-w-0 truncate font-medium text-foreground">
              {value === null || value === undefined || value === ""
                ? EMPTY_METRIC_VALUE
                : value}
            </span>
            {unit && (
              <span className="shrink-0 text-mobile-caption pc:text-caption text-muted-foreground">
                {unit}
              </span>
            )}
          </div>
          {extraRightPlain ? (
            <div className="flex shrink-0 items-center justify-end">
              {extraRight}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default PowerStat;
