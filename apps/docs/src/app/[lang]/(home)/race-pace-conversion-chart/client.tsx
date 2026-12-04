"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TrackedLink } from "@/components/TrackedLink";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  POPULAR_CONVERSIONS,
  buildConversionRows,
  conversionRow,
  conversionSplitsHref,
  readConversionPace,
  type ConversionRow,
  type ConversionUnit,
} from "@/lib/pace-conversion";
import styles from "./pace-conversion.module.css";

const ROWS = buildConversionRows();
const INPUTS = [
  { unit: "km", label: "Pace · min/km", hint: "Minutes:seconds, e.g. 5:00" },
  { unit: "mi", label: "Pace · min/mile", hint: "Minutes:seconds, e.g. 8:00" },
  { unit: "kph", label: "Speed · km/h", hint: "Kilometers per hour" },
  { unit: "mph", label: "Speed · mph", hint: "Miles per hour" },
] as const;
const RACES = ["5K", "10K", "Half marathon", "Marathon"];

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: "race_pace_conversion_chart",
    lang: "en",
    ...properties,
  });
}

export function PrintConversionChart() {
  return (
    <Button
      variant="outline"
      onClick={() => {
        track("tool_exported", { output_format: "print" });
        window.print();
      }}
    >
      Print / Save PDF
    </Button>
  );
}

