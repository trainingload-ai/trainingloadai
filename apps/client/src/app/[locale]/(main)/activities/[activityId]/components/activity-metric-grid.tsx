import React from "react";
import { cn } from "@/lib/utils";

interface ActivityMetricGridProps {
  children: React.ReactNode;
  desktopColumns: 3 | 4 | 5 | 6;
  className?: string;
  variant?: "divided" | "cards";
}

const desktopColumnClasses = {
  3: "@min-[42rem]/activity-metrics:grid-cols-3",
  4: "@min-[42rem]/activity-metrics:grid-cols-4",
  5: "@min-[42rem]/activity-metrics:grid-cols-5",
  6: "@min-[42rem]/activity-metrics:grid-cols-6",
} as const;

/**
 * Keeps metric-card layout aligned when cards wrap or are conditionally hidden.
 */
export function ActivityMetricGrid({
  children,
  desktopColumns,
  className,
  variant = "divided",
}: ActivityMetricGridProps) {
  const items = React.Children.toArray(children);

  return (
    <div className="@container/activity-metrics w-full min-w-0">
      <div
        className={cn(
          "grid grid-cols-2 items-stretch",
          variant === "cards"
            ? "rounded-card bg-card p-1 shadow-card @min-[28rem]/activity-metrics:grid-cols-3 @min-[44rem]/activity-metrics:grid-cols-6"
            : ["gap-2 p-2", desktopColumnClasses[desktopColumns]],
          className,
        )}
      >
        {items.map((item, index) => {
          const itemKey = React.isValidElement(item) ? item.key : null;

          return (
            <div key={itemKey ?? index} className="min-w-0">
              {item}
            </div>
          );
        })}
      </div>
    </div>
  );
}
