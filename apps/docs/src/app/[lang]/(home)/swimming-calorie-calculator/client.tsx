"use client";

import * as Tabs from "@radix-ui/react-tabs";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  POOL_METERS,
  SWIM_MET,
  SWIM_LIMITS,
  type Pool,
  type Stroke,
} from "@/lib/swimming-calories";
import { useCommittedFields } from "@/lib/use-committed-fields";
import {
  changeMeasure,
  changeWeight,
  defaults,
  evaluateSwim,
  readSwimInputs,
  swimSearch,
  type SwimInputs,
} from "./swim-inputs";
import styles from "../stationary-bike-calorie-calculator/stationary-bike-calorie-calculator.module.css";
import local from "./swimming-calorie-calculator.module.css";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function boundsText([min, max]: readonly [number, number]) {
  return { min: String(min), max: String(max) };
}

function number(value: number, digits = 0) {
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function SwimmingCalorieCalculatorClient() {
  const t = useTranslations("swimmingCalorieCalculator.client");
  const id = useId();
  const committed = useCommittedFields();
  const [input, setInput] = useState(defaults);
  const [urlReady, setUrlReady] = useState(false);
  const [share, setShare] = useState<"share" | "copied" | "failed">("share");
  const { mode, unit, stroke, measure, pool } = input;
  const { result, lap, amountBounds, invalid, durationError } =
    evaluateSwim(input);

  useIsomorphicLayoutEffect(() => {
    const restore = () =>
      setInput(readSwimInputs(new URLSearchParams(window.location.search)));
    restore();
    setUrlReady(true);
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  const valid = result !== null;
  useEffect(() => {
    if (!urlReady || !valid) return;
    const { pathname, search, hash } = window.location;
    const next = swimSearch(input, search);
    if (next !== search)
      window.history.replaceState(
        window.history.state,
        "",
        pathname + next + hash,
      );
  }, [input, urlReady, valid]);

  function update(changes: Partial<SwimInputs>) {
    setShare("share");
    setInput((current) => ({ ...current, ...changes }));
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShare("copied");
      trackMarketingEvent("tool_shared", {
        tool_id: "swimming_calorie_calculator",
        lang: "en",
        mode,
      });
    } catch {
      setShare("failed");
    }
  }

  const distanceUnit = t(pool === "25yd" ? "fields.yd" : "fields.m");
  const weightBounds = SWIM_LIMITS[unit];
  const lengths = measure === "lengths";
  const amountError = lengths
    ? t("fields.lengthsError", boundsText(amountBounds))
    : t("fields.distanceError", {
        ...boundsText(amountBounds),
        unit: distanceUnit,
      });

  function field(
    key: keyof typeof invalid,
    label: string,
    bounds: readonly [number, number],
    error: string,
    suffix?: ReactNode,
    hint?: string,
  ) {
    const fieldId = id + "-" + key;
    const value = input[key];
    const pace = key === "pace";
    const combined = (key === "amount" || pace) && durationError;
    const show =
      committed.isCommitted(key, value) && (invalid[key] || combined);
    const message = combined ? t("fields.durationError") : error;
    const description = [hint && fieldId + "-hint", show && fieldId + "-error"]
      .filter(Boolean)
      .join(" ");
    return (
      <Field className="min-w-0 gap-2">
        <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
        <div className={styles.inputWithUnit}>
          <Input
            id={fieldId}
            name={key}
            value={value}
            type={pace ? "text" : "number"}
            inputMode={
              pace
                ? "text"
                : key === "amount" && lengths
                  ? "numeric"
                  : "decimal"
            }
            min={pace ? undefined : bounds[0]}
            max={pace ? undefined : bounds[1]}
            step={pace ? undefined : key === "amount" && lengths ? 1 : "any"}
            aria-invalid={show}
            aria-describedby={description || undefined}
            onChange={(event) => update({ [key]: event.target.value })}
            onBlur={() => committed.commit(key, value)}
          />
          {suffix}
        </div>
        {hint && (
          <FieldDescription id={fieldId + "-hint"}>{hint}</FieldDescription>
        )}
        {show && (
          <p className={styles.fieldError} id={fieldId + "-error"}>
            {message}
          </p>
        )}
        <FieldErrorAnnouncement message={show ? message : ""} />
      </Field>
    );
  }
  const strokeAndWeight = (
    <>
      <Field className="min-w-0 gap-2">
        <FieldLabel htmlFor={id + "-stroke"}>{t("stroke")}</FieldLabel>
        <Select
          value={stroke}
          onValueChange={(next) => {
            if (!next || next === stroke) return;
            update({ stroke: next as Stroke });
          }}
        >
          <SelectTrigger
            id={id + "-stroke"}
            className="h-auto min-h-11 w-full whitespace-normal py-2 text-left *:data-[slot=select-value]:line-clamp-none *:data-[slot=select-value]:whitespace-normal"
            aria-describedby={id + "-detail"}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SWIM_MET) as Stroke[]).map((key) => (
              <SelectItem key={key} value={key}>
                {t("option", {
                  stroke: t(`strokes.${key}.label`),
                  met: SWIM_MET[key].toFixed(1),
                })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription id={id + "-detail"}>
          {t(`strokes.${stroke}.detail`)}
        </FieldDescription>
      </Field>
      {field(
        "weight",
        t("fields.weight"),
        weightBounds,
        t("fields.weightError", {
          ...boundsText(weightBounds),
          unit: t(`fields.${unit}`),
        }),
        <ToolChoiceGroup
          label={t("fields.unit")}
          value={unit}
          onValueChange={(next) => update(changeWeight(input, next))}
          options={
            [
              { value: "kg", label: t("fields.kg") },
              { value: "lbs", label: t("fields.lbs") },
            ] as const
          }
        />,
      )}
    </>
  );
  const metrics = result
    ? [
        [
          t("result.gross"),
          t("result.kcal", { value: number(result.kcalGross) }),
        ],
        [t("result.net"), t("result.kcal", { value: number(result.kcalNet) })],
        ...(lap
          ? [
              [
                t("result.hundred", { unit: distanceUnit }),
                t("result.kcal", { value: number(lap.kcalPer100, 1) }),
              ],
              [
                t("result.length"),
                t("result.kcal", { value: number(lap.kcalPerLength, 1) }),
              ],
            ]
          : [
              [
                t("result.hour"),
                t("result.perHour", { value: number(result.kcalPerHour) }),
              ],
              [
                t("result.minute"),
                t("result.perMinute", { value: number(result.kcalPerMin, 1) }),
              ],
            ]),
      ]
    : [];
  return (
    <Tabs.Root
      id="calculator"
      className={`${styles.calculator} ${local.calculator}`}
      value={mode}
      onValueChange={(value) => update({ mode: value as SwimInputs["mode"] })}
    >
      <div className={styles.calculatorTop}>
        <Tabs.List className={styles.tablist} aria-label={t("tabs.label")}>
          {(["time", "laps"] as const).map((tab) => (
            <Tabs.Trigger className={styles.tabButton} key={tab} value={tab}>
              {t(`tabs.${tab}`)}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <div className={styles.toolbarActions}>
          <Button
            type="button"
            variant="ghost"
            onClick={() => update(defaults)}
          >
            {t("actions.reset")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!result}
            onClick={copyLink}
          >
            {t(share === "copied" ? "actions.copied" : "actions.share")}
          </Button>
          <span role="status">
            {share === "failed" ? t("actions.failed") : ""}
          </span>
        </div>
      </div>
      <Tabs.Content value="time">
        <div className={styles.inputGridThree}>
          {strokeAndWeight}
          {field(
            "minutes",
            t("fields.minutes"),
            SWIM_LIMITS.minutes,
            t("fields.minutesError", boundsText(SWIM_LIMITS.minutes)),
          )}
        </div>
      </Tabs.Content>
      <Tabs.Content value="laps">
        <div className={styles.inputGridTwo}>{strokeAndWeight}</div>
        <div className={`${styles.inputGridThree} mt-5`}>
          <div className={styles.controlRow}>
            <span className={styles.controlLabel}>{t("fields.pool")}</span>
            <ToolChoiceGroup
              label={t("fields.pool")}
              value={pool}
              onValueChange={(next) => update({ pool: next })}
              options={(Object.keys(POOL_METERS) as Pool[]).map((value) => ({
                value,
                label: t(`fields.pools.${value}`),
              }))}
            />
          </div>
          <div className={styles.controlRow}>
            <ToolChoiceGroup
              label={t("fields.measure")}
              value={measure}
              onValueChange={(next) => update(changeMeasure(input, next))}
              options={
                [
                  { value: "lengths", label: t("fields.lengths") },
                  { value: "distance", label: t("fields.distance") },
                ] as const
              }
            />
            {field(
              "amount",
              lengths
                ? t("fields.lengthLabel")
                : t("fields.distanceLabel", { unit: distanceUnit }),
              amountBounds,
              amountError,
              undefined,
              lengths && !input.amount && input.originalDistance
                ? t("fields.wholeLengthsHint")
                : t("fields.lapHint"),
            )}
          </div>
          {field(
            "pace",
            t("fields.pace", { unit: distanceUnit }),
            SWIM_LIMITS.paceSeconds,
            t("fields.paceError", { unit: distanceUnit }),
            undefined,
            t("fields.paceHint"),
          )}
        </div>
      </Tabs.Content>
      <div aria-live="polite" aria-atomic="true" className={styles.resultPanel}>
        {result ? (
          <>
            <div className={styles.resultHeader}>
              <strong>{t("result.label")}</strong>
              <span className={styles.resultContext}>
                {t("result.met", { value: result.met.toFixed(1) })}
              </span>
            </div>
            {lap && (
              <p>
                {t("result.summary", {
                  distance: number(lap.distance, 2),
                  unit: distanceUnit,
                  lengths: number(lap.lengths, 2),
                  minutes: number(lap.durationMin, 2),
                })}
              </p>
            )}
            <dl className={styles.metricGrid}>
              {metrics.map(([label, value], idx) => (
                <div
                  key={label}
                  className={`${styles.metricCard} ${idx === 0 ? styles.metricCardPrimary : ""}`}
                >
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <span>{t("result.invalid")}</span>
        )}
      </div>
    </Tabs.Root>
  );
}
