"use client";

import { useMemo, useRef } from "react";
import { WheelColumn } from "@/components/ui/wheel-column";
import { useLocale, useTranslations } from "next-intl";
import { Drawer as DrawerPrimitive } from "vaul";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogFooter, DialogDismissButton } from "@/components/ui/dialog";
import { DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useStore } from "@/lib/store";

export type StrengthLogValueDraft = {
  kind:
    | "time"
    | "duration"
    | "durationSeconds"
    | "distance"
    | "rpe"
    | "weight"
    | "reps"
    | "seconds";
  value: number;
  exerciseKey?: string;
  setKey?: string;
  unit?: string;
};

const range = (max: number) => Array.from({ length: max + 1 }, (_, i) => i);
const MINUTES = range(59);
const HOURS = range(23);
const DURATION_HOURS = range(24);
const ENDURANCE_HOURS = range(168);
const PACE_MINUTES = range(180);
const METERS = range(999);
const NUMBERS = range(1000);
const FRACTIONS = range(99).map((n) => n / 100);
const retainValue = (values: number[], value: number) =>
  values.includes(value) ? values : [...values, value].sort((a, b) => a - b);


type ValueSheetProps = {
  draft: StrengthLogValueDraft | null;
  title?: string;
  allowClear?: boolean;
  options?: number[];
  mobile: boolean;
  onChange: (value: number) => void;
  onConfirm: (clear?: boolean) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
};

export function StrengthLogValueSheet(props: ValueSheetProps) {
  return props.draft ? (
    <OpenStrengthLogValueSheet {...props} draft={props.draft} />
  ) : null;
}