export function PaceConversionClient() {
  const [source, setSource] = useState<{ unit: ConversionUnit; value: string }>(
    { unit: "km", value: "5:00" },
  );
  const [range, setRange] = useState("all");
  const [query, setQuery] = useState("");
  const started = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const secPerKm = readConversionPace(source.unit, source.value);
  const result = secPerKm == null ? null : conversionRow(secPerKm);
  const invalid = secPerKm == null && source.value.trim() !== "";
  const nearest =
    secPerKm == null
      ? null
      : ROWS.reduce((best, row) =>
          Math.abs(row.secPerKm - secPerKm) < Math.abs(best.secPerKm - secPerKm)
            ? row
            : best,
        );
  const search = query.trim().toLowerCase();
  const visibleRows = ROWS.filter(
    (row) =>
      (range === "all" ||
        (range === "fast" && row.secPerKm <= 270) ||
        (range === "popular" && row.secPerKm >= 270 && row.secPerKm <= 360) ||
        (range === "easy" && row.secPerKm >= 360)) &&
      [row.km, row.mi, row.kph, row.mph].some((value) =>
        value.includes(search),
      ),
  );

  function edit(unit: ConversionUnit, value: string) {
    setSource({ unit, value });
    if (!started.current) {
      started.current = true;
      track("tool_started", { input_unit: unit });
    }
  }

  function choosePreset(preset: (typeof POPULAR_CONVERSIONS)[number]) {
    edit(preset.unit, preset.value);
    setRange("all");
    setQuery("");
    scrollToChartRow(
      conversionRow(readConversionPace(preset.unit, preset.value)!).id,
    );
    track("tool_preset_selected", { preset: preset.label });
  }

  function scrollToChartRow(rowId: string, focus = false) {
    // Wait for filters to clear before locating the row, and scroll only inside the table.
    requestAnimationFrame(() => {
      const row = tableRef.current?.querySelector<HTMLTableRowElement>(
        `[data-row-id="${rowId}"]`,
      );
      const wrapper = tableRef.current;
      if (row && wrapper)
        wrapper.scrollTop +=
          row.getBoundingClientRect().top -
          wrapper.getBoundingClientRect().top -
          80;
      if (focus) wrapper?.focus({ preventScroll: true });
    });
  }

  function showSelectedRow() {
    setRange("all");
    setQuery("");
    if (nearest) scrollToChartRow(nearest.id, true);
  }

  return (
    <>
      <section id="converter" className={styles.converter}>
        <div className={styles.converterHeader}>
          <h2>Convert pace & speed</h2>
          <p>Edit any value. The other units update instantly.</p>
        </div>
        <FieldGroup className={styles.inputGrid}>
          {INPUTS.map(({ unit, label, hint }) => (
            <Field
              key={unit}
              data-invalid={(source.unit === unit && invalid) || undefined}
            >
              <FieldLabel htmlFor={`conversion-${unit}`}>{label}</FieldLabel>
              <FieldDescription id={`hint-${unit}`}>{hint}</FieldDescription>
              <Input
                id={`conversion-${unit}`}
                type="text"
                inputMode={unit === "km" || unit === "mi" ? "text" : "decimal"}
                value={
                  source.unit === unit ? source.value : (result?.[unit] ?? "")
                }
                aria-describedby={`hint-${unit}${source.unit === unit && invalid ? " conversion-error" : ""}`}
                aria-invalid={(source.unit === unit && invalid) || undefined}
                onChange={(event) => edit(unit, event.target.value)}
                onBlur={() => {
                  if (result)
                    track("tool_completed", { input_unit: source.unit });
                }}
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
              />
            </Field>
          ))}
        </FieldGroup>
        <p
          id="conversion-error"
          className={styles.inputHelp}
          aria-live="polite"
        >
          {invalid
            ? "Enter a valid m:ss pace or positive speed, equivalent to 1:30–20:00 min/km."
            : "Paces use m:ss, not decimal minutes. Supported range: 1:30–20:00 min/km."}
        </p>
        <div className={styles.popular}>
          <p>Popular conversions</p>
          <div className={styles.actions}>
            {POPULAR_CONVERSIONS.map((preset) => (
              <Button
                key={preset.label}
                variant="outline"
                size="sm"
                onClick={() => choosePreset(preset)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>
        <dl className={styles.raceStrip}>
          {RACES.map((race, index) => (
            <div key={race}>
              <dt>{race}</dt>
              <dd>{result?.races[index] ?? "—"}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.note}>
          Finish times assume you maintain this pace for the full distance. They
          are arithmetic references, not race predictions.
        </p>
        <div className={styles.actions}>
          {result ? (
            <TrackedLink
              className={styles.primaryLink}
              href={conversionSplitsHref(result.secPerKm)}
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: "race_pace_conversion_chart",
                location: "conversion_result",
                label: "Build splits & pace band",
              }}
            >
              Build splits & pace band →
            </TrackedLink>
          ) : null}
          <TrackedLink
            className={styles.textLink}
            href="/vdot-calculator"
            eventName="related_tool_clicked"
            eventProperties={{
              tool_id: "race_pace_conversion_chart",
              location: "conversion_result",
              label: "Find training paces from a race result",
            }}
          >
            Find training paces from a race result →
          </TrackedLink>
        </div>
      </section>

      <section id="conversion-chart" className={styles.section}>
        <div className={styles.sectionHeading}>
          <h2 id="conversion-chart-title">
            Complete running pace conversion chart
          </h2>
          <a className={styles.textLink} href="#printable-chart">
            Download or print ↓
          </a>
        </div>
        <p>
          Compare min/km, min/mile, km/h, mph, and 5K to marathon finish times.
          The chart spans 2:50–9:45 min/km, with exact 7:30, 8:00, and 10:00
          mile entries.
        </p>
        <FieldGroup className={styles.filters}>
          <Field>
            <FieldLabel htmlFor="conversion-search">
              Find a pace or speed
            </FieldLabel>
            <Input
              id="conversion-search"
              type="search"
              placeholder="e.g. 5:30 or 8:00"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="conversion-range">Pace range</FieldLabel>
            <select
              id="conversion-range"
              className={styles.select}
              value={range}
              onChange={(event) => setRange(event.target.value)}
            >
              <option value="all">All paces</option>
              <option value="fast">Fast · 2:50–4:30 /km</option>
              <option value="popular">Popular · 4:30–6:00 /km</option>
              <option value="easy">Easy · 6:00–9:45 /km</option>
            </select>
          </Field>
        </FieldGroup>
        <div className={styles.sectionHeading}>
          <p className={styles.note}>
            {visibleRows.length} of {ROWS.length} rows · Scroll sideways for
            race times.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={!nearest}
            onClick={showSelectedRow}
          >
            Find my pace in chart
          </Button>
        </div>
        <div
          ref={tableRef}
          className={styles.tableScroll}
          tabIndex={0}
          role="region"
          aria-labelledby="conversion-chart-title"
        >
          <ConversionTable
            rows={visibleRows}
            selectedId={nearest?.id}
            caption="Pace and speed equivalents with finish times at a constant pace"
          />
          {visibleRows.length === 0 ? (
            <p className={styles.noResults}>
              No matching rows. Clear the search or choose All paces.
            </p>
          ) : null}
        </div>
        <p className={styles.note}>
          * Exact mile preset. Kilometer pace is rounded for display; speed and
          finish times use the unrounded value.
        </p>
      </section>
    </>
  );
}

export function ConversionTable({
  rows,
  selectedId,
  caption,
}: {
  rows: ConversionRow[];
  selectedId?: string;
  caption: string;
}) {
  return (
    <table className={styles.table}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {["min/km", "min/mile", "km/h", "mph", ...RACES].map((label) => (
            <th key={label} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.id}
            data-row-id={row.id}
            data-current={row.id === selectedId || undefined}
            data-popular={row.popular || undefined}
          >
            <th scope="row">
              {row.km}
              {row.milePreset ? " *" : null}
              {row.id === selectedId ? (
                <span className="sr-only"> (closest to your pace)</span>
              ) : null}
            </th>
            <td>{row.mi}</td>
            <td>{row.kph}</td>
            <td>{row.mph}</td>
            {row.races.map((time, i) => (
              <td key={RACES[i]}>{time}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
