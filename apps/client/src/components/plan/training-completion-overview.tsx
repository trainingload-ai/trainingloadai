"use client";

import dayjs from "dayjs";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { buildTrainingCompletion } from "./training-completion-model";

export function TrainingCompletionOverview({
  workouts,
  todayKey,
}: {
  workouts: Parameters<typeof buildTrainingCompletion>[0];
  todayKey: string;
}) {
  const locale = useLocale();
  const t = useTranslations("TrainingCompletion");
  const metrics = buildTrainingCompletion(workouts, todayKey);
  const weekMax = Math.max(1, ...metrics.week.map((day) => day.scheduled));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
  const dateLabel = (date: string) => dayjs(date).format("M/D");
  const card = "flex min-w-0 flex-col gap-3 rounded-surface bg-muted/55 p-3.5";
  const heading = "text-xs font-medium text-muted-foreground";
  return (
    <section className="grid gap-3 sm:grid-cols-3" aria-label={t("title")}>
      <figure className={card}>
        <figcaption className={heading}>{t("weeklySessions")}</figcaption>
        <div className="flex items-baseline gap-1.5 tabular-nums">
          <span className="text-2xl font-semibold">{metrics.completed}</span>
          <span className="text-sm text-muted-foreground">
            / {metrics.scheduled}
          </span>
          <span className="ml-auto text-[11px] text-muted-foreground">
            {t("completedScheduled")}
          </span>
        </div>
        <div className="grid grid-cols-7 gap-2" aria-hidden="true">
          {metrics.week.map((day) => (
            <div key={day.date} className="flex flex-col items-center gap-1">
              <span className="text-[10px] tabular-nums text-muted-foreground">
                {day.completed}/{day.scheduled}
              </span>
              <div className="relative flex h-9 w-full items-end justify-center">
                {day.scheduled > 0 ? (
                  <span
                    className="relative w-4 overflow-hidden rounded-sm border border-foreground/20 bg-background/50"
                    style={{ height: `${(day.scheduled / weekMax) * 100}%` }}
                  >
                    <span
                      className="absolute inset-x-0 bottom-0 bg-foreground/80"
                      style={{
                        height: `${(day.completed / day.scheduled) * 100}%`,
                      }}
                    />
                  </span>
                ) : (
                  <span className="h-px w-4 bg-border" />
                )}
              </div>
              <span
                className={cn(
                  "text-[10px] text-muted-foreground",
                  day.date === todayKey && "font-semibold text-foreground",
                )}
              >
                {weekday.format(dayjs(day.date).toDate())}
              </span>
            </div>
          ))}
        </div>
        <table className="sr-only">
          <caption>{t("weeklyDaily")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("date")}</th>
              <th scope="col">{t("completed")}</th>
              <th scope="col">{t("scheduled")}</th>
            </tr>
          </thead>
          <tbody>
            {metrics.week.map((day) => (
              <tr key={day.date}>
                <th scope="row">{day.date}</th>
                <td>{day.completed}</td>
                <td>{day.scheduled}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figure>
      <figure className={card}>
        <figcaption className={heading}>{t("throughToday")}</figcaption>
        <div className="text-2xl font-semibold tabular-nums">
          {metrics.completionPercent === null
            ? "—"
            : `${metrics.completionPercent}%`}
        </div>
        <progress
          value={metrics.dueCompleted}
          max={metrics.dueCount || 1}
          aria-label={t("completionProgress")}
          className="mt-auto h-2 w-full overflow-hidden rounded-full border-0 bg-background/60 text-foreground [&::-webkit-progress-bar]:bg-background/60 [&::-webkit-progress-value]:bg-foreground/80 [&::-moz-progress-bar]:bg-foreground/80"
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {metrics.dueCount
            ? t("dueSummary", {
                completed: metrics.dueCompleted,
                total: metrics.dueCount,
              })
            : t("noDue")}
        </p>
      </figure>
      <figure className={card}>
        <figcaption className={heading}>{t("recent")}</figcaption>
        <div className="flex items-baseline justify-between gap-2 tabular-nums">
          <span className="text-2xl font-semibold">
            {metrics.recentCompleted}
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              {t("sessionsUnit")}
            </span>
          </span>
          <span className="text-[11px] text-muted-foreground">
            {t("trainingDays", { count: metrics.recentTrainingDays })}
          </span>
        </div>
        <div className="grid grid-cols-14 gap-1" aria-hidden="true">
          {metrics.recent.map((day) => (
            <span
              key={day.date}
              title={`${day.date} · ${t("completed")} ${day.completed}`}
              className={cn(
                "h-3 rounded-micro",
                day.completed >= 3
                  ? "bg-foreground/80"
                  : day.completed === 2
                    ? "bg-foreground/55"
                    : day.completed === 1
                      ? "bg-foreground/30"
                      : "border border-foreground/10 bg-background/40",
              )}
            />
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t("rangeByDate", {
            from: dateLabel(metrics.recent[0].date),
            to: dateLabel(todayKey),
          })}
        </p>
        <p className="text-[10px] text-muted-foreground">
          {t("intensityLegend")}
        </p>
        <table className="sr-only">
          <caption>{t("recentDaily")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("date")}</th>
              <th scope="col">{t("completed")}</th>
            </tr>
          </thead>
          <tbody>
            {metrics.recent.map((day) => (
              <tr key={day.date}>
                <th scope="row">{day.date}</th>
                <td>{day.completed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </figure>
    </section>
  );
}