function OpenStrengthLogValueSheet({
  draft,
  title: customTitle,
  allowClear,
  options: numberOptions,
  mobile,
  onChange,
  onConfirm,
  onClose,
  onRestoreFocus,
}: Omit<ValueSheetProps, "draft"> & { draft: StrengthLogValueDraft }) {
  const openingValue = useRef(draft.value).current;
  const openingWhole = Math.floor(openingValue);
  const openingFraction = Number((openingValue - openingWhole).toFixed(6));
  const t = useTranslations("LogStrengthActivityDialog");
  const locale = useLocale();
  const timeFormat = useStore((state) => state.timeFormat);
  const value = draft.value;
  const whole = Math.floor(value);
  const fraction = Number((value - whole).toFixed(6));
  const unitFormatters = useMemo(
    () => ({
      hour: new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "hour",
        unitDisplay: "short",
      }),
      minute: new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "minute",
        unitDisplay: "short",
      }),
      second: new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "second",
        unitDisplay: "short",
      }),
    }),
    [locale],
  );
  const periodLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      hour12: true,
    });
    return [0, 1].map(
      (period) =>
        formatter
          .formatToParts(new Date(2026, 0, 1, period * 12))
          .find((part) => part.type === "dayPeriod")?.value ??
        (period === 0 ? "AM" : "PM"),
    );
  }, [locale]);
  const unit = (n: number, unitName: "hour" | "minute" | "second") =>
    unitFormatters[unitName].format(n);
  const padded = (n: number) => String(n).padStart(2, "0");
  const title =
    customTitle ??
    t(
      draft.kind === "time"
        ? "fields.startTime"
        : draft.kind === "duration"
          ? "fields.durationMinutes"
          : draft.kind === "rpe"
            ? "fields.sessionRpe"
            : draft.kind === "weight"
              ? "table.weight"
              : draft.kind === "seconds"
                ? "table.seconds"
                : "table.reps",
    );
  const Title = mobile ? DrawerTitle : DialogTitle;
  const hour = Math.floor(value / 60);
  const twelveHour = timeFormat === "12h";
  const periodLabel = (period: number) => periodLabels[period] ?? (period === 0 ? "AM" : "PM");
  const setValue = (next: number) =>
    onChange(draft.kind === "duration" ? Math.min(1440, next) : next);
  const body = (
    <>
      <div
        className="mx-auto mt-2 h-1 w-9 rounded-full bg-muted-foreground/30 pc:hidden"
        aria-hidden="true"
      />
      <DialogHeader className="relative px-4 pb-2 pt-4 pr-14">
        <Title className="text-base font-semibold">
          {title}
          {draft.kind === "weight" && !customTitle
            ? ` (${draft.unit?.toLowerCase()})`
            : ""}
        </Title>
        <DialogDismissButton aria-label={t("cancel")} onClick={onClose} className="right-2 top-1" />
      </DialogHeader>
      <div className="flex min-w-0 gap-2 px-4">
        {draft.kind === "time" ? (
          <>
            <WheelColumn
              value={twelveHour ? hour % 12 || 12 : hour}
              options={twelveHour ? range(11).map((n) => n + 1) : HOURS}
              label={title}
              format={padded}
              onChange={(n) =>
                setValue(
                  (twelveHour ? (n % 12) + (hour >= 12 ? 12 : 0) : n) * 60 +
                    (value % 60),
                )
              }
            />
            <WheelColumn
              value={value % 60}
              options={MINUTES}
              label={t("unit.min")}
              format={padded}
              onChange={(n) => setValue(hour * 60 + n)}
            />
            {twelveHour ? (
              <WheelColumn
                value={hour >= 12 ? 1 : 0}
                options={[0, 1]}
                label={title}
                format={periodLabel}
                onChange={(n) =>
                  setValue(((hour % 12) + n * 12) * 60 + (value % 60))
                }
              />
            ) : null}
          </>
        ) : draft.kind === "distance" ? (
          <>
            <WheelColumn
              value={whole}
              options={retainValue(NUMBERS, openingWhole)}
              label="km"
              format={(n) => `${n} km`}
              onChange={(n) => setValue(Number((n + fraction).toFixed(9)))}
            />
            <WheelColumn
              value={Number((fraction * 1000).toFixed(6))}
              options={retainValue(
                METERS,
                Number((openingFraction * 1000).toFixed(6)),
              )}
              label="m"
              format={(n) => `${n} m`}
              onChange={(n) => setValue(Number((whole + n / 1000).toFixed(9)))}
            />
          </>
        ) : draft.kind === "durationSeconds" ? (
          <>
            <WheelColumn
              value={Math.floor(value / 3600)}
              options={retainValue(ENDURANCE_HOURS, Math.floor(openingValue / 3600))}
              label={unit(1, "hour")}
              format={(n) => unit(n, "hour")}
              onChange={(n) => setValue(n * 3600 + (value % 3600))}
            />
            <WheelColumn
              value={Math.floor((value % 3600) / 60)}
              options={MINUTES}
              label={unit(1, "minute")}
              format={(n) => unit(n, "minute")}
              onChange={(n) =>
                setValue(
                  Math.floor(value / 3600) * 3600 + n * 60 + (value % 60),
                )
              }
            />
            <WheelColumn
              value={value % 60}
              options={retainValue(MINUTES, openingValue % 60)}
              label={unit(1, "second")}
              format={(n) => unit(n, "second")}
              onChange={(n) => setValue(Math.floor(value / 60) * 60 + n)}
            />
          </>
        ) : draft.kind === "duration" || draft.kind === "seconds" ? (
          <>
            <WheelColumn
              value={Math.floor(value / 60)}
              options={retainValue(
                draft.kind === "duration" ? DURATION_HOURS : PACE_MINUTES,
                Math.floor(openingValue / 60),
              )}
              label={title}
              format={(n) =>
                unit(n, draft.kind === "duration" ? "hour" : "minute")
              }
              onChange={(n) => setValue(n * 60 + (value % 60))}
            />
            <WheelColumn
              value={value % 60}
              options={retainValue(MINUTES, openingValue % 60)}
              label={title}
              format={(n) =>
                unit(n, draft.kind === "duration" ? "minute" : "second")
              }
              onChange={(n) => setValue(Math.floor(value / 60) * 60 + n)}
            />
          </>
        ) : (
          <>
            <WheelColumn
              value={numberOptions || draft.kind === "rpe" ? value : whole}
              options={
                (numberOptions
                  ? retainValue(numberOptions, openingValue)
                  : undefined) ??
                (draft.kind === "rpe"
                  ? retainValue(range(10), openingValue)
                  : retainValue(NUMBERS, openingWhole))
              }
              label={title}
              format={(n) =>
                draft.kind === "rpe" && n === 0 ? "—" : String(n)
              }
              onChange={(n) =>
                setValue(
                  numberOptions || draft.kind === "rpe" ? n : n + fraction,
                )
              }
            />
            {draft.kind === "weight" && !numberOptions ? (
              <WheelColumn
                value={fraction}
                options={retainValue(FRACTIONS, openingFraction)}
                label={title}
                format={(n) =>
                  n.toFixed(6).slice(1).replace(/0+$/, "").padEnd(3, "0")
                }
                onChange={(n) => setValue(Number((whole + n).toFixed(6)))}
              />
            ) : null}
          </>
        )}
      </div>
      <DialogFooter className="flex flex-row gap-2 px-4 pb-safe-or-4 pt-3">
        {(allowClear ??
        (draft.kind !== "time" && draft.kind !== "duration")) ? (
          <Button
            variant="secondary"
            size="dialog-action"
            onClick={() => onConfirm(true)}
          >
            {t("pickerClear")}
          </Button>
        ) : null}
        <Button
          size="dialog-action"
          className="flex-1"
          onClick={() => onConfirm()}
        >
          {t("pickerDone")}
        </Button>
      </DialogFooter>
    </>
  );
  return mobile ? (
    <DrawerPrimitive.NestedRoot
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
        aria-describedby={undefined}
        className="bg-background p-0"
      >
        {body}
      </DrawerContent>
    </DrawerPrimitive.NestedRoot>
  ) : (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        showFallbackTitle={false}
        desktopLayout="workspace"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
        aria-describedby={undefined}
        className="max-w-sm gap-0 p-0 pc:max-w-sm pc:p-0"
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
