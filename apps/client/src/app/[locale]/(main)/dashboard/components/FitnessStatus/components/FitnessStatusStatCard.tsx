"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import type { FitnessStatCard } from "./SortableFitnessStatCard";

export function FitnessStatusStatCard({
  stat,
  className,
  onClick,
  subContent,
  headerBadge,
  rightAccessory,
  valueAccessory,
}: {
  stat: FitnessStatCard;
  className?: string;
  onClick?: () => void;
  subContent: React.ReactNode;
  headerBadge?: React.ReactNode;
  rightAccessory?: React.ReactNode;
  valueAccessory?: React.ReactNode;
}) {
  return (
    <Card
      data-metric={stat.key}
      className={cn(
        "relative flex h-full flex-col justify-between overflow-hidden rounded-card bg-card p-4 shadow-card transition-colors hover:bg-muted/60",
        className,
        onClick && "tap-feedback",
      )}
      onClick={onClick}
    >
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 p-0">
        <CardTitle className="truncate text-body font-medium text-foreground">
          {stat.title}
        </CardTitle>
        {headerBadge ?? (
          <div className="shrink-0 text-muted-foreground">
            <HugeIcon icon={stat.icon} className="h-4 w-4" />
          </div>
        )}
      </CardHeader>
      <CardContent className="mt-2 flex flex-1 flex-col justify-between p-0">
        <div className="flex items-baseline justify-between gap-3">
          <div
            className={cn(
              "font-semibold leading-none tracking-tight tabular-nums text-foreground",
              stat.key === "vo2Max" ? "text-metric" : "text-display",
            )}
          >
            {stat.value.startsWith("-") && stat.value.length > 1 ? (
              <span className="inline-flex items-baseline">
                <span className="-mr-px">-</span>
                <span>{stat.value.slice(1)}</span>
              </span>
            ) : (
              stat.value
            )}
            {stat.unit && (
              <span className="ml-1 text-caption font-normal text-muted-foreground">
                {stat.unit}
              </span>
            )}
          </div>
          {valueAccessory}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          {subContent}
          {rightAccessory ? (
            <div className="flex w-6 shrink-0 justify-end">
              {rightAccessory}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
