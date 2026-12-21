"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Share2,
} from "lucide-react";
import { RideIcon, RunIcon, SwimIcon } from "@/components/icons/client-icons";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_TRIATHLON_MATCHER_STATE,
  MAX_WEEKLY_HOURS,
  MIN_WEEKLY_HOURS,
  TRIATHLON_DISTANCES,
  TRIATHLON_DISTANCE_IDS,
  TRIATHLON_LIMITER_IDS,
  WEEKLY_HOURS_STEP,
  buildTriathlonMatcherSearch,
  calculateTriathlonPlanMatch,
  clampWeeklyHours,
  isValidWeeklyHours,
  parseTriathlonMatcherQuery,
  type TriathlonDistanceId,
  type TriathlonLimiterId,
} from "@/lib/triathlon-plan-hub";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./triathlon-training-plan.module.css";

function readNumber(text: string): number | null {
  if (!text.trim()) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatHours(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function TriathlonPlanMatcherClient() {
  const t = useTranslations("triathlonTrainingPlan.client");
  const committed = useCommittedFields();

  const [distance, setDistance] = useState<TriathlonDistanceId>(
    DEFAULT_TRIATHLON_MATCHER_STATE.distance,
  );
  const [hoursText, setHoursText] = useState(
    String(DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours),
  );
  const [limiter, setLimiter] = useState<TriathlonLimiterId>(
    DEFAULT_TRIATHLON_MATCHER_STATE.limiter,
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const [urlReady, setUrlReady] = useState(false);

  // Restore shared query parameters before first paint so SSR default HTML does not flash.
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if ([...params.keys()].length > 0) {
      const parsed = parseTriathlonMatcherQuery(params);
      setDistance(parsed.distance);
      setHoursText(String(parsed.weeklyHours));
      setLimiter(parsed.limiter);
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const hoursNum = readNumber(hoursText);
  const rawHoursError = isValidWeeklyHours(hoursNum)
    ? null
    : t("errors.weeklyHours");
  const hoursError = committed.isCommitted("weeklyHours", hoursText)
    ? rawHoursError
    : null;

  const result = useMemo(() => {
    if (hoursNum == null) return null;
    return calculateTriathlonPlanMatch({
      distance,
      weeklyHours: hoursNum,
      limiter,
    });
  }, [distance, hoursNum, limiter]);

  useEffect(() => {
    if (!urlReady || !result) return;
    const nextSearch = buildTriathlonMatcherSearch({
      distance,
      weeklyHours: result.weeklyHours,
      limiter,
    });
    if (nextSearch !== window.location.search) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [urlReady, result, distance, limiter]);

  const activeConfig = TRIATHLON_DISTANCES[distance];
  const distanceName = t(`fields.distances.${distance}.name`);
  const clampedSliderHours =
    hoursNum != null
      ? clampWeeklyHours(hoursNum)
      : DEFAULT_TRIATHLON_MATCHER_STATE.weeklyHours;

  const sliderStyle = {
    "--attr-min": String(MIN_WEEKLY_HOURS),
    "--attr-max": String(MAX_WEEKLY_HOURS),
    "--control-value": String(clampedSliderHours),
  } as CSSProperties;

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  const hoursDescribedBy = hoursError
    ? "triathlon-hours-hint triathlon-hours-error"
    : "triathlon-hours-hint";

  return (
    <section
      className={styles.workbench}
      aria-labelledby="triathlon-matcher-title"
    >
      <FieldErrorAnnouncement message={hoursError ?? ""} />

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 id="triathlon-matcher-title" className={styles.panelTitle}>
            {t("panelTitle")}
          </h2>
        </div>

        <div className={styles.distanceGroup}>
          <span id="triathlon-distance-label" className={styles.groupLabel}>
            {t("fields.distanceLabel")}
          </span>
          <div
            className={styles.distanceGrid}
            role="group"
            aria-labelledby="triathlon-distance-label"
          >
            {TRIATHLON_DISTANCE_IDS.map((id) => {
              const active = distance === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-distance={id}
                  data-active={active ? "true" : undefined}
                  aria-pressed={active}
                  className={styles.distanceButton}
                  onClick={() => setDistance(id)}
                >
                  <span className={styles.distanceName}>
                    {t(`fields.distances.${id}.name`)}
                  </span>
                  <span className={styles.distanceMeta}>
                    {t(`fields.distances.${id}.meta`)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Field data-invalid={Boolean(hoursError) || undefined}>
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="triathlon-hours-input">
              {t("fields.weeklyHoursLabel")}
            </FieldLabel>
          </div>
          <p id="triathlon-hours-hint" className={styles.fieldHint}>
            {t("fields.weeklyHoursHint", {
              distance: distanceName,
              min: String(activeConfig.recommendedHoursMin),
              max: String(activeConfig.recommendedHoursMax),
            })}
          </p>
          <div className={styles.sliderControlRow}>
            <input
              id="triathlon-hours-slider"
              type="range"
              min={MIN_WEEKLY_HOURS}
              max={MAX_WEEKLY_HOURS}
              step={WEEKLY_HOURS_STEP}
              value={clampedSliderHours}
              style={sliderStyle}
              aria-label={t("fields.weeklyHoursSliderAria")}
              aria-valuetext={t("fields.weeklyHoursValueText", {
                hours: formatHours(clampedSliderHours),
              })}
              className={styles.rangeInput}
              onChange={(event) => setHoursText(event.target.value)}
            />
            <div className={styles.hoursInputWrap}>
              <Input
                id="triathlon-hours-input"
                type="number"
                inputMode="decimal"
                min={MIN_WEEKLY_HOURS}
                max={MAX_WEEKLY_HOURS}
                step={WEEKLY_HOURS_STEP}
                value={hoursText}
                aria-invalid={hoursError ? "true" : "false"}
                aria-describedby={hoursDescribedBy}
                onChange={(event) => setHoursText(event.target.value)}
                onBlur={() => committed.commit("weeklyHours", hoursText)}
              />
              <span className={styles.unitSuffix} aria-hidden="true">
                {t("fields.weeklyHoursUnit")}
              </span>
            </div>
          </div>
          <div className={styles.sliderTicks} aria-hidden="true">
            <span>{t("fields.weeklyHoursTicks.min")}</span>
            <span>{t("fields.weeklyHoursTicks.midLow")}</span>
            <span>{t("fields.weeklyHoursTicks.midHigh")}</span>
            <span>{t("fields.weeklyHoursTicks.max")}</span>
          </div>
          {hoursError ? (
            <FieldError id="triathlon-hours-error">{hoursError}</FieldError>
          ) : null}
        </Field>

        <div className={styles.distanceGroup}>
          <span className={styles.groupLabel}>{t("fields.limiterLabel")}</span>
          <ToolChoiceGroup
            value={limiter}
            onValueChange={setLimiter}
            label={t("fields.limiterAria")}
            presentation="chips"
            options={TRIATHLON_LIMITER_IDS.map((id) => ({
              value: id,
              label: t(`fields.limiters.${id}`),
            }))}
          />
        </div>
      </div>

      <div className={styles.resultsCol}>
        <div className={styles.readinessBar}>
          <span className={styles.readinessLabel}>
            {t("results.readinessLabel")}
          </span>
          <span
            data-testid="readiness-badge"
            data-status={result?.readiness ?? "empty"}
            className={`${styles.readinessBadge} ${
              result?.readiness === "stretch"
                ? styles.readinessBadgeStretch
                : styles.readinessBadgeOnTarget
            }`}
          >
            {result?.readiness === "stretch" ? (
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {result
                ? result.readiness === "stretch"
                  ? t("results.statusStretch")
                  : t("results.statusOnTarget")
                : t("results.empty")}
            </span>
          </span>
        </div>

        {result && result.readiness === "stretch" ? (
          <div
            data-testid="stretch-warning-banner"
            className={styles.cautionBanner}
            role="status"
          >
            <p className={styles.cautionTitle}>
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {t("results.stretchBannerTitle", {
                  floor: String(result.minFloorHours),
                })}
              </span>
            </p>
            <p className={styles.cautionBody}>
              {result.stepDownDistance
                ? t("results.stretchBannerBodyStepDown", {
                    hours: formatHours(result.weeklyHours),
                    distance: distanceName,
                    min: String(result.recommendedHoursMin),
                    max: String(result.recommendedHoursMax),
                    stepDown: t(
                      `fields.distances.${result.stepDownDistance}.name`,
                    ),
                    weeks: String(result.planWeeksMax),
                  })
                : t("results.stretchBannerBodyExtend", {
                    hours: formatHours(result.weeklyHours),
                    weeks: String(result.planWeeksMax),
                  })}
            </p>
          </div>
        ) : null}

        <div className={styles.heroResultGrid}>
          <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
            <span className={styles.metricLabel}>
              {t("results.planDurationLabel")}
            </span>
            <span
              data-testid="plan-duration-value"
              className={styles.metricValueHero}
            >
              {result
                ? t("results.planDurationValue", {
                    min: String(result.planWeeksMin),
                    max: String(result.planWeeksMax),
                  })
                : t("results.empty")}
            </span>
            <span className={styles.metricSub}>
              {result
                ? t("results.planDurationSub", {
                    hours: formatHours(result.weeklyHours),
                    recommended: String(result.recommendedWeeks),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.weeklyTssLabel")}
            </span>
            <span data-testid="weekly-tss-value" className={styles.metricValue}>
              {result
                ? t("results.weeklyTssValue", {
                    min: String(result.estimatedWeeklyTssMin),
                    max: String(result.estimatedWeeklyTssMax),
                  })
                : t("results.empty")}
            </span>
            <span className={styles.metricSub}>{t("results.weeklyTssSub")}</span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.peakCtlLabel")}
            </span>
            <span data-testid="peak-ctl-value" className={styles.metricValue}>
              {result
                ? t("results.peakCtlValue", {
                    ctl: String(result.estimatedPeakCtl),
                  })
                : t("results.empty")}
            </span>
            <span className={styles.metricSub}>
              {result
                ? t("results.peakCtlSub", {
                    distance: distanceName,
                    min: String(result.targetPeakCtlMin),
                    max: String(result.targetPeakCtlMax),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.totalSessionsLabel")}
            </span>
            <span
              data-testid="total-sessions-value"
              className={styles.metricValue}
            >
              {result
                ? t("results.totalSessionsValue", {
                    count: String(result.totalSessions),
                  })
                : t("results.empty")}
            </span>
            <span className={styles.metricSub}>
              {t("results.totalSessionsSub")}
            </span>
          </div>
        </div>

        <div className={styles.breakdownCard}>
          <div className={styles.breakdownHead}>
            <h3 className={styles.breakdownTitle}>
              {t("results.splitTitle", {
                hours: result ? formatHours(result.weeklyHours) : "0",
              })}
            </h3>
            <p className={styles.breakdownLead}>{t("results.splitLead")}</p>
          </div>

          {result ? (
            <div className={styles.splitBar} aria-hidden="true">
              <div
                className={styles.splitBarSwim}
                style={{ width: `${result.swim.pct}%` }}
              />
              <div
                className={styles.splitBarBike}
                style={{ width: `${result.bike.pct}%` }}
              />
              <div
                className={styles.splitBarRun}
                style={{ width: `${result.run.pct}%` }}
              />
            </div>
          ) : null}

          <div className={styles.splitGrid}>
            <div className={styles.splitTile} data-testid="split-swim">
              <span className={styles.splitTileHead}>
                <SwimIcon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("results.splitSwim")}</span>
              </span>
              <span className={styles.splitTileHours}>
                {result
                  ? t("results.splitHoursValue", {
                      hours: formatHours(result.swim.hours),
                    })
                  : t("results.empty")}
              </span>
              <span className={styles.splitTileMeta}>
                {result
                  ? t("results.splitMeta", {
                      sessions: String(result.swim.sessions),
                      pct: String(result.swim.pct),
                    })
                  : t("results.empty")}
              </span>
            </div>

            <div className={styles.splitTile} data-testid="split-bike">
              <span className={styles.splitTileHead}>
                <RideIcon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("results.splitBike")}</span>
              </span>
              <span className={styles.splitTileHours}>
                {result
                  ? t("results.splitHoursValue", {
                      hours: formatHours(result.bike.hours),
                    })
                  : t("results.empty")}
              </span>
              <span className={styles.splitTileMeta}>
                {result
                  ? t("results.splitMeta", {
                      sessions: String(result.bike.sessions),
                      pct: String(result.bike.pct),
                    })
                  : t("results.empty")}
              </span>
            </div>

            <div className={styles.splitTile} data-testid="split-run">
              <span className={styles.splitTileHead}>
                <RunIcon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("results.splitRun")}</span>
              </span>
              <span className={styles.splitTileHours}>
                {result
                  ? t("results.splitHoursValue", {
                      hours: formatHours(result.run.hours),
                    })
                  : t("results.empty")}
              </span>
              <span className={styles.splitTileMeta}>
                {result
                  ? t("results.splitMeta", {
                      sessions: String(result.run.sessions),
                      pct: String(result.run.pct),
                    })
                  : t("results.empty")}
              </span>
            </div>
          </div>
        </div>

        <div className={styles.brickCard} data-testid="brick-recommendation">
          <span className={styles.metricLabel}>{t("results.brickTitle")}</span>
          <p className={styles.ctaBody}>
            {result
              ? t(`results.brickFormats.${result.brickFormatId}`, {
                  bike: String(result.brickBikeMin),
                  run: String(result.brickRunMin),
                })
              : t("results.empty")}
          </p>
          <div>
            <TrackedLink
              href="/brick-workout"
              eventName="related_tool_clicked"
              eventProperties={{
                href: "/brick-workout",
                label: t("results.brickCta"),
                location: "triathlon_matcher_brick",
              }}
              className={styles.inlineActionLink}
            >
              <span>{t("results.brickCta")}</span>
              <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
            </TrackedLink>
          </div>
        </div>

        <div className={styles.resultFooter}>
          <div className={styles.ctaCopy}>
            <span className={styles.ctaTitle}>
              {t("results.ctaTitle", { distance: distanceName })}
            </span>
            <span className={styles.ctaBody}>
              {t(`results.ctaBodies.${distance}`)}
            </span>
          </div>
          <div className={styles.resultActions}>
            <Button
              size="sm"
              nativeButton={false}
              render={
                <TrackedLink
                  data-testid="matcher-primary-cta"
                  href={activeConfig.deepPlanHref}
                  eventName="plan_related_click"
                  eventProperties={{
                    slug: "triathlon-training-plan",
                    target: activeConfig.deepPlanHref,
                    cta_location: "matcher_primary",
                  }}
                />
              }
            >
              <span>{t(`results.ctaLabels.${distance}`)}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyShareLink}
            >
              {copyState === "copied" ? (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Share2 className="size-4 shrink-0" aria-hidden="true" />
              )}
              {copyState === "copied"
                ? t("results.actions.copied")
                : copyState === "error"
                  ? t("results.actions.copyError")
                  : t("results.actions.copyLink")}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
