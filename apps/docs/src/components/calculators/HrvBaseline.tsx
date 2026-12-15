"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { compareHrv, ecgReference, parseAge, parseHrv } from "@/lib/hrv-norms";

const example = { age: "35", today: "58", baseline: "64" };
const methods = ["ecg", "wearable", "sdnn"] as const;
const signed = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const control =
  "mt-1.5 block w-full rounded-control bg-muted px-3 py-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function HrvBaseline() {
  const id = useId();
  const t = useTranslations("hrvNumbersByAge.checker");
  const ageLabel = useTranslations("hrvNumbersByAge.age");
  const [method, setMethod] = useState("ecg");
  const [values, setValues] = useState(example);
  const [confirmation, setConfirmation] = useState<
    "example" | "unconfirmed" | "confirmed"
  >("example");
  const matched = confirmation !== "unconfirmed";
  const [blurred, setBlurred] = useState<
    Partial<Record<keyof typeof example, boolean>>
  >({});
  const age = parseAge(values.age);
  const today = parseHrv(values.today);
  const baseline = parseHrv(values.baseline);
  const hasBaseline = values.baseline.trim().length > 0;
  const errors = {
    age: age === null && t("ageError"),
    today: today === null && t("readingError"),
    baseline: hasBaseline && baseline === null && t("baselineError"),
  };
  const row = method === "ecg" && age !== null ? ecgReference(age) : undefined;
  const comparison = age === null ? null : compareHrv(today, baseline, matched);

  function field(name: keyof typeof example) {
    const inputId = id + name;
    const error = blurred[name] && errors[name];
    return (
      <div className="min-w-0">
        <label htmlFor={inputId} className="text-sm font-semibold">
          {t(name)}
        </label>
        <input
          id={inputId}
          name={name}
          type="text"
          inputMode={name === "age" ? "numeric" : "decimal"}
          autoComplete="off"
          required={name !== "baseline"}
          aria-invalid={!!error}
          aria-describedby={error ? inputId + "-error" : undefined}
          value={values[name]}
          onBlur={() => setBlurred({ ...blurred, [name]: true })}
          onChange={(event) =>
            setValues({ ...values, [name]: event.target.value })
          }
          onInput={() => {
            // React skips onChange when a replacement leaves the text identical.
            if (name !== "age") setConfirmation("unconfirmed");
          }}
          className={control + " tabular-nums"}
        />
        <div
          id={inputId + "-error"}
          aria-live="polite"
          className="text-sm text-destructive"
        >
          {error}
        </div>
      </div>
    );
  }

  return (
    <section className="ph-no-capture my-7" aria-labelledby={id}>
      <h2 id={id} className="text-2xl font-bold tracking-tight">
        {t("title")}
      </h2>
      <p className="mt-2 text-base leading-6 text-muted-foreground">
        {t("guide")}
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_0.75fr_1.15fr_1.55fr]">
        <div className="min-w-0">
          <label htmlFor={id + "method"} className="text-sm font-semibold">
            {t("method")}
          </label>
          <select
            id={id + "method"}
            name="method"
            className={control}
            value={method}
            onChange={(event) => {
              setMethod(event.target.value);
              setValues({ ...values, today: "", baseline: "" });
              setBlurred({ age: blurred.age });
              setConfirmation("unconfirmed");
            }}
          >
            {methods.map((key) => (
              <option key={key} value={key}>
                {t(key)}
              </option>
            ))}
          </select>
        </div>
        {field("age")}
        {field("today")}
        {field("baseline")}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 text-sm">
        <label
          className="flex min-h-11 items-center gap-2"
          htmlFor={id + "matched"}
        >
          <input
            id={id + "matched"}
            type="checkbox"
            name="matched"
            className="size-5 shrink-0 accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
            checked={matched}
            onChange={(event) =>
              setConfirmation(
                event.target.checked ? "confirmed" : "unconfirmed",
              )
            }
          />
          {t("same")}
        </label>
        <button
          type="button"
          className="min-h-11 font-semibold underline underline-offset-4 focus-visible:outline-2"
          onClick={() => {
            setMethod("ecg");
            setValues(example);
            setConfirmation("example");
            setBlurred({});
          }}
        >
          {t("reset")}
        </button>
      </div>
      <div
        className="mt-3 grid gap-5 bg-muted px-5 py-4 sm:grid-cols-2"
        role="status"
        aria-atomic="true"
      >
        <div>
          <p className="text-sm font-medium">{t("delta")}</p>
          {comparison ? (
            <p className="mt-1 flex flex-wrap items-baseline gap-x-4 tabular-nums">
              <strong className="text-3xl tracking-tight">
                {t("percent", { value: signed.format(comparison.percent) })}
              </strong>
              <span>
                {t("difference", { value: signed.format(comparison.change) })}
              </span>
            </p>
          ) : (
            <p className="mt-1">
              {!hasBaseline
                ? t("noBaseline")
                : !matched
                  ? t("noMatch")
                  : t("invalid")}
            </p>
          )}
        </div>
        <div>
          {row ? (
            <>
              <p className="text-sm font-medium">
                {t("ecgTitle", {
                  band:
                    row.min === 75
                      ? ageLabel("oldest", { min: row.min })
                      : ageLabel("band", { min: row.min, max: row.min + 4 }),
                })}
              </p>
              <p className="mt-1">
                {t("ecgResult", {
                  women: row.women.median,
                  men: row.men.median,
                })}
              </p>
            </>
          ) : method === "sdnn" ? (
            t("sdnnNote")
          ) : method === "wearable" ? (
            t("wearableNote")
          ) : (
            age !== null && t("outside")
          )}
        </div>
      </div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        {t("privacy")}
      </p>
    </section>
  );
}
