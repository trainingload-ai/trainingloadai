"use client";

import type { ReactNode } from "react";
import { Cancel01Icon, Tick02Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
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
}: {
  benchmarks: BenchmarkOption[];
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
}) {
  return (
    <div
      data-zone-editor-toolbar=""
      className="flex flex-wrap items-center gap-2"
    >
      {leadingSlot}

      {isMobile ? (
        <AdaptiveDialog open={sportPickerOpen} onOpenChange={setSportPickerOpen}>
          <AdaptiveDialogTrigger asChild>
            <Button
              variant="outline"
              size="control"
              className="w-auto shrink-0 justify-between gap-2 whitespace-nowrap"
            >
              <span className="truncate">
                {getZoneEditorSportLabel({ sportType, t })}
              </span>
              <HugeIcon icon={UnfoldMoreIcon} className="h-4 w-4 shrink-0 opacity-50" />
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
                            <HugeIcon icon={Tick02Icon}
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
            <SelectTrigger
              size="default"
              className="h-9 w-auto shrink-0 whitespace-nowrap"
            >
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

        {isMobile ? (
          <AdaptiveDialog
            open={benchmarkPickerOpen}
            onOpenChange={setBenchmarkPickerOpen}
          >
            <AdaptiveDialogTrigger asChild>
              <Button
                variant="outline"
                size="control"
                className="w-auto max-w-[240px] shrink-0 justify-between gap-2 whitespace-nowrap"
              >
                <span className="truncate">
                  {benchmarks.find((item) => item.value === selectedBenchmark)?.label ??
                    t("selectBenchmark")}
                </span>
                <HugeIcon icon={UnfoldMoreIcon} className="h-4 w-4 shrink-0 opacity-50" />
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
                        const unavailableHint =
                          benchmark.disabled && benchmark.disabledReason
                            ? benchmark.disabledReason
                            : undefined;
                        return (
                          <CommandItem
                            key={benchmark.value}
                            value={benchmark.value}
                            disabled={benchmark.disabled}
                            title={unavailableHint}
                            aria-label={
                              unavailableHint
                                ? `${benchmark.label} (${unavailableHint})`
                                : undefined
                            }
                            onSelect={() => {
                              if (benchmark.disabled) return;
                              onBenchmarkChange(benchmark.value);
                              setBenchmarkPickerOpen(false);
                            }}
                          >
                            <span className="flex-1 truncate">
                              {benchmark.label}
                            </span>
                            {benchmark.disabled ? (
                              <HugeIcon icon={Cancel01Icon}
                                data-zone-benchmark-unavailable=""
                                className="h-4 w-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                            ) : selected ? (
                              <HugeIcon icon={Tick02Icon}
                                className="h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                            ) : null}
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
            <SelectTrigger
              size="default"
              className="h-9 w-auto max-w-[240px] shrink-0 whitespace-nowrap"
            >
              <SelectValue placeholder={t("selectBenchmark")} />
            </SelectTrigger>
            <SelectContent>
              {benchmarks.map((benchmark) => {
                const unavailableHint =
                  benchmark.disabled && benchmark.disabledReason
                    ? benchmark.disabledReason
                    : undefined;
                return (
                  <SelectItem
                    key={benchmark.value}
                    value={benchmark.value}
                    disabled={benchmark.disabled}
                    title={unavailableHint}
                    aria-description={unavailableHint}
                    aria-label={
                      unavailableHint
                        ? `${benchmark.label} (${unavailableHint})`
                        : undefined
                    }
                  >
                    {benchmark.label}
                    {benchmark.disabled ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-2 flex size-3.5 items-center justify-center"
                      >
                        <HugeIcon icon={Cancel01Icon}
                          data-zone-benchmark-unavailable=""
                          className="h-4 w-4 text-muted-foreground"
                        />
                      </span>
                    ) : null}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}
      {!isCustom && (
        <div
          data-zone-reference-value=""
          className="ml-auto flex h-9 shrink-0 items-center gap-1 whitespace-nowrap text-body text-muted-foreground"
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
