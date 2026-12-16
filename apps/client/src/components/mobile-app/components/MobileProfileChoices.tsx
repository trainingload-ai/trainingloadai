"use client";

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  CancelCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import {
  parseSwimPoolLength,
  SWIM_POOL_LENGTH_MAX,
  SWIM_POOL_LENGTH_MIN,
  SWIM_POOL_PRESETS,
  type SwimPoolLengthUnit,
} from "@shared/swim-pool";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { filterTimezoneOptions, formatTimezoneOffset, getTimezoneOptions } from "@/app/[locale]/(main)/account/component/user-profile-metric-model";
import { getLoadSourceOptions, orderLoadSourceOptions, type LoadSource } from "@/app/[locale]/(main)/account/component/user-profile-sport-fields-model";
import { MobileSegmentedControl } from "./MobileSegmentedControl";
import { ProfileSheetCurrentValue, ProfileSheetHero } from "./MobileProfilePickers";

type ChoiceProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

export function ProfileChoice({
  label,
  value,
  options,
  onChange,
  currentValue,
  currentCaption,
}: ChoiceProps & {
  options: readonly { value: string; label: string }[];
  currentValue?: string;
  currentCaption?: string;
}) {
  const name = useId();
  return (
    <div className="flex flex-1 flex-col gap-4">
      {currentValue !== undefined ? (
        <ProfileSheetCurrentValue value={currentValue} caption={currentCaption} />
      ) : null}
      <fieldset className="min-w-0 divide-y divide-divider overflow-hidden rounded-surface bg-card">
        <legend className="sr-only">{label}</legend>
        {options.map((item) => {
          const selected = item.value === value;
          return (
            <label
              key={item.value}
              className="flex min-h-[52px] cursor-pointer items-center gap-3 px-4 py-2 text-mobile-subtitle active:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring"
            >
              <input
                className="sr-only"
                type="radio"
                name={name}
                value={item.value}
                checked={selected}
                onChange={() => onChange(item.value)}
              />
              <span
                className={cn(
                  "min-w-0 flex-1 break-words",
                  selected ? "font-medium text-foreground" : "text-foreground",
                )}
              >
                {item.label}
              </span>
              {selected ? (
                <HugeIcon icon={Tick02Icon} className="size-4 shrink-0 text-brand-text" aria-hidden />
              ) : null}
            </label>
          );
        })}
      </fieldset>
    </div>
  );
}

export function TimezoneChoice({ label, value, onChange }: ChoiceProps) {
  const t = useTranslations("UserProfile");
  const [query, setQuery] = useState("");
  const [initial] = useState(value);
  const options = useMemo(() => {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const common = [initial, local, "UTC", "Asia/Shanghai", "Asia/Tokyo", "Europe/London", "America/New_York", "America/Los_Angeles"];
    return Array.from(new Set([...common.filter(Boolean), ...getTimezoneOptions()]));
  }, [initial]);
  const matches = useMemo(() => filterTimezoneOptions(options, query, 50, 10), [options, query]);
  return (
    <>
      <ProfileSheetCurrentValue
        value={initial || "—"}
        detail={initial ? formatTimezoneOffset(initial) : undefined}
        caption={t("fitnessMetricDialog.sections.active")}
      />
      <input
        type="search"
        autoComplete="off"
        aria-label={label}
        placeholder={t("fields.timezone.placeholder")}
        value={query}
        className="h-12 w-full shrink-0 rounded-surface bg-card px-4 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(event) => {
          setQuery(event.target.value);
          onChange(event.target.value ? "" : initial);
        }}
      />
      {matches.length ? (
        <ProfileChoice
          label={label}
          value={value}
          options={matches.map((zone) => ({
            value: zone,
            label: `${zone} (${formatTimezoneOffset(zone)})`,
          }))}
          onChange={(zone) => {
            setQuery(zone);
            onChange(zone);
          }}
        />
      ) : (
        <p role="status" className="px-2 py-4 text-center text-mobile-body text-muted-foreground">
          {t("empty")}
        </p>
      )}
    </>
  );
}

