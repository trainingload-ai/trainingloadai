"use client";

import { useRef, useState } from "react";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToolChoiceToggleGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  POPULAR_CONVERSIONS,
  PACE_CONVERSION_RANGES,
  buildConversionRows,
  conversionRow,
  conversionSplitsHref,
  readConversionPace,
  searchConversionRows,
  type ConversionRow,
  type ConversionUnit,
  type ConversionSearchUnit,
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
const UNIT_LABELS = { km: "min/km", mi: "min/mile", kph: "km/h", mph: "mph" };
const SEARCH_UNIT_OPTIONS = [
  { value: "km", label: "km" },
  { value: "mi", label: "mile" },
] as const;

function RangeLabel({
  range,
}: {
  range: (typeof PACE_CONVERSION_RANGES)[number];
}) {
  return (
    <span className={styles.rangeText}>
      <span>{range.label}</span>
      {range.details ? (
        <span className={styles.rangeDetails}>{range.details}</span>
      ) : null}
    </span>
  );
}

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: "race_pace_conversion_chart",
    lang: "en",
    ...properties,
  });
}

export function PrintConversionChart() {
  return (
    <button
      type="button"
      className={styles.secondaryActionBtn}
      onClick={() => {
        track("tool_exported", { output_format: "print" });
        window.print();
      }}
    >
      Print / Save PDF
    </button>
  );
}

