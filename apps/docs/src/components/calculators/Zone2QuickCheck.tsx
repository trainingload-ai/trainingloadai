"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { BlogArticleLink } from "@/components/BlogArticleLink";
import {
  GUIDE_METHODS,
  GUIDE_SPORTS,
  QUICK_INPUTS,
  zone2Preview,
  type GuideMethod,
  type GuideSport,
} from "@/lib/zone-2-training";

function Options<T extends GuideMethod | GuideSport>({
  legend,
  choices,
  value,
  onChange,
}: {
  legend: string;
  choices: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  const t = useTranslations("zone2TrainingGuide.quick");
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex gap-1 rounded-control bg-background p-1">
        {choices.map((choice) => (
          <div key={choice} className="flex-1">
            <input
              id={id + choice}
              name={id}
              type="radio"
              value={choice}
              checked={value === choice}
              onChange={() => onChange(choice)}
              className="peer sr-only"
            />
            <label
              htmlFor={id + choice}
              className="flex min-h-12 cursor-pointer items-center justify-center rounded-compact text-sm peer-checked:bg-primary peer-checked:font-semibold peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
            >
              {t(String(choice))}
            </label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function Zone2QuickCheck() {
  const t = useTranslations("zone2TrainingGuide.quick");
  const id = useId();
  const [sport, setSport] = useState<GuideSport>("cycling");
  const [method, setMethod] = useState<GuideMethod>("lthr");
  const [values, setValues] = useState<Record<string, string>>({});
  const [blurred, setBlurred] = useState(false);
  const { min, max, initial } = QUICK_INPUTS[method];
  const key = sport + method;
  const input = values[key] ?? initial;
  const preview = zone2Preview(sport, method, input);
  const invalid = blurred && !preview;
  const power = method === "ftp";
  const runLthr = method === "lthr" && sport === "running";
  const basis = power
    ? "ftpRange"
    : method === "maxHr"
      ? "maxHrRange"
      : runLthr
        ? "runLthr"
        : "bikeLthr";

  return (
    <section className="not-prose my-5 rounded-control bg-muted p-4 text-foreground sm:p-6">
      <h2 className="text-xl font-bold tracking-tight">{t("title")}</h2>
      <div className="mt-4 grid items-start gap-5 md:grid-cols-2 md:gap-10">
        <div className="grid gap-3">
          <Options
            legend={t("sport")}
            choices={GUIDE_SPORTS}
            value={sport}
            onChange={(next) => {
              setSport(next);
              if (next === "running" && power) setMethod("lthr");
              setBlurred(false);
            }}
          />
          <Options
            legend={t("method")}
            choices={GUIDE_METHODS[sport]}
            value={method}
            onChange={(next) => {
              setMethod(next);
              setBlurred(false);
            }}
          />
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor={id}>
              {t(`field.${method}`)}
            </label>
            <input
              key={key}
              id={id}
              type="number"
              inputMode="numeric"
              required
              min={min}
              max={max}
              step={1}
              value={input}
              onChange={(event) => {
                setValues({ ...values, [key]: event.target.value });
                setBlurred(false);
              }}
              onBlur={() => setBlurred(true)}
              aria-invalid={invalid}
              aria-describedby={invalid ? id + "-result" : undefined}
              className="min-h-12 w-full rounded-compact bg-background px-3 text-base font-semibold tabular-nums outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
        </div>
        <div>
          <p className="text-sm font-medium">{t("range")}</p>
          <output
            htmlFor={id}
            id={id + "-result"}
            aria-live="polite"
            className={
              preview
                ? "mt-1 block text-3xl font-bold tracking-tight tabular-nums sm:text-4xl"
                : "mt-1 block text-base font-semibold"
            }
          >
            {preview
              ? t(power ? "watts" : "bpm", {
                  low: preview.low,
                  high: preview.high,
                })
              : invalid
                ? t("invalid", { min, max })
                : t("pending")}
          </output>
          <p className="mt-1 text-sm text-muted-foreground">{t(basis)}</p>
          <p className="mt-4 text-base leading-6">
            <strong>{t("talk")}</strong> {t("cue")}
          </p>
          <p className="mt-4 text-sm leading-5 text-muted-foreground">
            {t(power ? "powerNote" : runLthr ? "runNote" : "hrNote")}
          </p>
          <BlogArticleLink
            href={
              preview?.href ??
              (power
                ? "/power-zones-calculator"
                : "/zone-2-heart-rate-calculator")
            }
            contentLanguage="en"
            sourceBlogSlug="zone-2-training-guide"
            className="mt-3 inline-block text-base font-semibold underline underline-offset-4"
          >
            {t(power ? "powerLink" : "hrLink")}
          </BlogArticleLink>
        </div>
      </div>
    </section>
  );
}
