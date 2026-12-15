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
  onPace: (secPerKm: number) => void;
}) {
  const t = useTranslations("paceReferenceTables.client");
  const [draft, setDraft] = useState<{ field: string; text: string } | null>(
    null,
  );

  function field(name: "timeInput" | "speed", value: string) {
    const id = `pace-${name}`;
    const text = draft?.field === name ? draft.text : value;
    function parse(input: string) {
      if (name === "timeInput") {
        return solvePaceSecPerKm(result.distanceKm, parseClock(input) ?? 0);
      }
      const speed = parsePositiveNumber(input);
      if (!speed || !solveTimeSec(result.distanceKm, 3600 / speed)) return null;
      return 3600 / speed;
    }
    const invalid = draft?.field === name && parse(text) === null;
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
          onChange={(event) => {
            const text = event.currentTarget.value;
            setDraft({ field: name, text });
            const pace = parse(text);
            if (pace != null) onPace(pace);
          }}
          onBlur={() => setDraft(null)}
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
