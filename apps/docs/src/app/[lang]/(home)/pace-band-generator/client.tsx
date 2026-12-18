"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Download, Link2, Printer } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { formatClock } from "@/lib/running-pace";
import {
  bandSearch,
  changeRace,
  defaults,
  evaluateBand,
  parseBandSearch,
  presets,
  presetSettings,
  type BandSettings,
} from "./settings";
import {
  downloadStrips,
  makeStrips,
  strategyLabel,
  type Strips,
  type ToolCopy,
} from "./strips";
import styles from "./band.module.css";

function BandPreview({ strips, copy }: { strips: Strips; copy: ToolCopy }) {
  return (
    <div className={styles.sheets}>
      {strips.map((strip) => (
        <div className={styles.strip} key={strip.number}>
          <div className={styles.bandHead}>
            <strong dir="auto">{strip.title}</strong>
            <span>{strip.distanceText}</span>
            <span>{strip.strategy}</span>
            <strong>{strip.target}</strong>
          </div>
          <table
            style={
              {
                "--row-height": Math.min(7.5, 144 / strip.rows.length) + "mm",
              } as CSSProperties
            }
          >
            <caption className="sr-only">
              {copy.band.table} {strip.number}
            </caption>
            <thead>
              <tr>
                {strip.headers.map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {strip.rows.map(
                ({ cells: [marker, ...values], finishLabel }, index) => (
                  <tr
                    key={index}
                    className={finishLabel ? styles.finish : undefined}
                  >
                    <th scope="row">
                      {finishLabel && <span>{finishLabel}</span>}
                      {marker}
                    </th>
                    {values.map((value, i) => (
                      <td key={i}>{value}</td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
          <div className={styles.tab}>
            <strong>
              {copy.band.tape} {strip.number}
            </strong>
            {copy.band.brand}
          </div>
        </div>
      ))}
    </div>
  );
}

type TextField = "goal" | "cushion" | "km" | "title";

export function PaceBandGenerator({ copy }: { copy: ToolCopy }) {
  const [fields, setFields] = useState(defaults);
  const [touched, setTouched] = useState<Partial<Record<TextField, boolean>>>(
    {},
  );
  const [notice, setNotice] = useState<
    "copied" | "fallback" | "downloadError" | null
  >(null);
  const raceRef = useRef<HTMLButtonElement>(null);
  const manual = useRef<HTMLInputElement>(null);
  const { band, errors } = evaluateBand(fields);
  const errorText = {
    goal: copy.goalError,
    cushion: copy.cushionError,
    title: copy.titleError,
    km: copy.distanceError,
  };
  const strips = band ? makeStrips(band, fields, copy) : [];
  const split = Number(fields.split);
  const strategy = strategyLabel(split, copy);

  useEffect(() => {
    function restore() {
      setFields(parseBandSearch(window.location.search));
      setTouched({});
      setNotice(null);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    if (notice === "fallback") manual.current?.select();
    if (notice === "copied") {
      const timeout = window.setTimeout(() => setNotice(null), 3000);
      return () => window.clearTimeout(timeout);
    }
  }, [notice]);

  function update(next: Partial<BandSettings>) {
    setFields({ ...fields, ...next });
    setNotice(null);
  }
  function field(key: TextField, label: string, hint?: string) {
    const invalid = Boolean(touched[key] && errors[key]);
    const id = "pace-" + key;
    const describedBy = [
      key === "cushion" && "cushion-hint",
      hint && id + "-hint",
      invalid && id + "-error",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <div className={styles.field}>
        <label htmlFor={id}>{label}</label>
        {hint && (
          <span id={id + "-hint"} className={styles.hint}>
            {hint}
          </span>
        )}
        <input
          id={id}
          required={key !== "title"}
          value={fields[key]}
          maxLength={key === "title" ? 24 : undefined}
          inputMode={
            key === "km" ? "decimal" : key === "cushion" ? "numeric" : "text"
          }
          placeholder={key === "title" ? copy.titleHint : undefined}
          aria-invalid={invalid}
          aria-describedby={describedBy || undefined}
          onChange={(e) => update({ [key]: e.target.value })}
          onBlur={() => setTouched((current) => ({ ...current, [key]: true }))}
        />
        {invalid && (
          <span id={id + "-error"} role="alert" className={styles.error}>
            {errorText[key]}
          </span>
        )}
      </div>
    );
  }
  function shareUrl() {
    const url = new URL(window.location.pathname, window.location.origin);
    url.search = bandSearch(fields);
    return url.href;
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(shareUrl());
      setNotice("copied");
    } catch {
      setNotice("fallback");
    }
  }
  return (
    <>
      <div className={styles.generator}>
        <div className={styles.settings}>
          <form
            aria-label={copy.settings}
            onSubmit={(event) => event.preventDefault()}
            noValidate
          >
            <div className={styles.grid}>
              <div className={styles.field}>
                <label htmlFor="pace-race">{copy.race}</label>
                <Select
                  value={fields.race}
                  onValueChange={(value) => {
                    if (!value || value === fields.race) return;
                    update(changeRace(fields, value as BandSettings["race"]));
                  }}
                >
                  <SelectTrigger
                    id="pace-race"
                    ref={raceRef}
                    className="w-full"
                    aria-label={copy.race}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(copy.races).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className={styles.field}>
                <label htmlFor="pace-interval">{copy.units}</label>
                <Select
                  value={fields.interval}
                  onValueChange={(value) => {
                    if (!value || value === fields.interval) return;
                    update({
                      interval: value as BandSettings["interval"],
                    });
                  }}
                >
                  <SelectTrigger
                    id="pace-interval"
                    className="w-full"
                    aria-label={copy.units}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(copy.intervals).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {fields.race === "custom" && field("km", copy.distance)}
              {field("goal", copy.goal, copy.goalHint)}
              {field("title", copy.title, copy.titleLength)}
            </div>
            <fieldset>
              <legend>{copy.factor}</legend>
              <div className={styles.range}>
                <label htmlFor="pace-factor">{strategy}</label>
                <input
                  id="pace-factor"
                  type="range"
                  min="-8"
                  max="8"
                  step="0.5"
                  value={split}
                  aria-valuetext={strategy}
                  aria-describedby="factor-hint"
                  onChange={(e) => update({ split: e.target.value })}
                />
              </div>
              <div className={styles.choices}>
                {[0, -1.5, -3, 2].map((value, index) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={split === value}
                    onClick={() => update({ split: String(value) })}
                  >
                    {copy.choices[index]}
                  </button>
                ))}
              </div>
              <p id="factor-hint" className={styles.hint}>
                {copy.factorHint}
              </p>
            </fieldset>
            <div>
              <div className={styles.cushion}>
                {field("cushion", copy.cushion)}
                <div className={styles.choices}>
                  {[0, 15, 30, 60].map((value) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={fields.cushion === String(value)}
                      onClick={() => update({ cushion: String(value) })}
                    >
                      {value}
                      {copy.seconds}
                    </button>
                  ))}
                </div>
              </div>
              <p className={styles.hint} id="cushion-hint">
                {copy.cushionHint}
              </p>
            </div>
          </form>
          <div role="status" aria-atomic="true">
            {band && (
              <dl className={styles.times}>
                {(
                  [
                    [copy.first, band.firstHalfSec],
                    [copy.second, band.secondHalfSec],
                    [copy.target, band.effectiveGoalSec],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className={styles.timeItem}>
                    <dt>{label}</dt>
                    <dd>{formatClock(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
        <div className={styles.preview}>
          <div className={styles.previewTop}>
            <h2>{copy.preview}</h2>
            <p className={styles.hint}>{copy.printHint}</p>
            <div className={styles.actions}>
              <Button
                type="button"
                size="lg"
                disabled={!band}
                onClick={() => window.print()}
              >
                <Printer aria-hidden />
                {copy.print}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={!band}
                onClick={() => {
                  try {
                    downloadStrips(strips, copy);
                  } catch {
                    setNotice("downloadError");
                  }
                }}
              >
                <Download aria-hidden />
                {copy.download}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={!band}
                onClick={share}
              >
                {notice === "copied" ? (
                  <Check aria-hidden />
                ) : (
                  <Link2 aria-hidden />
                )}
                {copy.share}
              </Button>
            </div>
            <p className={styles.hint}>{copy.linkHint}</p>
            <div role="status" className={styles.notice}>
              {notice ? copy[notice] : null}
            </div>
            {notice === "fallback" && (
              <input
                ref={manual}
                className={styles.fallbackInput}
                aria-label={copy.fallback}
                readOnly
                value={shareUrl()}
                onFocus={(event) => event.target.select()}
              />
            )}
          </div>
          {strips.length > 1 && <p className={styles.hint}>{copy.multi}</p>}
          {band ? (
            <BandPreview strips={strips} copy={copy} />
          ) : (
            <p className={styles.hint}>{copy.invalid}</p>
          )}
        </div>
      </div>
      <section>
        <h2>{copy.presetsHeading}</h2>
        <p>{copy.presetsIntro}</p>
        <div className={styles.presets}>
          {presets.map((preset, index) => (
            <div key={preset[1]}>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={() => {
                  update(presetSettings(preset));
                  setTouched({});
                  raceRef.current?.focus();
                }}
              >
                {copy.presets[index]}
              </Button>
              <Link href={"/pace-charts/" + preset.join("/")}>
                <span className="sr-only">{copy.presets[index]} </span>
                {copy.chartLink}
              </Link>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
