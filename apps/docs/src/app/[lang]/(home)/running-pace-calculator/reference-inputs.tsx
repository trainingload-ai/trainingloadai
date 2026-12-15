import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  formatClock,
  parsePositiveNumber,
  solvePaceSecPerKm,
  solveTimeSec,
  timePartsToSeconds,
  type PaceResult,
} from "@/lib/running-pace";

function parseClock(value: string) {
  const parts = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!parts) return null;
  return timePartsToSeconds({
    hours: Number(parts[1] ?? 0),
    minutes: Number(parts[2]),
    seconds: Number(parts[3]),
  });
}

export function ReferenceInputs({
  result,
  onPace,
}: {
  result: PaceResult;
  onPace: (secPerKm: number, targetSec?: number) => void;
}) {
  const t = useTranslations("paceReferenceTables.client");
  const [draft, setDraft] = useState<{ field: string; text: string } | null>(
    null,
  );

  function field(name: "timeInput" | "speed", value: string) {
    const id = `pace-${name}`;
    const text = draft?.field === name ? draft.text : value;
    const editing = draft?.field === name;
    const targetSec = editing && name === "timeInput" ? parseClock(text) : null;
    const speed =
      editing && name === "speed" ? parsePositiveNumber(text) : null;
    const pace =
      targetSec != null
        ? solvePaceSecPerKm(result.distanceKm, targetSec)
        : speed && solveTimeSec(result.distanceKm, 3600 / speed)
          ? 3600 / speed
          : null;
    const invalid = editing && pace === null;
    return (
      <Field className="gap-1.5">
        <FieldLabel htmlFor={id}>{t(name)}</FieldLabel>
        <Input
          id={id}
          inputMode={name === "speed" ? "decimal" : "text"}
          value={text}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) =>
            setDraft({ field: name, text: event.currentTarget.value })
          }
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            const form = event.currentTarget.form;
            event.currentTarget.blur();
            if (!invalid) form?.requestSubmit();
          }}
          onBlur={() => {
            // A valid prefix (e.g. 5 in 50) must never replace the last committed result.
            if (pace != null) onPace(pace, targetSec ?? undefined);
            setDraft(null);
          }}
        />
        {invalid && (
          <FieldError id={`${id}-error`}>
            {t(name === "speed" ? "invalidSpeed" : "invalidTime")}
          </FieldError>
        )}
      </Field>
    );
  }

  return (
    <>
      {field("timeInput", formatClock(result.timeSec))}
      {field("speed", (3600 / result.secPerKm).toFixed(1))}
    </>
  );
}
