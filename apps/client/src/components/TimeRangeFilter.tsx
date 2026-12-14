"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar03Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";

export type TimeRangeOption =
  | "all-time"
  | "past-7-days"
  | "past-1-month"
  | "past-6-months"
  | "past-1-year";

export interface TimeRangeFilterProps {
  value: TimeRangeOption;
  onChange: (value: TimeRangeOption) => void;
  className?: string;
}

const timeRangeOptions = [
  { value: "all-time" as const, labelKey: "range.allTime", icon: Calendar03Icon },
  { value: "past-7-days" as const, labelKey: "range.past7Days", icon: Clock01Icon },
  { value: "past-1-month" as const, labelKey: "range.past1Month", icon: Clock01Icon },
  {
    value: "past-6-months" as const,
    labelKey: "range.past6Months",
    icon: Clock01Icon,
  },
  { value: "past-1-year" as const, labelKey: "range.past1Year", icon: Clock01Icon },
];

export const TimeRangeFilter: React.FC<TimeRangeFilterProps> = ({
  value,
  onChange,
  className,
}) => {
  const t = useTranslations("TimeFilters");
  const selectedOption = timeRangeOptions.find(
    (option) => option.value === value,
  );
  const selectedIcon = selectedOption?.icon || Calendar03Icon;

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`w-[140px] ${className || ""}`}>
        <div className="flex items-center gap-2">
          <HugeIcon icon={selectedIcon} className="h-4 w-4" />
          <SelectValue placeholder={t("range.placeholder")} />
        </div>
      </SelectTrigger>
      <SelectContent>
        {timeRangeOptions.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <div className="flex items-center gap-2">
              <HugeIcon icon={option.icon} className="h-4 w-4" />
              <span>{t(option.labelKey)}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

export default TimeRangeFilter;
