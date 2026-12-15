"use client";

import { useLayoutEffect, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolTabsList } from "@/components/ToolTabsList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { roundSeconds } from "@/lib/grade-adjusted-pace";
import { formatClock, formatPaceClock, KM_PER_MILE } from "@/lib/running-pace";
import { useCommittedFields } from "@/lib/use-committed-fields";
import {
  displayField,
  evaluate,
  initialDraft,
  modes,
  readShare,
  shareSearch,
  type Draft,
  type FieldName,
  type Mode,
  type Unit,
} from "./inputs";

export function GradePaceClient() {
  const t = useTranslations("gradeAdjustedPaceCalculator.calculator");
  const [mode, setMode] = useState<Mode>("hill");
  const [unit, setUnit] = useState<Unit>("km");
  const [drafts, setDrafts] = useState(() => ({
    hill: initialDraft("hill"),
    flat: initialDraft("flat"),
    course: initialDraft("course"),
  }));
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const committed = useCommittedFields();

  useLayoutEffect(() => {
    const shared = readShare(window.location.search);
    if (!shared) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate an explicit shared calculation after static rendering
    setMode(shared.mode);
    setUnit(shared.unit);
    setDrafts((current) => ({ ...current, [shared.mode]: shared.draft }));
  }, []);

  const draft = drafts[mode];
  const { result, invalid, steep } = evaluate(mode, draft);
  const search = result ? shareSearch(mode, unit, draft) : "";
  const units = unit === "km" ? "metric" : "imperial";
  const perUnit = unit === "km" ? 1 : KM_PER_MILE;
  const suffix = t(units + ".suffix");
  const pace = (seconds: number) =>
    formatPaceClock(roundSeconds(seconds * perUnit));
  const update = (changes: Partial<Draft>) => {
    setDrafts({ ...drafts, [mode]: { ...draft, ...changes } });
  };

  async function share() {
    const url = new URL(
      window.location.pathname + search,
      window.location.origin,
    );
    window.history.replaceState(window.history.state, "", url);
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(search);
      setManual("");
    } catch {
      setManual(search);
    }
  }

  function input(name: FieldName) {
    const key = mode + "-" + name;
    const id = "gap-" + key;
    const entry = draft.fields[name];
    const value = displayField(name, entry, unit);
    const measure =
      name === "pace" ? "pace" : name === "distance" ? "distance" : "height";
    const signed = name === "grade" || name === "rise";
    const error =
      invalid.includes(name) && committed.isCommitted(key, entry.text)
        ? t(
            "errors." +
              (steep && (name === "run" || name === "rise") ? "steep" : name),
          )
        : "";
    return (
      <div className="min-w-0 space-y-1.5">
        <label htmlFor={id} className="block text-sm font-medium">
          {t("fields." + (name === "pace" ? mode : name), {
            unit: t(units + "." + measure),
          })}
        </label>
        <Input
          id={id}
          name={name}
          required
          maxLength={24}
          value={value}
          className="h-12 border-0 bg-background text-base tabular-nums shadow-none dark:bg-background!"
          inputMode={
            signed || name === "pace" || name === "time" ? "text" : "decimal"
          }
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={
            error ? id + "-error" : signed ? id + "-sign" : undefined
          }
          onBlur={() => committed.commit(key, entry.text)}
          onChange={(event) =>
            update({
              fields: {
                ...draft.fields,
                [name]: { text: event.target.value, unit },
              },
            })
          }
        />
        {signed && !error && (
          <p className="text-xs text-muted-foreground" id={id + "-sign"}>
            {t("sign")}
          </p>
        )}
        {error && (
          <p className="text-sm text-destructive" id={id + "-error"}>
            {error}
          </p>
        )}
        <FieldErrorAnnouncement message={error} />
      </div>
    );
  }

  function stat(label: string, value: string) {
    return (
      <div className="grid gap-1">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="font-display text-xl font-semibold tabular-nums">
          {value}
        </dd>
      </div>
    );
  }

  return (
    <Tabs
      value={mode}
      onValueChange={(next) => setMode(next as Mode)}
      className="min-w-0"
    >
      <div className="grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <ToolTabsList
          label={t("mode")}
          value={mode}
          options={modes.map((value) => ({ value, label: t(value) }))}
        />
        <ToolChoiceGroup<Unit>
          value={unit}
          label={t("unit")}
          onValueChange={setUnit}
          options={[
            { value: "km", label: t("km") },
            { value: "mi", label: t("mi") },
          ]}
        />
      </div>
      {modes.map((value) => (
        <TabsContent key={value} value={value} tabIndex={-1}>
          {mode === value && (
            <div className="mt-4 grid min-w-0 gap-5 rounded-lg bg-muted/60 p-4 sm:p-6 md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-x-10">
              <div
                role="status"
                aria-atomic="true"
                className="grid gap-2 md:col-start-2"
              >
                <p className="font-medium">{t("result." + mode)}</p>
                {result ? (
                  <p className="font-display text-5xl font-semibold tracking-tight tabular-nums sm:text-6xl">
                    {"time" in result ? (
                      formatClock(roundSeconds(result.time))
                    ) : (
                      <>
                        {pace(result.secondsPerKm)}
                        <span className="text-2xl">{suffix}</span>
                      </>
                    )}
                  </p>
                ) : (
                  <p className="text-muted-foreground">{t("result.empty")}</p>
                )}
              </div>
              <div className="grid min-w-0 content-start gap-4 md:col-start-1 md:row-span-2 md:row-start-1">
                {mode === "course" ? (
                  <>
                    {input("distance")}
                    {input("gain")}
                    {input("time")}
                    <div className="grid gap-2">
                      <span className="text-sm font-medium">{t("weight")}</span>
                      <ToolChoiceGroup<Draft["weight"]>
                        label={t("weight")}
                        value={draft.weight}
                        fullWidth
                        onValueChange={(weight) => update({ weight })}
                        options={[
                          { value: "8", label: t("road") },
                          { value: "10", label: t("trail") },
                        ]}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    {input("pace")}
                    <ToolChoiceGroup<Draft["method"]>
                      value={draft.method}
                      label={t("method")}
                      fullWidth
                      onValueChange={(method) => update({ method })}
                      options={[
                        { value: "percent", label: t("percent") },
                        { value: "elevation", label: t("elevation") },
                      ]}
                    />
                    {draft.method === "percent" ? (
                      input("grade")
                    ) : (
                      <>
                        {input("rise")}
                        {input("run")}
                      </>
                    )}
                    <div className="grid gap-2">
                      <span className="text-sm font-medium">{t("model")}</span>
                      <ToolChoiceGroup<Draft["model"]>
                        value={draft.model}
                        label={t("model")}
                        fullWidth
                        onValueChange={(model) => update({ model })}
                        options={[
                          { value: "empirical", label: t("empirical") },
                          { value: "minetti", label: t("minetti") },
                        ]}
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="grid min-w-0 content-start gap-4 md:col-start-2">
                {result && (
                  <>
                    <dl className="grid grid-cols-2 gap-4">
                      {"time" in result ? (
                        <>
                          {stat(
                            t("result.km"),
                            Number((result.km / perUnit).toFixed(3)) +
                              " " +
                              t(units + ".distance"),
                          )}
                          {stat(
                            t("result.pace"),
                            pace(result.secondsPerKm) + suffix,
                          )}
                        </>
                      ) : (
                        <>
                          {stat(
                            t("result.factor"),
                            t("result.multiple", {
                              value: Number(result.factor.toFixed(3)),
                            }),
                          )}
                          {stat(
                            t("result.speed"),
                            (3600 / (result.secondsPerKm * perUnit)).toFixed(
                              2,
                            ) +
                              " " +
                              t(units + ".speed"),
                          )}
                          {stat(
                            t(result.other),
                            pace(result.comparison) + suffix,
                          )}
                          {stat(
                            t("result.difference"),
                            t("result.delta", {
                              seconds: roundSeconds(
                                Math.abs(
                                  result.comparison - result.secondsPerKm,
                                ) * perUnit,
                              ),
                              unit: suffix,
                            }),
                          )}
                          {stat(
                            t("result.grade"),
                            t("result.percent", {
                              grade:
                                (result.grade > 0 ? "+" : "") +
                                Number(result.grade.toFixed(2)),
                            }),
                          )}
                        </>
                      )}
                    </dl>
                    {"grade" in result && result.grade <= -10 && (
                      <p className="text-sm">{t("result.downhill")}</p>
                    )}
                  </>
                )}
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t(mode === "course" ? "courseHint" : "hint")}
                </p>
                <Button
                  type="button"
                  className="w-fit"
                  disabled={!result}
                  onClick={share}
                >
                  {copied && copied === search ? (
                    <Check aria-hidden />
                  ) : (
                    <Link2 aria-hidden />
                  )}
                  <span aria-live="polite">
                    {t(copied && copied === search ? "copied" : "share")}
                  </span>
                </Button>
                {manual && manual === search && (
                  <label className="grid gap-1 text-sm">
                    {t("manual")}
                    <Input
                      readOnly
                      value={window.location.href}
                      onFocus={(event) => event.target.select()}
                    />
                  </label>
                )}
              </div>
            </div>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