export function LoadSourceChoice({ value, onChange }: { value: LoadSource[]; onChange: (value: LoadSource[]) => void }) {
  const t = useTranslations("UserProfile");
  const moveLabel = useTranslations("ActivityTimeline");
  const zh = useLocale().startsWith("zh");
  const options = orderLoadSourceOptions(getLoadSourceOptions(t), value);
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= value.length) return;
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-1 items-center justify-center px-2 py-4">
        <p role="status" className="text-center text-mobile-headline text-foreground">
          {value.length
            ? options.slice(0, value.length).map((item) => item.label).join(" › ")
            : t("fields.loadSources.description")}
        </p>
      </div>
      <div className="space-y-2">
        <p className="px-1 text-mobile-caption text-muted-foreground">
          {zh
            ? "数字越小，优先级越高。点选追加到末尾，使用上下箭头调整顺序。"
            : "Lower numbers come first. Select to append, then use the arrows to reorder."}
        </p>
        <ol className="divide-y divide-divider overflow-hidden rounded-surface bg-card">
          {options.map((item) => {
            const index = value.indexOf(item.value);
            return (
              <li key={item.value} className="flex min-h-[52px] items-center pr-2">
                <button
                  type="button"
                  aria-pressed={index >= 0}
                  onClick={() =>
                    onChange(
                      index < 0
                        ? [...value, item.value]
                        : value.filter((source) => source !== item.value),
                    )
                  }
                  onKeyDown={(event) => {
                    if (index < 0 || !event.altKey) return;
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      move(index, index - 1);
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      move(index, index + 1);
                    }
                  }}
                  className="flex min-h-[52px] flex-1 items-center justify-between gap-2 px-4 text-left text-mobile-subtitle active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span>{item.label}</span>
                  {index >= 0 ? (
                    <span className="grid size-6 shrink-0 place-items-center rounded-control bg-primary text-mobile-caption font-semibold text-primary-foreground tabular-nums">
                      {index + 1}
                    </span>
                  ) : null}
                </button>
                {index >= 0
                  ? [-1, 1].map((direction) => {
                      const target = index + direction;
                      const atEdge = target < 0 || target >= value.length;
                      return (
                        <button
                          key={direction}
                          type="button"
                          aria-label={`${moveLabel(direction < 0 ? "moveUp" : "moveDown")} ${item.label}`}
                          aria-disabled={atEdge}
                          onClick={() => {
                            if (!atEdge) move(index, target);
                          }}
                          className="grid size-11 shrink-0 place-items-center rounded-control active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-disabled:opacity-35"
                        >
                          <HugeIcon
                            icon={direction < 0 ? ArrowUp01Icon : ArrowDown01Icon}
                            className="size-5"
                            aria-hidden
                          />
                        </button>
                      );
                    })
                  : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/** Hero preview mirroring apps/mobile SwimPoolLengthField body. */
export function SwimPoolHero({
  length,
  fallbackLength,
  unit,
}: {
  length: string;
  fallbackLength: number;
  unit: SwimPoolLengthUnit;
}) {
  const parsed = parseSwimPoolLength(length);
  const heroUnit = unit === "YARD" ? "yd" : "m";
  const heroValue =
    parsed !== null
      ? Number.isInteger(parsed)
        ? String(parsed)
        : String(Number(parsed.toFixed(2)))
      : String(fallbackLength);

  return (
    <div className="flex flex-1 flex-col justify-center">
      <ProfileSheetHero value={heroValue} unit={heroUnit} caption={null} />
    </div>
  );
}

/** Footer controls mirroring apps/mobile SwimPoolLengthField footerContent. */
export function SwimPoolChoice({
  length,
  unit,
  onLengthChange,
  onUnitChange,
  disabled,
}: {
  length: string;
  unit: SwimPoolLengthUnit;
  onLengthChange: (value: string) => void;
  onUnitChange: (unit: SwimPoolLengthUnit) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("UserProfile");
  const zh = useLocale().startsWith("zh");
  const errorId = useId();
  const parsed = parseSwimPoolLength(length);
  const invalid = parsed === null;
  const unitSuffix = unit === "YARD" ? "yd" : "m";

  return (
    <div className="space-y-3 pb-1">
      <div className="grid grid-cols-3 gap-2">
        {SWIM_POOL_PRESETS.map((preset) => {
          const active = parsed === preset.length && unit === preset.unit;
          return (
            <button
              key={preset.label}
              type="button"
              data-tap-feedback="false"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => {
                onLengthChange(String(preset.length));
                onUnitChange(preset.unit);
              }}
              className={cn(
                "h-10 rounded-control-lg text-mobile-control font-medium tabular-nums transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-foreground active:bg-muted",
              )}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <MobileSegmentedControl<SwimPoolLengthUnit>
        label={t("fields.swimPoolLength.unitLabel")}
        value={unit}
        onChange={onUnitChange}
        options={[
          { value: "METER", label: "m" },
          { value: "YARD", label: "yd" },
        ]}
      />
      <div className="space-y-2">
        <div className="flex min-h-[50px] items-center rounded-surface bg-muted px-4">
          <input
            aria-label={t("fields.swimPoolLength.customLabel")}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            disabled={disabled}
            type="number"
            inputMode="decimal"
            min={SWIM_POOL_LENGTH_MIN}
            max={SWIM_POOL_LENGTH_MAX}
            step="any"
            value={length}
            onChange={(event) => onLengthChange(event.target.value)}
            className="h-11 min-w-0 flex-1 bg-transparent text-base tabular-nums text-foreground focus-visible:outline-none disabled:opacity-50"
          />
          <span className="ml-2 shrink-0 text-base text-muted-foreground">{unitSuffix}</span>
          {length ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={zh ? "清除" : "Clear"}
              onClick={() => onLengthChange("")}
              className="ml-2 grid size-8 shrink-0 place-items-center text-muted-foreground active:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <HugeIcon icon={CancelCircleIcon} className="size-[18px]" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {invalid ? (
          <p id={errorId} role="alert" className="px-1 text-mobile-caption text-destructive">
            {t("fields.swimPoolLength.invalid")}
          </p>
        ) : (
          <p className="px-1 text-mobile-caption text-muted-foreground">
            {t("fields.swimPoolLength.description")}
          </p>
        )}
      </div>
    </div>
  );
}