export function PaceConversionClient() {
  const [source, setSource] = useState<{ unit: ConversionUnit; value: string }>(
    { unit: "km", value: "5:00" },
  );
  const [range, setRange] = useState("all");
  const [query, setQuery] = useState("");
  const [searchUnit, setSearchUnit] = useState<ConversionSearchUnit>("");
  const [showError, setShowError] = useState(false);
  const started = useRef(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const secPerKm = readConversionPace(source.unit, source.value);
  const result = secPerKm == null ? null : conversionRow(secPerKm);
  const invalid = secPerKm == null && source.value.trim() !== "";
  const displayError = showError && invalid;
  const nearest =
    secPerKm == null
      ? null
      : ROWS.reduce((best, row) =>
          Math.abs(row.secPerKm - secPerKm) < Math.abs(best.secPerKm - secPerKm)
            ? row
            : best,
        );
  const activeRange =
    PACE_CONVERSION_RANGES.find((item) => item.value === range) ??
    PACE_CONVERSION_RANGES[0];
  const searchResult = searchConversionRows(ROWS, query, searchUnit);
  const visibleRows = searchResult.rows.filter(
    (row) =>
      (activeRange.min == null || row.secPerKm >= activeRange.min) &&
      (activeRange.max == null || row.secPerKm <= activeRange.max),
  );

  function edit(unit: ConversionUnit, value: string) {
    setSource({ unit, value });
    setShowError(false);
    if (!started.current) {
      started.current = true;
      track("tool_started", { input_unit: unit });
    }
  }

  function choosePreset(preset: (typeof POPULAR_CONVERSIONS)[number]) {
    edit(preset.unit, preset.value);
    setRange("all");
    setQuery("");
    setSearchUnit("");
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
    setSearchUnit("");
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
              data-invalid={(source.unit === unit && displayError) || undefined}
            >
              <FieldLabel htmlFor={`conversion-${unit}`}>{label}</FieldLabel>
              <FieldDescription id={`hint-${unit}`}>{hint}</FieldDescription>
              <Input
                id={`conversion-${unit}`}
                name={`conversion-${unit}`}
                type="text"
                inputMode={unit === "km" || unit === "mi" ? "text" : "decimal"}
                value={
                  source.unit === unit ? source.value : (result?.[unit] ?? "")
                }
                aria-describedby={`hint-${unit}${source.unit === unit && displayError ? " conversion-error" : ""}`}
                aria-invalid={(source.unit === unit && displayError) || undefined}
                onChange={(event) => edit(unit, event.target.value)}
                onBlur={() => {
                  if (source.unit === unit) setShowError(invalid);
                  if (result)
                    track("tool_completed", { input_unit: source.unit });
                }}
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                className={styles.converterInput}
              />
            </Field>
          ))}
        </FieldGroup>
        <p
          id="conversion-error"
          className={styles.inputHelp}
          aria-live="polite"
        >
          {displayError
            ? "Enter a valid m:ss pace or positive speed, equivalent to 1:30–20:00 min/km."
            : "Paces use m:ss, not decimal minutes. Supported range: 1:30–20:00 min/km."}
        </p>
        <div className={styles.popular}>
          <p>Popular conversions</p>
          <div className={styles.presetRow}>
            {POPULAR_CONVERSIONS.map((preset) => {
              const isActive =
                source.unit === preset.unit &&
                source.value.trim() === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={isActive}
                  className={styles.presetPill}
                  onClick={() => choosePreset(preset)}
                >
                  {preset.label}
                </button>
              );
            })}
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
              className={styles.primaryActionBtn}
              data-slot="button"
              href={conversionSplitsHref(result.secPerKm)}
              rel="nofollow"
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: "race_pace_conversion_chart",
                location: "conversion_result",
                label: "Marathon splits & pace band",
              }}
            >
              Marathon splits & pace band →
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
        <search className={styles.searchControls} aria-label="Pace chart">
          <FieldGroup className={styles.filters}>
            <Field>
              <FieldLabel htmlFor="conversion-search">
                Find a pace or speed
              </FieldLabel>
              <Input
                id="conversion-search"
                name="pace-search"
                type="search"
                placeholder="e.g. 5:30 or 12 km/h…"
                aria-describedby="conversion-search-hint"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className={styles.filterInput}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="conversion-range">Pace range</FieldLabel>
              <Select
                value={range}
                onValueChange={(value) => {
                  if (value) setRange(value);
                }}
              >
                <SelectTrigger
                  id="conversion-range"
                  className={styles.rangeTrigger}
                >
                  <SelectValue>
                    {activeRange.label}
                    {activeRange.details ? ` · ${activeRange.details}` : ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    {PACE_CONVERSION_RANGES.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        <RangeLabel range={item} />
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field className={styles.unitFilter}>
              <FieldTitle id="conversion-unit-label">Search units</FieldTitle>
              <ToolChoiceToggleGroup
                value={searchUnit}
                onValueChange={setSearchUnit}
                labelledBy="conversion-unit-label"
                descriptionId="conversion-search-hint"
                options={SEARCH_UNIT_OPTIONS}
              />
            </Field>
          </FieldGroup>
          <p id="conversion-search-hint" className={styles.note}>
            Enter a pace such as 5:30 or a speed such as 12 km/h. Paces match
            both km and mile by default; select one unit to narrow the search,
            then select it again to clear.
          </p>
        </search>
        <div className={styles.sectionHeading}>
          <p className={styles.note} role="status">
            {searchResult.exact
              ? `${visibleRows.length} exact conversion${visibleRows.length === 1 ? "" : "s"}`
              : `${visibleRows.length} of ${ROWS.length} rows`}{" "}
            · Scroll sideways for race times.
          </p>
          <button
            type="button"
            className={styles.secondaryActionBtn}
            disabled={!nearest}
            onClick={showSelectedRow}
          >
            Find my pace in chart
          </button>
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
              No matching conversions. Clear the search, unit or range filters.
            </p>
          ) : null}
        </div>
        <p className={styles.note}>
          * Mile-based conversion. Kilometer pace is rounded for display; speed
          and finish times use the unrounded value.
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
          {[
            "Pace · min/km",
            "Pace · min/mile",
            "Speed · km/h",
            "Speed · mph",
            ...RACES.map((race) => `${race} finish`),
          ].map((label) => (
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
              {row.matchedUnit ? (
                <span className={styles.matchLabel}>
                  {row[row.matchedUnit]} {UNIT_LABELS[row.matchedUnit]}
                </span>
              ) : null}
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
