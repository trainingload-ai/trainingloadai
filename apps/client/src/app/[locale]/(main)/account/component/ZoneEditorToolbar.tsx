"use client";

import type { ReactNode } from "react";
import { AlertCircle, Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
  AdaptiveDialogTrigger,
} from "@/components/ui/adaptive-dialog";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { SportType } from "@/api/activities";
import { BenchmarkType } from "./zoneSettings";
import { getZoneEditorSportLabel } from "./zone-editor-model";

type BenchmarkOption = {
  disabled?: boolean;
  disabledReason?: string;
  label: string;
  value: BenchmarkType;
};

export function ZoneEditorToolbar({
  benchmarks,
  currentBenchmarkLabel,
  isCustom,
  isMobile,
  leadingSlot,
  onBenchmarkChange,
  onSportChange,
  referenceValueText,
  selectedBenchmark,
  sportOptions,
  benchmarkPickerOpen,
  sportPickerOpen,
  setBenchmarkPickerOpen,
  setSportPickerOpen,
  sportType,
  t,
  userZoneBenchmark,
}: {
  benchmarks: BenchmarkOption[];
  currentBenchmarkLabel?: string;
  isCustom: boolean;
  isMobile: boolean;
  leadingSlot?: ReactNode;
  onBenchmarkChange: (value: BenchmarkType) => void;
  onSportChange: (value: SportType) => void;
  referenceValueText: string;
  selectedBenchmark: BenchmarkType;
  sportOptions: SportType[];
  benchmarkPickerOpen: boolean;
  sportPickerOpen: boolean;
  setBenchmarkPickerOpen: (open: boolean) => void;
  setSportPickerOpen: (open: boolean) => void;
  sportType: string;
  t: (key: string, values?: Record<string, string | number>) => string;
  userZoneBenchmark?: BenchmarkType;
}) {
  return (
    <div
      data-zone-editor-toolbar=""
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {leadingSlot}

        {isMobile ? (
          <AdaptiveDialog open={sportPickerOpen} onOpenChange={setSportPickerOpen}>
            <AdaptiveDialogTrigger asChild>
              <Button variant="outline" className="h-9 w-[120px] justify-between">
                <span className="truncate">
                  {getZoneEditorSportLabel({ sportType, t })}
                </span>
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </AdaptiveDialogTrigger>
            <AdaptiveDialogContent mobileClassName="p-0">
              <AdaptiveDialogHeader className="px-4 pt-4">
                <AdaptiveDialogTitle className="text-base font-medium">
                  {t("selectSport")}
                </AdaptiveDialogTitle>
              </AdaptiveDialogHeader>
              <div className="p-4 pt-0">
                <Command>
                  <CommandList>
                    <CommandGroup>
                      {sportOptions.map((value) => {
                        const label = getZoneEditorSportLabel({
                          sportType: value,
                          t,
                        });
                        const selected = sportType === value;
                        return (
                          <CommandItem
                            key={value}
                            value={value}
                            onSelect={() => {
                              onSportChange(value);
                              setSportPickerOpen(false);
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                selected ? "opacity-100" : "opacity-0",
                              )}
                            />
                            {label}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </div>
            </AdaptiveDialogContent>
          </AdaptiveDialog>
        ) : (
          <Select value={sportType} onValueChange={(value) => onSportChange(value as SportType)}>
            <SelectTrigger size="default" className="h-9 w-[120px]">
              <SelectValue placeholder={t("selectSport")} />
            </SelectTrigger>
            <SelectContent>
              {sportOptions.map((value) => (
                <SelectItem key={value} value={value}>
                  {getZoneEditorSportLabel({ sportType: value, t })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {isMobile ? (
            <AdaptiveDialog
              open={benchmarkPickerOpen}
              onOpenChange={setBenchmarkPickerOpen}
            >
              <AdaptiveDialogTrigger asChild>
                <Button
                  variant="outline"
                  className="h-9 min-w-[160px] justify-between"
                >
                  <span className="truncate">
                    {benchmarks.find((item) => item.value === selectedBenchmark)?.label ??
                      t("selectBenchmark")}
                  </span>
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </AdaptiveDialogTrigger>
              <AdaptiveDialogContent mobileClassName="p-0">
                <AdaptiveDialogHeader className="px-4 pt-4">
                  <AdaptiveDialogTitle className="text-base font-medium">
                    {t("selectBenchmark")}
                  </AdaptiveDialogTitle>
                </AdaptiveDialogHeader>
                <div className="p-4 pt-0">
                  <Command>
                    <CommandList>
                      <CommandGroup>
                        {benchmarks.map((benchmark) => {
                          const selected = selectedBenchmark === benchmark.value;
                          return (
                            <CommandItem
                              key={benchmark.value}
                              value={benchmark.value}
                              disabled={benchmark.disabled}
                              onSelect={() => {
                                if (benchmark.disabled) return;
                                onBenchmarkChange(benchmark.value);
                                setBenchmarkPickerOpen(false);
                              }}
                            >
                              <Check
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  selected ? "opacity-100" : "opacity-0",
                                )}
                              />
                              <span className="flex-1 truncate">
                                {benchmark.label}
                                {benchmark.disabled && benchmark.disabledReason
                                  ? ` (${benchmark.disabledReason})`
                                  : ""}
                              </span>
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </div>
              </AdaptiveDialogContent>
            </AdaptiveDialog>
          ) : (
            <Select
              value={selectedBenchmark}
              onValueChange={(value) => onBenchmarkChange(value as BenchmarkType)}
            >
              <SelectTrigger size="default" className="h-9 min-w-[180px]">
                <SelectValue placeholder={t("selectBenchmark")} />
              </SelectTrigger>
              <SelectContent>
                {benchmarks.map((benchmark) => (
                  <SelectItem
                    key={benchmark.value}
                    value={benchmark.value}
                    disabled={benchmark.disabled}
                  >
                    {benchmark.label}
                    {benchmark.disabled && benchmark.disabledReason
                      ? ` (${benchmark.disabledReason})`
                      : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {userZoneBenchmark && userZoneBenchmark !== selectedBenchmark && (
            <div className="flex shrink-0 items-center gap-2 rounded-control px-2 py-2 text-caption text-warning animate-in fade-in slide-in-from-left-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">
                {t("currentUsed", {
                  benchmark: currentBenchmarkLabel || "",
                })}
              </span>
            </div>
          )}
        </div>
      </div>

      {!isCustom && (
        <div
          data-zone-reference-value=""
          className="flex h-9 items-center gap-1 text-body text-muted-foreground sm:ml-auto"
        >
          <span>{t("referenceValue")}:</span>
          <span className="font-semibold tabular-nums text-foreground">
            {referenceValueText}
          </span>
        </div>
      )}
    </div>
  );
}
