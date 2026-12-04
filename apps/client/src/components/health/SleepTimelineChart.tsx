"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  palette as tokenPalette,
  visualColors as tokenVisual,
} from "@trainingloadai/design-tokens/colors";
import type { HealthIntradayResponse } from "@/api/health-data";
import {
  buildSleepTimelineLayout,
  buildSleepOverviewTimeline,
  buildSleepClockLayout,
  groupSleepTimelineEpisodes,
  type SleepTimelineEpisode,
  formatHealthDate as formatDate,
  formatHealthDuration as formatDuration,
} from "./health-overview-model";

import { SleepTimelineAxis } from "./SleepTimelineAxis";

function formatTime(value: string | number, locale: string, timeZone?: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

export function SleepIntradayTimeline({
  intraday,
  locale,
  span = 2,
}: {
  intraday: HealthIntradayResponse;
  locale: string;
  span?: 1 | 2;
}) {
  const t = useTranslations("HealthOverview");
  const episodes = groupSleepTimelineEpisodes(intraday);
  const [selectedMainId, setSelectedMainId] = useState<string | null>(null);
  const mains = episodes.filter(
    (episode) => episode.classification?.role === "MAIN",
  );
  const selectedMain =
    mains.find((episode) => episode.id === selectedMainId) ?? mains[0];
  const renderClock = () => (
    <div
      className="flex h-full min-h-0 flex-col"
      data-sleep-episodes={mains.length}
    >
      {mains.length > 1 ? (
        <div
          role="group"
          aria-label={t("sleepRole.MAIN")}
          className="flex shrink-0 justify-center gap-1 px-2 pt-1"
        >
          {mains.map((episode, index) => (
            <button
              key={episode.id}
              type="button"
              aria-pressed={episode.id === selectedMain?.id}
              aria-label={`${t("sleepRole.MAIN")} ${index + 1} ${formatTime(episode.start, locale, episode.timezone)} – ${formatTime(episode.end, locale, episode.timezone)}`}
              onClick={() => setSelectedMainId(episode.id)}
              className="min-w-0 truncate rounded-control border border-transparent px-1.5 py-0.5 text-mobile-unit text-muted-foreground aria-pressed:border-border aria-pressed:bg-card aria-pressed:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring pc:text-[10px]"
            >
              {formatTime(episode.start, locale, episode.timezone)} –{" "}
              {formatTime(episode.end, locale, episode.timezone)}
            </button>
          ))}
        </div>
      ) : null}
      {selectedMain ? (
        <SleepSessionChart episodes={[selectedMain]} locale={locale} radial />
      ) : null}
    </div>
  );
  const renderTimeline = () =>
    episodes.length ? (
      <SleepSessionChart episodes={episodes} locale={locale} />
    ) : null;

  return (
    <div className="h-full min-h-0">
      {span === 1 ? (
        renderClock()
      ) : (
        <>
          <div className="h-full @[34rem]/sleep:hidden">{renderClock()}</div>
          <div className="hidden h-full @[34rem]/sleep:block">
            {renderTimeline()}
          </div>
        </>
      )}
    </div>
  );
}

export const SLEEP_STAGE_COLORS: Record<string, string> = {
  awake: tokenVisual.sleep.awake,
  rem: tokenVisual.sleep.rem,
  deep: tokenVisual.sleep.deep,
  core: tokenVisual.sleep.core,
  light: tokenVisual.sleep.core,
  sleep: tokenPalette["slate-400"],
};

function SleepSessionChart({
  episodes,
  locale,
  radial = false,
}: {
  episodes: SleepTimelineEpisode[];
  locale: string;
  radial?: boolean;
}) {
  const t = useTranslations("HealthOverview");
  const episode = episodes[0];
  const overview = useMemo(
    () => (radial ? undefined : buildSleepOverviewTimeline(episodes)),
    [episodes, radial],
  );
  const layout = overview ?? buildSleepTimelineLayout(episode.points, episode);
  const compact = !overview && episode.end - episode.start <= 3_600_000;
  const pointTimezone = (point: HealthIntradayResponse["current"][number]) =>
    episodes.find((episode) => episode.points.includes(point))?.timezone;
  const clock = radial ? buildSleepClockLayout(episode) : null;
  const points = layout.segments.map((segment) => segment.point);
  const tooltipId = useId();
  const [hoveredSegment, setHoveredSegment] = useState<{
    key: string;
    point: HealthIntradayResponse["current"][number];
    left: number;
  } | null>(null);
  const { start, end } = layout;
  const stageLabels: Record<string, string> = {
    awake: t("chart.awake"),
    rem: t("chart.rem"),
    deep: t("chart.deep"),
    core: t("chart.core"),
    light: t("chart.light"),
    sleep: t("chart.sleep"),
    unmeasurable: t("chart.unmeasurable"),
  };
  const stageLabel = (stage?: string) =>
    stageLabels[(stage ?? "sleep").toLowerCase()] ?? stage ?? stageLabels.sleep;
  const roleLabel = (point: HealthIntradayResponse["current"][number]) => {
    const classification = point.classification;
    return !classification
      ? ""
      : classification.conflict
        ? t("sleepRole.conflict")
        : t(`sleepRole.${classification.role}`);
  };
  const stageRows = [
    stageLabels.awake,
    stageLabels.rem,
    stageLabels.light,
    stageLabels.deep,
    t("unclassified"),
  ].slice(0, layout.rowCount);
  const rowPercent = 100 / stageRows.length;
  const axisMarkers = useMemo(
    () =>
      (overview?.windows ?? [{ episode, x: 0, width: 1000 }]).flatMap(
        (window) => {
          if (window.episode.end - window.episode.start <= 3_600_000) return [];
          const marker = (
            timestamp: number,
            x: number,
            edge?: "start" | "end",
          ) => ({
            timestamp,
            x,
            edge,
            timezone: window.episode.timezone,
          });
          return [
            marker(window.episode.start, window.x, "start"),
            ...(window.width > 400
              ? [
                  marker(
                    (window.episode.start + window.episode.end) / 2,
                    window.x + window.width / 2,
                  ),
                ]
              : []),
            marker(window.episode.end, window.x + window.width, "end"),
          ];
        },
      ),
    [overview, episode],
  );
  const endpointTime = (timestamp: number) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      dayPeriod: "short",
      timeZone: episode.timezone,
    }).format(timestamp);
  if (points.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-mobile-caption pc:text-xs text-muted-foreground">
        {t("chart.noIntraday")}
      </div>
    );
  }
  return (
    <div
      className="relative flex h-full min-h-0 flex-1 flex-col px-3 py-1"
      data-sleep-view={clock ? "clock" : "timeline"}
    >
      {hoveredSegment ? (
        <div
          id={tooltipId}
          role="tooltip"
          className="pointer-events-none absolute top-2 z-20 w-max max-w-[calc(100%_-_1rem)] min-w-36 -translate-x-1/2 rounded-md border border-border/70 bg-card/95 px-2.5 py-1.5 text-mobile-caption pc:text-xs shadow-xl backdrop-blur"
          style={{ left: `${hoveredSegment.left}%` }}
        >
          <div className="font-medium">
            {formatDate(
              new Date(episode.end).toLocaleDateString("en-CA", {
                timeZone: episode.timezone,
              }),
              locale,
              true,
            )}
          </div>
          <div className="mt-1 flex items-center justify-between gap-4 text-muted-foreground">
            <span>
              {roleLabel(hoveredSegment.point)} ·{" "}
              {stageLabel(hoveredSegment.point.stage)}
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono font-medium tabular-nums text-foreground">
              {formatDuration(hoveredSegment.point.value, locale)}
            </span>
          </div>
          <div className="mt-0.5 text-mobile-unit pc:text-[10px] text-muted-foreground">
            {formatTime(
              hoveredSegment.point.time,
              locale,
              pointTimezone(hoveredSegment.point),
            )}{" "}
            –{" "}
            {formatTime(
              hoveredSegment.point.endTime ?? hoveredSegment.point.time,
              locale,
              pointTimezone(hoveredSegment.point),
            )}
          </div>
        </div>
      ) : null}
      {clock ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center">
          <div className="mx-auto min-h-0 w-full max-w-[180px] flex-1 max-h-[166px]">
            <svg
              viewBox="0 0 240 240"
              className="h-full w-full"
              role="group"
              aria-label={t("chart.sleepDuration")}
            >
              <circle
                cx="120"
                cy="120"
                r="99"
                fill="none"
                stroke="var(--border)"
                strokeWidth="0.75"
              />
              {Array.from({ length: 12 }, (_, index) => {
                const position = clock.polar(index * 30, 109);
                return (
                  <text
                    key={index}
                    x={position.x}
                    y={position.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="var(--muted-foreground)"
                    fontSize="12"
                  >
                    {index || 12}
                  </text>
                );
              })}
              {clock.connections.map((connection, index) => (
                <line
                  key={index}
                  {...connection}
                  stroke={tokenVisual.sleep.average}
                  strokeOpacity={0.65}
                  strokeWidth={0.8}
                />
              ))}
              {clock.segments.map((segment, index) => {
                const point = segment.point;
                const key = `${point.time}-${index}`;
                const show = () => setHoveredSegment({ key, point, left: 50 });
                const selected = hoveredSegment?.key === key;
                return (
                  <path
                    key={key}
                    d={segment.path}
                    data-sleep-stage={point.stage}
                    fill={
                      SLEEP_STAGE_COLORS[
                        (point.stage ?? "sleep").toLowerCase()
                      ] ?? tokenPalette["slate-400"]
                    }
                    stroke={
                      selected
                        ? "var(--foreground)"
                        : point.stage === "awake"
                          ? "var(--border)"
                          : "none"
                    }
                    strokeWidth={0.8}
                    role="button"
                    tabIndex={0}
                    aria-label={`${roleLabel(point)} ${stageLabel(point.stage)} ${formatTime(point.time, locale, pointTimezone(point))} ${formatDuration(point.value, locale)}`}
                    aria-expanded={selected}
                    aria-controls={selected ? tooltipId : undefined}
                    className="cursor-crosshair hover:brightness-110 focus:outline-none"
                    onMouseEnter={show}
                    onMouseLeave={() => setHoveredSegment(null)}
                    onFocus={show}
                    onBlur={() => setHoveredSegment(null)}
                    onClick={show}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") show();
                      if (event.key === " ") event.preventDefault();
                      if (event.key === "Escape") setHoveredSegment(null);
                    }}
                    onKeyUp={(event) => {
                      if (event.key === " ") show();
                    }}
                  />
                );
              })}
              <text
                x="120"
                y="114"
                textAnchor="middle"
                dominantBaseline="central"
                fill="var(--foreground)"
                fontSize="30"
                fontWeight="600"
                className="font-mono"
                data-sleep-score="true"
              >
                {episode.score == null ? "—" : Math.round(episode.score)}
              </text>
              <text
                x="120"
                y="138"
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize="12"
                textLength="60"
                lengthAdjust="spacingAndGlyphs"
              >
                {t("overview.score")}
              </text>
            </svg>
          </div>
          {!compact ? (
            <div className="mt-1 flex shrink-0 justify-between gap-2 text-mobile-unit pc:text-[10px] text-muted-foreground tabular-nums">
              <span>
                {t("chart.start")} {endpointTime(start)}
              </span>
              <span>
                {t("chart.end")} {endpointTime(end)}
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[4.25rem_1fr] grid-rows-[minmax(0,1fr)_auto] gap-x-2">
          <div className="relative">
            {stageRows.map((label, index) => (
              <span
                key={label}
                className="absolute right-0 -translate-y-1/2 text-mobile-unit pc:text-[10px] text-muted-foreground md:text-mobile-caption"
                style={{ top: `${(index + 0.5) * rowPercent}%` }}
              >
                {label}
              </span>
            ))}
          </div>
          <div className="relative overflow-hidden border-l border-border/70">
            <svg
              className="absolute inset-0 h-full w-full"
              viewBox="0 0 1000 100"
              preserveAspectRatio="none"
              role="group"
              aria-label={t("chart.sleepDuration")}
            >
              <path
                d={layout.spine}
                fill="none"
                stroke={tokenVisual.sleep.average}
                strokeOpacity={0.65}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
              {overview?.gaps.map((gap, index) => (
                <g key={`gap-${index}`} data-sleep-gap="true">
                  <title>
                    {formatTime(gap.from, locale, gap.fromTimezone)} –{" "}
                    {formatTime(gap.to, locale, gap.toTimezone)}
                  </title>
                  <path
                    d={`M ${gap.x - 7} 100 l 5 -7 M ${gap.x + 1} 100 l 5 -7`}
                    fill="none"
                    stroke="var(--muted-foreground)"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
              {layout.segments.map((segment, index) => {
                const { point } = segment;
                const key = `${point.time}-${index}`;
                const show = () =>
                  setHoveredSegment({
                    key,
                    point,
                    left: Math.min(
                      84,
                      Math.max(16, (segment.x + segment.width / 2) / 10),
                    ),
                  });
                const selected = hoveredSegment?.key === key;
                return (
                  <rect
                    key={key}
                    data-sleep-stage={point.stage}
                    data-sleep-session={point.sessionId}
                    x={segment.x}
                    y={segment.top}
                    width={segment.width}
                    height={segment.height}
                    rx={0.75}
                    fill={
                      SLEEP_STAGE_COLORS[
                        (point.stage ?? "sleep").toLowerCase()
                      ] ?? tokenPalette["slate-400"]
                    }
                    stroke={
                      selected
                        ? "var(--foreground)"
                        : point.stage?.toLowerCase() === "awake"
                          ? "var(--border)"
                          : "none"
                    }
                    strokeWidth={0.8}
                    vectorEffect="non-scaling-stroke"
                    role="button"
                    tabIndex={0}
                    aria-label={`${roleLabel(point)} ${stageLabel(point.stage)} ${formatTime(point.time, locale, pointTimezone(point))} ${formatDuration(point.value, locale)}`}
                    aria-expanded={selected}
                    aria-controls={selected ? tooltipId : undefined}
                    className="cursor-crosshair hover:brightness-110 focus:outline-none"
                    onMouseEnter={show}
                    onMouseLeave={() =>
                      setHoveredSegment((current) =>
                        current?.key === key ? null : current,
                      )
                    }
                    onFocus={show}
                    onBlur={() => setHoveredSegment(null)}
                    onClick={show}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") show();
                      if (event.key === " ") event.preventDefault();
                      if (event.key === "Escape") setHoveredSegment(null);
                    }}
                    onKeyUp={(event) => {
                      if (event.key === " ") show();
                    }}
                  />
                );
              })}
            </svg>
          </div>
          {!compact ? (
            <SleepTimelineAxis markers={axisMarkers} locale={locale} />
          ) : null}
        </div>
      )}
    </div>
  );
}
