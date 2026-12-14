"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { ArrowDown, Check, Printer, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_DURATION_MIN,
  DEFAULT_RPE_VALUE,
  MAX_DURATION_MIN,
  MAX_RPE_VALUE,
  MIN_DURATION_MIN,
  MIN_RPE_VALUE,
  RPE_VALUES,
  SRPE_LOAD_TIER_BOUNDS,
  buildRpeScaleSearch,
  calculateSessionRpe,
  getRpeLevelMapping,
  isValidDurationMinutes,
  parseRpeScaleQuery,
  type RpeValue,
  type SrpeLoadTier,
} from "@/lib/rpe-scale";
import { useCommittedFields } from "@/lib/use-committed-fields";
import {
  RPE_SCALE_UPDATED_EVENT,
  type RpeScaleUpdatedDetail,
} from "./highlight";
import styles from "./rpe-scale.module.css";

function parseDurationInput(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

const TIER_CLASS_MAP: Record<SrpeLoadTier, string> = {
  recovery: styles.tierRecovery,
  moderate: styles.tierModerate,
  hard: styles.tierHard,
  very_high: styles.tierVeryHigh,
};

export function RpeScaleClient() {
  const t = useTranslations("rpeScale.calculator");
  const committed = useCommittedFields();
  const sliderId = useId();
  const durationId = useId();
  const durationHintId = useId();
  const durationErrorId = useId();

  const [rpe, setRpe] = useState<RpeValue>(DEFAULT_RPE_VALUE);
  const [durationText, setDurationText] = useState(
    String(DEFAULT_DURATION_MIN),
  );
  const [urlReady, setUrlReady] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );

  // Restore shared URL query parameters before first paint so SSR HTML never flashes.
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if ([...params.keys()].length > 0) {
      const parsed = parseRpeScaleQuery(params);
      setRpe(parsed.rpe);
      setDurationText(String(parsed.durationMin));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const durationNum = parseDurationInput(durationText);
  const rawDurationError = isValidDurationMinutes(durationNum)
    ? null
    : t("durationError");
  const durationError = committed.isCommitted("duration", durationText)
    ? rawDurationError
    : null;

  const mapping = getRpeLevelMapping(rpe);
  const calculation = useMemo(
    () =>
      isValidDurationMinutes(durationNum)
        ? calculateSessionRpe(rpe, durationNum)
        : null,
    [rpe, durationNum],
  );

  // Sync active RPE band to the SSR 4-in-1 Borg comparison table.
  useEffect(() => {
    const detail: RpeScaleUpdatedDetail = {
      rpe,
      bandId: mapping.bandId,
    };
    window.dispatchEvent(new CustomEvent(RPE_SCALE_UPDATED_EVENT, { detail }));
  }, [rpe, mapping.bandId]);

  // Keep URL query clean on untouched default state and preserve window.history.state.
  useEffect(() => {
    if (!urlReady || !isValidDurationMinutes(durationNum)) return;
    const search = buildRpeScaleSearch({ rpe, durationMin: durationNum });
    const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [urlReady, rpe, durationNum]);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2400);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  const activeEffort = t(`levels.${mapping.levelKey}.effort`);
  const activeTalkTest = t(`levels.${mapping.levelKey}.talkTest`);
  const activeSession = t(`levels.${mapping.levelKey}.session`);
  const activeZoneName = t(`zones.${mapping.zoneKey}`);

  const sliderStyle = {
    "--control-value": rpe,
    "--attr-min": MIN_RPE_VALUE,
    "--attr-max": MAX_RPE_VALUE,
  } as CSSProperties;

  async function handleCopyLink() {
    try {
      const search = isValidDurationMinutes(durationNum)
        ? buildRpeScaleSearch({ rpe, durationMin: durationNum })
        : "";
      const shareUrl = `${window.location.origin}${window.location.pathname}${search}#srpe-calculator`;
      await navigator.clipboard.writeText(shareUrl);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <section
      id="srpe-calculator"
      aria-labelledby="srpe-calculator-heading"
      className={styles.workbench}
    >
      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 id="srpe-calculator-heading" className={styles.panelTitle}>
            {t("title")}
          </h2>
          <p className={styles.panelSubtitle}>{t("subtitle")}</p>
        </div>

        <div className={styles.rpeControlGroup}>
          <div className={styles.rpeControlHead}>
            <FieldLabel htmlFor={sliderId}>{t("rpeLabel")}</FieldLabel>
            <span className={styles.rpeLiveBadge} data-testid="rpe-live-value">
              <span>RPE {rpe}</span>
              <span className={styles.rpeLiveEffort}>· {activeEffort}</span>
            </span>
          </div>

          <input
            id={sliderId}
            type="range"
            min={MIN_RPE_VALUE}
            max={MAX_RPE_VALUE}
            step={1}
            value={rpe}
            style={sliderStyle}
            className={styles.rangeInput}
            aria-valuetext={t("rpeValueText", { rpe, effort: activeEffort })}
            onChange={(event) => setRpe(Number(event.target.value) as RpeValue)}
          />

          <div
            role="group"
            aria-label={t("quickSelectLabel")}
            className={styles.pillGrid}
          >
            {RPE_VALUES.map((value) => (
              <button
                key={value}
                type="button"
                className={styles.pillButton}
                aria-pressed={rpe === value}
                onClick={() => setRpe(value)}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        <Field>
          <FieldLabel htmlFor={durationId}>{t("durationLabel")}</FieldLabel>
          <span id={durationHintId} className={styles.fieldHint}>
            {t("durationHint")}
          </span>
          <div className={styles.durationRow}>
            <Input
              id={durationId}
              type="number"
              inputMode="decimal"
              min={MIN_DURATION_MIN}
              max={MAX_DURATION_MIN}
              step={1}
              value={durationText}
              aria-invalid={durationError ? "true" : "false"}
              aria-describedby={
                durationError
                  ? `${durationHintId} ${durationErrorId}`
                  : durationHintId
              }
              onChange={(event) => setDurationText(event.target.value)}
              onBlur={() => committed.commit("duration", durationText)}
            />
            <span className={styles.unitSuffix}>{t("durationUnit")}</span>
          </div>
          {durationError ? (
            <FieldError id={durationErrorId}>{durationError}</FieldError>
          ) : null}
        </Field>

        <FieldErrorAnnouncement message={durationError ?? ""} />
      </div>

      <div className={styles.resultsCol}>
        <div className={styles.heroMetricCard}>
          <div className={styles.heroMetricTop}>
            <span className={styles.metricLabel}>{t("srpeLabel")}</span>
            {calculation ? (
              <span
                className={`${styles.tierBadge} ${TIER_CLASS_MAP[calculation.loadTier]}`}
                data-testid="srpe-tier-badge"
              >
                {t(`tiers.${calculation.loadTier}`)}
              </span>
            ) : null}
          </div>

          {calculation ? (
            <div className={styles.heroMetricValueRow}>
              <span
                className={styles.heroMetricValue}
                data-testid="srpe-load-value"
              >
                {calculation.srpeLoadAu} {t("srpeUnit")}
              </span>
              <span className={styles.heroMetricFormula}>
                {t("srpeFormula", {
                  rpe: calculation.rpe,
                  duration: calculation.durationMin,
                })}
              </span>
            </div>
          ) : (
            <p className={styles.invalidPrompt}>{t("invalidResult")}</p>
          )}

          <div
            className={styles.tierStrip}
            aria-label={t("tierLegendLabel")}
          >
            {SRPE_LOAD_TIER_BOUNDS.map((bound) => (
              <div
                key={bound.tier}
                className={styles.tierChip}
                data-active={
                  calculation?.loadTier === bound.tier ? "true" : "false"
                }
              >
                <span className={styles.tierChipName}>
                  {t(`tiers.${bound.tier}`)}
                </span>
                <span className={styles.tierChipRange}>{bound.rangeLabel}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={styles.effortGrid}>
          <div className={styles.effortCard}>
            <span className={styles.metricLabel}>{t("cards.borgLabel")}</span>
            <span className={styles.effortValue} data-testid="rpe-borg-value">
              {mapping.borgDisplay}
            </span>
            <span className={styles.effortSub}>
              {t("cards.borgSub", { hr: mapping.approxHrDisplay })}
            </span>
          </div>

          <div className={styles.effortCard}>
            <span className={styles.metricLabel}>{t("cards.hrZoneLabel")}</span>
            <span className={styles.effortValue} data-testid="rpe-hrzone-value">
              {t("cards.hrZoneFormat", {
                zone: activeZoneName,
                pct: mapping.hrPctDisplay,
              })}
            </span>
          </div>

          <div className={styles.effortCard}>
            <span className={styles.metricLabel}>
              {t("cards.talkTestLabel")}
            </span>
            <span
              className={styles.effortValue}
              data-testid="rpe-talktest-value"
            >
              {activeTalkTest}
            </span>
          </div>

          <div className={styles.effortCard}>
            <span className={styles.metricLabel}>
              {t("cards.sessionLabel")}
            </span>
            <span
              className={styles.effortValue}
              data-testid="rpe-session-value"
            >
              {activeSession}
            </span>
          </div>
        </div>

        <div className={styles.resultActions}>
          <a href="#borg-comparison" className={styles.jumpLink}>
            {t("actions.jumpToChart")}
            <ArrowDown aria-hidden="true" className="size-4" />
          </a>

          <div className={styles.actionGroup}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
            >
              {copyState === "copied" ? (
                <Check aria-hidden="true" className="size-3.5" />
              ) : (
                <Share2 aria-hidden="true" className="size-3.5" />
              )}
              {copyState === "copied"
                ? t("actions.copied")
                : copyState === "error"
                  ? t("actions.copyError")
                  : t("actions.copyLink")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
            >
              <Printer aria-hidden="true" className="size-3.5" />
              {t("actions.print")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
